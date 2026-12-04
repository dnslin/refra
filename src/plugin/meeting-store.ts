import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { contractVersion, defaultMaxDiscussionRounds } from '../shared/plugin-contract.ts'
import type { AttemptScope, ConfigurationSnapshot, HostAction, HostReceipt, HostRecoveryAction, MeetingHistory, MeetingSummary, PluginFailureCode, PluginResult, WorkerRuntime } from '../shared/plugin-contract.ts'
import type { MeetingHistoryCursor, MeetingHistoryList } from '../shared/plugin-contract.ts'
import type { FollowupCapability, FollowupSubmit, FollowupTarget } from '../shared/plugin-contract.ts'
import { hasRun } from './host-identity.ts'
import type { HostIdentity, LocalHostIdentity, RecoveryClosure } from './host-identity.ts'
import { deliveryName } from './host-protocol.ts'
import type { HostCommand } from './host-protocol.ts'
import { FirstRound, initFirstRound } from './first-round.ts'
import type { NewMeeting, RoundEvidence } from './first-round.ts'
import { Discussions, initDiscussion } from './discussion.ts'
import { Followups, initFollowups } from './followups.ts'
import type { ReminderJob } from './reminder-bridge.ts'
import { HostRecoveries, initHostRecoveries, recoveryObjective } from './host-recovery.ts'
import { parseConfiguration, validRevision } from './configuration.ts'
import type { PreparationConfiguration } from '../shared/plugin-contract.ts'
import { sqliteFilename } from './local-paths.ts'

export function success<T>(value: T): PluginResult<T> { return { contractVersion, ok: true, value } }
export function failure(code: PluginFailureCode, message: string): PluginResult<never> {
  return { contractVersion, ok: false, error: { code, message } }
}

export type SQLiteModule = { DatabaseSync: typeof DatabaseSync }

export async function probeSQLite(): Promise<{ sqlite?: SQLiteModule; runtime: WorkerRuntime }> {
  const nodeVersion = process.versions.node
  try {
    // The installed Orca Worker may not ship this built-in; preserve configuration on those hosts.
    const sqlite = await import('node:sqlite')
    const probe = new sqlite.DatabaseSync(':memory:')
    try { probe.prepare('SELECT 1').get() } finally { probe.close() }
    return { sqlite, runtime: { nodeVersion, sqlite: true } satisfies WorkerRuntime }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { sqlite: undefined, runtime: { nodeVersion, sqlite: false, detail } satisfies WorkerRuntime }
  }
}

export type ProjectScope = Pick<HostIdentity, 'projectId' | 'workspaceId' | 'root'>
export type MeetingRecord = MeetingHistory
type HostResult = PluginResult<HostReceipt>

const scopeKey = (scope: ProjectScope) => JSON.stringify([scope.projectId, scope.workspaceId, scope.root])
const hostKey = (host: HostIdentity) => JSON.stringify([scopeKey(host), host.runId, host.handle, host.incarnationId])
const storedHostKey = (host: string) => hostKey(JSON.parse(host) as HostIdentity)
const terminalKey = (host: LocalHostIdentity) => JSON.stringify([host.handle, host.incarnationId])

const historyPageSize = 10

export class MeetingStore {
  readonly #db: DatabaseSync
  readonly firstRound: FirstRound
  readonly discussions: Discussions
  readonly followups: Followups
  readonly #hasMeetingHosts: boolean
  readonly #recoveries: HostRecoveries
  readonly #scope: ProjectScope
  readonly #hasPreparation: boolean

  constructor(sqlite: SQLiteModule, path: string, scope: ProjectScope, readOnly = false) {
    this.#db = new sqlite.DatabaseSync(sqliteFilename(path), { readOnly })
    this.#scope = scope
    try {
      this.#db.exec('PRAGMA busy_timeout=750;')
      if (!readOnly) this.#db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=EXTRA;')
      if (!readOnly) this.#transaction(() => {
        this.#db.exec(`
          CREATE TABLE IF NOT EXISTS project (singleton INTEGER PRIMARY KEY CHECK (singleton=1), scope TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS binding (singleton INTEGER PRIMARY KEY CHECK (singleton=1), host TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS preparation (singleton INTEGER PRIMARY KEY CHECK (singleton=1), revision INTEGER NOT NULL, configuration TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS meetings (
            id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_payload TEXT NOT NULL,
            summary TEXT NOT NULL, dispatched INTEGER NOT NULL DEFAULT 0,
            phase TEXT NOT NULL DEFAULT 'awaiting_dispatch', closed_at INTEGER
          );
          CREATE UNIQUE INDEX IF NOT EXISTS one_active_meeting ON meetings ((1)) WHERE closed_at IS NULL;
          CREATE TABLE IF NOT EXISTS meeting_hosts (meeting_id TEXT PRIMARY KEY, host TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS run_bootstraps (terminal TEXT PRIMARY KEY, grant_id TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, delivery TEXT NOT NULL, result TEXT NOT NULL);
        `)
        this.#db.prepare('INSERT OR IGNORE INTO project VALUES (1, ?)').run(scopeKey(scope))
        this.#assertScope(scope)
        initFirstRound(this.#db)
        initDiscussion(this.#db)
        initFollowups(this.#db)
        initHostRecoveries(this.#db)
      })
      if (readOnly) this.#assertScope(scope)
      this.firstRound = new FirstRound(this.#db)
      this.discussions = new Discussions(this.#db)
      this.followups = new Followups(this.#db, this.firstRound, this.discussions.exists)
      this.#hasMeetingHosts = !!this.#db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='meeting_hosts'").get()
      this.#hasPreparation = !!this.#db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='preparation'").get()
      this.#recoveries = new HostRecoveries(this.#db)
    } catch (error) { this.#db.close(); throw error }
  }

  #assertScope(scope: ProjectScope) {
    if (this.#db.prepare('SELECT scope FROM project WHERE singleton=1').get()?.scope !== scopeKey(scope)) {
      throw new Error('SQLite 已登记到其他项目或工作区，不能复用。')
    }
  }

  #transaction<T>(write: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = write()
      this.#db.exec('COMMIT')
      return result
    } catch (error) { this.#db.exec('ROLLBACK'); throw error }
  }

  close() { this.#db.close() }

  readConfiguration(): Pick<ConfigurationSnapshot, 'revision' | 'configuration'> {
    const row = this.#hasPreparation && this.#db.prepare('SELECT revision, configuration FROM preparation WHERE singleton=1').get()
    if (!row) return { revision: 0, configuration: null }
    if (!validRevision(row.revision) || row.revision === 0) throw new Error('准备配置记录的版本无效。')
    const parsed = parseConfiguration(JSON.parse(String(row.configuration)), { requireRole: true })
    if ('fields' in parsed) throw new Error('已保存的准备配置格式无效。')
    return { revision: row.revision, configuration: parsed.configuration }
  }

  saveConfiguration(expectedRevision: number, configuration: PreparationConfiguration): PluginResult<{ revision: number }> {
    return this.#transaction(() => {
      const saved = this.readConfiguration()
      if (saved.revision !== expectedRevision) return failure('revision_conflict', '配置已更新；请重读后再保存。')
      const revision = saved.revision + 1
      if (!validRevision(revision)) throw new Error('准备配置版本已达上限。')
      this.#db.prepare('INSERT INTO preparation VALUES (1, ?, ?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision, configuration=excluded.configuration')
        .run(revision, JSON.stringify(configuration))
      return success({ revision })
    })
  }

  binding(): HostIdentity | null {
    const row = this.#db.prepare('SELECT host FROM binding WHERE singleton=1').get()
    return row ? JSON.parse(String(row.host)) as HostIdentity : null
  }

  owner(meetingId: string): HostIdentity | null {
    return this.#recoveries.owner(meetingId) ?? this.#creator(meetingId)
  }

  #creator(meetingId: string): HostIdentity | null {
    const row = this.#hasMeetingHosts && this.#db.prepare('SELECT host FROM meeting_hosts WHERE meeting_id=?').get(meetingId)
    // Old meetings keep the original immutable project binding; never backfill or overwrite it.
    return row ? JSON.parse(String(row.host)) as HostIdentity : this.binding()
  }

  owns(meetingId: string, actor: HostIdentity): boolean {
    const owner = this.owner(meetingId)
    return !!owner && hostKey(owner) === hostKey(actor)
  }

  lastOwner(): HostIdentity | null {
    const row = this.#db.prepare('SELECT id FROM meetings ORDER BY closed_at DESC, id DESC LIMIT 1').get()
    return row ? this.owner(String(row.id)) : this.binding()
  }

  meeting(id?: string, roundId?: string): MeetingRecord | null {
    const row = id ? this.#db.prepare('SELECT * FROM meetings WHERE id=?').get(id)
      : this.#db.prepare('SELECT * FROM meetings WHERE closed_at IS NULL').get()
    if (!row) return null
    const saved = JSON.parse(String(row.summary)) as NewMeeting
    const plan = roundId ? this.discussions.byId(saved.meetingId, roundId) : this.discussions.latest(saved.meetingId)
    if (roundId && !plan) return null
    const projected = this.#projectMeeting(saved, plan)
    const hostSummary = this.discussions.hostSummary(saved.meetingId)
    return { ...projected, closedAt: row.closed_at as number | null, ...(hostSummary !== undefined ? { hostSummary } : {}) }
  }

  listHistory(before?: MeetingHistoryCursor): MeetingHistoryList {
    const columns = 'SELECT id, closed_at, summary FROM meetings WHERE closed_at IS NOT NULL'
    const order = ' ORDER BY closed_at DESC, id DESC LIMIT ?'
    const rows = before
      ? this.#db.prepare(`${columns} AND (closed_at, id) < (?, ?)${order}`).all(before.closedAt, before.meetingId, historyPageSize + 1)
      : this.#db.prepare(columns + order).all(historyPageSize + 1)
    const hasNext = rows.length > historyPageSize
    if (hasNext) rows.pop()
    const items = rows.map(row => {
      const saved = JSON.parse(String(row.summary)) as NewMeeting
      const discussion = this.discussions.latest(saved.meetingId)
      return {
        meetingId: String(row.id), closedAt: Number(row.closed_at), topic: saved.topic,
        seatCount: saved.configuration.seats.length,
        outcome: discussion ? this.#projectMeeting(saved, discussion).conclusion?.outcome ?? null : null,
      }
    })
    const last = items[items.length - 1]
    return { items, nextCursor: hasNext ? { meetingId: last.meetingId, closedAt: last.closedAt } : null }
  }

  #projectMeeting(meeting: NewMeeting, discussion = this.discussions.latest(meeting.meetingId)): MeetingSummary {
    const first = this.firstRound.summary(meeting)
    const summary = discussion ? this.discussions.project(first, this.firstRound.summary(meeting, discussion.round.roundId), discussion.round) : first
    const { attempts } = this.followups.counts(meeting.meetingId, summary.discussion?.roundNumber)
    if (attempts && summary.budget) summary.budget.reservedCount += attempts
    return summary
  }

  visible(meeting: MeetingRecord): MeetingRecord
  visible(meeting: MeetingSummary): MeetingSummary
  visible(meeting: MeetingSummary): MeetingSummary {
    const { queued, unsettled } = this.followups.counts(meeting.meetingId, meeting.discussion?.roundNumber)
    if (!(queued || unsettled) || !meeting.conclusion) return meeting
    const { conclusion: _conclusion, ...pending } = meeting
    return { ...pending, phase: meeting.phase === 'stopped' ? 'stopped' : 'needs_attention' }
  }

  readyFollowup(meeting: MeetingSummary) {
    const first = this.firstRound.summary(meeting)
    return this.followups.ready(meeting, first.seatProgress.every(seat => seat.status === 'answered'),
      this.firstRound.hasUnsettled(meeting.meetingId) || !!meeting.discussion && this.firstRound.hasUnsettled(meeting.discussion.roundId))
  }

  reserveReminder(cli: string, verifiedOwner: HostIdentity): ReminderJob | undefined {
    return this.#transaction(() => {
      const meeting = this.meeting()
      if (!meeting) return
      const row = this.readyFollowup(meeting)
      if (!row || !this.owns(meeting.meetingId, verifiedOwner) || !this.followups.startReminder(row.id)) return
      return { attemptId: row.id, meetingId: meeting.meetingId, requestId: row.request_id, owner: verifiedOwner,
        memberHandles: this.followups.memberHandles(meeting.meetingId), cli }
    })
  }

  followupCapability(target: FollowupTarget): FollowupCapability {
    const meeting = this.meeting(target.meetingId)
    const reason = meeting ? this.followups.rejection(meeting, target) : 'meeting_not_found'
    return reason ? { enabled: false, reason } : { enabled: true }
  }

  submitFollowup(input: FollowupSubmit, verifiedOwner: HostIdentity) {
    return this.#transaction(() => {
      const prior = this.followups.replay(input)
      if (prior) return prior
      const meeting = this.meeting(input.meetingId)
      if (!meeting) return failure('meeting_not_found', '找不到此会议。')
      const reason = this.followups.rejection(meeting, input)
      if (reason) return failure(reason, '此会议、发言、授权或额度不允许排入追问。')
      if (!this.owns(input.meetingId, verifiedOwner)) return failure('host_binding_unverified', '主持会话已变化；追问未排队。')
      return this.followups.insert(meeting, input)
    })
  }

  target(scope: AttemptScope) {
    if (scope.followup) {
      const execution = this.followups.execution(scope)
      return execution ? this.firstRound.target(scope, execution) : undefined
    }
    if (scope.discussion && !this.discussions.resolve(scope.meetingId, scope.inputVersion, scope.discussion)) return
    return this.firstRound.target(scope)
  }

  inheritedProposal(action: AttemptScope): boolean {
    return !action.discussion && !action.followup && !!this.#recoveries.owner(action.meetingId)
  }

  // Invoked within apply(); proof of closure is collected asynchronously, then checked against the current owner under the write lock.
  recoverHost(action: HostRecoveryAction, actor: HostCommand['actor'], observed: HostIdentity | null,
    closure: RecoveryClosure | undefined, runObjective: unknown): { result: HostResult; changed?: true } {
    const { meetingId, requestId, expectedOwner, expectedRun, confirmation, operation } = action
    const newHost = hasRun(actor) ? actor : undefined
    const intent = JSON.stringify({ meetingId, expectedOwner, expectedRun, confirmation, terminal: terminalKey(actor) })
    const prior = this.#recoveries.request(requestId)
    if (prior && (prior.intent !== intent || (prior.new_host && (!newHost || storedHostKey(prior.new_host) !== hostKey(newHost))))) {
      return { result: failure('request_id_conflict', '同一恢复 requestId 对应不同确认、终端或 Run。') }
    }
    if (prior?.new_host) return { result: success(this.#recoveries.receipt(prior)) }
    if (!prior && this.#recoveries.pending(meetingId)) {
      return { result: failure('host_run_pending', '本场已有未核实的 Run 引导；只能从原接续终端核对原请求。') }
    }
    const blocked = this.#recoveryBlock(meetingId)
    if (blocked) return { result: blocked }
    if (!observed || observed.handle !== expectedOwner || observed.runId !== expectedRun || !this.owns(meetingId, observed)
      || (prior && storedHostKey(prior.old_host) !== hostKey(observed))) {
      return { result: failure('host_binding_expired', '会议当前主持与确认的旧主持不符；未进行恢复。') }
    }
    if (actor.handle === observed.handle || newHost?.runId === observed.runId || closure?.state === 'live') {
      return { result: failure('meeting_in_flight', '原主持仍活跃，或恢复未指向不同的终端和 Run。') }
    }
    if (closure?.state !== 'closed') return { result: failure('host_binding_unverified', '未取得原终端明确关闭且旧 Run 无协调者的证据。') }
    if (!newHost) {
      if (operation !== 'prepare-recover') return { result: failure('host_binding_required', '恢复需要当前终端的有效协调者 Run。') }
      if (this.#db.prepare('SELECT 1 FROM run_bootstraps WHERE terminal=?').get(terminalKey(actor))) {
        return { result: failure('host_run_pending', '本终端已有建会 Run 引导；请先核对原动作。') }
      }
      if (prior?.grant_id) return { result: success({ state: 'bootstrap_granted', grantId: prior.grant_id }) }
    } else if (prior && runObjective !== recoveryObjective(action)) {
      return { result: failure('host_run_pending', '当前 Run 不是原恢复引导所创建的 Run；请从原终端核对原动作。') }
    }
    const receipt = this.#recoveries.record(action, intent, observed, closure, newHost, !!prior)
    return { result: success(receipt), ...(receipt.state === 'host_recovered' ? { changed: true } : {}) }
  }

  #recoveryBlock(meetingId: string) {
    const meeting = this.meeting(meetingId)
    if (!meeting || meeting.closedAt !== null) return failure('meeting_not_found', '找不到可恢复的活动会议。')
    const legacy = this.#db.prepare('SELECT phase, dispatched FROM meetings WHERE id=?').get(meetingId)
    if (meeting.phase !== 'proposals_complete' || meeting.discussion || legacy?.phase !== 'awaiting_dispatch' || legacy.dispatched !== 0
      || this.firstRound.hasUnsettled(meetingId)) {
      return failure('meeting_in_flight', '仅可在首轮提案全部入库、未授权讨论且无未决派发时恢复。')
    }
    if (this.followups.hasRequests(meetingId)) {
      return failure('followup_pending', '仅可在无追问或提醒记录时恢复；不会清空队列或重发提醒。')
    }
  }

  grant(action: Extract<HostAction, { operation: 'claim' | 'claim-followup' }>, attemptId: string, commandId: string) {
    const meeting = this.meeting(action.meetingId)
    if (!meeting || meeting.closedAt !== null) return
    if (action.operation === 'claim-followup') return this.followups.work(meeting, attemptId, commandId)
    const { meetingId, inputVersion, seatId, discussion } = action
    const scope = { meetingId, inputVersion, seatId, attemptId, ...(discussion ? { discussion } : {}) }
    if (!discussion) {
      if (meeting.phase === 'proposals_running') return this.firstRound.work(meeting, scope, commandId)
      return
    }
    const plan = this.discussions.resolve(meetingId, inputVersion, discussion)
    if (plan && meeting.phase === 'discussion_running' && meeting.discussion?.roundId === discussion.roundId) {
      return this.firstRound.work(meeting, scope, commandId, plan)
    }
  }

  receipt(command: HostCommand): HostResult | null {
    const row = this.#db.prepare('SELECT delivery, result FROM commands WHERE id=?').get(command.commandId)
    if (!row) return null
    if (row.delivery !== deliveryName(command)) return failure('command_id_conflict', '同一 commandId 对应不同内容。')
    return JSON.parse(String(row.result)) as HostResult
  }

  apply(command: HostCommand, verified: () => HostResult): HostResult {
    return this.#transaction(() => {
      const prior = this.receipt(command)
      if (prior) return prior
      const result = verified()
      this.#db.prepare('INSERT INTO commands VALUES (?, ?, ?)').run(command.commandId, deliveryName(command), JSON.stringify(result))
      return result
    })
  }

  // Called only from apply(), after checking the locally originating terminal (and Run for meeting mutations).
  mutate(command: HostCommand, evidence: RoundEvidence = {}): HostResult {
    const { action, actor } = command
    if (action.operation === 'recover-host' || action.operation === 'prepare-recover') {
      return failure('host_binding_unverified', '恢复必须独立核验新旧主持身份。')
    }
    if (action.operation === 'configuration') {
      const workspaceId = this.#scope.workspaceId
      const project = { hostId: 'local', projectId: this.#scope.projectId, workspaceName: '',
        workspaceId: /[\\/]/.test(workspaceId) ? `refra:${createHash('sha256').update(workspaceId).digest('hex')}` : workspaceId }
      return success({ state: 'configuration', project, ...this.readConfiguration() })
    }
    if (action.operation === 'bind') {
      if (!hasRun(actor)) return failure('host_binding_required', '原终端没有协调者 Run。')
      const original = this.binding()
      if (original && hostKey(original) !== hostKey(actor)) return failure('host_binding_expired', '不会覆盖旧会议的原主持。')
      if (!original) this.#db.prepare('INSERT INTO binding VALUES (1, ?)').run(JSON.stringify(actor))
      return success({ state: 'bound' })
    }
    if (action.operation === 'status') {
      const active = this.meeting()
      if (!active) return success({ state: this.lastOwner() ? 'empty' : 'unbound' })
      const { closedAt: _closedAt, ...summary } = this.visible(active)
      const owner = this.owner(active.meetingId)
      return success({ state: 'meeting', binding: owner && hasRun(actor) && hostKey(owner) === hostKey(actor) ? 'bound' : 'unverified', ...summary })
    }
    if (action.operation === 'create' || action.operation === 'prepare-create') {
      const key = hasRun(actor) ? hostKey(actor) : null
      const payloadParts = action.limits ? [action.configurationRevision, key, action.limits] : [action.configurationRevision, key]
      const payload = JSON.stringify(action.allowFollowups ? [...payloadParts, { allowFollowups: true }] : payloadParts)
      const prior = this.#db.prepare('SELECT request_payload, summary FROM meetings WHERE request_id=?').get(action.requestId)
      if (prior) {
        if (prior.request_payload !== payload) return failure('request_id_conflict', '同一 requestId 对应不同的建会意图。')
        return success({ state: 'meeting', binding: 'bound', ...this.visible(this.#projectMeeting(JSON.parse(String(prior.summary)) as NewMeeting)) })
      }
      const configuration = this.readConfiguration()
      if (!configuration?.configuration || configuration.revision !== action.configurationRevision) {
        return failure('revision_conflict', '已保存配置与确认的 revision 不一致；请重新读取并确认。')
      }
      if (this.#db.prepare('SELECT 1 FROM meetings WHERE closed_at IS NULL').get()) return failure('active_meeting_exists', '该项目已有活动会议。')
      if (action.operation === 'prepare-create') {
        const terminal = terminalKey(actor)
        const saved = this.#db.prepare('SELECT grant_id FROM run_bootstraps WHERE terminal=?').get(terminal)
        if (saved) return success({ state: 'bootstrap_granted', grantId: String(saved.grant_id) })
        const grantId = randomUUID()
        this.#db.prepare('INSERT INTO run_bootstraps VALUES (?,?)').run(terminal, grantId)
        return success({ state: 'bootstrap_granted', grantId })
      }
      if (!hasRun(actor)) return failure('host_binding_required', '原终端没有可核验的协调者 Run。')
      const summary: NewMeeting = {
        meetingId: randomUUID(), inputVersion: 1, topic: configuration.configuration.topic,
        configurationRevision: configuration.revision,
        configuration: { ...configuration.configuration, maxDiscussionRounds: configuration.configuration.maxDiscussionRounds ?? defaultMaxDiscussionRounds },
      }
      this.#db.prepare('INSERT INTO meetings (id, request_id, request_payload, summary) VALUES (?, ?, ?, ?)')
        .run(summary.meetingId, action.requestId, payload, JSON.stringify(summary))
      this.#db.prepare('INSERT INTO meeting_hosts VALUES (?, ?)').run(summary.meetingId, JSON.stringify(actor))
      this.#db.prepare('DELETE FROM run_bootstraps WHERE terminal=?').run(terminalKey(actor))
      if (action.limits) this.firstRound.authorize(summary.meetingId, action.limits)
      if (action.allowFollowups) this.followups.authorize(summary.meetingId)
      return success({ state: 'meeting', binding: 'bound', ...this.firstRound.summary(summary) })
    }
    if (!('meetingId' in action)) return failure('invalid_input', '主持命令缺少会议标识。')
    const meeting = this.meeting(action.meetingId)
    if (!meeting) return failure('meeting_not_found', '找不到此会议。')
    if (!hasRun(actor) || !this.owns(meeting.meetingId, actor)) {
      return failure('host_binding_expired', '此命令不属于该会议的原主持终端、实例和 Run。')
    }
    if (action.operation === 'history') {
      const history = action.roundId ? this.meeting(action.meetingId, action.roundId) : meeting
      return history ? success({ state: 'history', ...this.visible(history) }) : failure('meeting_not_found', '找不到此讨论轮次。')
    }
    if (action.operation === 'statements') {
      const result = this.firstRound.list(action, this.discussions.exists)
      return result.ok ? success({ state: 'statements', ...result.value }) : result
    }
    if (action.operation === 'statement') {
      const result = this.firstRound.page(action, this.discussions.exists)
      return result.ok ? success({ state: 'statement', ...result.value }) : result
    }
    if ((action.operation === 'report' || action.operation === 'dispatch') && this.inheritedProposal(action)) {
      const statementId = action.operation === 'report' ? this.firstRound.recordedProposal(action) : undefined
      return statementId ? success({ state: 'report_recorded', statementId, phase: this.visible(meeting).phase })
        : failure(action.operation === 'report' ? 'report_conflict' : 'dispatch_mismatch', '原主持的已完成首轮只读；不会重验或改写历史证据。')
    }
    const { queued, unsettled, attempts } = this.followups.counts(meeting.meetingId)
    if (action.operation === 'close') {
      if (meeting.closedAt === null) {
        this.followups.expire(meeting.meetingId)
        if (queued || unsettled) return failure('followup_pending', '仍有排队或未核实的定向追问，不能结会。')
        const legacy = this.#db.prepare('SELECT phase, dispatched FROM meetings WHERE id=?').get(action.meetingId)
        if (legacy?.phase !== 'awaiting_dispatch' || legacy.dispatched !== 0
          || this.firstRound.hasUnsettled(meeting.meetingId)
          || (meeting.discussion && this.firstRound.hasUnsettled(meeting.discussion.roundId))
          || !['awaiting_dispatch', 'proposals_complete', 'consensus', 'disagreement', 'stopped'].includes(meeting.phase)) {
          return failure('meeting_in_flight', '仍有未决或尚可派发的工作，请先停止新派发并核对已领取任务。')
        }
        this.#db.prepare('UPDATE meetings SET closed_at=? WHERE id=?').run(Date.now(), action.meetingId)
        if (action.hostSummary !== undefined) this.discussions.saveSummary(meeting.meetingId, action.hostSummary)
      }
      return success({ state: 'closed', meetingId: action.meetingId })
    }
    if (meeting.closedAt !== null) return failure('meeting_not_found', '找不到活动会议。')
    this.followups.expire(meeting.meetingId)
    if (action.operation === 'open-discussion') return this.discussions.open(meeting, action, !!(queued || unsettled))
    if (action.operation === 'stop') {
      this.followups.cancel(meeting.meetingId)
      return this.firstRound.mutate(command.commandId, action, meeting, evidence)
    }
    if (action.operation === 'claim-followup') {
      const row = this.readyFollowup(meeting)
      return row ? this.followups.claim(row, meeting, command.commandId, evidence.agents) : success({ state: 'no_work' })
    }
    if (action.operation === 'claim' && (unsettled || (queued && this.firstRound.summary(meeting).phase === 'proposals_complete'))) {
      return failure('followup_pending', '本批完成后应先处理待答追问。')
    }
    if (action.operation !== 'claim' && action.followup) {
      const execution = this.followups.execution(action)
      if (!execution) return failure('attempt_mismatch', '追问请求、引用、候选、席位或尝试不匹配。')
      const result = this.firstRound.mutate(command.commandId, action, meeting, evidence, execution)
      if (result.ok && result.value.state === 'report_recorded') {
        return success({ ...result.value, phase: this.visible(this.meeting(action.meetingId)!).phase })
      }
      return result
    }
    if (action.operation === 'claim' && (queued || attempts) && meeting.budget && meeting.budget.reservedCount + queued >= meeting.budget.callLimit) {
      return failure('budget_exhausted', '已达到共享调用上限。')
    }
    const ref = action.discussion
    const round = ref ? this.discussions.resolve(action.meetingId, action.inputVersion, ref) : undefined
    if ((ref && !round) || (action.operation === 'claim' && meeting.discussion?.roundId !== ref?.roundId)) {
      return failure('discussion_mismatch', '尝试所属轮次、输入版本或候选修订不匹配。')
    }
    const progress = this.firstRound.summary(meeting, round?.round.roundId)
    const result = this.firstRound.mutate(command.commandId, action,
      meeting.phase === 'stopped' ? { ...progress, phase: 'stopped' } : progress, evidence)
    if (result.ok && result.value.state === 'report_recorded') {
      return success({ ...result.value, phase: this.visible(this.meeting(action.meetingId)!).phase })
    }
    return result
  }
}
