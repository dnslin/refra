import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import type { Disposable, OrcaWorkerApi } from 'orca/worker'
import { contractVersion, panelChanged, pluginRequests } from '../shared/plugin-contract.ts'
import type { AvailableAgents, ConfigurationSaved, ConfigurationSnapshot, FieldError, FollowupSubmit, FollowupTarget, MeetingHistoryListQuery, PanelProject, PanelSnapshot, PluginFailureCode, PluginResult, ProjectIdentity } from '../shared/plugin-contract.ts'
import type { FollowupCapability, FollowupDetail, FollowupList, FollowupSubmitted, MeetingHistory, StatementPage, StatementsWindow } from '../shared/plugin-contract.ts'
import type { DecisionPackageResult } from '../shared/plugin-contract.ts'
import { readAgentCatalog } from './agent-catalog.ts'
import { identity, parseConfiguration, record, validRevision } from './configuration.ts'
import type { OrcaQuery } from './host-identity.ts'
import { assertApplicationIdle, createHostService, discoverScopes } from './host-service.ts'
import { probeSQLite } from './meeting-store.ts'
import type { ApplicationRuntime } from './application-runtime.ts'
import { integrationRequests } from '../shared/integration-contract.ts'
import { createWorkerIntegration } from './worker-integration.ts'
import type { WorkerIntegrationDependencies } from './worker-integration.ts'
import { validId } from './host-protocol.ts'
import type { ProjectScope } from './meeting-store.ts'
import { getReminderRuntime } from './reminder-runtime.ts'

const ok = <T>(value: T): PluginResult<T> => ({ contractVersion, ok: true, value })
const fail = (code: PluginFailureCode, message: string, fields?: FieldError[]): PluginResult<never> => ({ contractVersion, ok: false, error: { code, message, ...(fields ? { fields } : {}) } })
const unresolved = () => fail('project_unresolved', '无法从 Orca 确认当前工作区及其项目。')
const changed = () => fail('project_changed', '当前工作区已变化；请重读配置。')
const storeFailure = () => fail('storage_unavailable', '无法读取或保存Refra准备配置。')
const sameProject = (a: ProjectIdentity, b: ProjectIdentity) => a.hostId === b.hostId && a.projectId === b.projectId && a.workspaceId === b.workspaceId
const panelWorkspaceId = (id: string) => /[\\/]/.test(id) ? `refra:${createHash('sha256').update(id).digest('hex')}` : id

function configurationKey(application: ApplicationRuntime, project: ProjectIdentity) {
  return `preparation-v2-${createHash('sha256').update(JSON.stringify([application.installationId, application.profileId, project.hostId, project.projectId, project.workspaceId])).digest('hex')}`
}
let stop: (() => Promise<void>) | undefined

export default async function activate(orca: OrcaWorkerApi, agentCatalogQuery?: OrcaQuery, dependencies: WorkerIntegrationDependencies = {}) {
  // A temporary integration outage does not start a new Worker epoch or invalidate its original pending command IDs.
  const startedAt = Date.now()
  const backend = await probeSQLite()
  const integration = createWorkerIntegration(orca, import.meta.url, backend.runtime.sqlite, dependencies, runtime => assertApplicationIdle(runtime, backend.sqlite))
  const registrations: Disposable[] = []
  let active = true, scanQueued = false, tail: Promise<void> = Promise.resolve()
  let scanTimer: NodeJS.Timeout
  let application: ApplicationRuntime | undefined, service: ReturnType<typeof createHostService> | undefined
  function serial<T>(execute: () => Promise<T>): Promise<T> {
    const result = tail.then(async () => {
      const wasAvailable = !!integration.application()
      await integration.validate()
      syncService()
      if (wasAvailable && !integration.application()) {
        const current = await project()
        if (current) orca.panels.post(panelChanged, { projectId: current.view.projectId })
      }
      return execute()
    })
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  stop = async () => {
    active = false
    clearInterval(scanTimer)
    for (const registration of registrations) registration.dispose()
    await tail
    integration.dispose()
    syncService()
  }
  const report = (operation: string, error: unknown) => orca.log(`${operation}: ${error instanceof Error ? error.message : String(error)}`)
  const integrationFailure = () => fail(integration.failureCode(), integration.read().detail ?? '用户级接入未启用；请先完成一次安装授权。')
  const currentWorkspace = async () => (await orca.host.call('workspace.readContext'))?.workspaceId
  async function project(): Promise<{ view: PanelProject; workspaceId: string; scope: ProjectScope } | null> {
    try {
      const workspaceId = await currentWorkspace()
      if (!workspaceId) return null
      const { workspaces, truncated } = await orca.host.call('workspace.list')
      if (truncated) return null
      const matches = workspaces.filter(row => row.id === workspaceId)
      if (matches.length !== 1) return null
      const row = matches[0]!
      const source = identity({ hostId: row.hostId, projectId: row.projectId, workspaceId: panelWorkspaceId(workspaceId) })
      return source ? { view: { ...source, workspaceName: row.name }, workspaceId,
        scope: { projectId: source.projectId, workspaceId, root: await realpath(row.path) } } : null
    } catch (error) { report('读取Refra项目上下文失败', error); return null }
  }
  async function readStored(current: PanelProject): Promise<ConfigurationSnapshot> {
    const runtime = integration.application()
    if (!runtime) throw new Error('应用上下文不可用；不会读取旧准备配置。')
    const raw = await orca.storage.get(configurationKey(runtime, current))
    if (raw === null) return { project: current, revision: 0, configuration: null }
    const saved = record(raw)
    if (!saved || !validRevision(saved.revision) || saved.revision === 0) throw new Error('准备配置记录的版本无效。')
    const parsed = parseConfiguration(saved.configuration, { requireRole: true })
    if ('fields' in parsed) throw new Error('已保存的准备配置格式无效。')
    return { project: current, revision: saved.revision, configuration: parsed.configuration }
  }
  async function readConfiguration(): Promise<PluginResult<ConfigurationSnapshot>> {
    if (!integration.application()) return integrationFailure()
    const current = await project()
    if (!current) return unresolved()
    try { return ok(await readStored(current.view)) } catch (error) { report('读取Refra准备配置失败', error); return storeFailure() }
  }
  async function readPanel(): Promise<PluginResult<PanelSnapshot>> {
    if (!integration.application() || !service) return integrationFailure()
    const current = await project()
    if (!current) return unresolved()
    if (!backend.sqlite) return fail('sqlite_unavailable', '当前 Worker 无法读取会议 SQLite。')
    try {
      const configuration = await readStored(current.view)
      const meeting = await service.view(current.scope)
      if (await currentWorkspace() !== current.workspaceId) return changed()
      return ok({ ...meeting, project: current.view, revision: configuration.revision })
    } catch (error) { report('读取Refra会议状态失败', error); return storeFailure() }
  }
  async function withScope<T>(execute: (channel: NonNullable<typeof service>, scope: ProjectScope, stillCurrent: () => Promise<boolean>) => Promise<PluginResult<T>>): Promise<PluginResult<T>> {
    const channel = service, runtime = integration.application()
    if (!runtime || !channel) return integrationFailure()
    const current = await project()
    if (!current) return unresolved()
    if (current.view.hostId !== 'local') return fail('project_root_unverified', '仅支持本机已登记项目。')
    if (!backend.sqlite) return fail('sqlite_unavailable', '当前 Worker 无法读取会议 SQLite。')
    const stillCurrent = async () => active && channel === service && integration.application() === runtime && await currentWorkspace() === current.workspaceId
    try {
      const result = await execute(channel, current.scope, stillCurrent)
      return await stillCurrent() ? result : changed()
    } catch (error) { report('读取或更新Refra业务失败', error); return fail('storage_unavailable', '无法读取或更新应用会议数据；不会显示为无会议。') }
  }
  function meetingQuery(input: unknown, kind: 'history'): Promise<PluginResult<MeetingHistory>>
  function meetingQuery(input: unknown, kind: 'statements'): Promise<PluginResult<StatementsWindow>>
  function meetingQuery(input: unknown, kind: 'statement'): Promise<PluginResult<StatementPage>>
  function meetingQuery(input: unknown, kind: 'followups'): Promise<PluginResult<FollowupList>>
  function meetingQuery(input: unknown, kind: 'followup'): Promise<PluginResult<FollowupDetail>>
  function meetingQuery(input: unknown, kind: 'decision-package'): Promise<PluginResult<DecisionPackageResult>>
  function meetingQuery(input: unknown, kind: 'history' | 'statements' | 'statement' | 'followups' | 'followup' | 'decision-package') {
    const args = record(input)
    if (!args || !validId(args.meetingId)) return Promise.resolve(fail('invalid_input', '缺少有效会议标识。'))
    const meetingId = args.meetingId
    if (kind === 'decision-package') return withScope((channel, scope) => channel.readDecisionPackage(scope, meetingId))
    if (kind === 'history') {
      if (args.roundId !== undefined && !validId(args.roundId)) return Promise.resolve(fail('invalid_input', '讨论轮次无效。'))
      return withScope((channel, scope) => channel.history(scope, meetingId, args.roundId as string | undefined))
    }
    if (kind === 'statement') {
      if (!validId(args.statementId) || (args.offset !== undefined && !validRevision(args.offset))) return Promise.resolve(fail('invalid_input', '发言标识或偏移无效。'))
      return withScope((channel, scope) => channel.statement(scope, { meetingId, statementId: args.statementId as string, offset: args.offset as number | undefined }))
    }
    if (kind === 'followup') {
      if (!validId(args.requestId)) return Promise.resolve(fail('invalid_input', '追问请求标识无效。'))
      return withScope((channel, scope) => channel.readFollowup(scope, { meetingId, requestId: args.requestId as string }))
    }
    if (args.after !== undefined && !validRevision(args.after)) return Promise.resolve(fail('invalid_input', '列表游标无效。'))
    const query = { meetingId, after: args.after as number | undefined }
    return kind === 'statements' ? withScope((channel, scope) => channel.statements(scope, query))
      : withScope((channel, scope) => channel.listFollowups(scope, query))
  }
  function historyQuery(input: unknown) {
    const args = input === undefined ? {} : record(input)
    const before = record(args?.before)
    if (!args || (args.before !== undefined && (!before || !validRevision(before.closedAt) || !validId(before.meetingId)))) return Promise.resolve(fail('invalid_input', '历史游标无效。'))
    return withScope((channel, scope) => channel.listHistory(scope, { before: before as MeetingHistoryListQuery['before'] }))
  }
  function followupQuery(input: unknown, submit: true): Promise<PluginResult<FollowupSubmitted>>
  function followupQuery(input: unknown, submit: false): Promise<PluginResult<FollowupCapability>>
  function followupQuery(input: unknown, submit: boolean) {
    const args = record(input)
    if (!args || !validId(args.meetingId) || !validRevision(args.inputVersion) || !args.inputVersion
      || !validId(args.referenceStatementId) || !validId(args.targetSeatId)
      || (submit && (!validId(args.requestId) || typeof args.question !== 'string'))) return Promise.resolve(fail('invalid_input', '追问目标、版本或正文无效。'))
    const target: FollowupTarget = { meetingId: args.meetingId, inputVersion: args.inputVersion, referenceStatementId: args.referenceStatementId, targetSeatId: args.targetSeatId }
    return submit ? withScope((channel, scope, stillCurrent) => channel.submitFollowup(scope,
      { ...target, requestId: args.requestId, question: args.question } as FollowupSubmit, stillCurrent))
      : withScope((channel, scope) => channel.followupCapability(scope, target))
  }
  async function updateStatus(text: string) {
    if (!active) return
    try { await orca.host.call('statusBar.update', { id: 'refra', text }) } catch (error) { report('更新Refra状态栏失败', error) }
  }
  async function refreshStatus() {
    if (!active) return
    if (!integration.application()) { await updateStatus(integration.failureCode() === 'integration_required' ? 'Refra · 用户级接入未启用' : 'Refra · 应用上下文不可用'); return }
    const current = await project()
    if (!current) { await updateStatus('Refra · 未识别项目'); return }
    try {
      const configuration = await readStored(current.view)
      const meeting = await service?.view(current.scope)
      await updateStatus(meeting?.state === 'meeting' ? `Refra · ${meeting.phase} · ${meeting.answeredCount}/${meeting.configuration.seats.length}`
        : configuration.configuration ? 'Refra · 配置已保存' : 'Refra · 配置尚未保存')
    } catch (error) { report('读取状态栏失败', error); await updateStatus('Refra · 状态读取失败') }
  }
  async function listAvailableAgents(): Promise<PluginResult<AvailableAgents>> {
    if (!integration.application()) return integrationFailure()
    try { return ok(await readAgentCatalog(agentCatalogQuery ?? integration.query)) }
    catch (error) { report('读取可用 Agent 失败', error); return fail('agent_catalog_unavailable', '无法读取 Orca 可用 Agent，请重试。') }
  }
  async function saveConfiguration(input: unknown): Promise<PluginResult<ConfigurationSaved>> {
    const runtime = integration.application()
    if (!runtime) return integrationFailure()
    const args = record(input), expected = identity(args?.project), expectedRevision = args?.expectedRevision
    if (!expected || !validRevision(expectedRevision)) return fail('invalid_input', '缺少有效的项目标识或配置版本。')
    const parsed = parseConfiguration(args?.configuration, { requireRole: true })
    if ('fields' in parsed) return fail('invalid_input', '请修正准备配置。', parsed.fields)
    const current = await project()
    if (!current) return unresolved()
    if (!sameProject(current.view, expected)) return changed()
    let revision: number
    try {
      const saved = await readStored(current.view)
      if (saved.revision !== expectedRevision) return fail('revision_conflict', '配置已更新；请重读后再保存。')
      revision = saved.revision + 1
      if (!validRevision(revision)) throw new Error('准备配置版本已达上限。')
    } catch (error) { report('读取配置版本失败', error); return storeFailure() }
    if (current.view.hostId !== 'local') return fail('agent_catalog_unavailable', '当前只核验本机 Orca。')
    const catalog = await listAvailableAgents()
    if (!catalog.ok) return catalog
    const available = new Set(catalog.value.agents.map(agent => agent.id)), missing: FieldError[] = []
    for (const [index, seat] of parsed.configuration.seats.entries()) if (!available.has(seat.agent)) missing.push({ field: `seats.${index}.agent`, code: 'invalid', message: '该 Agent 已不可用，请重新选择。' })
    if (missing.length) return fail('agent_unavailable', '部分席位的 Agent 已不可用。', missing)
    try { if (await currentWorkspace() !== current.workspaceId) return changed() } catch (error) { report('保存前核对工作区失败', error); return unresolved() }
    try { await orca.storage.set(configurationKey(runtime, current.view), { revision, configuration: parsed.configuration }) }
    catch (error) { report('保存Refra配置失败', error); return storeFailure() }
    orca.panels.post(panelChanged, { projectId: current.view.projectId })
    await refreshStatus()
    return ok({ project: expected, revision })
  }
  const loadProjects = async () => { const result = await orca.host.call('project.list'); return result.truncated ? null : result.projects }
  function syncService() {
    const next = active ? integration.application() : undefined
    const unchanged = JSON.stringify(next) === JSON.stringify(application)
    application = next
    if (unchanged) return
    service = next ? createHostService({ application: next, sqlite: backend.sqlite, startedAt, query: integration.query, report,
      agents: async () => new Set((await readAgentCatalog(agentCatalogQuery ?? integration.query)).agents.map(agent => agent.id)),
      reminderAvailability: async () => {
        if (!orca.grantedCapabilities.includes('terminal:send')) return 'permission_required'
        try { return await getReminderRuntime(dependencies.workerURL ?? import.meta.url, dependencies.env) ? undefined : 'reminder_unavailable' }
        catch (error) { report('核对提醒运行时失败', error); return 'reminder_unavailable' }
      },
      reminderBridge: {
        runtime: async () => {
          if (!active || !integration.application() || !orca.grantedCapabilities.includes('terminal:send')) return undefined
          return getReminderRuntime(dependencies.workerURL ?? import.meta.url, dependencies.env)
        },
        create: params => orca.host.call('terminal.create', params),
      },
      configuration: scope => readStored({ hostId: 'local', projectId: scope.projectId, workspaceId: panelWorkspaceId(scope.workspaceId), workspaceName: '' }),
      changed(projectId) { orca.panels.post(panelChanged, { projectId }) } }) : undefined
  }
  function integrationChange<T>(execute: () => Promise<T>): Promise<T> {
    return serial(async () => {
      try { return await execute() } finally {
        syncService()
        const current = await project()
        if (current) orca.panels.post(panelChanged, { projectId: current.view.projectId })
        await refreshStatus()
      }
    })
  }
  await integration.start()
  syncService()
  async function scanInbox() {
    const channel = service, runtime = application
    if (!channel || !runtime) return
    const alive = () => active && channel === service && integration.application() === runtime
    if (!alive()) return
    try {
      const { workspaces, truncated } = await orca.host.call('workspace.list')
      if (truncated || !alive()) return
      for (const scope of await discoverScopes(workspaces, loadProjects, runtime)) {
        if (!alive()) return
        await channel.consume(scope, alive)
        if (alive()) await channel.notifyFollowups(scope, alive)
      }
      await refreshStatus()
    } catch (error) { report('扫描应用会议协议失败', error) }
  }
  registrations.push(
    orca.panels.handle(integrationRequests.read, () => serial(async () => integration.read())),
    orca.panels.handle(integrationRequests.plan, (input, context) => integrationChange(() => { context.signal.throwIfAborted(); return integration.plan(input, context.panel.id) })),
    orca.panels.handle(integrationRequests.apply, (input, context) => integrationChange(() => { context.signal.throwIfAborted(); return integration.apply(input, context.panel.id) })),
    orca.panels.handle(integrationRequests.remove, (input, context) => integrationChange(() => { context.signal.throwIfAborted(); return integration.remove(input, context.panel.id) })),
    orca.panels.handle(pluginRequests.readPanel, () => serial(readPanel)),
    orca.panels.handle(pluginRequests.readConfiguration, () => serial(readConfiguration)),
    orca.panels.handle(pluginRequests.saveConfiguration, input => serial(() => saveConfiguration(input))),
    orca.panels.handle(pluginRequests.listAvailableAgents, () => serial(listAvailableAgents)),
    orca.panels.handle(pluginRequests.readRuntime, () => ok({ ...backend.runtime, detail: integration.read().detail ?? (integration.application() ? '应用Refra通道已启用。' : '用户级接入未启用。') })),
    orca.panels.handle(pluginRequests.listStatements, input => serial(() => meetingQuery(input, 'statements'))),
    orca.panels.handle(pluginRequests.readStatement, input => serial(() => meetingQuery(input, 'statement'))),
    orca.panels.handle(pluginRequests.readMeeting, input => serial(() => meetingQuery(input, 'history'))),
    orca.panels.handle(pluginRequests.readDecisionPackage, input => serial(() => meetingQuery(input, 'decision-package'))),
    orca.panels.handle(pluginRequests.listHistory, input => serial(() => historyQuery(input))),
    orca.panels.handle(pluginRequests.listFollowups, input => serial(() => meetingQuery(input, 'followups'))),
    orca.panels.handle(pluginRequests.readFollowup, input => serial(() => meetingQuery(input, 'followup'))),
    orca.panels.handle(pluginRequests.followupCapability, input => serial(() => followupQuery(input, false))),
    orca.panels.handle(pluginRequests.submitFollowup, input => serial(() => followupQuery(input, true))),
    orca.events.on('workspace.changed', () => serial(async () => {
      const current = await project()
      if (current) orca.panels.post(panelChanged, { projectId: current.view.projectId })
      await refreshStatus()
    })),
  )
  scanTimer = setInterval(() => {
    if (scanQueued || !active) return
    scanQueued = true
    void serial(scanInbox).finally(() => { scanQueued = false })
  }, 1000)
  scanTimer.unref()
  await serial(refreshStatus)
}

export async function deactivate() {
  const cleanup = stop
  stop = undefined
  await cleanup?.()
}
