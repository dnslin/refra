import { lstat, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import type { HostReceipt, PanelSnapshot, PluginResult, PreparationConfiguration, ProposalWork, StatementQuery, StatementsQuery } from '../shared/plugin-contract.ts'
import type { DecisionPackageResult } from '../shared/plugin-contract.ts'
import type { FollowupCapability, FollowupListQuery, FollowupReadQuery, FollowupSubmit, FollowupTarget, MeetingHistoryListQuery, PluginFailureCode } from '../shared/plugin-contract.ts'
import type { HostIdentity, OrcaQuery } from './host-identity.ts'
import { hasRun, repositorySelector, verifyHost, verifyLocalHost, verifyRecoveryCaller, verifyRecoveryClosure } from './host-identity.ts'
import {
  commandLifetime, deliveryName, isMissing, listDeliveries, parseCommand,
  publishDelivery, readDelivery, regularDatabase, removeDelivery,
} from './host-protocol.ts'
import { failure, MeetingStore, success } from './meeting-store.ts'
import type { ProjectScope, SQLiteModule } from './meeting-store.ts'
import { dispatchName } from './first-round.ts'
import type { RoundEvidence } from './first-round.ts'
import { proveDispatch, proveReport } from './proposal-evidence.ts'
import { beginReminder, readReminderReceipt, reminderReceiptTimeout } from './reminder-bridge.ts'
import type { ReminderBridge } from './reminder-bridge.ts'
import { validQuestion } from './followups.ts'
import { applicationDirectories } from './application-runtime.ts'
import type { ApplicationRuntime } from './application-runtime.ts'
import { collectDecisionPackage } from './decision-package.ts'
import { sqliteFilename } from './local-paths.ts'

export type KnownWorkspace = { id: string; projectId?: string | null; hostId: string | null; path: string }
export type KnownProject = { id: string; hostId: string | null; path: string; kind: 'git' | 'folder' }

type ServiceOptions = {
  sqlite?: SQLiteModule
  application: ApplicationRuntime
  startedAt: number
  query: OrcaQuery
  agents?: () => Promise<ReadonlySet<string>>
  reminderAvailability?: (scope: ProjectScope) => Promise<'permission_required' | 'reminder_unavailable' | undefined>
  reminderBridge?: ReminderBridge
  changed: (projectId: string) => void
  report: (operation: string, error: unknown) => void
}

export async function discoverScopes(workspaces: KnownWorkspace[], loadProjects: () => Promise<KnownProject[] | null>, application: ApplicationRuntime): Promise<ProjectScope[]> {
  if (!application) throw new Error('缺少应用上下文；不会发现项目协议。')
  const candidates: ProjectScope[] = []
  for (const row of workspaces) {
    if (row.hostId !== 'local' || !row.projectId) continue
    try {
      const root = await realpath(row.path)
      const projectId = repositorySelector(row.projectId)
      if (!projectId) continue
      const dirs = await applicationDirectories(application, { projectId, workspaceId: row.id, root })
      if (dirs) candidates.push({ projectId: row.projectId, workspaceId: row.id, root })
    } catch {
      // An unrelated or inaccessible project must not block discovery of valid inboxes.
      continue
    }
  }
  if (!candidates.length) return []
  const projects = await loadProjects()
  if (!projects) return []
  const scopes: ProjectScope[] = []
  for (const candidate of candidates) {
    const projectsForId = projects.filter(row => row.hostId === 'local' && row.id === candidate.projectId)
    if (projectsForId.length !== 1 || projectsForId[0].kind !== 'git'
      || await realpath(projectsForId[0].path).catch(() => null) !== candidate.root) continue
    if (candidates.filter(row => row.root === candidate.root).length !== 1) continue
    scopes.push(candidate)
  }
  return scopes
}

type MeetingView = Omit<Extract<PanelSnapshot, { state: 'unbound' }>, 'project' | 'revision'>
  | Omit<Extract<PanelSnapshot, { state: 'empty' }>, 'project' | 'revision'>
  | Omit<Extract<PanelSnapshot, { state: 'meeting' }>, 'project' | 'revision'>

export async function assertApplicationIdle(application: ApplicationRuntime, sqlite?: SQLiteModule) {
  const root = join(application.installationRoot, 'installations', application.installationId, 'profiles', application.profileId, 'protocol-v1', 'local')
  let entries
  try { entries = await readdir(root, { withFileTypes: true }) } catch (error) { if (isMissing(error)) return; throw error }
  if (!sqlite) throw new Error('无法核对应用会议 SQLite；不会更改安装。')
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const filename = await regularDatabase(join(root, entry.name))
    try { await lstat(filename) } catch (error) { if (isMissing(error)) continue; throw error }
    const database = new sqlite.DatabaseSync(sqliteFilename(filename), { readOnly: true })
    try {
      const meeting = database.prepare('SELECT id FROM meetings WHERE closed_at IS NULL LIMIT 1').get()
      if (meeting) throw new Error(`应用仍有活动会议 ${String(meeting.id)}（${filename}）；请在原主持核对在途工作并闭会后更改安装。`)
    } finally { database.close() }
  }
}

export function createHostService(options: ServiceOptions) {
  if (!options.application) throw new Error('缺少应用上下文；不会读取项目会议库。')
  const directories = (scope: ProjectScope, create = false) => {
    const projectId = repositorySelector(scope.projectId)
    if (!projectId) throw new Error('应用项目身份无效。')
    return applicationDirectories(options.application, { ...scope, projectId }, create)
  }
  async function openStore(scope: ProjectScope) {
    const dirs = await directories(scope)
    if (!dirs || !options.sqlite) return null
    const filename = await regularDatabase(dirs.state)
    try { await lstat(filename) } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
    return new MeetingStore(options.sqlite, filename, scope, true)
  }
  async function readConfiguration(scope: ProjectScope) {
    if (!options.sqlite) throw new Error('当前 Orca Worker 无法读取准备配置 SQLite。')
    const store = await openStore(scope)
    if (!store) return { revision: 0, configuration: null }
    try { return store.readConfiguration() } finally { store.close() }
  }
  async function saveConfiguration(scope: ProjectScope, expectedRevision: number, configuration: PreparationConfiguration) {
    if (!options.sqlite) return failure('sqlite_unavailable', '当前 Orca Worker 无法保存准备配置 SQLite。')
    const dirs = await directories(scope, true)
    if (!dirs) throw new Error('无法初始化应用准备配置目录。')
    const store = new MeetingStore(options.sqlite, await regularDatabase(dirs.state), scope)
    try { return store.saveConfiguration(expectedRevision, configuration) } finally { store.close() }
  }
  async function history(scope: ProjectScope, meetingId: string, roundId?: string) {
    const store = await openStore(scope)
    if (!store) return failure('meeting_not_found', '找不到此会议。')
    try {
      const meeting = store.meeting(meetingId, roundId)
      return meeting ? success(store.visible(meeting)) : failure('meeting_not_found', '找不到此会议。')
    } finally { store.close() }
  }
  async function readDecisionPackage(scope: ProjectScope, meetingId: string): Promise<PluginResult<DecisionPackageResult>> {
    if (!options.sqlite) return failure('sqlite_unavailable', '当前 Orca Worker 无法读取 SQLite。')
    let store: MeetingStore | null = null
    try {
      store = await openStore(scope)
      if (!store) return failure('meeting_not_found', `找不到会议 ${meetingId}。`)
      return collectDecisionPackage(store, meetingId)
    } catch (error) {
      options.report(`读取会议 ${meetingId} 的完整决策包失败`, error)
      const detail = error instanceof Error ? error.message : String(error)
      return failure('storage_unavailable', `读取会议 ${meetingId} 的完整决策包失败：${detail}`)
    } finally { store?.close() }
  }
  async function listHistory(scope: ProjectScope, { before }: MeetingHistoryListQuery) {
    if (!options.sqlite) return failure('sqlite_unavailable', '当前 Orca Worker 无法读取 SQLite。')
    const store = await openStore(scope)
    if (!store) return success({ items: [], nextCursor: null })
    try { return success(store.listHistory(before)) } finally { store.close() }
  }
  async function statements(scope: ProjectScope, query: StatementsQuery) {
    const store = await openStore(scope)
    if (!store) return failure('meeting_not_found', '找不到此会议。')
    try {
      if (!store.meeting(query.meetingId)) return failure('meeting_not_found', '找不到此会议。')
      return store.firstRound.list(query, store.discussions.exists)
    } finally { store.close() }
  }
  async function statement(scope: ProjectScope, query: StatementQuery) {
    const store = await openStore(scope)
    if (!store) return failure('statement_not_found', '找不到发言。')
    try { return store.firstRound.page(query, store.discussions.exists) } finally { store.close() }
  }
  async function listFollowups(scope: ProjectScope, input: FollowupListQuery) {
    const store = await openStore(scope)
    if (!store) return failure('meeting_not_found', '找不到此会议。')
    try {
      return store.meeting(input.meetingId) ? success(store.followups.list(input.meetingId, input.after)) : failure('meeting_not_found', '找不到此会议。')
    } finally { store.close() }
  }

  async function readFollowup(scope: ProjectScope, input: FollowupReadQuery) {
    const store = await openStore(scope)
    if (!store) return failure('followup_not_found', '找不到此追问。')
    try {
      const item = store.followups.read(input.meetingId, input.requestId)
      return item ? success(item) : failure('followup_not_found', '找不到此追问。')
    } finally { store.close() }
  }

  async function followupRejection(scope: ProjectScope, store: MeetingStore, input: FollowupTarget,
    owner = store.owner(input.meetingId)): Promise<PluginFailureCode | undefined> {
    const capability = store.followupCapability(input)
    if (!capability.enabled) return capability.reason
    const reminder = options.reminderAvailability ? await options.reminderAvailability(scope) : 'permission_required'
    if (reminder) return reminder
    const binding = owner && await verifyHost(owner, options.query)
    if (binding !== 'bound') return binding === 'expired' ? 'host_binding_expired' : 'host_binding_unverified'
    const agent = store.meeting(input.meetingId)?.configuration.seats.find(seat => seat.seatId === input.targetSeatId)?.agent
    let agents
    try { agents = await options.agents?.() } catch (error) { options.report('核对追问目标 Agent 失败', error) }
    if (!agents) return 'agent_catalog_unavailable'
    if (!agent || !agents.has(agent)) return 'agent_unavailable'
    return undefined
  }

  async function followupCapability(scope: ProjectScope, input: FollowupTarget): Promise<PluginResult<FollowupCapability>> {
    if (!options.sqlite) return success({ enabled: false, reason: 'sqlite_unavailable' })
    const store = await openStore(scope)
    if (!store) return success({ enabled: false, reason: 'meeting_not_found' })
    try {
      const reason = await followupRejection(scope, store, input)
      return success(reason ? { enabled: false, reason } : { enabled: true })
    } finally { store.close() }
  }

  async function submitFollowup(scope: ProjectScope, input: FollowupSubmit, stillCurrent: () => Promise<boolean>) {
    if (!validQuestion(input.question)) return failure('invalid_input', '追问正文为空、太长或含无效字符。')
    const readonly = await openStore(scope)
    if (!readonly || !options.sqlite) return failure(options.sqlite ? 'meeting_not_found' : 'sqlite_unavailable', '未找到可写入的活动会议。')
    let owner: HostIdentity | null
    try {
      const prior = readonly.followups.replay(input)
      if (prior) return prior
      owner = readonly.owner(input.meetingId)
      const reason = await followupRejection(scope, readonly, input, owner)
      if (reason) return failure(reason, '此追问无法排队；请保留问题草稿。')
    } finally { readonly.close() }
    if (!owner) return failure('host_binding_unverified', '无法确认主持；追问未排队。')
    const dirs = await directories(scope)
    if (!dirs) return failure('storage_unavailable', '找不到原会议库。')
    const filename = await regularDatabase(dirs.state)
    if (!await stillCurrent()) return failure('project_changed', '当前工作区已变化；追问未排队。')
    const store = new MeetingStore(options.sqlite, filename, scope)
    try {
      const result = store.submitFollowup(input, owner)
      if (result.ok) options.changed(scope.projectId)
      return result
    } finally { store.close() }
  }

  async function view(scope: ProjectScope): Promise<MeetingView> {
    const store = await openStore(scope)
    if (!store) return { state: 'unbound', reason: options.sqlite ? 'host_binding_required' : 'host_binding_unverified' }
    let host, active
    try {
      const meeting = store.meeting()
      active = meeting && store.visible(meeting)
      host = active ? store.owner(active.meetingId) : store.lastOwner()
    } finally { store.close() }
    const binding = host ? await verifyHost(host, options.query) : 'unverified'
    if (active) {
      const { closedAt: _closedAt, ...summary } = active
      return { state: 'meeting', binding, ...summary }
    }
    if (!host) return { state: 'unbound', reason: 'host_binding_required' }
    if (binding === 'bound') return { state: 'empty', binding }
    return { state: 'unbound', reason: binding === 'expired' ? 'host_binding_expired' : 'host_binding_unverified' }
  }

  async function consume(scope: ProjectScope, alive: () => boolean) {
    const { application } = options
    const dirs = await directories(scope)
    if (!dirs) return
    for (const name of (await listDeliveries(dirs.inbox)).slice(0, 8)) {
      if (!alive()) return
      const commandId = name.split('.')[0]
      const emit = async (result: PluginResult<HostReceipt>, grant?: ProposalWork) => {
        await publishDelivery(dirs.receipts, name, { commandId, result, ...(grant ? { grant } : {}) })
        await removeDelivery(dirs.inbox, name)
      }
      // A previous Worker may have published a terminal failure without deleting its inbox file.
      try {
        await readDelivery(dirs.receipts, name)
        await removeDelivery(dirs.inbox, name)
        continue
      } catch (error) {
        if (!isMissing(error)) { options.report('无法核对已有主持回执', error); continue }
      }
      let raw: unknown
      try { raw = await readDelivery(dirs.inbox, name) } catch (error) {
        if (isMissing(error)) continue
        options.report('读取主持命令失败', error)
        await emit(failure('protocol_invalid', '命令文件不是合法的有界 JSON。'))
        continue
      }
      const command = parseCommand(raw)
      if (!command || deliveryName(command) !== name) {
        await emit(failure('protocol_invalid', '协议版本、命令字段或文件名无效。'))
        continue
      }
      if (command.runtime.installationId !== application.installationId || command.runtime.profileId !== application.profileId) {
        await emit(failure('protocol_invalid', '命令不属于当前应用安装命名空间。'))
        continue
      }
      const actor = command.actor
      if (actor.root !== scope.root || actor.workspaceId !== scope.workspaceId || actor.projectId !== repositorySelector(scope.projectId)) {
        await emit(failure('project_root_unverified', '命令不是来自该项目唯一的本地主工作区。'))
        continue
      }
      if (!options.sqlite) {
        await emit(failure('sqlite_unavailable', '当前 Orca Worker 无内置 SQLite；未修改绑定或会议。'))
        continue
      }
      const filename = await regularDatabase(dirs.state)
      const store = new MeetingStore(options.sqlite, filename, scope)
      try {
        const prior = store.receipt(command)
        if (prior) { await emit(prior); continue }
        const fresh = () => command.issuedAt >= options.startedAt && command.issuedAt <= Date.now() + 1000
          && Date.now() - command.issuedAt <= commandLifetime
        const expired = failure('command_expired', '命令来自旧 Worker 或已过期；未执行，请先核对原回执。')
        let proceeded = false
        let recovered = false
        let result: PluginResult<HostReceipt>
        if (!fresh()) result = store.apply(command, () => expired)
        else if (command.action.operation === 'recover-host' || command.action.operation === 'prepare-recover') {
          const action = command.action
          const caller = await verifyRecoveryCaller(actor, options.query)
          const old = caller ? store.owner(action.meetingId) : null
          const closure = old?.handle === action.expectedOwner && old.runId === action.expectedRun
            ? await verifyRecoveryClosure(old, options.query) : undefined
          if (!alive()) return
          result = store.apply(command, () => {
            if (!fresh()) return expired
            if (!caller) return failure('host_binding_unverified', '无法核实当前本地主工作区的终端和协调者 Run。')
            const outcome = store.recoverHost(action, actor, old, closure, caller.objective)
            recovered = outcome.changed === true
            return outcome.result
          })
        } else {
          const verification = await (hasRun(actor) ? verifyHost(actor, options.query) : verifyLocalHost(actor, options.query))
          const evidence: RoundEvidence = {}
          const { action } = command
          if (verification === 'bound' && hasRun(actor) && 'meetingId' in action && store.owns(action.meetingId, actor)) {
            if (action.operation === 'claim' || action.operation === 'claim-followup') {
              try { evidence.agents = await options.agents?.() } catch (error) { options.report('核对席位 Agent 失败', error) }
            } else if (action.operation === 'dispatch' && !store.inheritedProposal(action)) {
              evidence.dispatch = await proveDispatch(action, actor, store.target(action), options.query, dispatchName(action.attemptId))
            } else if (action.operation === 'report' && !store.inheritedProposal(action)) {
              evidence.report = await proveReport(action, actor, store.target(action), options.query)
            }
          }
          if (!alive()) return
          result = store.apply(command, () => {
            if (!fresh()) return expired
            if (verification !== 'bound') return failure(verification === 'expired' ? 'host_binding_expired' : 'host_binding_unverified', '无法确认原主持终端和 Run。')
            proceeded = true
            return store.mutate(command, evidence)
          })
        }
        let grant: ProposalWork | undefined
        const { action } = command
        if (proceeded && result.ok && result.value.state === 'claimed' && (action.operation === 'claim' || action.operation === 'claim-followup')) {
          grant = store.grant(action, result.value.attemptId, commandId)
        }
        if (recovered) options.changed(scope.projectId)
        await emit(result, grant)
        if (proceeded && !['status', 'configuration', 'prepare-create', 'history', 'statements', 'statement'].includes(action.operation)
          && (result.ok || action.operation === 'report' || action.operation === 'claim-followup')) options.changed(scope.projectId)
      } catch (error) {
        options.report('处理主持命令失败', error)
        // No invented result on I/O/commit uncertainty: leave the original delivery for reconciliation.
      } finally { store.close() }
    }
  }

  async function notifyFollowups(scope: ProjectScope, alive: () => boolean) {
    const { reminderBridge: bridge, sqlite } = options
    if (!bridge || !sqlite || !alive()) return
    const reader = await openStore(scope)
    if (!reader) return
    let ready, owner, started
    try {
      const meeting = reader.meeting()
      if (meeting) {
        ready = reader.readyFollowup(meeting)
        owner = ready && ready.reminder_started === null ? reader.owner(meeting.meetingId) : null
      }
      started = reader.followups.reminderAttempts()
    } finally { reader.close() }
    if (!owner && started.length === 0) return
    const dirs = await directories(scope)
    if (!dirs) return
    const filename = await regularDatabase(dirs.state)
    const write = <T>(operation: (store: MeetingStore) => T): T => {
      const store = new MeetingStore(sqlite, filename, scope)
      try { return operation(store) } finally { store.close() }
    }
    for (const entry of started) {
      let receipt
      try { receipt = await readReminderReceipt(dirs.state, entry.id) }
      catch (error) { options.report('读取Refra提醒回执失败', error) }
      if (!receipt && Date.now() - entry.reminder_started >= reminderReceiptTimeout) {
        receipt = { attemptId: entry.id, state: 'unknown' as const, reason: 'missing_reminder_receipt' }
      }
      if (receipt && write(store => store.followups.finishReminder(receipt!))) options.changed(scope.projectId)
    }
    if (!owner || await verifyHost(owner, options.query) !== 'bound') return
    const runtime = await bridge.runtime()
    if (!runtime || !alive()) return
    const job = write(store => store.reserveReminder(runtime.cli, owner))
    if (!job) return
    try {
      await beginReminder(dirs.state, job, runtime, bridge, receipt => {
        write(store => store.followups.creationReceipt(job.attemptId, receipt))
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      write(store => store.followups.finishReminder({ attemptId: job.attemptId, state: 'unknown', reason: detail }))
      options.changed(scope.projectId)
      options.report('Refra提醒创建未确认；不会重试', error)
    }
  }

  return { readConfiguration, saveConfiguration, view, history, listHistory, readDecisionPackage, statements, statement, consume,
    listFollowups, readFollowup, followupCapability, submitFollowup, notifyFollowups }
}
