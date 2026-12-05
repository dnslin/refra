import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import test, { after, before } from 'node:test'
import type { TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { applicationDirectories } from '../src/plugin/application-runtime.ts'
import { executeNative, executable, processEnvironment } from '../src/plugin/native-process.ts'
import { loadIntegrationResources, queryIntegrationCli } from '../src/plugin/integration-resources.ts'
import { deliveryName, publishDelivery } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'
import type { IntegrationPlanView } from '../src/shared/integration-contract.ts'
import type { IntegrationState } from '../src/plugin/worker-integration.ts'
import { readOwnedFile } from '../src/plugin/skill-entry.ts'
import type { EntryMetadata } from '../src/plugin/skill-entry.ts'
import { contractVersion } from '../src/shared/plugin-contract.ts'
import type { FollowupCapability, FollowupList, PluginResult } from '../src/shared/plugin-contract.ts'
import { getReminderRuntime } from '../src/plugin/reminder-runtime.ts'
import { sqliteFilename } from '../src/plugin/local-paths.ts'
import { assertApplicationIdle } from '../src/plugin/host-service.ts'

assert.equal(process.platform, 'win32', 'This native suite must run on real Windows; it is not part of the POSIX suite.')
assert.ok(process.env.REFRA_TEST_PACKAGE, 'Build the complete package before native Windows verification.')
assert.ok(process.env.REFRA_WINDOWS_CLI_FIXTURE, 'Compile tests/fixtures/windows-orca.cs to a real executable first.')
const exec = promisify(execFile)
const authorizationKey = 'refra.integration.authorization.v1'
const publicArgs = (args: string[]) => [...args, '--environment', 'local', '--json'].join('\u001f')
let temporary: string, packaged: string
let activate: (orca: unknown, query: unknown, dependencies: unknown) => Promise<unknown>, deactivate: () => Promise<void>
before(async () => {
  const runnerTemp = process.env.RUNNER_TEMP
  assert.ok(runnerTemp && isAbsolute(runnerTemp), 'Native CI requires its isolated RUNNER_TEMP, not the real user Temp.')
  temporary = await realpath(await mkdtemp(join(runnerTemp, 'refra-windows-')))
  packaged = join(temporary, "插件 package's 空格 & (原生)")
  await cp(process.env.REFRA_TEST_PACKAGE!, packaged, { recursive: true })
  assert.ok(!(await readdir(packaged)).includes('node_modules'))
  const worker = await import(pathToFileURL(join(packaged, 'worker.mjs')).href)
  activate = worker.default; deactivate = worker.deactivate
})
after(async () => { await deactivate?.(); if (temporary) await rm(temporary, { recursive: true, force: true }) })

async function directorySnapshot(directory: string): Promise<unknown[]> {
  const rows: unknown[] = []
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name))) {
    const path = join(directory, entry.name)
    rows.push({ name: entry.name, content: entry.isDirectory() ? await directorySnapshot(path) : await readFile(path) })
  }
  return rows
}

async function diagnoseDatabase(t: TestContext, filename: string) {
  const parent = dirname(filename), parentInfo = await lstat(parent)
  t.diagnostic(JSON.stringify({ database: filename, length: filename.length, sqliteFilename: sqliteFilename(filename), parent, parentDirectory: parentInfo.isDirectory() }))
  assert.ok(parentInfo.isDirectory(), `SQLite parent is not a directory: ${parent}`)
}

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(temporary, 'case-')))
  const home = join(root, "用户 home's 中文 & (profile)"), project = join(root, '业务 project'), bin = join(root, '程序 bin 中文 & (x)')
  await Promise.all([mkdir(home), mkdir(project), mkdir(bin)])
  await copyFile(process.execPath, join(bin, 'node.exe'))
  const cli = join(bin, 'orca.exe')
  await copyFile(process.env.REFRA_WINDOWS_CLI_FIXTURE!, cli)
  const responsesPath = join(root, 'responses.json')
  const publicStatus = { ok: true, result: { target: { kind: 'local' }, app: { running: true, pid: process.pid }, runtime: { runtimeId: 'windows-runtime', appVersion: '1.4.287', reachable: true } }, _meta: { runtimeId: 'windows-runtime' } }
  const terminal = { handle: 'term_windows-host', executionHostId: 'local', connected: true, orphaned: false,
    incarnationId: 'windows-incarnation', worktreePath: project, worktreeId: 'windows-workspace' }
  const worktree = { id: 'windows-workspace', address: { worktree: 'windows-workspace' }, repoId: 'windows-project', projectId: 'repo:windows-project', hostId: 'local', isMainWorktree: true, path: project }
  const responses: Record<string, unknown> = {
    [publicArgs(['status'])]: publicStatus,
    [publicArgs(['terminal', 'show', '--terminal', terminal.handle])]: { ok: true, result: { terminal } },
    [publicArgs(['worktree', 'current'])]: { ok: true, result: { worktree } },
  }
  await writeFile(responsesPath, JSON.stringify(responses))
  const system = join(root, 'isolated-windows-system')
  const appData = join(system, 'Roaming'), localAppData = join(system, 'Local'), temp = join(system, 'Temp')
  await Promise.all([mkdir(appData, { recursive: true }), mkdir(localAppData, { recursive: true }), mkdir(temp, { recursive: true })])
  const env: NodeJS.ProcessEnv = { Path: bin, PathExt: '.CMD;.eXe;.COM', USERPROFILE: home, SystemRoot: process.env.SystemRoot,
    APPDATA: appData, LOCALAPPDATA: localAppData, TEMP: temp, TMP: temp,
    ORCA_CLI_COMMAND: cli, ORCA_TERMINAL_HANDLE: terminal.handle, REFRA_WINDOWS_RESPONSES: responsesPath }
  // This exe is only CLR + the synthetic serializer, with no Refra code or install/query command.
  // Observe its standalone initialization before asserting the product's pre-approval zero-write boundary.
  assert.deepEqual(await directorySnapshot(home), [])
  const baseline = await executeNative(cli, ['fixture-args', 'runtime-baseline'], { env, timeout: 3000 })
  assert.deepEqual(JSON.parse(baseline.stdout), ['fixture-args', 'runtime-baseline'])
  const homeBefore = await directorySnapshot(home)
  t.diagnostic(JSON.stringify({ standaloneRuntime: cli, userProfile: home, appData, localAppData, temp,
    runtimeCreatedPaths: await readdir(home, { recursive: true }) }))
  const handlers = new Map<string, (input: unknown, context: unknown) => Promise<unknown>>()
  const data = new Map<string, unknown>()
  const logs: string[] = []
  const orca = {
    grantedCapabilities: ['workspace:read', 'storage:own', 'terminal:send'],
    host: { async call(method: string) {
      if (method === 'workspace.readContext') return { workspaceId: 'windows-workspace' }
      if (method === 'workspace.list') return { workspaces: [{ id: 'windows-workspace', projectId: 'windows-project', hostId: 'local', path: project }], truncated: false }
      if (method === 'project.list') return { projects: [{ id: 'windows-project', hostId: 'local', kind: 'git', path: project }], truncated: false }
      if (method === 'statusBar.update') return { ok: true }
      throw new Error(`Unexpected host call: ${method}`)
    } },
    storage: { async get(key: string) { return data.get(key) ?? null }, async set(key: string, value: unknown) { data.set(key, structuredClone(value)) } },
    panels: { handle(name: string, handler: (input: unknown, context: unknown) => Promise<unknown>) { handlers.set(name, handler); return { dispose() { handlers.delete(name) } } }, post() {} },
    events: { on() { return { dispose() {} } } }, log(message: string) { logs.push(message); t.diagnostic(message) },
  }
  // Cover the test process too: SQLite temporary databases must not use the runner's real user Temp.
  const systemKeys = ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP'] as const
  const originalSystem = systemKeys.map(key => [key, process.env[key]] as const)
  for (const key of systemKeys) process.env[key] = env[key]!
  t.after(async () => {
    try { await deactivate() } finally {
      for (const [key, value] of originalSystem) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value
      }
    }
  })
  assert.equal(homedir(), home)
  const start = () => activate(orca, async (args: string[]) => {
    assert.deepEqual(args, ['agent', 'installed'])
    return { agents: [{ id: 'claude', name: 'Claude', default: true }, { id: 'codex', name: 'Codex', default: false }] }
  }, { env, workerURL: pathToFileURL(join(packaged, 'worker.mjs')).href })
  async function request<T>(name: string, input?: unknown): Promise<T> {
    const handler = handlers.get(name)
    assert.ok(handler, name)
    return await handler(input, { panel: { id: 'windows-panel', contributionId: 'refra', surface: 'panel' }, signal: new AbortController().signal }) as T
  }
  const plan = () => request<IntegrationPlanView>('refra.integration.plan', { operation: 'install' })
  async function install() {
    const preview = await plan()
    assert.deepEqual(preview.conflicts, [])
    const result = await request<IntegrationState>('refra.integration.apply', { planId: preview.planId })
    assert.equal(result.state, 'ready', JSON.stringify({ result, logs })); assert.ok(result.application, JSON.stringify(result))
    return result.application
  }
  return { root, home, homeBefore, logs, project, bin, cli, env, responses, responsesPath, data, start, request, plan, install, terminal, worktree }
}

test('native Windows executable lookup honors Path/PATHEXT and preserves every argv without a shell', async t => {
  const f = await fixture(t)
  const standaloneProfile = join(f.root, 'standalone-clr-profile')
  await mkdir(standaloneProfile)
  const standaloneEnv = { ...f.env, USERPROFILE: standaloneProfile,
    APPDATA: join(standaloneProfile, 'AppData', 'Roaming'), LOCALAPPDATA: join(standaloneProfile, 'AppData', 'Local') }
  const standalone = await executeNative(f.cli, ['fixture-args', 'no-refra-in-this-process'], { env: standaloneEnv, timeout: 3000 })
  assert.deepEqual(JSON.parse(standalone.stdout), ['fixture-args', 'no-refra-in-this-process'])
  t.diagnostic(JSON.stringify({ standaloneRuntimeOnly: f.cli, profile: standaloneProfile,
    runtimeCreatedPaths: await readdir(standaloneProfile, { recursive: true }) }))
  assert.deepEqual(await directorySnapshot(f.home), f.homeBefore)
  assert.equal(f.data.size, 0)
  const env = { ...f.env }; delete env.ORCA_CLI_COMMAND
  assert.equal(await executable('orca', env), await realpath(f.cli))
  assert.equal(await executable(f.cli.toUpperCase().replaceAll('\\', '/'), env), await realpath(f.cli))
  const args = ['fixture-args', '', '中文 空格', 'a"b', 'C:\\ends with space\\', '&|<>^()%PATH%!X!', "single'quote", 'line one\r\nline two', '\\"quoted\\']
  const result = await executeNative(f.cli, args, { env, timeout: 3000 })
  assert.deepEqual(JSON.parse(result.stdout), args)
  const queried = await queryIntegrationCli(env, ['fixture-args', ...args.slice(1)])
  assert.deepEqual(queried, [...args, '--environment', 'local', '--json'])
  const normalized = processEnvironment({ Path: 'second', PATH: f.bin, path: 'third', Orca_Cli_Command: f.cli })
  assert.equal(normalized.PATH, f.bin)
  assert.equal(normalized.ORCA_CLI_COMMAND, f.cli)
  assert.equal(Object.keys(normalized).filter(key => key.toLowerCase() === 'path').length, 1)
  await writeFile(join(f.bin, 'orca.cmd'), '@echo must-not-run')
  await assert.rejects(executable(join(f.bin, 'orca.cmd'), env), /原生.*\.exe.*\.com/)
  await assert.rejects(executable('orca', { ...env, PathExt: '.CMD;.BAT' }), /找不到可执行程序/)
  await assert.rejects(executeNative(f.cli, ['fixture-exit'], { env, timeout: 3000 }), (error: unknown) => {
    const failure = error as Error & { code: number; stderr: string }
    assert.equal(failure.code, 23); assert.match(failure.stderr, /synthetic CLI failure context/); assert.match(failure.message, /orca\.exe/)
    return true
  })
  await assert.rejects(executeNative(f.cli, ['fixture-wait'], { env, timeout: 100, killSignal: 'SIGKILL' }), (error: unknown) => {
    assert.ok(error instanceof Error && 'killed' in error && error.killed === true); return true
  })
})

test('native Windows first install without HOME previews without writing and retains identity, SQLite and history across reload/remove/reinstall', async t => {
  const f = await fixture(t)
  await f.start()
  assert.equal((await f.request<IntegrationState>('refra.integration.read')).state, 'approval_required')
  assert.equal((await f.request<{error:{code:string}}>('refra.configuration.read')).error.code, 'integration_required')
  assert.deepEqual(await directorySnapshot(f.home), f.homeBefore)
  const preview = await f.plan()
  assert.deepEqual(preview.conflicts, [])
  assert.equal(preview.files.length, 6)
  assert.ok(preview.files.every(file => !relative(f.home, file.path).startsWith('..')))
  assert.deepEqual(await directorySnapshot(f.home), f.homeBefore)
  assert.equal(f.data.size, 0)
  const result = await f.request<IntegrationState>('refra.integration.apply', { planId: preview.planId })
  assert.equal(result.state, 'ready', JSON.stringify({ result, logs: f.logs })); assert.ok(result.application, JSON.stringify(result))
  const application = result.application, identity = await readFile(application.metadataPath)
  assert.equal(application.installationRoot, join(f.home, '.local', 'state', 'orca-refra'))
  await assert.rejects(f.request('refra.integration.apply', { planId: preview.planId }), /不存在|消费/)
  const sqlite = await probeSQLite(); assert.ok(sqlite.sqlite, JSON.stringify(sqlite.runtime))
  const scope = { root: f.project, projectId: 'windows-project', workspaceId: 'windows-workspace' }
  const dirs = await applicationDirectories(application, { ...scope, projectId: 'repo:windows-project' }, true); assert.ok(dirs)
  const dbPath = join(dirs.state, 'meetings.sqlite')
  await diagnoseDatabase(t, dbPath)
  const store = new MeetingStore(sqlite.sqlite, dbPath, scope)
  const configuration = { topic: 'Windows 保存的配置', constraints: '原样保留', seats: [
    { seatId: 'one', agent: 'claude', displayName: 'Claude', role: '审查' },
    { seatId: 'two', agent: 'codex', displayName: 'Codex', role: '实现' },
  ] }
  const saved = store.saveConfiguration(0, configuration)
  assert.ok(saved.ok, JSON.stringify(saved))
  store.close()
  const history = join(application.installationRoot, 'retained-history.txt')
  await writeFile(history, '已有历史：不迁移不删除')
  const databaseBytes = await readFile(dbPath)
  await deactivate(); await f.start()
  assert.deepEqual((await f.request<IntegrationState>('refra.integration.read')).application, application)
  assert.deepEqual(await f.install(), application)
  const removal = await f.request<IntegrationPlanView>('refra.integration.plan', { operation: 'remove' })
  assert.deepEqual(removal.conflicts, [])
  await f.request('refra.integration.remove', { planId: removal.planId })
  assert.equal((await f.request<IntegrationState>('refra.integration.read')).state, 'disabled')
  assert.equal((await f.request<{error:{code:string}}>('refra.configuration.read')).error.code, 'integration_required')
  await assert.rejects(readFile(join(f.home, '.agents', 'skills', 'refra', 'SKILL.md')), { code: 'ENOENT' })
  assert.deepEqual(await f.install(), application)
  assert.deepEqual(await readFile(application.metadataPath), identity)
  assert.deepEqual(await readFile(dbPath), databaseBytes)
  assert.equal(await readFile(history, 'utf8'), '已有历史：不迁移不删除')
  assert.deepEqual(await readdir(f.project), [])
  assert.ok(f.data.has(authorizationKey))
  assert.equal(f.env.HOME, undefined)
})

test('installed Windows launcher runs help and a read-only receipt through actual node.exe and public identity queries', async t => {
  const f = await fixture(t); await f.start()
  const application = await f.install()
  const metadata: EntryMetadata = JSON.parse(await readFile(join(application.installationRoot, 'entry.json'), 'utf8'))
  const [node, ...prefix] = metadata.launcherArgv
  const help = await exec(node!, [...prefix, '--help'], { cwd: f.project, env: f.env, timeout: 5000 })
  assert.match(help.stdout, /configuration/)
  const panel = await f.request<PluginResult<{ project: unknown }>>('refra.configuration.read')
  assert.ok(panel.ok, JSON.stringify({ panel, logs: f.logs }))
  const configuration = { topic: '原生入口只读配置', constraints: '不创建 Run', seats: [
    { seatId: 'one', agent: 'claude', displayName: 'Claude', role: '审查' },
    { seatId: 'two', agent: 'codex', displayName: 'Codex', role: '实现' },
  ] }
  const saved = await f.request<{ ok: boolean }>('refra.configuration.save', { project: panel.value.project, expectedRevision: 0, configuration })
  const savedDirs = await applicationDirectories(application, { root: f.project, projectId: 'repo:windows-project', workspaceId: 'windows-workspace' })
  if (savedDirs) await diagnoseDatabase(t, join(savedDirs.state, 'meetings.sqlite'))
  assert.equal(saved.ok, true, JSON.stringify({ saved, logs: f.logs, installationRoot: application.installationRoot }))
  const nativeConfiguration = await exec(node!, [...prefix, 'configuration', '--command-id', 'windows-configuration'], { cwd: f.project, env: f.env, timeout: 15_000 })
  const snapshot = JSON.parse(nativeConfiguration.stdout)
  assert.equal(snapshot.result.ok, true, JSON.stringify(snapshot))
  assert.equal(snapshot.result.value.state, 'configuration')
  assert.equal(snapshot.result.value.revision, 1)
  assert.deepEqual(snapshot.result.value.configuration, configuration)
  const alias = metadata.launcherArgv.map((value, index) => index === metadata.launcherArgv.length - 1 ? value.toUpperCase().replaceAll('\\', '/') : value)
  const aliasHelp = await exec(alias[0]!, [...alias.slice(1), '--help'], { cwd: f.project, env: f.env, timeout: 5000 })
  assert.equal(aliasHelp.stdout, help.stdout)
  const actor = { projectId: 'repo:windows-project', workspaceId: 'windows-workspace', root: f.project, handle: f.terminal.handle, incarnationId: f.terminal.incarnationId }
  const dirs = await applicationDirectories(application, actor, true); assert.ok(dirs)
  const command: HostCommand = { protocolVersion: contractVersion, commandId: 'windows-read', issuedAt: Date.now(), actor,
    action: { operation: 'configuration' }, runtime: { installationId: application.installationId, profileId: application.profileId } }
  const receipt: ReceiptEnvelope = { commandId: command.commandId, result: { contractVersion, ok: false, error: { code: 'receipt_pending', message: '保留的只读回执' } } }
  await publishDelivery(dirs.receipts, deliveryName(command), receipt)
  const before = await readFile(join(dirs.receipts, deliveryName(command)))
  await assert.rejects(exec(node!, [...prefix, 'receipt', '--command-id', command.commandId], { cwd: f.project, env: f.env, timeout: 5000 }), (error: unknown) => {
    const failure = error as { code: number; stdout: string }
    assert.equal(failure.code, 2); assert.deepEqual(JSON.parse(failure.stdout), receipt); return true
  })
  assert.deepEqual(await readFile(join(dirs.receipts, deliveryName(command))), before)
  assert.deepEqual(await readdir(dirs.inbox), [])
  assert.deepEqual(await readdir(f.project), [])
})

for (const missing of ['node', 'cli', 'cmd-only', 'wrong-node', 'failed-status'] as const) {
  test(`Windows ${missing} fails explicitly before authorization or user-directory publication`, async t => {
    const f = await fixture(t)
    if (missing === 'node') await rm(join(f.bin, 'node.exe'))
    if (missing === 'cli') f.env.ORCA_CLI_COMMAND = join(f.bin, 'missing.exe')
    if (missing === 'cmd-only') { f.env.ORCA_CLI_COMMAND = join(f.bin, 'orca.cmd'); await writeFile(f.env.ORCA_CLI_COMMAND, '@echo must-not-run') }
    if (missing === 'wrong-node') await copyFile(f.cli, join(f.bin, 'node.exe'))
    if (missing === 'failed-status') { f.responses[publicArgs(['status'])] = { ok: false }; await writeFile(f.responsesPath, JSON.stringify(f.responses)) }
    await f.start()
    await assert.rejects(f.plan())
    const state = await f.request<IntegrationState>('refra.integration.read')
    assert.equal(state.state, 'unavailable'); assert.ok(state.detail)
    assert.equal((await f.request<{error:{code:string}}>('refra.configuration.read')).error.code, 'integration_unavailable')
    assert.equal(f.data.size, 0)
    assert.deepEqual(await directorySnapshot(f.home), f.homeBefore)
    assert.deepEqual(await readdir(f.project), [])
  })
}

test('Windows plans retain managed-file protection and refuse interrupted publication', async t => {
  const f = await fixture(t); await f.start()
  const app = await f.install(), skill = join(f.home, '.agents', 'skills', 'refra', 'SKILL.md')
  await writeFile(skill, '用户已修改的技能')
  assert.ok((await f.plan()).conflicts.some(value => /用户修改/.test(value)))
  assert.equal(await readFile(skill, 'utf8'), '用户已修改的技能')
  await writeFile(join(app.installationRoot, '.refra-installing'), 'interrupted')
  assert.ok((await f.plan()).conflicts.some(value => /中断/.test(value)))
  await deactivate()
  // A real NTFS junction must not turn a managed file into an allowed directory.
  const linked = join(f.root, 'linked-file')
  await mkdir(linked)
  await rm(skill)
  await symlink(linked, skill, 'junction')
  const resources = await loadIntegrationResources(pathToFileURL(join(packaged, 'worker.mjs')).href, f.env)
  assert.equal(resources.node, await realpath(join(f.bin, 'node.exe')))
  await f.start()
  assert.equal((await f.request<IntegrationState>('refra.integration.read')).state, 'unavailable')
  assert.deepEqual(await readdir(linked), [])
})

test('Windows project-root exclusion remains case-insensitive without creating a new identity', async t => {
  const f = await fixture(t)
  f.env.HOME = f.project.toUpperCase().replaceAll('\\', '/')
  await f.start()
  await assert.rejects(f.plan(), /项目|工作区/)
  assert.equal(f.data.size, 0)
  assert.deepEqual(await directorySnapshot(f.home), f.homeBefore)
  assert.deepEqual(await readdir(f.project), [])
})

test('Windows child-process permission refusal stays denied without running a shell or publishing files', async t => {
  const f = await fixture(t)
  const moduleURL = pathToFileURL(resolve('src/plugin/integration-resources.ts')).href
  const script = `import { loadIntegrationResources } from ${JSON.stringify(moduleURL)}; await loadIntegrationResources(${JSON.stringify(pathToFileURL(join(packaged, 'worker.mjs')).href)}, process.env)`
  await assert.rejects(exec(process.execPath, ['--permission', `--allow-fs-read=${resolve('.')}`, `--allow-fs-read=${f.root}`, `--allow-fs-read=${packaged}`, '--input-type=module', '--eval', script],
    { cwd: f.project, env: f.env, timeout: 5000 }), (error: unknown) => {
    assert.ok(error instanceof Error && 'stderr' in error && typeof error.stderr === 'string')
    assert.match(error.stderr, /ERR_ACCESS_DENIED|ChildProcess/)
    return true
  })
  assert.deepEqual(await directorySnapshot(f.home), f.homeBefore)
  assert.deepEqual(await readdir(f.project), [])
})

test('Windows managed-file reads reject an actual NTFS junction instead of following it', async t => {
  const f = await fixture(t), outside = join(f.root, 'outside'), managed = join(f.home, 'managed.json')
  await mkdir(outside)
  await writeFile(join(outside, 'unchanged'), 'external bytes')
  await symlink(outside, managed, 'junction')
  await assert.rejects(readOwnedFile(managed), /符号链接|目录/)
  assert.equal(await readFile(join(outside, 'unchanged'), 'utf8'), 'external bytes')
})

test('Windows reminder capability stays unavailable and rejects new followups without queueing or starting a POSIX terminal', async t => {
  const f = await fixture(t); await f.start()
  const app = await f.install()
  assert.equal(await getReminderRuntime(pathToFileURL(join(packaged, 'worker.mjs')).href, f.env), undefined)
  const backend = await probeSQLite(); assert.ok(backend.sqlite, JSON.stringify(backend.runtime))
  const scope = { root: f.project, projectId: 'windows-project', workspaceId: 'windows-workspace' }
  const dirs = await applicationDirectories(app, { ...scope, projectId: 'repo:windows-project' }, true); assert.ok(dirs)
  const filename = join(dirs.state, 'meetings.sqlite')
  await diagnoseDatabase(t, filename)
  const initial = new MeetingStore(backend.sqlite, filename, scope)
  initial.close()
  // Retained synthetic ledger only: no create command, real Run, member process or model is invoked.
  const summary = { meetingId: 'windows-retained', inputVersion: 1, configurationRevision: 1, topic: '保留的合成历史', configuration: {
    topic: '保留的合成历史', constraints: '', maxDiscussionRounds: 3, seats: [
      { seatId: 'one', agent: 'claude', displayName: 'Claude', role: '审查' },
      { seatId: 'two', agent: 'codex', displayName: 'Codex', role: '实现' },
    ],
  } }
  const owner = { ...scope, projectId: 'repo:windows-project', handle: f.terminal.handle, incarnationId: f.terminal.incarnationId, runId: 'run_retained' }
  const db = new backend.sqlite.DatabaseSync(sqliteFilename(filename))
  try {
    db.prepare('INSERT INTO meetings (id, request_id, request_payload, summary) VALUES (?,?,?,?)').run(summary.meetingId, 'retained', '[]', JSON.stringify(summary))
    db.prepare('INSERT INTO meeting_hosts VALUES (?,?)').run(summary.meetingId, JSON.stringify(owner))
    db.prepare('INSERT INTO first_round_policy (meeting_id, call_limit, concurrency_limit) VALUES (?,?,?)').run(summary.meetingId, 3, 1)
    db.prepare('INSERT INTO followup_scope VALUES (?)').run(summary.meetingId)
    db.prepare('INSERT INTO first_round_attempts (id, meeting_id, input_version, seat_id, agent, request_id, claim_command_id, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('retained-attempt', summary.meetingId, 1, 'one', 'claude', 'retained-request', 'retained-claim', 'answered', Date.now())
    db.prepare('INSERT INTO first_round_statements (id, attempt_id, meeting_id, message_id, body) VALUES (?,?,?,?,?)')
      .run('retained-statement', 'retained-attempt', summary.meetingId, 'msg_retained', '保留的正式发言')
  } finally { db.close() }
  const target = { meetingId: summary.meetingId, inputVersion: 1, targetSeatId: 'two', referenceStatementId: 'retained-statement' }
  const stored = new MeetingStore(backend.sqlite, filename, scope, true)
  try { assert.deepEqual(stored.followupCapability(target), { enabled: true }, 'The retained meeting itself permits a followup; only the real runtime capability must refuse it') }
  finally { stored.close() }
  const capability = await f.request<PluginResult<FollowupCapability>>('refra.followup.capability', target)
  assert.ok(capability.ok, JSON.stringify({ capability, logs: f.logs }))
  assert.deepEqual(capability.value, { enabled: false, reason: 'reminder_unavailable' })
  const submitted = await f.request<PluginResult<unknown>>('refra.followup.submit', { ...target, requestId: 'windows-no-enqueue', question: '保留草稿，不排入永远等待的追问' })
  assert.equal(submitted.ok, false, JSON.stringify(submitted))
  assert.equal(submitted.error.code, 'reminder_unavailable')
  const listed = await f.request<PluginResult<FollowupList>>('refra.followup.list', { meetingId: summary.meetingId })
  assert.ok(listed.ok, JSON.stringify({ listed, logs: f.logs }))
  assert.deepEqual(listed.value, { items: [], nextCursor: null })
  assert.deepEqual(await readdir(dirs.state), ['inbox', 'meetings.sqlite', 'receipts'])
  assert.deepEqual(await readdir(f.project), [])
})

test('Windows SQLite opens the unchanged long application path for writes, read-only reload and installation idle checks', async t => {
  const f = await fixture(t); await f.start()
  const app = await f.install(), backend = await probeSQLite()
  assert.ok(backend.sqlite, JSON.stringify(backend.runtime))
  const scope = { root: f.project, projectId: 'windows-project', workspaceId: 'windows-workspace' }
  const dirs = await applicationDirectories(app, { ...scope, projectId: 'repo:windows-project' }, true); assert.ok(dirs)
  const filename = join(dirs.state, 'meetings.sqlite')
  await diagnoseDatabase(t, filename)
  assert.ok(filename.length > 260, `Native long-path regression requires more than MAX_PATH characters: ${filename}`)
  const configuration = { topic: '长路径保持同一配置', constraints: '', seats: [
    { seatId: 'one', agent: 'claude', displayName: 'Claude', role: '审查' },
    { seatId: 'two', agent: 'codex', displayName: 'Codex', role: '实现' },
  ] }
  const store = new MeetingStore(backend.sqlite, filename, scope)
  try {
    const saved = store.saveConfiguration(0, configuration)
    assert.ok(saved.ok, JSON.stringify(saved))
  } finally { store.close() }
  const before = await readFile(filename)
  const reloaded = new MeetingStore(backend.sqlite, filename, scope, true)
  try { assert.deepEqual(reloaded.readConfiguration(), { revision: 1, configuration }) }
  finally { reloaded.close() }
  await assertApplicationIdle(app, backend.sqlite)
  assert.deepEqual(await f.install(), app)
  assert.deepEqual(await readFile(filename), before)
  for (const special of [':memory:', '']) {
    const first = new MeetingStore(backend.sqlite, special, scope), second = new MeetingStore(backend.sqlite, special, scope)
    try {
      const saved = first.saveConfiguration(0, configuration)
      assert.ok(saved.ok, JSON.stringify(saved))
      assert.equal(first.readConfiguration().revision, 1)
      assert.deepEqual(second.readConfiguration(), { revision: 0, configuration: null })
    } finally { second.close(); first.close() }
  }
  assert.deepEqual(await readdir(f.project), [])
})
