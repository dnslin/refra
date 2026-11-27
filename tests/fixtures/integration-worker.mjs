import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

await assert.rejects(readFile(`${process.env.INTEGRATION_REPO}/package.json`), { code: 'ERR_ACCESS_DENIED' })
await assert.rejects(writeFile(`${process.env.INTEGRATION_PROJECT}/forbidden-write`, 'must not write'), { code: 'ERR_ACCESS_DENIED' })
assert.equal(process.env.ORCA_REFRA_CONTEXT, undefined)
const { default: activate, deactivate } = await import(pathToFileURL(`${process.env.INTEGRATION_PACKAGE}/worker.mjs`))
const handlers = new Map(), root = process.env.INTEGRATION_PROJECT
// Fixture-only clock: capture the real Worker's repeating callback; no wall-clock sleep or production test endpoint.
const manual = process.env.INTEGRATION_MANUAL_SCAN === '1', intervals = new Map()
if (manual) {
  globalThis.setInterval = (callback, _delay, ...args) => { const handle = { unref() { return this } }; intervals.set(handle, () => callback(...args)); return handle }
  globalThis.clearInterval = handle => { intervals.delete(handle) }
}
const reminders = []
const quote = value => `'${value.replaceAll("'", "'\\''")}'`
const orca = {
  grantedCapabilities: ['workspace:read', 'storage:own', 'terminal:send'],
  host: { async call(method, params) {
    if (method === 'workspace.readContext') return { workspaceId: 'fixture-workspace' }
    if (method === 'workspace.list') return { workspaces: [{ id: 'fixture-workspace', projectId: 'fixture', hostId: 'local', name: 'Fixture', path: root }], truncated: false }
    if (method === 'project.list') return { projects: [{ id: 'fixture', hostId: 'local', kind: 'git', path: root }], truncated: false }
    if (method === 'statusBar.update') return { ok: true }
    if (method === 'terminal.create') {
      assert.ok(process.env.INTEGRATION_MODEL_STATE, 'No reminder terminal is allowed in a configuration-only fixture')
      assert.equal(params.workspaceId, 'fixture-workspace')
      assert.equal(params.title, 'Refra提醒')
      const filename = / '([^']+\/job\.json)'$/.exec(params.command)?.[1]
      assert.ok(filename?.startsWith(`${process.env.HOME}/.local/state/orca-refra/`))
      const runner = join(process.env.INTEGRATION_PACKAGE, 'reminder-runner.mjs')
      assert.equal(params.command, `exec ${[await realpath(process.execPath), runner, filename].map(quote).join(' ')}`)
      const state = JSON.parse(await readFile(process.env.INTEGRATION_MODEL_STATE, 'utf8'))
      const terminalId = `term_fixture-bridge-${(state.bridges ?? []).length + 1}`
      state.bridges ??= []; state.bridges.push(terminalId)
      await writeFile(process.env.INTEGRATION_MODEL_STATE, JSON.stringify(state))
      const child = spawn(process.execPath, [runner, filename], { cwd: root, env: { ...process.env, ORCA_TERMINAL_HANDLE: terminalId }, stdio: ['ignore', 'pipe', 'pipe'] })
      let error = ''
      child.stderr.setEncoding('utf8').on('data', value => { error += value })
      child.stdout.on('data', value => { error += value })
      reminders.push(once(child, 'exit').then(([code]) => { assert.equal(code, 0, error) }))
      return { terminalId }
    }
    throw new Error(`Unexpected integration host call ${method}`)
  } },
  storage: { async get(key) { return JSON.parse(await readFile(process.env.INTEGRATION_STORAGE, 'utf8'))[key] ?? null }, async set(key, value) {
    const state = JSON.parse(await readFile(process.env.INTEGRATION_STORAGE, 'utf8')); state[key] = value; await writeFile(process.env.INTEGRATION_STORAGE, JSON.stringify(state))
  } },
  panels: { handle(name, callback) { handlers.set(name, callback); return { dispose() { handlers.delete(name) } } }, post() {} },
  events: { on() { return { dispose() {} } } },
  log(message) { console.error(JSON.stringify({ workerLog: message })) },
}
try {
  await activate(orca, async args => { assert.deepEqual(args, ['agent', 'installed']); return { agents: [{ id: 'claude', name: 'Claude', default: true }, { id: 'codex', name: 'Codex', default: false }] } }, { signalProcess(pid, signal) {
    assert.equal(signal, 0)
    const gone = JSON.parse(process.env.INTEGRATION_GONE_PIDS ?? '[]')
    if (gone.includes(pid)) throw Object.assign(new Error('fixture app exited'), { code: 'ESRCH' })
    if (process.env.INTEGRATION_PID_UNKNOWN === '1') throw Object.assign(new Error('fixture permission denied'), { code: 'EPERM' })
  } })
  console.log(JSON.stringify({ ready: true }))
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, name, input, caller = 'installation-fixture' } = JSON.parse(line)
    try {
      const context = { panel: { id: caller, surface: 'panel', contributionId: 'refra' }, signal: new AbortController().signal }
      let value
      if (name === 'fixture.scan') {
        assert.equal(manual, true)
        for (const callback of intervals.values()) callback()
        // This serial business read is a barrier after the queued scan, even when integration is inactive.
        await handlers.get('refra.configuration.read')?.(undefined, context)
        value = { callbacks: intervals.size }
      } else if (name === 'fixture.reminders') {
        await Promise.all(reminders)
        value = { count: reminders.length }
      } else if (name === 'fixture.capabilities') {
        assert.ok(Array.isArray(input))
        orca.grantedCapabilities = input
        value = { capabilities: orca.grantedCapabilities }
      } else if (name === 'fixture.deactivate') {
        const read = handlers.get('refra.integration.read')
        await deactivate()
        value = await read(undefined, context)
      } else {
        const handler = handlers.get(name)
        assert.ok(handler, `Missing handler ${name}`)
        value = await handler(input, context)
      }
      console.log(JSON.stringify({ id, value }))
    } catch (error) { console.log(JSON.stringify({ id, error: { message: error.message, code: error.code } })) }
  }
} finally { await deactivate(); await Promise.all(reminders); assert.equal(handlers.size, 0) }
