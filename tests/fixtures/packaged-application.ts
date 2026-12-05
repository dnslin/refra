import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { TestContext } from 'node:test'
import type { PluginRequests } from 'orca'
import type { ReceiptEnvelope } from '../../src/plugin/host-protocol.ts'
import type { EntryMetadata } from '../../src/plugin/skill-entry.ts'

export const exec = promisify(execFile), repo = resolve(import.meta.dirname, '../..')
export const preparation = { topic: '完整包中的新准备配置 😀', constraints: '  保留空格\n和换行', seats: [
  { seatId: 'one', agent: 'claude', displayName: 'Claude', role: '分析' }, { seatId: 'two', agent: 'codex', displayName: 'Codex', role: '审查' },
] }
export type InstalledApplication = { state: string; application: { installationId: string; profileId: string; installationRoot: string; metadataPath: string } }
export type PackagedFixture = {
  root: string; home: string; project: string; bin: string; store: string; env: NodeJS.ProcessEnv; calls: string
  setStatus: (runtimeId: string, pid: number) => Promise<void>
  start: () => Promise<void>; stop: () => Promise<void>
  request: {
    <K extends keyof PluginRequests>(name: K, input?: unknown): Promise<PluginRequests[K]['output']>
    <T = unknown>(name: string, input?: unknown): Promise<T>
  }
  native: (operation?: string, commandId?: string) => Promise<ReceiptEnvelope>
  core: (commandId: string) => Promise<ReceiptEnvelope>; launch: (args: string[]) => Promise<ReceiptEnvelope>
  entry: () => Promise<EntryMetadata>; stderr: () => string
}
export let temporary: string, packaged: string
export async function preparePackage() {
  const base = process.env.REFRA_E2E_EVIDENCE ?? tmpdir()
  await mkdir(base, { recursive: true })
  temporary = await realpath(await mkdtemp(join(base, 'refra-worker-package-')))
  if (process.env.REFRA_TEST_PACKAGE) { packaged = await realpath(process.env.REFRA_TEST_PACKAGE); return }
  const { stdout } = await exec(process.execPath, ['scripts/build-plugin.ts', '--isolated'], { cwd: repo, timeout: 60_000 })
  const output = stdout.match(/^Orca plugin package: (.+)$/m)?.[1]
  assert.ok(output)
  packaged = join(temporary, "complete host's 空格 包")
  try { await cp(output, packaged, { recursive: true }) } finally { await rm(output, { recursive: true, force: true }) }
}
export async function disposePackage() {
  if (temporary && !process.env.REFRA_E2E_EVIDENCE) await rm(temporary, { recursive: true, force: true })
}
export async function permissions(root: string, writable: boolean): Promise<void> {
  await chmod(root, writable ? 0o700 : 0o500)
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) await permissions(path, writable)
    else await chmod(path, writable ? 0o600 : 0o400)
  }
}
export async function tree(root: string): Promise<unknown[]> {
  const result: unknown[] = []
  for (const name of (await readdir(root)).sort()) {
    const path = join(root, name), info = await lstat(path, { bigint: true })
    result.push({ name, mode: String(info.mode), mtime: String(info.mtimeNs), content: info.isDirectory() ? await tree(path) : createHash('sha256').update(await readFile(path)).digest('hex') })
  }
  return result
}
export async function fixture(t: TestContext, manualClock = false): Promise<PackagedFixture> {
  const root = await realpath(await mkdtemp(join(temporary, 'scenario-')))
  const home = join(root, 'home'), project = join(root, 'project'), bin = join(root, 'bin')
  await Promise.all([mkdir(home), mkdir(project), mkdir(bin)])
  const old = join(project, '.orca/refra-v1')
  await mkdir(join(old, 'inbox'), { recursive: true })
  await writeFile(join(old, 'meetings.sqlite'), 'old historical bytes that new code must never open')
  await writeFile(join(old, 'inbox', 'old-delivery.json'), '{"operation":"create","old":true}')
  await permissions(project, false)
  const store = join(home, 'store.json'), status = join(home, 'status.json'), calls = join(home, 'calls.jsonl')
  const oldKey = `preparation-v1-${createHash('sha256').update(JSON.stringify(['local', 'fixture', 'fixture-workspace'])).digest('hex')}`
  await writeFile(store, JSON.stringify({ [oldKey]: { revision: 999, configuration: { ...preparation, topic: 'MUST NOT READ OLD PREPARATION' } } }))
  const setStatus = (runtimeId: string, pid: number) => writeFile(status, JSON.stringify({ ok: true, result: { target: { kind: 'local' }, app: { running: true, pid }, runtime: { runtimeId, appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId } }))
  await setStatus('runtime-A', 41001)
  await symlink(process.execPath, join(bin, 'node'))
  const cli = join(bin, 'orca')
  await writeFile(cli, `#!${process.execPath}\n${await readFile(join(repo, 'tests/fixtures/integration-orca.mjs'), 'utf8')}`)
  await chmod(cli, 0o700)
  const driver = join(root, 'worker-fixture.mjs')
  await cp(join(repo, 'tests/fixtures/integration-worker.mjs'), driver)
  const flags = ['--permission', `--allow-fs-read=${temporary}`, `--allow-fs-read=${packaged}`, `--allow-fs-read=${process.execPath}`, `--allow-fs-write=${home}`, '--allow-child-process']
  const env: NodeJS.ProcessEnv = { HOME: home, PATH: bin, NODE_OPTIONS: flags.map(value => JSON.stringify(value)).join(' '), ORCA_CLI_COMMAND: cli, ORCA_TERMINAL_HANDLE: 'term_fixture-host',
    ORCA_FIXTURE_ROUTE: 'inherited-worker-route', INTEGRATION_MANUAL_SCAN: manualClock ? '1' : '0', INTEGRATION_PROJECT: project, INTEGRATION_REPO: repo, INTEGRATION_PACKAGE: packaged, INTEGRATION_STORAGE: store, INTEGRATION_STATUS: status, INTEGRATION_CALLS: calls }
  let child: ChildProcess | undefined, close: Promise<[number | null, NodeJS.Signals | null]> | undefined, stderr = '', counter = 0
  const pending = new Map<number, { name: string; resolve(value: unknown): void; reject(error: Error): void }>()
  function rejectPending(error: Error) {
    for (const waiter of pending.values()) waiter.reject(new Error(`${waiter.name}: ${error.message}`))
    pending.clear()
  }
  async function start() {
    child = spawn(process.execPath, [driver], { cwd: project, env, stdio: ['pipe', 'pipe', 'pipe'] })
    close = once(child, 'close').then(([code, signal]) => [code as number | null, signal as NodeJS.Signals | null])
    child.once('close', (code, signal) => rejectPending(new Error(`Fixture Worker exited ${code} (${signal ?? 'no signal'}): ${stderr}`)))
    child.stdin!.on('error', rejectPending)
    // The repository's configured TS library predates Promise.withResolvers.
    const ready = new Promise<void>((resolveReady, reject) => {
      const lines = createInterface({ input: child!.stdout! })
      lines.on('line', line => {
        const value = JSON.parse(line)
        if (value.ready) resolveReady()
        else { const waiter = pending.get(value.id); if (waiter) { pending.delete(value.id); value.error ? waiter.reject(new Error(value.error.message)) : waiter.resolve(value.value) } }
      })
      child!.once('error', reject)
    })
    child.stderr!.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    await Promise.race([ready, close.then(([code]) => { throw new Error(`Fixture Worker exited ${code}: ${stderr}`) })])
  }
  async function stop() {
    if (child?.exitCode === null) child.stdin!.end()
    if (close) assert.equal((await close)[0], 0, stderr)
  }
  t.after(async () => { try { await stop() } finally { await permissions(project, true) } })
  function request<T = unknown>(name: string, input?: unknown): Promise<T> {
    if (!child || child.exitCode !== null || child.signalCode !== null || child.stdin!.writableEnded) return Promise.reject(new Error(`Fixture Worker is not running: ${name}`))
    const id = ++counter
    return new Promise<T>((resolveValue, reject) => {
      pending.set(id, { name, resolve: value => resolveValue(value as T), reject })
      child!.stdin!.write(JSON.stringify({ id, name, input }) + '\n')
    })
  }
  const entry = async (): Promise<EntryMetadata> => JSON.parse(await readFile(join(home, '.agents/skills/refra/install.json'), 'utf8'))
  const launch = async (args: string[]): Promise<ReceiptEnvelope> => {
    const metadata = await entry(), [command, ...prefix] = metadata.launcherArgv
    try { return JSON.parse((await exec(command, [...prefix, ...args], { cwd: project, env, timeout: 15_000 })).stdout) }
    catch (error) {
      const cause = error as Error & { stdout?: string }
      if (cause.stdout) { try { return JSON.parse(cause.stdout) } catch { /* Preserve original transport failure below. */ } }
      throw error
    }
  }
  const native = (operation = 'configuration', commandId?: string) => launch([operation, ...(commandId ? ['--command-id', commandId] : [])])
  const core = async (commandId: string): Promise<ReceiptEnvelope> => {
    const metadata = await entry(), [command, ...args] = metadata.clientArgv
    return JSON.parse((await exec(command, [...args, 'configuration', '--command-id', commandId], { cwd: project, env: { ...env, ORCA_REFRA_CONTEXT: metadata.contextPath }, timeout: 15_000 })).stdout)
  }
  return { root, home, project, bin, store, env, calls, setStatus, start, stop, request, native, core, launch, entry, stderr: () => stderr }
}
export async function install(f: PackagedFixture): Promise<InstalledApplication> {
  const plan = await f.request<{planId:string;conflicts:string[];files:{path:string}[]}>('refra.integration.plan', { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(plan.files.map(file => file.path).sort(), [
    ...['application.json', 'entry.json', '.refra-owner.json'].map(name => join(f.home, '.local/state/orca-refra', name)),
    ...['SKILL.md', 'install.json', '.refra-owner.json'].map(name => join(f.home, '.agents/skills/refra', name)),
  ].sort())
  return f.request<{state:string;application:{installationId:string;profileId:string;installationRoot:string;metadataPath:string}}>('refra.integration.apply', { planId: plan.planId })
}
