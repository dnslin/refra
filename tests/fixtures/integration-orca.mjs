import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'

const args = process.argv.slice(2), root = process.env.INTEGRATION_PROJECT
appendFileSync(process.env.INTEGRATION_CALLS, JSON.stringify({ args, route: process.env.ORCA_FIXTURE_ROUTE }) + '\n')
if (args.length === 1 && args[0] === '--version') { console.log('1.4.277'); process.exit(0) }
const trailingFull = args.at(-1) === '--full'
assert.deepEqual(trailingFull ? args.slice(-4) : args.slice(-3), trailingFull ? ['--environment', 'local', '--json', '--full'] : ['--environment', 'local', '--json'])
const action = trailingFull ? [...args.slice(0, -4), '--full'] : args.slice(0, -3), host = 'term_fixture-host', runId = 'run_fixture'
const statePath = process.env.INTEGRATION_MODEL_STATE
const state = statePath ? JSON.parse(readFileSync(statePath, 'utf8')) : { run: null }
const save = () => { assert.ok(statePath); writeFileSync(statePath, JSON.stringify(state)) }
const scope = work => ({ meetingId: work.meetingId, inputVersion: work.inputVersion, seatId: work.seatId, attemptId: work.attemptId,
  ...(work.discussion ? { discussion: work.discussion } : {}), ...(work.followup ? { followup: work.followup } : {}) })
const appFile = path => {
  assert.ok(isAbsolute(path))
  const rel = relative(process.env.HOME, path)
  assert.ok(rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel), `Artifact outside isolated HOME: ${path}`)
  return path
}
const same = expected => JSON.stringify(action) === JSON.stringify(expected)
let result
if (same(['status'])) { console.log(readFileSync(process.env.INTEGRATION_STATUS, 'utf8')); process.exit(0) }
if (same(['worktree', 'current'])) result = { worktree: { id: 'fixture-workspace', address: { worktree: 'fixture-workspace' }, path: root, repoId: 'fixture', projectId: 'repo:fixture', hostId: 'local', isMainWorktree: true } }
else if (action[0] === 'terminal' && action[1] === 'show' && action[2] === '--terminal' && action.length === 4) {
  const handle = action[3]
  assert.ok(handle === host || (state.bridges ?? []).includes(handle), `Forbidden terminal query: ${handle}`)
  result = { terminal: { handle, incarnationId: `instance-${handle}`, executionHostId: 'local', connected: true, worktreePath: root, worktreeId: 'fixture-workspace' } }
} else if (same(['orchestration', 'run-current', '--from', host, '--full'])) result = { run: state.run }
else if (same(['orchestration', 'run-show', '--id', runId, '--full'])) { assert.ok(state.run); result = { run: state.run } }
else if (action[0] === 'orchestration' && action[1] === 'run-create') {
  assert.equal(action.length, 7)
  assert.deepEqual(action.slice(0, 5), ['orchestration', 'run-create', '--from', host, '--objective'])
  assert.equal(action[6], '--full')
  assert.equal(state.run, null, 'A fixture Run may be created only once')
  state.run = { id: runId, coordinator_handle: host, objective: action[5], legacy: 0 }
  state.runCreates = (state.runCreates ?? 0) + 1
  save()
  result = { run: state.run }
} else if (action[0] === 'orchestration' && action[1] === 'worker-start') {
  assert.equal(action.length, 13)
  assert.deepEqual(action.filter((_, i) => [0, 1, 2, 4, 6, 7, 8, 10, 12].includes(i)), ['orchestration', 'worker-start', '--from', '--spec-file', '--worktree', 'current', '--agent', '--task-title', '--full'])
  assert.equal(action[3], host)
  assert.ok(state.run)
  const work = state.expectedWork
  assert.ok(work, 'worker-start requires the actual one-use claim work')
  assert.equal(action[5], appFile(work.artifacts.specPath))
  assert.equal(readFileSync(action[5], 'utf8'), work.spec)
  assert.equal(action[9], work.agent)
  assert.equal(action[11], work.dispatchName)
  const n = (state.started ?? 0) + 1
  state.started = n
  const taskId = `task_fixture_${n}`, dispatchId = `ctx_fixture_${n}`, terminal = `term_fixture-member-${n}`
  const launch = { requested: { agent: work.agent }, effective: { agent: work.agent } }
  state.tasks ??= []; state.workers ??= {}; state.startedWork ??= {}
  state.tasks.push({ id: taskId, run_id: runId, created_by_terminal_handle: host, task_title: work.dispatchName })
  state.workers[dispatchId] = { dispatch: { id: dispatchId, taskId, runId, assigneeHandle: terminal }, worker: { agentTerminalHandle: terminal, worktreeId: 'fixture-workspace', startOptions: { agent: work.agent, launch, resolvedWorktreeId: 'fixture-workspace' } } }
  state.startedWork[dispatchId] = { work, taskId, terminal }
  state.expectedWork = null
  save()
  result = { runId, taskId, dispatchId, state: 'ready', stage: 'input_accepted', mode: { mode: 'terminal' }, launch,
    effects: [{ kind: 'terminal', role: 'agent', action: 'created', id: terminal }, { kind: 'dispatch_input', role: 'agent', id: terminal, state: 'accepted' }] }
} else if (action[0] === 'orchestration' && action[1] === 'worker-show') {
  assert.equal(action.length, 5)
  assert.deepEqual(action.slice(0, 3), ['orchestration', 'worker-show', '--dispatch']); assert.equal(action[4], '--full')
  assert.ok(state.workers?.[action[3]])
  result = state.workers[action[3]]
} else if (same(['orchestration', 'task-list', '--run', runId, '--brief', '--full'])) result = { tasks: state.tasks ?? [] }
else if (same(['orchestration', 'inbox', '--terminal', `run:${runId}`, '--run', runId, '--limit', '50', '--full'])) result = { messages: state.messages ?? [] }
else if (action[0] === 'orchestration' && action[1] === 'send') {
  assert.equal(action.length, 13)
  assert.deepEqual(action.filter((_, i) => [0, 1, 2, 4, 5, 6, 8, 10, 12].includes(i)), ['orchestration', 'send', '--from', '--to', `run:${runId}`, '--type', '--subject', '--body-file', '--full'])
  assert.ok(state.bridges?.includes(action[3]), 'Only the plugin-created bridge may remind the original host')
  assert.equal(action[7], 'status'); assert.equal(action[9], 'Refra：有待答追问')
  const body = readFileSync(appFile(action[11]), 'utf8')
  state.reminders ??= []; state.reminders.push({ from: action[3], body })
  save()
  result = state.sendUnknown ? {} : { message: { id: `msg_reminder_${state.reminders.length}`, to_handle: `run:${runId}`, run_id: runId, from_handle: action[3] } }
} else if (action[0] === 'orchestration' && action[1] === 'fixture-report') {
  // Explicitly test-only: publish a strict worker_done original, never contact a model.
  assert.equal(action.length, 5); assert.equal(action[2], '--dispatch'); assert.equal(action[4], '--full')
  const dispatchId = action[3], started = state.startedWork?.[dispatchId]
  assert.ok(started)
  const { work, taskId, terminal } = started, draft = state.nextReply
  assert.ok(draft)
  assert.equal(draft.attemptId, work.attemptId)
  const body = { ...scope(work), taskId, dispatchId,
    ...(work.followup ? { kind: 'followup', answer: draft.text }
      : work.discussion ? { kind: 'discussion', stance: draft.stance, reason: draft.text, suggestion: draft.suggestion }
        : { kind: 'proposal', proposal: draft.text }) }
  const id = `msg_answer_${state.messages?.length ?? 0}`
  state.messages ??= []
  state.messages.push({ id, run_id: runId, type: 'worker_done', from_handle: terminal, payload: JSON.stringify({ taskId, dispatchId, outcome: 'succeeded' }), body: JSON.stringify(body) })
  state.nextReply = null
  save()
  result = { messageId: id, taskId, dispatchId, ...scope(work) }
} else throw new Error(`Forbidden integration fixture CLI action: ${JSON.stringify(action)}`)
console.log(JSON.stringify({ ok: true, result }))
