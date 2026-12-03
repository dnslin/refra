import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { TestContext } from 'node:test'
import type { AttemptScope, CallLimits, ConfigurationSnapshot, DiscussionRef, DiscussionRound, DiscussionStance, HostAction, HostRecoveryIntent, PluginResult, ProposalWork } from '../src/shared/plugin-contract.ts'
import { createHostService } from '../src/plugin/host-service.ts'
import { resolveRecoveryHost } from '../src/plugin/host-bootstrap.ts'
import { record } from '../src/plugin/configuration.ts'
import type { HostIdentity, OrcaQuery } from '../src/plugin/host-identity.ts'
import { deliveryName, publishDelivery, readDelivery, regularDatabase, takeGrant } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'
import type { ReminderBridge } from '../src/plugin/reminder-bridge.ts'
import { applicationState } from './fixtures/application-state.ts'
import type { ApplicationRuntime } from '../src/plugin/application-runtime.ts'
import { discussionRef } from '../src/plugin/discussion.ts'
import { FirstRound } from '../src/plugin/first-round.ts'
import { Followups } from '../src/plugin/followups.ts'
import { createRefraClient } from '../src/orca-bridge.ts'
import { savePreparation } from './fixtures/saved-preparation.ts'

const sqlite = (await probeSQLite()).sqlite
assert.ok(sqlite)

function value<T>(result: PluginResult<T>) {
  assert.ok(result.ok, JSON.stringify(result))
  return result.value
}
function error(response: ReceiptEnvelope) {
  assert.equal(response.result.ok, false)
  return response.result.error.code
}

async function fixture(t: TestContext, limits?: CallLimits, maxDiscussionRounds?: number, allowFollowups = false, reminderBridge?: ReminderBridge, seatCount = 3) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-first-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const scope = { projectId: 'round', workspaceId: 'identity:wt2:local:round', root }
  const actor = { ...scope, projectId: 'repo:round', runId: 'run_first', handle: 'term_host', incarnationId: 'original' }
  const successor = { ...actor, handle: 'term_next', incarnationId: 'next-terminal', runId: 'run_next' }
  const rival = { ...successor, handle: 'term_rival', incarnationId: 'rival-terminal', runId: 'run_rival' }
  const hosts = [actor, successor, rival]
  let originalState: 'active' | 'closed' | 'unknown' | 'disconnected' = 'active'
  let successorObjective: string | undefined
  let successorHasRun = true
  const inboxReads: string[] = []
  const { runtime, dirs } = await applicationState(t, scope)
  const agentIds = new Set(['antigravity', 'new-agent', 'omp'])
  const roles = ['质疑结论', '寻找方案', '归纳风险']
  const config: ConfigurationSnapshot = { revision: 3, project: { ...scope, hostId: 'local', workspaceName: 'Fixture' },
    configuration: { topic: '原始议题', constraints: '唯一全局约束', maxDiscussionRounds, seats: [...agentIds].slice(0, seatCount).map((agent, index) => ({
      seatId: String(index), displayName: `席位 ${index}`, agent, role: roles[index],
    })) } }
  const workers = new Map<string, unknown>()
  const tasks = new Map<string, unknown>()
  const messages = new Map<string, unknown>()
  const changes: string[] = []
  const query: OrcaQuery = async args => {
    if (args[0] === 'terminal') {
      const host = hosts.find(host => host.handle === args[3])!
      if (host === actor && originalState === 'unknown') throw new Error('transport timeout')
      const closed = host === actor && originalState === 'closed'
      const connected = !closed && !(host === actor && originalState === 'disconnected')
      return { terminal: { handle: host.handle, incarnationId: host.incarnationId, worktreeId: `round::${root}`,
        executionHostId: 'local', connected, writable: connected, orphaned: closed, worktreePath: root,
        ...(closed ? { exitCause: { kind: 'operator_close' } } : {}) } }
    }
    if (args[1] === 'run-show' || args[1] === 'run-current') {
      const host = hosts.find(host => (args[1] === 'run-show' ? host.runId : host.handle) === args[3])!
      if (host === successor && !successorHasRun) return { run: null }
      return { run: { id: host.runId, coordinator_handle: host === actor && originalState === 'closed' ? null : host.handle,
        objective: host === successor ? successorObjective : undefined, legacy: 0, consumer_generation: 2 } }
    }
    if (args[1] === 'worker-show') return workers.get(args[3])
    if (args[1] === 'task-list') return { tasks: [...tasks.values()] }
    if (args[1] === 'inbox') {
      const runId = args[args.indexOf('--run') + 1]
      assert.ok(args.includes(`run:${runId}`))
      inboxReads.push(runId)
      return { messages: [...messages.values()].filter(message => record(message)?.run_id === runId) }
    }
    assert.fail(args.join(' '))
  }
  const store = new MeetingStore(sqlite!, await regularDatabase(dirs.state), scope)
  try { savePreparation(store, config) } finally { store.close() }
  const service = createHostService({ application: runtime, sqlite, startedAt: 0, agents: async () => agentIds,
    reminderBridge, reminderAvailability: async () => undefined, query,
    changed: projectId => { changes.push(projectId) }, report: (kind, detail) => assert.fail(`${kind}: ${detail}`),
  })
  let sequence = 0
  const command = (action: HostAction, commandId = `case-${++sequence}`): HostCommand => ({
    protocolVersion: 1, issuedAt: Date.now(), commandId, actor, action, runtime: { installationId: runtime.installationId, profileId: runtime.profileId },
  })
  async function deliver(...commands: HostCommand[]) {
    await Promise.all(commands.map(command => publishDelivery(dirs!.inbox, deliveryName(command), command)))
    await service.consume(scope, () => true)
    return Promise.all(commands.map(async command => await readDelivery(dirs!.receipts, deliveryName(command)) as ReceiptEnvelope))
  }
  const [created] = await deliver(command({ operation: 'create', configurationRevision: 3, requestId: 'create',
    ...(limits && { limits }), ...(allowFollowups ? { allowFollowups: true } : {}) }))
  const meeting = value(created.result)
  assert.equal(meeting.state, 'meeting')
  const { meetingId, inputVersion } = meeting
  const claim = (seatId: string, requestId = `seat-${seatId}`): HostAction => ({ operation: 'claim', meetingId, inputVersion, seatId, requestId })
  const dispatch = (work: ProposalWork, run = actor.runId, owner = actor): HostAction => {
    const key = work.followup ? `f_${work.attemptId}` : work.discussion ? `${work.discussion.candidateRevision}_${work.seatId}` : work.seatId
    const taskId = `task_${key}`, dispatchId = `ctx_${key}`, terminal = `term_${key}`
    const launch = { requested: { agent: work.agent }, effective: { agent: work.agent } }
    tasks.set(taskId, { id: taskId, run_id: run, created_by_terminal_handle: owner.handle, task_title: work.dispatchName })
    workers.set(dispatchId, { dispatch: { id: dispatchId, taskId, runId: run, assigneeHandle: terminal },
      worker: { agentTerminalHandle: terminal, worktreeId: scope.workspaceId,
        startOptions: { launch, agent: work.agent, resolvedWorktreeId: scope.workspaceId } } })
    return { operation: 'dispatch', ...attempt(work), exitCode: 0, stderr: '', stdout: JSON.stringify({ ok: true,
      result: { runId: run, taskId, dispatchId, stage: 'input_accepted', state: 'ready', mode: { mode: 'terminal' }, launch, effects: [
        { kind: 'terminal', role: 'agent', action: 'created', id: terminal }, { kind: 'dispatch_input', role: 'agent', id: terminal, state: 'accepted' },
      ] } }) }
  }
  function report(work: ProposalWork, messageId: string, proposal: string, stance: DiscussionStance = 'endorse',
    reportedDiscussion = work.discussion, reportedFollowup = work.followup, owner = actor, suggestion = '修订建议'): HostAction {
    const key = work.followup ? `f_${work.attemptId}` : work.discussion ? `${work.discussion.candidateRevision}_${work.seatId}` : work.seatId
    const taskId = `task_${key}`, dispatchId = `ctx_${key}`
    messages.set(messageId, { id: messageId, run_id: owner.runId, type: 'worker_done', from_handle: `term_${key}`,
      payload: JSON.stringify({ taskId, dispatchId, outcome: 'succeeded' }),
      body: JSON.stringify({ ...attempt(work), taskId, dispatchId,
        ...(work.followup ? { kind: 'followup', followup: reportedFollowup, answer: proposal }
          : work.discussion ? { kind: 'discussion', discussion: reportedDiscussion, stance, reason: proposal, suggestion } : { proposal }) }) })
    return { operation: 'report', ...attempt(work), taskId, dispatchId, messageId }
  }
  const saveConfiguration = () => {
    const store = new MeetingStore(sqlite!, join(dirs.state, 'meetings.sqlite'), scope)
    try {
      const saved = value(store.saveConfiguration(config.revision, config.configuration!))
      config.revision = saved.revision
    } finally { store.close() }
  }
  return { runtime, dirs, scope, meetingId, inputVersion, config, saveConfiguration, agentIds, changes, service, command, deliver, claim, dispatch, report, workers,
    actor, successor, rival, inboxReads, setOriginalState: (state: typeof originalState) => { originalState = state },
    query, setSuccessorRun: (active: boolean, objective?: string) => { successorHasRun = active; successorObjective = objective } }
}
function attempt({ meetingId, inputVersion, seatId, attemptId, discussion, followup }: ProposalWork): AttemptScope {
  return { meetingId, inputVersion, seatId, attemptId, ...(discussion ? { discussion } : {}), ...(followup ? { followup } : {}) }
}

test('without explicit budget there is no grant and no fabricated timeline', async t => {
  const f = await fixture(t)
  const [rejected] = await f.deliver(f.command(f.claim('0')))
  assert.equal(error(rejected), 'budget_required')
  const panel = await f.service.view(f.scope)
  assert.equal(panel.state, 'meeting')
  assert.equal(panel.phase, 'awaiting_dispatch')
  assert.equal(panel.dispatchedCount, 0)
  assert.equal(panel.answeredCount, 0)
  assert.deepEqual(value(await f.service.statements(f.scope, { meetingId: f.meetingId })), { items: [], nextCursor: null })
})

test('parallel claims reserve budget once; same command or request does not issue another grant', async t => {
  const f = await fixture(t, { callLimit: 1, concurrencyLimit: 1 })
  const first = f.command(f.claim('0'), 'aa'), second = f.command(f.claim('1'), 'bb')
  const [yes, no] = await f.deliver(first, second)
  assert.ok(yes.grant)
  assert.equal(yes.grant.agent, 'antigravity')
  assert.equal(error(no), 'budget_exhausted')
  assert.deepEqual((await Promise.all([takeGrant(f.dirs.receipts, yes.grant.attemptId), takeGrant(f.dirs.receipts, yes.grant.attemptId)])).sort(), [false, true])
  const [sameRequest] = await f.deliver(f.command(f.claim('0'), 'cc'))
  assert.equal(sameRequest.grant, undefined)
  assert.deepEqual(sameRequest.result, yes.result)
  const [sameCommand] = await f.deliver(first)
  assert.deepEqual(sameCommand.result, yes.result)
  const view = await f.service.view(f.scope)
  assert.equal(view.state, 'meeting')
  assert.equal(view.budget?.reservedCount, 1)
})

test('ready is not an answer; independent materials and qualified messages complete the round', async t => {
  const f = await fixture(t, { callLimit: 3, concurrencyLimit: 1 })
  const [a, over] = await f.deliver(f.command(f.claim('0'), 'aa'), f.command(f.claim('1'), 'bb'))
  assert.ok(a.grant)
  assert.equal(error(over), 'concurrency_limit')
  const [wrongRun] = await f.deliver(f.command(f.dispatch(a.grant, 'run_wrong')))
  assert.equal(error(wrongRun), 'dispatch_mismatch')
  const normal = f.dispatch(a.grant)
  assert.equal(normal.operation, 'dispatch')
  const [wrongVersion] = await f.deliver(f.command({ ...normal, inputVersion: 2 }))
  assert.equal(error(wrongVersion), 'attempt_mismatch')
  const wrongTarget = JSON.parse(normal.stdout)
  wrongTarget.result.effects.push({ kind: 'terminal', role: 'agent', id: 'term_extra' })
  assert.equal(error((await f.deliver(f.command({ ...normal, stdout: JSON.stringify(wrongTarget) })))[0]), 'dispatch_mismatch')
  const [ready] = await f.deliver(f.command(normal))
  assert.deepEqual(value(ready.result), { state: 'dispatch_recorded', attemptId: a.grant.attemptId, status: 'dispatched' })
  const pending = await f.service.view(f.scope)
  assert.equal(pending.state, 'meeting')
  assert.equal(pending.dispatchedCount, 1)
  assert.equal(pending.answeredCount, 0)
  const [wrongTask] = await f.deliver(f.command({ ...f.report(a.grant, 'msg_wrong', '不应写入'), taskId: 'task_wrong' } as HostAction))
  assert.equal(error(wrongTask), 'attempt_mismatch')
  const body = '甲'.repeat(999) + '😀' + '第一人的独立机密提案'
  const message = f.report(a.grant, 'msg_first', body)
  const [reported] = await f.deliver(f.command(message))
  assert.equal(value(reported.result).state, 'report_recorded')
  assert.deepEqual((await f.deliver(f.command(message)))[0].result, reported.result)
  assert.equal(error((await f.deliver(f.command(f.report(a.grant, 'msg_conflict', '另一个正文'))))[0]), 'report_conflict')
  const timeline = value(await f.service.statements(f.scope, { meetingId: f.meetingId }))
  assert.equal(timeline.items.length, 1)
  const query = { meetingId: f.meetingId, statementId: timeline.items[0].statementId }
  const page = value(await f.service.statement(f.scope, query))
  assert.equal(page.nextOffset, 999)
  assert.equal(page.text + value(await f.service.statement(f.scope, { ...query, offset: 999 })).text, body)
  for (const seat of ['1', '2']) {
    const [next] = await f.deliver(f.command(f.claim(seat)))
    assert.ok(next.grant)
    assert.doesNotMatch(next.grant.spec, /第一人的独立机密提案|质疑结论/)
    await f.deliver(f.command(f.dispatch(next.grant)))
    await f.deliver(f.command(f.report(next.grant, `msg_${seat}`, `首轮提案 ${seat}`)))
  }
  const finished = await f.service.view(f.scope)
  assert.equal(finished.state, 'meeting')
  assert.equal(finished.phase, 'proposals_complete')
  assert.equal(finished.answeredCount, 3)
  assert.equal(value(await f.service.statements(f.scope, { meetingId: f.meetingId })).items.length, 3)
  assert.ok(f.changes.includes(f.scope.projectId))
})

test('stop wins against later claims but retains late proposal; unknown and removed Agent never authorize replacement', async t => {
  const f = await fixture(t, { callLimit: 3, concurrencyLimit: 2 })
  f.agentIds.delete('new-agent')
  assert.equal(error((await f.deliver(f.command(f.claim('1'))))[0]), 'agent_unavailable')
  const [first, lost] = await f.deliver(f.command(f.claim('0')), f.command(f.claim('2')))
  assert.ok(first.grant && lost.grant)
  await f.deliver(f.command(f.dispatch(first.grant)))
  const [unknown] = await f.deliver(f.command({ ...attempt(lost.grant), operation: 'dispatch', exitCode: null, stdout: '', stderr: '' }))
  assert.equal(value(unknown.result).state, 'dispatch_recorded')
  const view = await f.service.view(f.scope)
  assert.equal(view.state, 'meeting')
  assert.equal(view.phase, 'needs_attention')
  assert.equal(view.budget?.reservedCount, 2)
  assert.equal(error((await f.deliver(f.command(f.claim('2', 'retry'))))[0]), 'claim_unavailable')
  const [stopped, blocked] = await f.deliver(f.command({ operation: 'stop', meetingId: f.meetingId }, 'aa-stop'), f.command(f.claim('1', 'after-stop'), 'zz-claim'))
  assert.equal(value(stopped.result).state, 'stopped')
  assert.equal(error(blocked), 'claim_unavailable')
  const [late] = await f.deliver(f.command(f.report(first.grant, 'msg_late', '迟到但真实')))
  assert.equal(value(late.result).state, 'report_recorded')
  const persisted = await f.service.view(f.scope)
  assert.equal(persisted.state, 'meeting')
  assert.equal(persisted.phase, 'stopped')
  assert.equal(persisted.answeredCount, 1)
})

test('stop prevents a conflicting ready claim even with available seats and budget', async t => {
  const f = await fixture(t, { callLimit: 3, concurrencyLimit: 2 })
  const stop = f.command({ operation: 'stop', meetingId: f.meetingId }, 'aa-stop')
  const claim = f.command(f.claim('0'), 'zz-claim')
  const [stopped, blocked] = await f.deliver(stop, claim)
  assert.equal(value(stopped.result).state, 'stopped')
  assert.equal(error(blocked), 'claim_unavailable')
  const view = await f.service.view(f.scope)
  assert.equal(view.state, 'meeting')
  assert.equal(view.budget?.reservedCount, 0)
})

test('definite rejection and unverified mail are not silently converted to a proposal', async t => {
  const f = await fixture(t, { callLimit: 3, concurrencyLimit: 2 })
  const [first, secondary] = await f.deliver(f.command(f.claim('0')), f.command(f.claim('1')))
  assert.ok(first.grant && secondary.grant)
  const [failed] = await f.deliver(f.command({ ...attempt(first.grant), operation: 'dispatch', exitCode: 1, stderr: 'preflight',
    stdout: JSON.stringify({ ok: false, error: { code: 'invalid_argument' } }) }))
  assert.deepEqual(value(failed.result), { state: 'dispatch_recorded', attemptId: first.grant.attemptId, status: 'failed' })
  await f.deliver(f.command(f.dispatch(secondary.grant)))
  const [unverified] = await f.deliver(f.command({ ...attempt(secondary.grant), operation: 'report', messageId: 'msg_absent', taskId: 'task_1', dispatchId: 'ctx_1' }))
  assert.equal(error(unverified), 'report_unverified')
  const view = await f.service.view(f.scope)
  assert.equal(view.state, 'meeting')
  assert.equal(view.phase, 'needs_attention')
  assert.equal(view.dispatchedCount, 1)
  assert.equal(view.answeredCount, 0)
  assert.equal(view.seatProgress[1].status, 'unknown')
})

test('cross discussion requires explicit authorization after proposals', async t => {
  const f = await fixture(t, { callLimit: 3, concurrencyLimit: 1 })
  const [receipt] = await f.deliver(f.command({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'early', additionalCallLimit: 3, concurrencyLimit: 1, scopeConfirmation: 'approved',
    candidateText: '待评候选', sourceStatementIds: ['missing'] }))
  assert.equal(error(receipt), 'discussion_not_ready')
})

async function completedProposals(t: TestContext, text = '首轮-', callLimit = 3, maxDiscussionRounds?: number, allowFollowups = false, bridge?: ReminderBridge) {
  const f = await fixture(t, { callLimit, concurrencyLimit: 1 }, maxDiscussionRounds, allowFollowups, bridge)
  const send = async (action: HostAction) => (await f.deliver(f.command(action)))[0]
  for (const seatId of ['0', '1', '2']) {
    const { grant } = await send(f.claim(seatId))
    assert.ok(grant)
    assert.doesNotMatch(grant.spec, /首轮-0/)
    assert.equal(value((await send(f.dispatch(grant))).result).state, 'dispatch_recorded')
    await send(f.report(grant, `msg_first_${seatId}`, text + seatId))
  }
  const read = async () => {
    const meeting = await f.service.view(f.scope)
    assert.equal(meeting.state, 'meeting')
    return meeting
  }
  assert.equal((await read()).phase, 'proposals_complete')
  const sourceStatementIds = value(await f.service.statements(f.scope, { meetingId: f.meetingId })).items.map(item => item.statementId)
  return { ...f, send, read, sourceStatementIds }
}

function recovery(f: { runtime: ApplicationRuntime; meetingId: string; actor: HostIdentity; successor: HostIdentity }, commandId: string, actor = f.successor) {
  const action: HostRecoveryIntent & { operation: 'recover-host' } = { operation: 'recover-host', meetingId: f.meetingId,
    requestId: 'recovery-request', expectedOwner: f.actor.handle, expectedRun: f.actor.runId,
    confirmation: '用户明确同意在当前会话恢复，保留原提案和剩余一次额度' }
  return { protocolVersion: 1 as const, issuedAt: Date.now(), commandId, actor, action, runtime: { installationId: f.runtime.installationId, profileId: f.runtime.profileId } }
}

async function recoverable(t: TestContext) {
  const f = await fixture(t, { callLimit: 3, concurrencyLimit: 1 }, 1, true, undefined, 2)
  const proposals: HostCommand[] = []
  for (const seat of ['0', '1']) {
    const [{ grant }] = await f.deliver(f.command(f.claim(seat)))
    assert.ok(grant)
    assert.equal(value((await f.deliver(f.command(f.dispatch(grant))))[0].result).state, 'dispatch_recorded')
    const report = f.command(f.report(grant, `msg_original_${seat}`, `已核实的原提案 ${seat}`))
    assert.equal(value((await f.deliver(report))[0].result).state, 'report_recorded')
    proposals.push(report)
  }
  return { ...f, proposals }
}

test('host recovery takes over a closed terminal without moving evidence or spending the last call', async t => {
  const f = await recoverable(t)
  const previous = await f.service.view(f.scope)
  assert.equal(previous.state, 'meeting')
  assert.deepEqual(previous.budget, { callLimit: 3, reservedCount: 2, concurrencyLimit: 1 })
  const timeline = value(await f.service.statements(f.scope, { meetingId: f.meetingId }))
  const filename = await regularDatabase(f.dirs.state)
  const db = new sqlite.DatabaseSync(filename, { readOnly: true })
  t.after(() => db.close())
  const evidence = db.prepare('SELECT * FROM first_round_evidence ORDER BY command_id')
  const preservedEvidence = evidence.all()
  const question = { meetingId: f.meetingId, inputVersion: f.inputVersion, targetSeatId: '1',
    referenceStatementId: timeline.items[0].statementId, requestId: 'one-real-question', question: '请说明原提案' }
  f.setOriginalState('closed')
  assert.deepEqual(value(await f.service.followupCapability(f.scope, question)), { enabled: false, reason: 'host_binding_expired' })
  const changed = f.changes.length
  const recover = recovery(f, 'recover')
  const [receipt] = await f.deliver(recover)
  assert.equal(value(receipt.result).state, 'host_recovered')
  assert.equal(receipt.grant, undefined)
  assert.equal(f.changes.length, changed + 1)
  assert.deepEqual(await f.service.view(f.scope), previous)
  assert.deepEqual(value(await f.service.followupCapability(f.scope, question)), { enabled: true })
  assert.deepEqual(value(await f.service.listFollowups(f.scope, { meetingId: f.meetingId })), { items: [], nextCursor: null })
  assert.deepEqual((await f.deliver(recover))[0], receipt)
  assert.deepEqual((await f.deliver(recovery(f, 'same-request')))[0].result, receipt.result)
  assert.equal(f.changes.length, changed + 1)
  const bySuccessor = (command: HostCommand) => ({ ...command, actor: f.successor })
  const [history, body] = await f.deliver(
    bySuccessor(f.command({ operation: 'history', meetingId: f.meetingId })),
    bySuccessor(f.command({ operation: 'statement', meetingId: f.meetingId, statementId: question.referenceStatementId })))
  assert.equal(value(history.result).state, 'history')
  const statement = value(body.result)
  assert.equal(statement.state, 'statement')
  assert.equal(statement.text, '已核实的原提案 0')
  const queryCount = f.inboxReads.length
  const original = f.proposals[0]
  const oldReport = value((await f.deliver(original))[0].result)
  const replayedReport = value((await f.deliver(bySuccessor(f.command(original.action))))[0].result)
  assert.equal(oldReport.state, 'report_recorded')
  assert.equal(replayedReport.state, 'report_recorded')
  assert.equal(replayedReport.statementId, oldReport.statementId)
  assert.equal(original.action.operation, 'report')
  const conflict = bySuccessor(f.command({ ...original.action, messageId: 'msg_not_recorded' }))
  assert.equal(error((await f.deliver(conflict))[0]), 'report_conflict')
  assert.deepEqual(evidence.all(), preservedEvidence)
  assert.deepEqual(JSON.parse(String(db.prepare('SELECT host FROM meeting_hosts WHERE meeting_id=?').get(f.meetingId)?.host)), f.actor)
  const audit = db.prepare('SELECT * FROM host_recoveries WHERE meeting_id=?').all(f.meetingId)
  assert.equal(audit.length, 1)
  assert.deepEqual(JSON.parse(String(audit[0].old_host)), f.actor)
  assert.deepEqual(JSON.parse(String(audit[0].new_host)), f.successor)
  assert.equal(JSON.parse(String(audit[0].intent)).confirmation, recover.action.confirmation)
  assert.deepEqual(JSON.parse(String(audit[0].checks)).closure, { state: 'closed', exitCause: 'operator_close', consumerGeneration: 2 })
  assert.equal(f.inboxReads.length, queryCount)
  assert.equal(value(await f.service.submitFollowup(f.scope, question, async () => true)).phase, 'queued')
  f.setOriginalState('active') // even if the old binding later reappears, it is no longer the owner
  const claim = { operation: 'claim-followup', meetingId: f.meetingId } as const
  assert.equal(error((await f.deliver(f.command(claim)))[0]), 'host_binding_expired')
  assert.equal(error((await f.deliver(f.command(original.action)))[0]), 'host_binding_expired')
  const [{ grant }] = await f.deliver(bySuccessor(f.command(claim)))
  assert.ok(grant)
  assert.match(grant.spec, /已核实的原提案 0/)
  assert.equal(error((await f.deliver(bySuccessor(f.command(f.dispatch(grant)))))[0]), 'dispatch_mismatch')
  assert.equal(value((await f.deliver(bySuccessor(f.command(f.dispatch(grant, f.successor.runId, f.successor)))))[0].result).state, 'dispatch_recorded')
  const oldAnswer = f.report(grant, 'msg_wrong_old_run', '错误旧 Run 回报')
  assert.equal(error((await f.deliver(bySuccessor(f.command(oldAnswer))))[0]), 'report_unverified')
  const answer = f.report(grant, 'msg_successor', '新主持下的回答', 'endorse', undefined, grant.followup, f.successor)
  assert.equal(value((await f.deliver(bySuccessor(f.command(answer))))[0].result).state, 'report_recorded')
  assert.deepEqual(f.inboxReads.slice(queryCount), [f.successor.runId, f.successor.runId])
  assert.deepEqual(value(await f.service.readFollowup(f.scope, question)).phase, 'answered')
  const after = await f.service.view(f.scope)
  assert.equal(after.state, 'meeting')
  assert.deepEqual(after.budget, { callLimit: 3, reservedCount: 3, concurrencyLimit: 1 })
})

test('host recovery rejects live, inconclusive and cross-workspace requests, and accepts only one replacement', async t => {
  const f = await recoverable(t)
  const tryRecover = async (id: string) => (await f.deliver(recovery(f, id)))[0]
  assert.equal(error(await tryRecover('live')), 'meeting_in_flight')
  f.setOriginalState('unknown')
  assert.equal(error(await tryRecover('unknown')), 'host_binding_unverified')
  f.setOriginalState('disconnected')
  assert.equal(error(await tryRecover('disconnect')), 'host_binding_unverified')
  f.setOriginalState('closed')
  assert.equal(error((await f.deliver(recovery(f, 'wrong-run', { ...f.successor, runId: f.rival.runId })))[0]), 'host_binding_unverified')
  for (const wrongScope of [{ projectId: 'repo:other' }, { workspaceId: 'other' }, { root: '/not-the-project' }]) {
    const cmd = recovery(f, 'wrong-scope', { ...f.successor, ...wrongScope })
    assert.equal(error((await f.deliver(cmd))[0]), 'project_root_unverified')
  }
  const first = recovery(f, 'race-first')
  const second = recovery(f, 'race-second', f.rival)
  second.action = { ...second.action, requestId: 'rival-request' }
  for (const cmd of [first, second]) await publishDelivery(f.dirs.inbox, deliveryName(cmd), cmd)
  await Promise.all([f.service.consume(f.scope, () => true), f.service.consume(f.scope, () => true)])
  const receipts = await Promise.all([first, second].map(async cmd => await readDelivery(f.dirs.receipts, deliveryName(cmd)) as ReceiptEnvelope))
  assert.equal(receipts.filter(row => row.result.ok).length, 1)
  assert.equal(error(receipts.find(row => !row.result.ok)!), 'host_binding_expired')
  const winner = receipts.find(row => row.result.ok)!
  const changed = value(winner.result)
  assert.equal(changed.state, 'host_recovered')
  const stale = recovery(f, 'race-stale', changed.newOwner.handle === f.successor.handle ? f.rival : f.successor)
  stale.action = { ...stale.action, requestId: 'stale-proof' }
  const store = new MeetingStore(sqlite!, await regularDatabase(f.dirs.state), f.scope)
  try {
    const result = store.apply(stale, () => store.recoverHost(stale.action, stale.actor, f.actor,
      { state: 'closed', exitCause: 'operator_close', consumerGeneration: 2 }, undefined).result)
    assert.equal(error({ commandId: stale.commandId, result }), 'host_binding_expired')
    assert.equal(store.owner(f.meetingId)?.handle, changed.newOwner.handle)
  } finally { store.close() }
})

test('host recovery refuses reserved, dispatched, unknown or queued external work', async t => {
  const pending = await fixture(t, { callLimit: 3, concurrencyLimit: 1 }, 1, true, undefined, 2)
  const [{ grant }] = await pending.deliver(pending.command(pending.claim('0')))
  assert.ok(grant)
  for (const [key, next] of [['reserved', undefined], ['unknown', { operation: 'dispatch', ...attempt(grant), exitCode: null, stdout: '', stderr: '' }],
    ['dispatched', pending.dispatch(grant)]] as const) {
    pending.setOriginalState('active')
    if (next) await pending.deliver(pending.command(next))
    pending.setOriginalState('closed')
    assert.equal(error((await pending.deliver(recovery(pending, `blocked-${key}`)))[0]), 'meeting_in_flight')
  }
  const f = await recoverable(t)
  const page = value(await f.service.statements(f.scope, { meetingId: f.meetingId }))
  const inquiry = { meetingId: f.meetingId, inputVersion: f.inputVersion, targetSeatId: '1', referenceStatementId: page.items[0].statementId,
    requestId: 'queued-question', question: '已提交的追问不能丢失' }
  assert.equal(value(await f.service.submitFollowup(f.scope, inquiry, async () => true)).phase, 'queued')
  f.setOriginalState('closed')
  assert.equal(error((await f.deliver(recovery(f, 'blocked-queue')))[0]), 'followup_pending')
  assert.equal(value(await f.service.readFollowup(f.scope, inquiry)).question, inquiry.question)
})

test('host recovery never carries an unconsumed discussion authorization into another Run', async t => {
  const f = await recoverable(t)
  const timeline = value(await f.service.statements(f.scope, { meetingId: f.meetingId }))
  const [opened] = await f.deliver(f.command({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'open-round', additionalCallLimit: 0, allocatedCallLimit: 1, concurrencyLimit: 1,
    sourceStatementIds: [timeline.items[0].statementId], candidateText: '待评候选', scopeConfirmation: '用户已确认讨论' }))
  assert.equal(value(opened.result).state, 'discussion_opened')
  f.setOriginalState('closed')
  assert.equal(error((await f.deliver(recovery(f, 'authorized-round')))[0]), 'meeting_in_flight')
})

test('host recovery bootstrap checks its own lost Run creation without reissuing it', async t => {
  const f = await recoverable(t)
  f.setOriginalState('closed')
  f.setSuccessorRun(false)
  const { runId: _expectedRun, ...origin } = f.successor
  const recover = recovery(f, 'bootstrap-recover')
  const prepare = { ...recover, actor: origin, commandId: 'prepare-recover-one',
    action: { ...recover.action, operation: 'prepare-recover' as const } }
  let launches = 0
  let requestedObjective: string | undefined
  const query: OrcaQuery = async args => {
    if (args[1] !== 'run-create') return f.query(args)
    assert.ok(args.includes(origin.handle))
    launches++
    requestedObjective = args[args.indexOf('--objective') + 1]
    throw Object.assign(new Error('transport lost response'), { requestId: 'orca-original-request' })
  }
  const reserve = async () => {
    const [response] = await f.deliver(prepare)
    const grant = value(response.result)
    assert.equal(grant.state, 'bootstrap_granted')
    assert.equal(response.grant, undefined)
    if (!await takeGrant(f.dirs.receipts, grant.grantId)) throw new Error('host_run_pending')
  }
  const status = { ...f.command({ operation: 'status' }), actor: origin }
  assert.equal(value((await f.deliver(status))[0].result).state, 'meeting')
  assert.equal(launches, 0)
  await assert.rejects(resolveRecoveryHost(origin, recover.action, query, reserve), /request-show --request orca-original-request/)
  await assert.rejects(resolveRecoveryHost(origin, recover.action, query, reserve), /host_run_pending/)
  assert.equal(launches, 1)
  const rival = recovery(f, 'bootstrap-rival', f.rival)
  rival.action = { ...rival.action, requestId: 'bootstrap-rival' }
  assert.equal(error((await f.deliver(rival))[0]), 'host_run_pending')
  f.setSuccessorRun(true, 'unrelated Run objective')
  assert.equal(error((await f.deliver({ ...recover, commandId: 'wrong-bootstrap-run' }))[0]), 'host_run_pending')
  assert.equal((await f.service.view(f.scope)).state, 'meeting')
  f.setSuccessorRun(true, requestedObjective)
  assert.deepEqual(await resolveRecoveryHost(origin, recover.action, query, reserve), f.successor)
  assert.equal(value((await f.deliver(recover))[0].result).state, 'host_recovered')
  assert.equal(launches, 1)
})

test('an in-flight blind proposal gates FIFO followups without leaking materials or overselling', { timeout: 3000 }, async t => {
  const f = await fixture(t, { callLimit: 5, concurrencyLimit: 2 }, undefined, true)
  const send = async (a: HostAction) => (await f.deliver(f.command(a)))[0]
  const pick = async (seat: string) => {
    const { grant } = await send(f.claim(seat))
    assert.ok(grant)
    await send(f.dispatch(grant))
    return grant
  }
  const first = await pick('0')
  const original = value((await send(f.report(first, 'prop-0', '只可见此引用'))).result)
  assert.equal(original.state, 'report_recorded')
  const busy = await pick('1')
  const input = { meetingId: f.meetingId, inputVersion: 1, targetSeatId: '1', referenceStatementId: original.statementId,
    requestId: 'tracked', question: '  🧪 为什么？\n请解释。  ' }
  const submit = (data = input) => f.service.submitFollowup(f.scope, data, async () => true)
  const claim = { operation: 'claim-followup', meetingId: f.meetingId } as const
  const [a, b] = await Promise.all([submit(), submit()])
  assert.deepEqual(value(a), { requestId: input.requestId, phase: 'queued' })
  assert.deepEqual(a, b)
  const conflict = await submit({ ...input, question: '不同' })
  assert.ok(!conflict.ok && conflict.error.code === 'request_id_conflict')
  const stale = await submit({ ...input, requestId: 'stale', inputVersion: 2 })
  assert.ok(!stale.ok && stale.error.code === 'input_version_stale')
  const second = { ...input, requestId: 'second', targetSeatId: '0' }
  assert.equal(value(await submit(second)).phase, 'queued')
  const spent = await submit({ ...input, requestId: 'oversell' })
  assert.ok(!spent.ok && spent.error.code === 'budget_exhausted')
  assert.equal(value((await send(claim)).result).state, 'no_work')
  assert.equal(error(await send({ operation: 'close', meetingId: f.meetingId })), 'followup_pending')
  const last = await pick('2')
  assert.doesNotMatch(last.spec, /只可见此引用|为什么/)
  await send(f.report(busy, 'prop-1', '不能附带此意见'))
  assert.equal(value((await send(claim)).result).state, 'no_work')
  await send(f.report(last, 'prop-2', '三'))
  const claims = await f.deliver(f.command(claim), f.command(claim))
  const grants = claims.flatMap(reply => reply.grant ? [reply.grant] : [])
  assert.equal(grants.length, 1)
  const [grant] = grants
  assert.ok(grant.followup)
  assert.equal(grant.seatId, '1')
  assert.equal(grant.followup.requestId, 'tracked')
  assert.match(grant.spec, /只可见此引用/)
  assert.doesNotMatch(grant.spec, /不能附带此意见/)
  assert.equal(value(await f.service.readFollowup(f.scope, input)).question, input.question)
  const listed = value(await f.service.listFollowups(f.scope, { meetingId: f.meetingId }))
  assert.deepEqual(listed.items.map(row => row.phase), ['reserved', 'queued'])
  assert.ok(!('question' in listed.items[0]))
  await send(f.dispatch(grant))
  assert.equal(error(await send(f.report(grant, 'forged', '不收录', 'endorse', undefined,
    { ...grant.followup, referenceStatementId: 'other' }))), 'report_unverified')
  assert.equal(value(await f.service.readFollowup(f.scope, input)).phase, 'unknown')
  assert.equal(value((await send(claim)).result).state, 'no_work')
  const report = f.report(grant, 'answer-f', '  实际回答 🧪\n ')
  const answer = value((await send(report)).result)
  assert.equal(answer.state, 'report_recorded')
  assert.deepEqual(value((await send(report)).result), answer)
  const page = value(await f.service.statement(f.scope, { meetingId: f.meetingId, statementId: answer.statementId }))
  assert.deepEqual(page, { kind: 'followup_answer', statementId: answer.statementId, requestId: input.requestId, seatId: '1',
    inputVersion: 1, referenceStatementId: input.referenceStatementId, text: '  实际回答 🧪\n ', nextOffset: null })
  assert.equal(value(await f.service.readFollowup(f.scope, input)).answerStatementId, answer.statementId)
  assert.equal((await send(claim)).grant?.followup?.requestId, 'second')
})

test('stop cancels queued work while a closed meeting rejects new questions', { timeout: 3000 }, async t => {
  const f = await completedProposals(t, '提案', 4, 1, true)
  const input = { meetingId: f.meetingId, inputVersion: 1, targetSeatId: '1', referenceStatementId: f.sourceStatementIds[0],
    requestId: 'stop-it', question: '追问' }
  const add = (data = input) => f.service.submitFollowup(f.scope, data, async () => true)
  assert.equal(value(await add()).phase, 'queued')
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  assert.equal(value((await f.send({ operation: 'claim-followup', meetingId: f.meetingId })).result).state, 'no_work')
  await f.send({ operation: 'close', meetingId: f.meetingId })
  const rejected = await add({ ...input, requestId: 'cannot-reopen' })
  assert.ok(!rejected.ok && rejected.error.code === 'meeting_closed')
  assert.equal(value(await add()).phase, 'cancelled')
  assert.equal(value(await f.service.readFollowup(f.scope, input)).reason, 'meeting_stopped')
})

test('reminder creation follows persisted intent and one receipt does not grant another dispatch', { timeout: 3000 }, async t => {
  const runtime = { node: '/test/node', cli: '/test/orca', runner: '/test/runner.mjs' }
  let launches = 0, directory = '', attempt = ''
  const f = await completedProposals(t, '正式来源', 4, 1, true, {
    runtime: async () => runtime,
    create: async ({ workspaceId, command }) => {
      launches++
      assert.equal(workspaceId, f.scope.workspaceId)
      assert.match(command, /^exec '\/test\/node' '\/test\/runner\.mjs'/)
      assert.doesNotMatch(command, /保密问题|正式来源/)
      const file = (await readdir(f.dirs.state)).find(name => name.startsWith('reminder-'))!
      directory = join(f.dirs.state, file)
      const job = JSON.parse(await readFile(join(directory, 'job.json'), 'utf8'))
      attempt = job.attemptId
      assert.deepEqual(Object.keys(job).sort(), ['attemptId', 'cli', 'meetingId', 'memberHandles', 'owner', 'requestId'])
      const db = new sqlite.DatabaseSync(await regularDatabase(f.dirs.state), { readOnly: true })
      try {
        assert.ok(db.prepare('SELECT reminder_started FROM followups WHERE id=?').get(attempt)?.reminder_started)
      } finally { db.close() }
      return { terminalId: 'term_bridge' }
    },
  })
  const input = { meetingId: f.meetingId, inputVersion: 1, targetSeatId: '1', referenceStatementId: f.sourceStatementIds[0],
    requestId: 'notify-once', question: '保密问题' }
  const submit = (data = input) => f.service.submitFollowup(f.scope, data, async () => true)
  for (const question of ['', ' \n ', '字'.repeat(2001), '无效\0文本']) {
    const refused = await submit({ ...input, question })
    assert.ok(!refused.ok && refused.error.code === 'invalid_input')
  }
  const badSeat = await submit({ ...input, targetSeatId: 'invalid' })
  assert.ok(!badSeat.ok && badSeat.error.code === 'agent_unavailable')
  await submit()
  const scan = () => f.service.notifyFollowups(f.scope, () => true)
  await Promise.all([scan(), scan()])
  assert.equal(launches, 1)
  assert.equal(JSON.parse(await readFile(join(directory, 'created.json'), 'utf8')).terminalId, 'term_bridge')
  await writeFile(join(directory, 'receipt.json'), JSON.stringify({ attemptId: attempt, state: 'unknown', reason: 'transport_timeout' }))
  await scan()
  await submit()
  await scan()
  assert.equal(launches, 1)
  assert.equal(value(await f.service.readFollowup(f.scope, input)).reminder, 'unknown')
  const claim = { operation: 'claim-followup', meetingId: f.meetingId } as const
  assert.ok((await f.send(claim)).grant)
  assert.equal(value((await f.send(claim)).result).state, 'no_work')
})

test('pending followups take priority after an in-flight batch but cannot replace votes or rounds', { timeout: 3000 }, async t => {
  const f = await completedProposals(t, '正式来源', 4, 2, true)
  const open = { operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1, authorizationId: 'one',
    additionalCallLimit: 3, concurrencyLimit: 2, scopeConfirmation: '讨论', candidateText: '候选', sourceStatementIds: f.sourceStatementIds } as const
  const started = value((await f.send(open)).result)
  assert.equal(started.state, 'discussion_opened')
  const { roundId, candidate } = started.discussion
  const discussion = { roundId, candidateId: candidate.candidateId, candidateRevision: candidate.revision }
  const ask = { operation: 'claim-followup', meetingId: f.meetingId } as const
  const vote = (seatId: string): HostAction => ({ operation: 'claim', meetingId: f.meetingId, inputVersion: 1, seatId, requestId: `cross-${seatId}`, discussion })
  const grant = (await f.send(vote('0'))).grant
  assert.ok(grant)
  await f.send(f.dispatch(grant))
  const inquiry = { meetingId: f.meetingId, inputVersion: 1, targetSeatId: '0', referenceStatementId: f.sourceStatementIds[0], requestId: 'candidate-context', question: '说明' }
  assert.equal(value(await f.service.submitFollowup(f.scope, inquiry, async () => true)).phase, 'queued')
  assert.equal(error(await f.send(vote('1'))), 'followup_pending')
  assert.equal(value((await f.send(ask)).result).state, 'no_work')
  assert.deepEqual(value((await f.send(open)).result), started)
  const cast = async (work: ProposalWork, stance: DiscussionStance) => value((await f.send(f.report(work, `msg_${work.attemptId}`, '投票理由', stance))).result)
  await cast(grant, 'object')
  const followup = (await f.send(ask)).grant
  assert.deepEqual(followup?.followup?.candidate, discussion)
  assert.ok(followup)
  await f.send(f.dispatch(followup))
  const reply = value((await f.send(f.report(followup, 'msg_answer', '我赞成，但这不是投票'))).result)
  assert.equal(reply.state, 'report_recorded')
  assert.equal((await f.read()).discussion?.roundNumber, 1)
  assert.equal((await f.read()).answeredCount, 1)
  for (const id of ['1', '2']) {
    const work = (await f.send(vote(id))).grant
    assert.ok(work)
    await f.send(f.dispatch(work))
    await cast(work, 'endorse')
  }
  assert.equal((await f.read()).conclusion?.outcome, 'disagreement')
  const revised = value((await f.send({ ...open, authorizationId: 'two', candidateText: '新修订', sourceStatementIds: [reply.statementId] })).result)
  assert.equal(revised.state, 'discussion_opened')
  assert.equal(revised.discussion.candidate.revision, 2)
  assert.equal((await f.read()).answeredCount, 0)
})

test('simultaneous submit and close commit one order without silently dropping a question', { timeout: 3000 }, async t => {
  const f = await completedProposals(t, '来源', 4, 1, true)
  const submit = { meetingId: f.meetingId, inputVersion: 1, targetSeatId: '0', referenceStatementId: f.sourceStatementIds[0], requestId: 'race', question: '保留' }
  const [queue, close] = await Promise.all([f.service.submitFollowup(f.scope, submit, async () => true), f.send({ operation: 'close', meetingId: f.meetingId })])
  assert.notEqual(queue.ok, close.result.ok)
  if (queue.ok) {
    assert.equal(error(close), 'followup_pending')
    assert.equal(value(await f.service.readFollowup(f.scope, submit)).question, '保留')
  } else {
    assert.equal(queue.error.code, 'meeting_closed')
    assert.deepEqual(value(await f.service.listFollowups(f.scope, { meetingId: f.meetingId })), { items: [], nextCursor: null })
  }
})

test('cross rounds count only exact revision votes and preserve history after close', async t => {
  const f = await completedProposals(t)
  assert.equal(error(await f.send(f.claim('0', 'bypass-authorization'))), 'claim_unavailable')
  const open = (authorizationId: string, candidateText: string) => ({ operation: 'open-discussion', meetingId: f.meetingId,
    inputVersion: 1, authorizationId, additionalCallLimit: 3, concurrencyLimit: 1, scopeConfirmation: '用户批准范围',
    candidateText, sourceStatementIds: f.sourceStatementIds } as const)
  const command = open('auth-one', '候选 1')
  const first = value((await f.send(command)).result)
  assert.equal(first.state, 'discussion_opened')
  assert.deepEqual(value((await f.send(command)).result), first)
  assert.equal(error(await f.send({ ...command, additionalCallLimit: 4 })), 'request_id_conflict')
  assert.equal((await f.read()).budget?.callLimit, 6)
  const ref = (round: typeof first.discussion): DiscussionRef => ({ roundId: round.roundId,
    candidateId: round.candidate.candidateId, candidateRevision: round.candidate.revision })
  const claim = (seatId: string, discussion: DiscussionRef): HostAction => ({ operation: 'claim', meetingId: f.meetingId,
    inputVersion: 1, seatId, requestId: `seat-${seatId}`, discussion })
  assert.equal(error(await f.send(claim('0', { ...ref(first.discussion), candidateRevision: 70 }))), 'discussion_mismatch')
  assert.equal(error(await f.send(f.claim('0', 'no-round'))), 'discussion_mismatch')
  let old: HostAction | undefined
  async function cast(round: DiscussionRound, last: DiscussionStance) {
    for (const id of ['0', '1', '2']) {
      const { grant } = await f.send(claim(id, ref(round)))
      assert.ok(grant)
      assert.match(grant.spec, /首轮-0/)
      assert.ok(grant.spec.includes(round.candidate.text))
      if (id === '0') {
        assert.equal(error(await f.send(claim('1', ref(round)))), 'concurrency_limit')
        assert.equal(error(await f.send({ operation: 'close', meetingId: f.meetingId })), 'meeting_in_flight')
        assert.equal((await f.read()).conclusion, undefined)
      }
      assert.equal(value((await f.send(f.dispatch(grant))).result).state, 'dispatch_recorded')
      if (round.roundNumber === 1 && id === '0') {
        const wrong = f.report(grant, 'msg_wrong_revision', '不可计票', 'endorse', { ...ref(round), candidateRevision: 999 })
        assert.equal(error(await f.send(wrong)), 'report_unverified')
        assert.equal((await f.read()).answeredCount, 0)
      }
      const answer = f.report(grant, `msg_cross_${round.roundNumber}_${id}`, `理由 ${id}`, id === '2' ? last : 'endorse')
      const result = value((await f.send(answer)).result)
      assert.equal(result.state, 'report_recorded')
      if (round.roundNumber === 1 && id === '0') old = answer
      if (id === '2') assert.equal(error(await f.send(f.report(grant, `msg_conflict_${round.roundNumber}`, '新内容'))), 'report_conflict')
    }
  }
  await cast(first.discussion, 'object')
  assert.equal((await f.read()).phase, 'disagreement')
  const next = value((await f.send(open('auth-two', '候选 2'))).result)
  assert.equal(next.state, 'discussion_opened')
  assert.equal(next.discussion.candidate.candidateId, first.discussion.candidate.candidateId)
  assert.equal(next.discussion.candidate.revision, 2)
  assert.ok(old)
  await f.send(old)
  assert.equal((await f.read()).answeredCount, 0)
  await cast(next.discussion, 'abstain')
  assert.equal((await f.read()).phase, 'disagreement')
  const final = value((await f.send(open('auth-three', '候选 3'))).result)
  assert.equal(final.state, 'discussion_opened')
  await cast(final.discussion, 'endorse')
  const saved = await f.read()
  assert.equal(saved.conclusion?.outcome, 'consensus')
  assert.equal(error(await f.send(open('after-consensus', '不应开启'))), 'discussion_not_ready')
  assert.equal(saved.conclusion?.candidateRevision, 3)
  assert.equal(saved.budget?.reservedCount, 12)
  assert.equal(value((await f.send({ operation: 'close', meetingId: f.meetingId, hostSummary: '主持收口原文' })).result).state, 'closed')
  assert.equal((await f.service.view(f.scope)).state, 'empty')
  const history = value((await f.send({ operation: 'history', meetingId: f.meetingId })).result)
  assert.equal(history.state, 'history')
  assert.ok(history.closedAt)
  assert.equal(history.conclusion?.outcome, 'consensus')
  assert.equal(history.hostSummary, '主持收口原文')
  const listed = value(await f.service.listHistory(f.scope, {}))
  assert.deepEqual(listed, { items: [{ meetingId: f.meetingId, closedAt: history.closedAt,
    topic: history.topic, seatCount: 3, outcome: 'consensus' }], nextCursor: null })
  const originalRound = value(await f.service.history(f.scope, f.meetingId, first.discussion.roundId))
  assert.equal(originalRound.conclusion?.outcome, 'disagreement')
  assert.equal(originalRound.discussion?.candidate.text, '候选 1')
  assert.equal(originalRound.budget?.callLimit, 6)
  const timeline = value(await f.service.statements(f.scope, { meetingId: f.meetingId }))
  assert.equal(timeline.items.length, 10)
  assert.ok(timeline.nextCursor)
  const tail = value(await f.service.statements(f.scope, { meetingId: f.meetingId, after: timeline.nextCursor }))
  assert.equal(tail.items.length, 2)
  const item = timeline.items[3]
  assert.equal(item.kind, 'discussion')
  assert.equal(item.stance, 'endorse')
  assert.equal(value(await f.service.statement(f.scope, { meetingId: f.meetingId, statementId: item.statementId })).suggestion, '修订建议')
})

test('followups preserve earlier round conclusions and reservations while current projections share the full budget', async t => {
  const f = await completedProposals(t, '正式来源', 5, 3, true)
  const ask = { operation: 'claim-followup', meetingId: f.meetingId } as const
  const submit = (requestId: string) => f.service.submitFollowup(f.scope, { meetingId: f.meetingId, inputVersion: f.inputVersion,
    targetSeatId: '0', referenceStatementId: f.sourceStatementIds[0], requestId, question: `说明 ${requestId}` }, async () => true)
  const answer = async (work: ProposalWork) => {
    await f.send(f.dispatch(work))
    const reply = value((await f.send(f.report(work, `msg_${work.attemptId}`, '仅回答问题，不替代投票'))).result)
    assert.equal(reply.state, 'report_recorded')
  }
  assert.equal(value(await submit('before-discussion')).phase, 'queued')
  const blindFollowup = (await f.send(ask)).grant
  assert.ok(blindFollowup)
  assert.equal(blindFollowup.followup?.candidate, undefined)
  await answer(blindFollowup)
  const open = (authorizationId: string, additionalCallLimit: number) => ({ operation: 'open-discussion', meetingId: f.meetingId,
    inputVersion: f.inputVersion, authorizationId, additionalCallLimit, concurrencyLimit: 1, scopeConfirmation: '批准交叉讨论',
    candidateText: authorizationId, sourceStatementIds: f.sourceStatementIds } as const)
  const cast = async (round: DiscussionRound) => {
    const discussion = { roundId: round.roundId, candidateId: round.candidate.candidateId, candidateRevision: round.candidate.revision }
    for (const seatId of ['0', '1', '2']) {
      const work = (await f.send({ ...f.claim(seatId), discussion } as HostAction)).grant
      assert.ok(work)
      await f.send(f.dispatch(work))
      assert.equal(value((await f.send(f.report(work, `msg_${work.attemptId}`, '保留分歧', 'object'))).result).state, 'report_recorded')
    }
  }
  const first = value((await f.send(open('first-round', 4))).result)
  assert.equal(first.state, 'discussion_opened')
  await cast(first.discussion)
  assert.equal(value(await submit('first-candidate')).phase, 'queued')
  const firstFollowup = (await f.send(ask)).grant
  assert.ok(firstFollowup)
  assert.equal(firstFollowup.followup?.candidate?.roundId, first.discussion.roundId)
  await answer(firstFollowup)
  const original = value(await f.service.history(f.scope, f.meetingId, first.discussion.roundId))
  assert.equal(original.conclusion?.outcome, 'disagreement')
  assert.deepEqual(original.budget, { callLimit: 9, concurrencyLimit: 1, reservedCount: 8 })
  const second = value((await f.send(open('second-round', 3))).result)
  assert.equal(second.state, 'discussion_opened')
  await cast(second.discussion)
  const assertProjections = async (reservedCount: number, pending: boolean) => {
    const earlier = value(await f.service.history(f.scope, f.meetingId, first.discussion.roundId))
    const earlierReceipt = value((await f.send({ operation: 'history', meetingId: f.meetingId, roundId: first.discussion.roundId })).result)
    assert.equal(earlierReceipt.state, 'history')
    for (const history of [earlier, earlierReceipt]) {
      assert.equal(history.phase, original.phase)
      assert.deepEqual(history.conclusion, original.conclusion)
      assert.deepEqual(history.budget, original.budget)
      assert.deepEqual(history.discussion, original.discussion)
    }
    const status = value((await f.send({ operation: 'status' })).result)
    assert.equal(status.state, 'meeting')
    const currentReceipt = value((await f.send({ operation: 'history', meetingId: f.meetingId })).result)
    assert.equal(currentReceipt.state, 'history')
    for (const current of [await f.read(), value(await f.service.history(f.scope, f.meetingId)),
      value(await f.service.history(f.scope, f.meetingId, second.discussion.roundId)), status, currentReceipt]) {
      assert.equal(current.phase, pending ? 'needs_attention' : 'disagreement')
      assert.equal(current.conclusion?.outcome, pending ? undefined : 'disagreement')
      assert.deepEqual(current.budget, { callLimit: 12, concurrencyLimit: 1, reservedCount })
    }
  }
  await assertProjections(11, false)
  assert.equal(value(await submit('second-candidate')).phase, 'queued')
  await assertProjections(11, true)
  const oversold = await submit('no-more-budget')
  assert.ok(!oversold.ok && oversold.error.code === 'budget_exhausted')
  assert.equal(error(await f.send({ operation: 'close', meetingId: f.meetingId })), 'followup_pending')
  assert.equal(error(await f.send(open('blocked-round', 3))), 'followup_pending')
  const currentFollowup = (await f.send(ask)).grant
  assert.ok(currentFollowup)
  assert.equal(currentFollowup.followup?.candidate?.roundId, second.discussion.roundId)
  await assertProjections(12, true)
  assert.equal(error(await f.send({ operation: 'close', meetingId: f.meetingId })), 'followup_pending')
  assert.equal(error(await f.send(open('still-blocked-round', 3))), 'followup_pending')
  await answer(currentFollowup)
  await assertProjections(12, false)
  assert.equal(value((await f.send({ operation: 'close', meetingId: f.meetingId })).result).state, 'closed')
  const closed = value(await f.service.history(f.scope, f.meetingId))
  assert.equal(closed.budget?.reservedCount, 12)
  assert.equal(closed.conclusion?.outcome, 'disagreement')
  const earlierClosed = value(await f.service.history(f.scope, f.meetingId, first.discussion.roundId))
  assert.deepEqual(earlierClosed.budget, original.budget)
  assert.deepEqual(earlierClosed.conclusion, original.conclusion)
  assert.deepEqual(value(await f.service.listHistory(f.scope, {})), { items: [{ meetingId: f.meetingId, closedAt: closed.closedAt,
    topic: closed.topic, seatCount: 3, outcome: 'disagreement' }], nextCursor: null })
})

test('round limits are independent of model calls and only new approval expands the total', async t => {
  const f = await completedProposals(t, '首轮-', 5, 1)
  const open = { operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'mixed-budget', allocatedCallLimit: 2, additionalCallLimit: 1, concurrencyLimit: 1,
    scopeConfirmation: '用户批准总预算内划拨 2 次并新增 1 次', candidateText: '候选', sourceStatementIds: f.sourceStatementIds } as const
  assert.equal((await f.read()).configuration.maxDiscussionRounds, 1)
  assert.equal(error(await f.send({ ...open, allocatedCallLimit: 3, additionalCallLimit: 0 })), 'budget_exhausted')
  assert.deepEqual((await f.read()).budget, { callLimit: 5, concurrencyLimit: 1, reservedCount: 3 })
  const result = value((await f.send(open)).result)
  assert.equal(result.state, 'discussion_opened')
  const { roundId, candidate, roundNumber, allocatedCallLimit, additionalCallLimit } = result.discussion
  assert.deepEqual({ roundNumber, allocatedCallLimit, additionalCallLimit }, { roundNumber: 1, allocatedCallLimit: 2, additionalCallLimit: 1 })
  assert.deepEqual(value((await f.send(open)).result), result)
  assert.equal((await f.read()).budget?.callLimit, 6)
  for (const seatId of ['0', '1', '2']) {
    const discussion = { roundId, candidateId: candidate.candidateId, candidateRevision: candidate.revision }
    const { grant } = await f.send({ ...f.claim(seatId), discussion } as HostAction)
    assert.ok(grant)
    await f.send(f.dispatch(grant))
    assert.equal(value((await f.send(f.report(grant, `msg_allocated_${seatId}`, '反对', 'object'))).result).state, 'report_recorded')
  }
  assert.equal((await f.read()).phase, 'disagreement')
  assert.equal(error(await f.send({ ...open, authorizationId: 'blocked', allocatedCallLimit: 0, additionalCallLimit: 3 })), 'discussion_round_limit')
  assert.deepEqual((await f.read()).budget, { callLimit: 6, concurrencyLimit: 1, reservedCount: 6 })
  assert.equal(value((await f.send({ operation: 'close', meetingId: f.meetingId })).result).state, 'closed')
})

test('pure allocation keeps the total budget', async t => {
  const f = await completedProposals(t, '首轮-', 6)
  const action = { operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'allocation-only', allocatedCallLimit: 3, additionalCallLimit: 0, concurrencyLimit: 1,
    scopeConfirmation: '仅划拨', candidateText: '候选', sourceStatementIds: f.sourceStatementIds } as const
  const response = value((await f.send(action)).result)
  assert.equal(response.state, 'discussion_opened')
  assert.equal(response.discussion.roundNumber, 1)
  assert.equal((await f.read()).budget?.callLimit, 6)
})

test('a depleted cross round stays incomplete rather than skipping missing voters', async t => {
  const f = await completedProposals(t)
  const opened = value((await f.send({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'one-only', additionalCallLimit: 1, concurrencyLimit: 1, scopeConfirmation: '用户确认仅一次追加',
    candidateText: '不够一轮的候选', sourceStatementIds: f.sourceStatementIds })).result)
  assert.equal(opened.state, 'discussion_opened')
  const discussion = { roundId: opened.discussion.roundId, candidateId: opened.discussion.candidate.candidateId, candidateRevision: 1 }
  const { grant } = await f.send({ ...f.claim('0'), discussion } as HostAction)
  assert.ok(grant)
  await f.send(f.dispatch(grant))
  assert.equal(value((await f.send(f.report(grant, 'msg_partial', '仅一票'))).result).state, 'report_recorded')
  assert.equal((await f.read()).phase, 'needs_attention')
  assert.equal((await f.read()).conclusion, undefined)
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  assert.equal(value((await f.send({ operation: 'close', meetingId: f.meetingId })).result).state, 'closed')
})

test('legacy proposals stay read-only until an explicit write and overlong materials are rejected', async t => {
  const f = await completedProposals(t, '材料'.repeat(1850))
  const before = await f.read()
  const db = new sqlite.DatabaseSync(await regularDatabase(f.dirs.state))
  try {
    db.exec('DROP TABLE discussion_votes; DROP TABLE discussion_rounds; DROP TABLE meeting_summaries;')
    assert.deepEqual(await f.read(), before)
    assert.ok(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='discussion_rounds'").get())
    assert.equal(value(await f.service.statements(f.scope, { meetingId: f.meetingId })).items.length, 3)
    const rejected = await f.send({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
      authorizationId: 'too-large', additionalCallLimit: 3, concurrencyLimit: 1, scopeConfirmation: '确认范围',
      candidateText: '候'.repeat(4000), sourceStatementIds: f.sourceStatementIds })
    assert.equal(error(rejected), 'materials_too_large')
    assert.deepEqual(await f.read(), before)
  } finally { db.close() }
})

test('decision package reads every round, full body, suggestion and followup without writing or visiting other meetings', async t => {
  const body = '  \n' + '甲'.repeat(997) + '😀\n```sql\nSELECT "<tag>";\n```\n````\n保留原文\n````\r\n  '
  const suggestion = '  建议\n' + '议'.repeat(1100) + '\n`````\n未承诺执行  '
  const summary = ' 主持自己的总结\n```\n不是新结论\n```  '
  const f = await completedProposals(t, body, 20, 3, true)
  const expected = new Map(f.sourceStatementIds.map((id, index) => [id, { text: body + index, suggestion: undefined as string | undefined }]))
  const answer = async (work: ProposalWork, text: string, stance: DiscussionStance = 'endorse') => {
    await f.send(f.dispatch(work))
    if (work.discussion?.candidateRevision === 2 && work.seatId === '0') {
      assert.equal(error(await f.send(f.report(work, 'wrong-revision', '不可进入完整包', 'endorse',
        { ...work.discussion, candidateRevision: 500 }))), 'report_unverified')
    }
    const receipt = value((await f.send(f.report(work, `package-${work.attemptId}`, text, stance, undefined, undefined, undefined, suggestion))).result)
    assert.equal(receipt.state, 'report_recorded')
    expected.set(receipt.statementId, { text, suggestion: work.discussion ? suggestion : undefined })
    return receipt.statementId
  }
  const submit = (requestId: string, targetSeatId = '0') => f.service.submitFollowup(f.scope, { meetingId: f.meetingId,
    inputVersion: 1, referenceStatementId: f.sourceStatementIds[0], targetSeatId, requestId, question: `  问题 ${requestId}\n保留 <html> 和空白  ` }, async () => true)
  value(await submit('before-round'))
  const blind = (await f.send({ operation: 'claim-followup', meetingId: f.meetingId })).grant
  assert.ok(blind)
  const blindAnswer = await answer(blind, '我赞成，但仅是定向回答\n```text\n不是投票\n```')
  const rounds: DiscussionRound[] = []
  let sources = [...f.sourceStatementIds, blindAnswer]
  for (const number of [1, 2, 3]) {
    const opened = value((await f.send({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
      authorizationId: `package-round-${number}`, additionalCallLimit: 3, concurrencyLimit: 1,
      scopeConfirmation: `  原批准范围 ${number}\n仅讨论本候选  `,
      candidateText: `旧新候选 ${number}\n\n\`\`\`sql\nSELECT ${number};\n\`\`\``, sourceStatementIds: sources })).result)
    assert.equal(opened.state, 'discussion_opened')
    rounds.push(opened.discussion)
    const votes: string[] = []
    for (const seatId of ['0', '1', '2']) {
      const { grant } = await f.send({ operation: 'claim', meetingId: f.meetingId, inputVersion: 1, seatId,
        requestId: `package-${number}-${seatId}`, discussion: discussionRef(opened.discussion) })
      assert.ok(grant)
      votes.push(await answer(grant, `${body}\n第 ${number} 轮 / 席位 ${seatId}`, seatId === '2' && number < 3 ? number === 1 ? 'object' : 'abstain' : 'endorse'))
    }
    sources = [votes[0], blindAnswer]
  }
  for (let index = 0; index < 12; index++) value(await submit(`after-${index}`))
  const answered = (await f.send({ operation: 'claim-followup', meetingId: f.meetingId })).grant
  assert.ok(answered)
  await answer(answered, body + '\n末轮追问完整回答')
  f.agentIds.delete('antigravity')
  assert.equal(error(await f.send({ operation: 'claim-followup', meetingId: f.meetingId })), 'agent_unavailable')
  f.agentIds.add('antigravity')
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  await f.send({ operation: 'close', meetingId: f.meetingId, hostSummary: summary })
  f.config.configuration!.topic = '之后另存的新议题，不是闭会配置'
  f.saveConfiguration()
  const other = value((await f.send({ operation: 'create', configurationRevision: f.config.revision, requestId: 'other-meeting' })).result)
  assert.equal(other.state, 'meeting')
  await f.send({ operation: 'close', meetingId: other.meetingId, hostSummary: '别场不能混入' })
  const filename = await regularDatabase(f.dirs.state)
  const db = new sqlite.DatabaseSync(filename)
  try { db.prepare('UPDATE meetings SET summary=? WHERE id=?').run('{unreadable-other-meeting', other.meetingId) } finally { db.close() }
  const before = await readFile(filename)
  const files = await readdir(f.dirs.state)
  const businessFiles = await readdir(f.scope.root)
  const configuration = structuredClone(f.config)
  const counters = [f.changes.length, f.workers.size, f.inboxReads.length]
  const start = Date.now()
  const result = value(await f.service.readDecisionPackage(f.scope, f.meetingId))
  const data = result.package
  assert.ok(data.readAt >= start && data.readAt <= Date.now())
  assert.equal(data.meeting.meetingId, f.meetingId)
  assert.equal(data.meeting.topic, '原始议题')
  assert.equal(data.meeting.configuration.topic, '原始议题')
  assert.equal(data.meeting.hostSummary, summary)
  assert.equal(data.meeting.phase, 'stopped')
  assert.equal(data.meeting.conclusion?.outcome, 'consensus')
  assert.deepEqual(data.rounds.map(item => item.round.candidate.text), rounds.map(item => item.candidate.text))
  assert.deepEqual(data.rounds.map(item => item.conclusion?.outcome), ['disagreement', 'disagreement', 'consensus'])
  for (const [index, item] of data.rounds.entries()) {
    const history = value(await f.service.history(f.scope, f.meetingId, rounds[index].roundId))
    assert.deepEqual(item.round, history.discussion)
    assert.deepEqual(item.conclusion, history.conclusion)
    assert.deepEqual(item.budget, history.budget)
    assert.deepEqual(item.seatProgress, history.seatProgress)
    assert.equal(item.phase, history.phase)
    assert.equal(item.scopeConfirmation, `  原批准范围 ${index + 1}\n仅讨论本候选  `)
    assert.ok(item.materialStatementIds.includes(blindAnswer))
  }
  assert.deepEqual(data.statements.map(item => item.statementId), [...expected.keys()])
  for (const item of data.statements) {
    assert.equal(item.text, expected.get(item.statementId)!.text)
    assert.equal(item.suggestion, expected.get(item.statementId)!.suggestion)
    assert.ok(!('preview' in item) && !('nextOffset' in item))
    assert.ok(result.markdown.includes(item.text))
    assert.ok(result.markdown.includes(item.statementId))
  }
  assert.ok(result.markdown.includes('``````text\n' + suggestion + '\n``````'))
  assert.ok(result.markdown.includes(summary))
  assert.ok(!result.markdown.includes('实施待办') && !result.markdown.includes('不可进入完整包') && !result.markdown.includes('别场不能混入'))
  assert.deepEqual(data.followups.map(item => item.requestId), ['before-round', ...Array.from({ length: 12 }, (_, index) => `after-${index}`)])
  assert.equal(data.followups[0].candidate, undefined)
  assert.deepEqual(data.followups.slice(1).map(item => item.candidate), Array(12).fill(discussionRef(rounds[2])))
  assert.deepEqual(data.followups.map(item => item.phase), ['answered', 'answered', 'failed', ...Array(10).fill('cancelled')])
  assert.equal(data.followups[2].reason, 'agent_unavailable')
  assert.equal(data.followups[3].answerStatementId, undefined)
  assert.equal(data.followups[3].reason, 'meeting_stopped')
  for (const item of data.followups) assert.ok(result.markdown.includes(item.question))
  const client = createRefraClient({ plugin: { request: async (name, input) => {
    assert.equal(name, 'refra.decision-package.read')
    assert.deepEqual(input, { meetingId: f.meetingId })
    return { contractVersion: 1, ok: true, value: result }
  } } })
  assert.deepEqual(await client.readDecisionPackage(f.meetingId), { ok: true, value: result })
  assert.deepEqual(JSON.parse(JSON.stringify(data)).statements.map((item: { text: string }) => item.text), [...expected.values()].map(item => item.text))
  assert.deepEqual(await readFile(filename), before)
  assert.deepEqual(await readdir(f.dirs.state), files)
  assert.deepEqual(await readdir(f.scope.root), businessFiles)
  assert.deepEqual(f.config, configuration)
  assert.deepEqual([f.changes.length, f.workers.size, f.inboxReads.length], counters)
})

test('decision package rejects stopped but unclosed and includes a closed zero-vote candidate without inventing a conclusion', async t => {
  const f = await completedProposals(t)
  const opened = value((await f.send({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'no-votes', additionalCallLimit: 1, concurrencyLimit: 1, scopeConfirmation: '只批准候选评审',
    candidateText: '无人表态但必须保留的候选\n\n原文', sourceStatementIds: f.sourceStatementIds })).result)
  assert.equal(opened.state, 'discussion_opened')
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  const unclosed = await f.service.readDecisionPackage(f.scope, f.meetingId)
  assert.ok(!unclosed.ok && unclosed.error.code === 'meeting_not_closed')
  await f.send({ operation: 'close', meetingId: f.meetingId })
  const { package: data, markdown } = value(await f.service.readDecisionPackage(f.scope, f.meetingId))
  assert.equal(data.meeting.conclusion, undefined)
  assert.equal(data.meeting.hostSummary, undefined)
  assert.equal(data.rounds[0].round.candidate.text, opened.discussion.candidate.text)
  assert.equal(data.rounds[0].conclusion, undefined)
  assert.deepEqual(data.rounds[0].seatProgress.map(item => item.status), ['waiting', 'waiting', 'waiting'])
  assert.deepEqual(data.followups, [])
  assert.equal(data.statements.length, 3)
  assert.ok(markdown.includes('服务未返回正式结论。') && markdown.includes('未保存原主持总结。'))
})

test('decision package accepts a zero-dispatch closure and keeps absent optional domain records absent', async t => {
  const f = await fixture(t)
  const [closed] = await f.deliver(f.command({ operation: 'close', meetingId: f.meetingId }))
  assert.equal(value(closed.result).state, 'closed')
  const db = new sqlite.DatabaseSync(await regularDatabase(f.dirs.state))
  try { db.exec('DROP TABLE discussion_rounds; DROP TABLE discussion_votes; DROP TABLE meeting_summaries; DROP TABLE followups;') } finally { db.close() }
  const { package: data } = value(await f.service.readDecisionPackage(f.scope, f.meetingId))
  assert.deepEqual(data.rounds, [])
  assert.deepEqual(data.statements, [])
  assert.deepEqual(data.followups, [])
  assert.equal(data.meeting.conclusion, undefined)
  assert.equal(data.meeting.budget, null)
  const missing = await f.service.readDecisionPackage(f.scope, 'no-such-meeting')
  assert.ok(!missing.ok && missing.error.code === 'meeting_not_found')
})

for (const kind of ['proposal', 'discussion', 'followup'] as const) test(`decision package rejects a missing answered ${kind} body with attempt context`, async t => {
  const f = await completedProposals(t, '应完整保留的首轮提案', 5, 2, true)
  let expected: { seatId: string; attemptId?: string; roundId?: string; requestId?: string } = { seatId: '1' }
  let statementId = f.sourceStatementIds[1]
  if (kind === 'discussion') {
    const opened = value((await f.send({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
      authorizationId: 'missing-vote', additionalCallLimit: 1, concurrencyLimit: 1, scopeConfirmation: '已批准本轮',
      candidateText: '未收齐表态的候选', sourceStatementIds: f.sourceStatementIds })).result)
    assert.equal(opened.state, 'discussion_opened')
    const { grant } = await f.send({ operation: 'claim', meetingId: f.meetingId, inputVersion: 1, seatId: '1',
      requestId: 'missing-vote-claim', discussion: discussionRef(opened.discussion) })
    assert.ok(grant)
    await f.send(f.dispatch(grant))
    const answered = value((await f.send(f.report(grant, 'missing-vote-report', '已回答的讨论正文'))).result)
    assert.equal(answered.state, 'report_recorded')
    statementId = answered.statementId
    expected = { seatId: grant.seatId, attemptId: grant.attemptId, roundId: opened.discussion.roundId }
  } else if (kind === 'followup') {
    const requestId = 'missing-answer'
    value(await f.service.submitFollowup(f.scope, { meetingId: f.meetingId, inputVersion: 1,
      targetSeatId: '1', referenceStatementId: f.sourceStatementIds[0], requestId, question: '回答不能遗漏' }, async () => true))
    const { grant } = await f.send({ operation: 'claim-followup', meetingId: f.meetingId })
    assert.ok(grant)
    await f.send(f.dispatch(grant))
    const answered = value((await f.send(f.report(grant, 'missing-answer-report', '已回答的追问正文'))).result)
    assert.equal(answered.state, 'report_recorded')
    statementId = answered.statementId
    expected = { seatId: grant.seatId, attemptId: grant.attemptId, requestId }
  }
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  await f.send({ operation: 'close', meetingId: f.meetingId })
  const db = new sqlite.DatabaseSync(await regularDatabase(f.dirs.state))
  try {
    expected.attemptId ??= String(db.prepare('SELECT attempt_id FROM first_round_statements WHERE id=?').get(statementId)?.attempt_id)
    assert.equal(db.prepare('DELETE FROM first_round_statements WHERE id=?').run(statementId).changes, 1)
  } finally { db.close() }
  const result = await f.service.readDecisionPackage(f.scope, f.meetingId)
  assert.ok(!result.ok)
  assert.equal(result.error.code, 'statement_not_found')
  for (const text of [f.meetingId, expected.seatId, expected.attemptId!, expected.roundId ?? expected.requestId ?? '首轮']) assert.ok(result.error.message.includes(text), result.error.message)
  assert.ok(!('value' in result))
})

test('decision package reports the owner and stage of a missing explicit source rather than returning a partial package', async t => {
  const f = await completedProposals(t)
  const opened = value((await f.send({ operation: 'open-discussion', meetingId: f.meetingId, inputVersion: 1,
    authorizationId: 'missing-source', additionalCallLimit: 1, concurrencyLimit: 1, scopeConfirmation: '来源必须完整',
    candidateText: '来源损失不能静默降级', sourceStatementIds: f.sourceStatementIds })).result)
  assert.equal(opened.state, 'discussion_opened')
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  await f.send({ operation: 'close', meetingId: f.meetingId })
  const db = new sqlite.DatabaseSync(await regularDatabase(f.dirs.state))
  try { db.prepare('DELETE FROM first_round_statements WHERE id=?').run(f.sourceStatementIds[0]) } finally { db.close() }
  const response = await f.service.readDecisionPackage(f.scope, f.meetingId)
  assert.ok(!response.ok)
  assert.equal(response.error.code, 'statement_not_found')
  for (const text of [f.meetingId, opened.discussion.roundId, f.sourceStatementIds[0], '关联正式材料来源']) assert.ok(response.error.message.includes(text))
  assert.ok(!('value' in response))
})

test('decision package exposes read failures and vanished enumerated records without fallback or retries', async t => {
  const f = await completedProposals(t, '错误路径材料', 4, undefined, true)
  value(await f.service.submitFollowup(f.scope, { meetingId: f.meetingId, inputVersion: 1, referenceStatementId: f.sourceStatementIds[0],
    targetSeatId: '0', requestId: 'cancelled-question', question: '仍应保留的问题' }, async () => true))
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  await f.send({ operation: 'close', meetingId: f.meetingId })
  const reports: { operation: string; error: unknown }[] = []
  const reader = createHostService({ application: f.runtime, sqlite, startedAt: 0, query: async () => assert.fail('读取不应查询实时宿主'),
    changed: () => assert.fail('读取不应发布写入事件'),
    report: (operation, error) => { reports.push({ operation, error }) } })
  const missingBody = t.mock.method(FirstRound.prototype, 'statement', () => undefined)
  const missing = await reader.readDecisionPackage(f.scope, f.meetingId)
  assert.ok(!missing.ok && missing.error.code === 'statement_not_found' && missing.error.message.includes(f.sourceStatementIds[0]))
  assert.equal(missingBody.mock.callCount(), 1)
  missingBody.mock.restore()
  const missingQuestion = t.mock.method(Followups.prototype, 'read', () => undefined)
  const vanished = await reader.readDecisionPackage(f.scope, f.meetingId)
  assert.ok(!vanished.ok && vanished.error.code === 'followup_not_found' && vanished.error.message.includes('cancelled-question'))
  assert.equal(missingQuestion.mock.callCount(), 1)
  missingQuestion.mock.restore()
  const brokenBody = t.mock.method(FirstRound.prototype, 'statement', () => { throw new Error('fixture read refused') })
  const failed = await reader.readDecisionPackage(f.scope, f.meetingId)
  assert.ok(!failed.ok && failed.error.code === 'storage_unavailable')
  assert.ok(failed.error.message.includes(f.sourceStatementIds[0]) && failed.error.message.includes('完整正文和建议'))
  assert.equal(brokenBody.mock.callCount(), 1)
  brokenBody.mock.restore()
  assert.equal(reports.length, 1)
  assert.ok(reports[0].error instanceof Error && reports[0].error.cause instanceof Error)
  assert.equal(reports[0].error.cause.message, 'fixture read refused')
})

test('decision package preserves failed and never-dispatched seats without requiring nonexistent statements', async t => {
  const f = await fixture(t, { callLimit: 1, concurrencyLimit: 1 })
  const [claimed] = await f.deliver(f.command(f.claim('0')))
  assert.ok(claimed.grant)
  const [failed] = await f.deliver(f.command({ ...attempt(claimed.grant), operation: 'dispatch', exitCode: 1,
    stdout: JSON.stringify({ ok: false, error: { code: 'invalid_argument' } }), stderr: 'preflight rejected' }))
  const rejected = value(failed.result)
  assert.equal(rejected.state, 'dispatch_recorded')
  assert.equal(rejected.status, 'failed')
  await f.deliver(f.command({ operation: 'stop', meetingId: f.meetingId }))
  const [closed] = await f.deliver(f.command({ operation: 'close', meetingId: f.meetingId }))
  assert.equal(value(closed.result).state, 'closed')
  const data = value(await f.service.readDecisionPackage(f.scope, f.meetingId)).package
  assert.deepEqual(data.meeting.seatProgress.map(item => item.status), ['failed', 'waiting', 'waiting'])
  assert.deepEqual(data.statements, [])
  assert.equal(data.meeting.conclusion, undefined)
})

test('decision package treats late closed-meeting reminder receipts as read-time metadata only', async t => {
  const f = await completedProposals(t, '提醒引用原文', 4, 1, true)
  const request = { meetingId: f.meetingId, inputVersion: 1, referenceStatementId: f.sourceStatementIds[0],
    targetSeatId: '0', requestId: 'late-reminder', question: '未回答而取消，保留问题' }
  value(await f.service.submitFollowup(f.scope, request, async () => true))
  const filename = await regularDatabase(f.dirs.state)
  const db = new sqlite.DatabaseSync(filename)
  const row = db.prepare('SELECT id FROM followups WHERE request_id=?').get(request.requestId)
  db.close()
  assert.ok(row)
  const writer = new MeetingStore(sqlite, filename, f.scope)
  try { assert.equal(writer.followups.startReminder(String(row.id)), true) } finally { writer.close() }
  await f.send({ operation: 'stop', meetingId: f.meetingId })
  await f.send({ operation: 'close', meetingId: f.meetingId })
  const before = value(await f.service.readDecisionPackage(f.scope, f.meetingId))
  assert.equal(before.package.followups[0].reminder, 'pending')
  assert.equal(before.package.followups[0].phase, 'cancelled')
  const receipt = new MeetingStore(sqlite, filename, f.scope)
  try { assert.equal(receipt.followups.finishReminder({ attemptId: String(row.id), state: 'sent' }), true) } finally { receipt.close() }
  const after = value(await f.service.readDecisionPackage(f.scope, f.meetingId))
  const expected = structuredClone(before.package)
  expected.readAt = after.package.readAt
  expected.followups[0].reminder = 'sent'
  assert.deepEqual(after.package, expected)
  assert.ok(after.markdown.includes('"reminder": "sent"') && after.markdown.includes(request.question))
})
