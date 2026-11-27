import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import type { ProposalWork } from '../src/shared/plugin-contract.ts'

// Test only the offline substitute's correspondence to Orca's worker-start flag contract.
test('strict Orca substitute rejects --name in current worktree and records --task-title as task_title', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-cli-contract-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const specPath = join(root, 'spec.txt'), model = join(root, 'model.json')
  const work: ProposalWork = { meetingId: 'meeting', inputVersion: 1, seatId: 'one', attemptId: 'attempt', agent: 'codex', dispatchName: 'Refra independent proposal', spec: 'exact claimed spec',
    artifacts: { specPath, stdoutPath: join(root, 'stdout.txt'), stderrPath: join(root, 'stderr.txt'), summaryPath: join(root, 'summary.txt') } }
  await writeFile(specPath, work.spec)
  await writeFile(model, JSON.stringify({ run: { id: 'run_fixture', coordinator_handle: 'term_fixture-host' }, expectedWork: work }))
  const before = await readFile(model)
  const env = { HOME: root, INTEGRATION_PROJECT: root, INTEGRATION_MODEL_STATE: model, INTEGRATION_CALLS: join(root, 'calls.jsonl') }
  const flags = ['orchestration', 'worker-start', '--from', 'term_fixture-host', '--spec-file', specPath, '--worktree', 'current', '--agent', 'codex']
  const suffix = [work.dispatchName, '--full', '--environment', 'local', '--json']
  const cli = join(import.meta.dirname, 'fixtures/integration-orca.mjs'), execute = promisify(execFile)
  await assert.rejects(execute(process.execPath, [cli, ...flags, '--name', ...suffix], { env, timeout: 2000 }))
  assert.deepEqual(await readFile(model), before, 'Invalid creation flag cannot start a fixture member or consume a claim')
  const { stdout } = await execute(process.execPath, [cli, ...flags, '--task-title', ...suffix], { env, timeout: 2000 })
  assert.equal(JSON.parse(stdout).result.state, 'ready')
  const state = JSON.parse(await readFile(model, 'utf8'))
  assert.equal(state.started, 1)
  assert.equal(state.tasks[0].task_title, work.dispatchName)
  assert.equal(state.expectedWork, null)
})
