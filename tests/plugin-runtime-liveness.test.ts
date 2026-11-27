import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'
import { observeRuntimeProcess } from '../src/plugin/runtime-liveness.ts'

test('production liveness default observes a fixture-owned process without terminating it', async t => {
  const child = spawn(process.execPath, ['-e', "process.stdout.write('ready\\n'); process.stdin.resume()"], { stdio: ['pipe', 'pipe', 'pipe'] })
  const exited = once(child, 'exit')
  t.after(async () => { child.stdin.end(); await exited })
  await once(child.stdout, 'data')
  assert.equal(observeRuntimeProcess(child.pid!).state, 'alive')
  let called = false
  assert.equal(observeRuntimeProcess(0, () => { called = true }).state, 'unknown')
  assert.equal(called, false, 'Invalid PIDs must not turn into process-group checks')
})

for (const [code, expected] of [['ESRCH', 'gone'], ['EPERM', 'unknown'], ['EIO', 'unknown']]) {
  test(`zero-signal ${code} is classified as ${expected} without accepting a takeover boolean`, () => {
    const result = observeRuntimeProcess(41001, (pid, signal) => {
      assert.equal(pid, 41001)
      assert.equal(signal, 0)
      throw Object.assign(new Error(`fixture syscall ${code}`), { code })
    })
    assert.equal(result.state, expected)
    if (expected === 'unknown') assert.equal(result.reason, code)
  })
}
