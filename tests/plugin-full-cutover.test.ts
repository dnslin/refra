import assert from 'node:assert/strict'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { readFile, rm, symlink, watch, writeFile } from 'node:fs/promises'
import test, { after, before } from 'node:test'
import type { TestContext } from 'node:test'
import { applicationDirectories, readApplicationRuntime } from '../src/plugin/application-runtime.ts'
import type { DiscussionRef, DiscussionStance, HostReceipt, PluginResult, ProposalWork } from '../src/shared/plugin-contract.ts'
import type { ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { disposePackage, exec, fixture, install, preparation, preparePackage, tree } from './fixtures/packaged-application.ts'
import type { PackagedFixture } from './fixtures/packaged-application.ts'

before(preparePackage)
after(disposePackage)

function inside(root: string, path: string) {
  const rel = relative(root, path)
  assert.ok(isAbsolute(path) && rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel), path)
}
function accepted<S extends HostReceipt['state']>(response: ReceiptEnvelope, state: S) {
  assert.ok(response.result.ok, JSON.stringify(response))
  const value = response.result.value
  assert.equal(value.state, state, JSON.stringify(response))
  // The assertion above narrows this controlled Worker receipt; TS cannot relate the generic state to Extract.
  return value as Extract<HostReceipt, { state: S }>
}
function granted(response: ReceiptEnvelope) {
  const value = accepted(response, 'claimed')
  assert.ok(value.executionGranted)
  return value.work
}
function pluginValue<T>(result: PluginResult<T>) {
  assert.ok(result.ok, JSON.stringify(result))
  return result.value
}
function rejected(response: ReceiptEnvelope, code: string) {
  assert.ok(!response.result.ok, JSON.stringify(response))
  assert.equal(response.result.error.code, code)
}
function candidateArgs(ref: DiscussionRef | undefined) {
  return ref ? ['--round-id', ref.roundId, '--candidate-id', ref.candidateId, '--candidate-revision', String(ref.candidateRevision)] : []
}
function workArgs(work: ProposalWork) {
  return ['--meeting-id', work.meetingId, '--input-version', String(work.inputVersion), '--seat-id', work.seatId, '--attempt-id', work.attemptId,
    ...candidateArgs(work.discussion ?? work.followup?.candidate), ...(work.followup ? ['--followup-request-id', work.followup.requestId, '--reference-statement-id', work.followup.referenceStatementId] : [])]
}

async function scenario(t: TestContext, seatCount = 3, callLimit = 10, concurrencyLimit = 2,
  watchInbox: (path: string, options: { signal: AbortSignal }) => AsyncIterable<{ filename: string | null }> = watch) {
  const controller = new AbortController()
  let scan: Promise<void> | undefined
  // Node runs after hooks in registration order: drain the listener before fixture(t) closes its Worker.
  t.after(async () => { controller.abort(); await scan })
  const f = await fixture(t, true), original = await tree(f.project)
  const modelPath = join(f.home, 'model-state.json')
  await writeFile(modelPath, JSON.stringify({ run: null }))
  f.env.INTEGRATION_MODEL_STATE = modelPath
  const model = async () => JSON.parse(await readFile(modelPath, 'utf8'))
  const changeModel = async (patch: Record<string, unknown>) => writeFile(modelPath, JSON.stringify({ ...await model(), ...patch }))
  await f.start()
  const installed = await install(f)
  assert.equal(installed.state, 'ready')
  const application = installed.application
  const config = pluginValue(await f.request('refra.configuration.read'))
  assert.equal(config.revision, 0)
  assert.equal(config.configuration, null)
  const seats = seatCount === 3 ? [...preparation.seats, { ...preparation.seats[0]!, seatId: 'three', displayName: '第三席', role: '独立反方' }] : preparation.seats
  assert.equal((await f.request('refra.configuration.save', { project: config.project, expectedRevision: 0, configuration: { ...preparation, maxDiscussionRounds: 2, seats } })).ok, true)
  const runtime = await readApplicationRuntime(application.metadataPath)
  const dirs = await applicationDirectories(runtime, { root: f.project, projectId: 'repo:fixture', workspaceId: 'fixture-workspace' }, true)
  assert.ok(dirs)
  const deliveries = watchInbox(dirs.inbox, { signal: controller.signal })
  scan = (async () => {
    try {
      for await (const event of deliveries) if (typeof event.filename === 'string' && event.filename.endsWith('.json')) await f.request('fixture.scan')
    } catch (error) { if ((error as Error).name !== 'AbortError') throw error }
  })()
  let sequence = 0
  const receipts: unknown[] = []
  const call = async (args: string[], commandId = `e2e-${++sequence}`) => {
    const response = await f.launch([...args, '--command-id', commandId])
    receipts.push({ args, response })
    return response
  }
  const fakeOrca = async (args: string[]) => JSON.parse((await exec(f.env.ORCA_CLI_COMMAND!, [...args, '--environment', 'local', '--json'], { cwd: f.project, env: f.env, timeout: 4000 })).stdout)
  const create = () => call(['create', '--revision', '1', '--request-id', 'create-original', '--call-limit', String(callLimit), '--concurrency-limit', String(concurrencyLimit), '--allow-followups'], 'create-original')
  const claim = async (meetingId: string, seatId: string, ref?: DiscussionRef, requestId = `claim-${seatId}-${ref?.candidateRevision ?? 0}`) => call(['claim', '--meeting-id', meetingId, '--input-version', '1', '--seat-id', seatId, '--request-id', requestId, ...candidateArgs(ref)])
  const launch = async (work: ProposalWork) => {
    assert.ok(work.artifacts)
    for (const path of Object.values(work.artifacts)) inside(application.installationRoot, path)
    assert.equal(await readFile(work.artifacts.specPath, 'utf8'), work.spec)
    await changeModel({ expectedWork: work })
    const response = await fakeOrca(['orchestration', 'worker-start', '--from', 'term_fixture-host', '--spec-file', work.artifacts.specPath, '--worktree', 'current', '--agent', work.agent, '--task-title', work.dispatchName, '--full'])
    await writeFile(work.artifacts.stdoutPath, JSON.stringify(response))
    await writeFile(work.artifacts.stderrPath, '')
    assert.equal(accepted(await call(['dispatch', ...workArgs(work), '--exit-code', '0', '--stdout', work.artifacts.stdoutPath, '--stderr', work.artifacts.stderrPath]), 'dispatch_recorded').status, 'dispatched')
    return response.result
  }
  const report = async (work: ProposalWork, launchResult: { dispatchId: string }, text: string, stance: DiscussionStance = 'endorse') => {
    await changeModel({ nextReply: { attemptId: work.attemptId, text, stance, suggestion: '可核验的候选修订建议' } })
    const originalMessage = (await fakeOrca(['orchestration', 'fixture-report', '--dispatch', launchResult.dispatchId, '--full'])).result
    const response = accepted(await call(['report', ...workArgs(work), '--task-id', originalMessage.taskId, '--dispatch-id', originalMessage.dispatchId, '--message-id', originalMessage.messageId]), 'report_recorded')
    return response.statementId
  }
  const finish = async (details: Record<string, unknown>) => {
    assert.deepEqual(await tree(f.project), original)
    assert.doesNotMatch(f.stderr(), /处理主持命令失败|SQLITE_NOTADB|扫描应用.*失败/)
    const state = await model()
    const calls = (await readFile(f.calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
    assert.ok(calls.every(item => item.route === 'inherited-worker-route' || item.route === undefined))
    assert.ok(calls.every(item => !['terminal', 'send'].every((value, i) => item.args[i] === value)), 'Never inject a command into a host/member terminal')
    await writeFile(join(application.installationRoot, 'acceptance-evidence.json'), JSON.stringify({ simulation: true, projectBefore: original, projectAfter: await tree(f.project), receipts, model: state, details }, null, 2))
  }
  return { ...f, application, dirs, model, changeModel, call, create, claim, launch, report, finish, seats }
}

test('complete package: listener cleanup drains before the Worker closes', { timeout: 10_000 }, async t => {
  const hooks: Array<(context: TestContext) => unknown> = []
  const registration = t.mock.method(t, 'after', (hook: (context: TestContext) => unknown) => { hooks.push(hook) })
  let releaseEvent!: () => void, releaseDrain!: () => void, draining!: () => void
  // The project's ES2022 library does not declare Promise.withResolvers.
  const event = new Promise<void>(resolve => { releaseEvent = resolve })
  const drain = new Promise<void>(resolve => { releaseDrain = resolve })
  const startedDraining = new Promise<void>(resolve => { draining = resolve })
  const controlledWatch = async function* (_path: string, { signal }: { signal: AbortSignal }) {
    signal.addEventListener('abort', releaseEvent, { once: true })
    try {
      await event
      if (!signal.aborted) yield { filename: 'queued.txt' }
    } finally {
      draining()
      await drain
    }
  }
  let f: Pick<PackagedFixture, 'request'>
  try { f = await scenario(t, 2, 3, 1, controlledWatch) } finally {
    registration.mock.restore()
    t.after(async () => {
      releaseEvent()
      releaseDrain()
      while (hooks.length) await hooks.shift()!(t)
    })
  }
  const firstCleanup = hooks.shift()!(t)
  releaseEvent()
  try {
    await startedDraining
    // The real Worker must still answer while a queued listener callback is draining.
    assert.equal((await f.request<{ callbacks: number }>('fixture.scan')).callbacks, 1)
  } finally {
    releaseDrain()
    await firstCleanup
  }
  while (hooks.length) await hooks.shift()!(t)
})

test('complete package: failed listener setup still aborts and closes its Worker', { timeout: 10_000 }, async t => {
  const hooks: Array<(context: TestContext) => unknown> = []
  const registration = t.mock.method(t, 'after', (hook: (context: TestContext) => unknown) => { hooks.push(hook) })
  let signal: AbortSignal | undefined
  const failedWatch = (_path: string, options: { signal: AbortSignal }): never => {
    signal = options.signal
    throw new Error('listener setup failed')
  }
  try {
    await assert.rejects(scenario(t, 2, 3, 1, failedWatch), /listener setup failed/)
  } finally {
    registration.mock.restore()
    t.after(async () => { while (hooks.length) await hooks.shift()!(t) })
  }
  while (hooks.length) await hooks.shift()!(t)
  assert.equal(signal?.aborted, true)
})

// All model operations below are the strict local fixture's receipts and original messages, not live Orca workers.
test('complete package: one install -> independent proposals -> versioned dissent/consensus -> targeted followup -> new history', { timeout: 60_000 }, async t => {
  const f = await scenario(t)
  rejected(await f.call(['create', '--revision', '99', '--request-id', 'stale-create', '--call-limit', '10', '--concurrency-limit', '2']), 'revision_conflict')
  assert.equal((await f.model()).run, null)
  const meeting = accepted(await f.create(), 'meeting'), meetingId = meeting.meetingId
  assert.equal((await f.model()).runCreates, 1)
  const proposals: string[] = [], blindTexts: string[] = []
  let last!: ProposalWork
  for (const seat of f.seats) {
    const work = granted(await f.claim(meetingId, seat.seatId))
    for (const text of blindTexts) assert.ok(!work.spec.includes(text), 'Independent proposals cannot see prior answers')
    const launch = await f.launch(work)
    const text = `独立提案-${seat.seatId}-仅供之后交叉讨论`
    proposals.push(await f.report(work, launch, text))
    blindTexts.push(text)
    last = work
  }
  assert.equal(accepted(await f.call(['status']), 'meeting').phase, 'proposals_complete')
  const candidatePath = join(dirname(last.artifacts!.specPath), 'candidate.txt')
  inside(f.application.installationRoot, candidatePath)
  await writeFile(candidatePath, '候选方案第一版，包含三席独立来源')
  const opened = accepted(await f.call(['open-discussion', '--meeting-id', meetingId, '--input-version', '1', '--authorization-id', 'discussion-one', '--allocate-call-limit', '3', '--concurrency-limit', '2', '--confirm-scope', '确认原十次总预算内三席交叉讨论', '--candidate', candidatePath, '--sources', proposals.join(',')]), 'discussion_opened')
  const ref: DiscussionRef = { roundId: opened.discussion.roundId, candidateId: opened.discussion.candidate.candidateId, candidateRevision: opened.discussion.candidate.revision }
  assert.equal(ref.candidateRevision, 1)
  const vote = granted(await f.claim(meetingId, 'one', ref))
  assert.match(vote.spec, /候选方案第一版/)
  for (const text of blindTexts) assert.ok(vote.spec.includes(text))
  const voteLaunch = await f.launch(vote)
  const question = { meetingId, inputVersion: 1, referenceStatementId: proposals[0], targetSeatId: 'three', requestId: 'user-original-question', question: '点名第三席：请只解释第一席的这条引用，不要重新投票。' }
  const queued = await f.request('refra.followup.submit', question)
  assert.equal(pluginValue(queued).phase, 'queued')
  assert.deepEqual(await f.request('refra.followup.submit', question), queued)
  accepted(await f.call(['claim-followup', '--meeting-id', meetingId]), 'no_work')
  rejected(await f.claim(meetingId, 'two', ref), 'followup_pending')
  await f.report(vote, voteLaunch, '反对第一版：具体失败条件尚未解决', 'object')
  await f.request('fixture.scan')
  await f.request('fixture.reminders')
  await f.request('fixture.scan')
  assert.equal(pluginValue(await f.request('refra.followup.read', { meetingId, requestId: question.requestId })).reminder, 'sent')
  const reminderState = await f.model()
  assert.equal(reminderState.bridges.length, 1)
  assert.equal(reminderState.reminders.length, 1)
  assert.match(reminderState.reminders[0].body, /已安装的 refra 技能.*requestId=user-original-question/)
  assert.doesNotMatch(reminderState.reminders[0].body, /HOST|点名第三席|worker-start/)
  const claims = await Promise.all([f.call(['claim-followup', '--meeting-id', meetingId]), f.call(['claim-followup', '--meeting-id', meetingId])])
  const works = claims.flatMap(response => {
    assert.ok(response.result.ok)
    const value = response.result.value
    return value.state === 'claimed' && value.executionGranted ? [value.work] : []
  })
  assert.equal(works.length, 1)
  const followup = works[0]!
  assert.equal(followup.seatId, 'three')
  assert.equal(followup.followup!.requestId, question.requestId)
  assert.deepEqual(followup.followup!.candidate, ref)
  assert.match(followup.spec, /独立提案-one-仅供之后交叉讨论/)
  assert.doesNotMatch(followup.spec, /独立提案-two-仅供之后交叉讨论/)
  const roundBefore = accepted(await f.call(['status']), 'meeting')
  const answerId = await f.report(followup, await f.launch(followup), '定向说明：我赞成这条解释，但此回答不是投票。')
  const roundAfter = accepted(await f.call(['status']), 'meeting')
  assert.equal(roundAfter.answeredCount, roundBefore.answeredCount)
  assert.equal(roundAfter.discussion!.roundNumber, roundBefore.discussion!.roundNumber)
  assert.equal(pluginValue(await f.request('refra.followup.read', { meetingId, requestId: question.requestId })).answerStatementId, answerId)
  for (const seatId of ['two', 'three']) {
    const work = granted(await f.claim(meetingId, seatId, ref))
    await f.report(work, await f.launch(work), `支持第一版-${seatId}`, 'endorse')
  }
  const dissent = accepted(await f.call(['status']), 'meeting')
  assert.equal(dissent.phase, 'disagreement')
  assert.equal(dissent.conclusion!.outcome, 'disagreement', 'Two endorsements and one objection are never consensus')
  assert.equal(dissent.answeredCount, 3)
  await writeFile(candidatePath, '候选方案第二版：明确补上失败条件')
  const revised = accepted(await f.call(['open-discussion', '--meeting-id', meetingId, '--input-version', '1', '--authorization-id', 'discussion-two', '--allocate-call-limit', '3', '--concurrency-limit', '2', '--confirm-scope', '确认原十次总预算剩余三次用于第二版', '--candidate', candidatePath, '--sources', [...proposals, answerId].join(',')]), 'discussion_opened')
  const ref2: DiscussionRef = { roundId: revised.discussion.roundId, candidateId: revised.discussion.candidate.candidateId, candidateRevision: revised.discussion.candidate.revision }
  assert.equal(ref2.candidateRevision, 2)
  rejected(await f.claim(meetingId, 'one', ref, 'stale-candidate'), 'discussion_mismatch')
  for (const seat of f.seats) {
    const work = granted(await f.claim(meetingId, seat.seatId, ref2))
    await f.report(work, await f.launch(work), `明确认可第二版-${seat.seatId}`, 'endorse')
    last = work
  }
  const consensus = accepted(await f.call(['status']), 'meeting')
  assert.equal(consensus.phase, 'consensus')
  assert.equal(consensus.conclusion!.outcome, 'consensus')
  assert.equal(consensus.budget!.reservedCount, 10)
  assert.equal(consensus.budget!.callLimit, 10)
  assert.equal(consensus.discussion!.roundNumber, 2)
  const exhausted = await f.request('refra.followup.submit', { ...question, requestId: 'over-budget' })
  assert.ok(!exhausted.ok && exhausted.error.code === 'budget_exhausted')
  const oldRound = accepted(await f.call(['history', '--meeting-id', meetingId, '--round-id', ref.roundId]), 'history')
  assert.equal(oldRound.conclusion!.outcome, 'disagreement')
  const summaryPath = last.artifacts!.summaryPath
  await writeFile(summaryPath, '主持总结：保留第一版分歧与第二版严格全员认可；定向追问不投票。')
  accepted(await f.call(['stop', '--meeting-id', meetingId]), 'stopped')
  accepted(await f.call(['close', '--meeting-id', meetingId, '--summary', summaryPath]), 'closed')
  const history = pluginValue(await f.request('refra.history.list', {}))
  assert.equal(history.items[0]!.meetingId, meetingId)
  const detail = pluginValue(await f.request('refra.meeting.read', { meetingId }))
  assert.match(detail.hostSummary!, /严格全员认可/)
  const statements = accepted(await f.call(['statements', '--meeting-id', meetingId]), 'statements')
  const answer = statements.items.find(item => item.statementId === answerId)
  assert.ok(answer?.kind === 'followup_answer')
  assert.equal(answer.seatId, 'three')
  assert.equal(answer.referenceStatementId, proposals[0])
  assert.equal((await f.model()).started, 10)
  assert.equal((await f.model()).runCreates, 1)
  await f.finish({ meetingId, firstRound: '2 endorse + 1 object -> disagreement', secondRound: '3 endorse -> consensus', answerId, budget: consensus.budget })
})

test('complete package: concurrency and original unknown IDs never reauthorize or relaunch', { timeout: 30_000 }, async t => {
  const f = await scenario(t, 2, 3, 1)
  const meetingId = accepted(await f.create(), 'meeting').meetingId
  const first = await f.claim(meetingId, 'one', undefined, 'stable-original-request')
  const work = granted(first)
  rejected(await f.claim(meetingId, 'two'), 'concurrency_limit')
  await f.changeModel({ expectedWork: work })
  // Simulate a lost worker-start result with a real fixture launch but no trusted dispatch receipt.
  const response = await exec(f.env.ORCA_CLI_COMMAND!, ['orchestration', 'worker-start', '--from', 'term_fixture-host', '--spec-file', work.artifacts!.specPath, '--worktree', 'current', '--agent', work.agent, '--task-title', work.dispatchName, '--full', '--environment', 'local', '--json'], { cwd: f.project, env: f.env, timeout: 4000 })
  assert.equal(JSON.parse(response.stdout).ok, true)
  assert.equal(accepted(await f.call(['dispatch', ...workArgs(work), '--exit-code', 'unknown']), 'dispatch_recorded').status, 'unknown')
  const replay = accepted(await f.call(['receipt'], first.commandId), 'claimed')
  assert.equal(replay.executionGranted, false)
  assert.ok(!('work' in replay))
  const sameRequest = accepted(await f.claim(meetingId, 'one', undefined, 'stable-original-request'), 'claimed')
  assert.equal(sameRequest.executionGranted, false)
  assert.ok(!('work' in sameRequest))
  assert.equal(accepted(await f.call(['status']), 'meeting').budget!.reservedCount, 1)
  assert.equal((await f.model()).started, 1)
  rejected(await f.call(['receipt'], 'not-confirmed-original-id'), 'receipt_pending')
  assert.equal((await f.model()).started, 1)
  accepted(await f.call(['stop', '--meeting-id', meetingId]), 'stopped')
  await f.finish({ meetingId, originalRequest: 'stable-original-request', dispatch: 'unknown', reauthorization: false, starts: 1 })
})

test('complete package: missing permission, unavailable runtime, unknown reminder and disabled integration preserve pending work', { timeout: 30_000 }, async t => {
  const f = await scenario(t, 2, 3, 1)
  const meetingId = accepted(await f.create(), 'meeting').meetingId
  const sources: string[] = []
  for (const seat of f.seats) {
    const work = granted(await f.claim(meetingId, seat.seatId))
    sources.push(await f.report(work, await f.launch(work), `仅供追问引用-${seat.seatId}`))
  }
  const target = { meetingId, inputVersion: 1, referenceStatementId: sources[0]!, targetSeatId: 'two' }
  const question = { ...target, requestId: 'unknown-original-question', question: '只提醒原主持，不重新授预算。' }
  await f.request('fixture.capabilities', ['workspace:read', 'storage:own'])
  const capability = pluginValue(await f.request('refra.followup.capability', target))
  assert.ok(!capability.enabled && capability.reason === 'permission_required')
  const denied = await f.request('refra.followup.submit', question)
  assert.ok(!denied.ok && denied.error.code === 'permission_required')
  assert.equal((await f.model()).bridges, undefined)
  await f.request('fixture.capabilities', ['workspace:read', 'storage:own', 'terminal:send'])
  await rm(join(f.bin, 'node'))
  const unavailable = pluginValue(await f.request('refra.followup.capability', target))
  assert.ok(!unavailable.enabled && unavailable.reason === 'reminder_unavailable')
  await symlink(process.execPath, join(f.bin, 'node'))
  await f.changeModel({ sendUnknown: true })
  assert.equal(pluginValue(await f.request('refra.followup.submit', question)).phase, 'queued')
  await f.request('fixture.scan')
  await f.request('fixture.reminders')
  await f.request('fixture.scan')
  assert.equal(pluginValue(await f.request('refra.followup.read', question)).reminder, 'unknown')
  await f.request('refra.followup.submit', question)
  await f.request('fixture.scan')
  assert.equal((await f.model()).bridges.length, 1)
  assert.equal((await f.model()).reminders.length, 1)
  const state = JSON.parse(await readFile(f.store, 'utf8'))
  state['refra.integration.authorization.v1'].enabled = false
  await writeFile(f.store, JSON.stringify(state))
  await f.request('refra.integration.plan', { operation: 'install' })
  assert.equal((await f.request('refra.integration.read')).mode, 'inactive')
  const disabled = await f.request('refra.followup.capability', target)
  assert.ok(!disabled.ok && disabled.error.code === 'integration_required')
  assert.equal((await f.model()).started, 2)
  await f.finish({ meetingId, missingPermission: 'permission_required', runtime: 'reminder_unavailable', reminder: 'unknown without resend', disabled: 'inactive', memberStarts: 2 })
})
