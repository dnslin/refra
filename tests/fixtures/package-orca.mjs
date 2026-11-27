import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const root = process.env.PACKAGE_TEST_ROOT
appendFileSync(process.env.PACKAGE_TEST_CALLS, JSON.stringify(args) + '\n')
let result
if (args.length === 1 && args[0] === '--version') {
  console.log('1.4.277')
  process.exit(0)
}
const full = args.at(-1) === '--full'
assert.deepEqual(full ? args.slice(-4) : args.slice(-3), full ? ['--environment', 'local', '--json', '--full'] : ['--environment', 'local', '--json'])
const action = full ? args.slice(0, -4) : args.slice(0, -3)
if (args[0] === 'terminal' && args[1] === 'show') {
  assert.deepEqual(action.slice(0, 3), ['terminal', 'show', '--terminal'])
  assert.equal(action.length, 4)
  const handle = args[args.indexOf('--terminal') + 1]
  if (!['term_fixture-host', 'term_fixture-bridge'].includes(handle)) throw new Error('Unexpected fixture terminal')
  result = { terminal: { handle, executionHostId: 'local', connected: true, worktreePath: process.env.PACKAGE_TEST_TERMINAL_ROOT ?? root,
    worktreeId: process.env.PACKAGE_TEST_TERMINAL_WORKSPACE ?? 'fixture-workspace', incarnationId: `instance-${handle}` } }
} else if (args[0] === 'worktree' && args[1] === 'current') {
  assert.deepEqual(action, ['worktree', 'current'])
  result = { worktree: { id: 'fixture-workspace', address: { worktree: 'fixture-workspace' }, path: root,
    projectId: 'repo:fixture', repoId: 'fixture', hostId: 'local', isMainWorktree: true } }
} else if (args[0] === 'orchestration' && args[1] === 'run-current') {
  result = { run: null }
} else if (args[0] === 'orchestration' && args[1] === 'run-show') {
  assert.deepEqual(action, ['orchestration', 'run-show', '--id', 'run_fixture', '--full'])
  result = { run: { id: 'run_fixture', coordinator_handle: 'term_fixture-host' } }
} else if (args[0] === 'orchestration' && args[1] === 'send') {
  assert.deepEqual(action, ['orchestration', 'send', '--from', 'term_fixture-bridge', '--to', 'run:run_fixture', '--type', 'status', '--subject', 'Refra：有待答追问', '--body-file', args[args.indexOf('--body-file') + 1]])
  // Capture the would-be message locally; this fixture never contacts Orca.
  const body = readFileSync(args[args.indexOf('--body-file') + 1], 'utf8')
  appendFileSync(process.env.PACKAGE_TEST_MESSAGES, JSON.stringify({ args, body }) + '\n')
  if (process.env.PACKAGE_TEST_SEND_UNKNOWN === '1') { console.log('{"ok":true}'); process.exit(0) }
  result = { message: { id: 'msg_fixture', to_handle: 'run:run_fixture', run_id: 'run_fixture', from_handle: 'term_fixture-bridge' } }
} else {
  throw new Error(`Unexpected fixture CLI action: ${args.join(' ')}`)
}
console.log(JSON.stringify({ ok: true, result }))
