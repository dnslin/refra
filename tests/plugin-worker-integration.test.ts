import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import type { TestContext } from 'node:test'
import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import activate, { deactivate } from '../src/plugin/worker.ts'
import type { IntegrationPlanView, IntegrationRemoval } from '../src/shared/integration-contract.ts'
import type { IntegrationState, WorkerIntegrationDependencies } from '../src/plugin/worker-integration.ts'
import { createRefraClient } from '../src/orca-bridge.ts'
import { createInitialIntegrationState, createIntegrationCoordinator } from '../src/plugin-integration.ts'
import { applicationDirectories, readApplicationRuntime } from '../src/plugin/application-runtime.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'
import { regularDatabase } from '../src/plugin/host-protocol.ts'
import type { HostCommand } from '../src/plugin/host-protocol.ts'
import type { HostAction } from '../src/shared/plugin-contract.ts'
import { savePreparation } from './fixtures/saved-preparation.ts'

const requests = { read: 'refra.integration.read', plan: 'refra.integration.plan', apply: 'refra.integration.apply', remove: 'refra.integration.remove' }
const authorizationKey = 'refra.integration.authorization.v1'
const identityKey = 'refra.bootstrap.identity.v1'
const configuration = { topic: '同一 Worker 的配置 😀', constraints: '  保留配置原文\n', seats: [
  { seatId: 'first', agent: 'claude', displayName: 'Claude', role: '审查' }, { seatId: 'second', agent: 'codex', displayName: 'Codex', role: '实现' },
] }

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-worker-install-')))
  const home = join(root, 'home'), project = join(root, 'project'), bin = join(root, 'bin'), pkg = join(root, "包 host's 空格")
  await Promise.all([mkdir(home), mkdir(project), mkdir(bin), mkdir(pkg)])
  await symlink(process.execPath, join(bin, 'node'))
  const cli = join(bin, 'fixture-orca'), statusFile = join(root, 'status.json'), trace = join(root, 'cli-calls.jsonl')
  const publicStatus = { ok: true, result: { target: { kind: 'local' }, app: { running: true, pid: process.pid }, runtime: { runtimeId: 'runtime-worker', appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId: 'runtime-worker' } }
  await writeFile(statusFile, JSON.stringify(publicStatus))
  await writeFile(cli, `#!${process.execPath}\nimport assert from 'node:assert/strict'; import {readFileSync,appendFileSync} from 'node:fs'; assert.deepEqual(process.argv.slice(2), ['status','--environment','local','--json']); appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify({argv:process.argv.slice(2),marker:process.env.ORCA_FIXTURE_ROUTE,home:process.env.HOME})+'\\n'); console.log(readFileSync(process.env.FIXTURE_STATUS,'utf8'));\n`)
  await chmod(cli, 0o700)
  await writeFile(join(pkg, 'worker.mjs'), '// controlled Worker package fixture\n')
  await writeFile(join(pkg, 'host-cli.mjs'), '// controlled core fixture\n')
  await writeFile(join(pkg, 'skill-client.mjs'), '// controlled launcher fixture\n')
  await writeFile(join(pkg, 'reminder-runner.mjs'), '// controlled reminder resource fixture\n')
  await writeFile(join(pkg, 'refra-SKILL.md'), '---\nname: refra\ndescription: fixture configuration reader\n---\nRead configuration only.\n')
  const handlers = new Map<string, (input: unknown, context: PanelRequestContext) => unknown>()
  const data = new Map<string, unknown>(), writes: string[] = [], logs: string[] = []
  let currentData = data
  let clock = 1000, focus = 'fixture-workspace'
  const truncated = { workspaces: false, projects: false }
  const roots = [{ id: 'fixture', hostId: 'local' as string | null, kind: 'git', path: project }]
  const workspaces = [{ id: 'fixture-workspace', projectId: 'fixture', hostId: 'local' as string | null, kind: 'worktree' as 'worktree' | 'folder', name: 'Fixture', path: project, branch: null }]
  const orca = {
    grantedCapabilities: ['workspace:read', 'storage:own'],
    host: { async call(method: string) {
      if (method === 'workspace.readContext') return { workspaceId: focus }
      if (method === 'workspace.list') return { workspaces, truncated: truncated.workspaces }
      if (method === 'project.list') return { projects: roots, truncated: truncated.projects }
      if (method === 'statusBar.update') return { ok: true }
      throw new Error(`Unexpected host call ${method}`)
    } },
    storage: { async get(key: string) { return currentData.get(key) ?? null }, async set(key: string, value: unknown) { writes.push(key); currentData.set(key, structuredClone(value)) } },
    panels: { handle(name: string, callback: (input: unknown, context: PanelRequestContext) => unknown) { handlers.set(name, callback); return { dispose() { handlers.delete(name) } } }, post() {} },
    events: { on() { return { dispose() {} } } }, log(message: string) { logs.push(message) },
  }
  const env: NodeJS.ProcessEnv = { HOME: home, PATH: bin, ORCA_CLI_COMMAND: cli, FIXTURE_STATUS: statusFile, FIXTURE_TRACE: trace, ORCA_FIXTURE_ROUTE: 'worker-routing-preserved' }
  const deps: WorkerIntegrationDependencies = { env, homedir: () => home, workerURL: pathToFileURL(join(pkg, 'worker.mjs')).href, now: () => clock }
  t.after(async () => { await deactivate(); await rm(root, { recursive: true, force: true }) })
  const start = () => activate(orca as unknown as OrcaWorkerApi, async () => ({ agents: [{ id: 'claude', name: 'Claude', default: true }, { id: 'codex', name: 'Codex', default: false }] }), deps)
  async function request<T>(name: string, input?: unknown, caller = 'installation-panel'): Promise<T> {
    const handler = handlers.get(name)
    assert.ok(handler, `Missing private installation handler ${name}`)
    return await handler(input, { panel: { id: caller, contributionId: 'refra', surface: 'panel' }, signal: new AbortController().signal }) as T
  }
  return { root, home, project, pkg, bin, env, deps, orca, data, writes, logs, handlers, trace, statusFile, publicStatus, start, request,
    useStorage: (next: Map<string, unknown>) => { currentData = next },
    setTime: (value: number) => { clock = value }, setFocus: (value: string) => { focus = value }, setTruncated: (value: boolean) => { truncated.workspaces = value; truncated.projects = value }, roots, workspaces, truncated }
}

async function install(f: Awaited<ReturnType<typeof fixture>>) {
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  return f.request<IntegrationState>(requests.apply, { planId: plan.planId })
}

test('unapproved Worker activation and private read never initialize identity, HOME or CLI', async t => {
  const f = await fixture(t)
  delete f.env.HOME
  f.deps.homedir = () => assert.fail('Unapproved activation must not resolve a user directory')
  await f.start()
  const state = await f.request<IntegrationState>(requests.read, { root: '/must-not-be-used', approved: true })
  assert.equal(state.state, 'approval_required')
  assert.equal(state.mode, 'inactive')
  assert.deepEqual(await readdir(f.home), [])
  assert.equal(f.data.has(identityKey), false)
  assert.equal(f.data.has(authorizationKey), false)
  assert.deepEqual(f.writes, [])
  assert.equal((await f.request<{ error: { code: string } }>('refra.configuration.read')).error.code, 'integration_required')
  await assert.rejects(readFile(f.trace), { code: 'ENOENT' })
})

test('Worker installs without HOME using the OS user directory and keeps identity through refresh, removal and reinstall', async t => {
  const f = await fixture(t), originalHome = process.env.HOME
  delete f.env.HOME
  f.env.USERPROFILE = f.home
  const resolveHome = t.mock.fn(() => f.home)
  f.deps.homedir = resolveHome
  await f.start()
  assert.equal(resolveHome.mock.callCount(), 0)
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  assert.ok(plan.files.every(file => file.path.startsWith(`${f.home}/`)))
  assert.ok(plan.files.every(file => file.action === 'create'))
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(f.writes, [])
  const installed = await f.request<IntegrationState>(requests.apply, { planId: plan.planId })
  assert.equal(installed.state, 'ready')
  assert.ok(installed.application)
  const bytes = await readFile(installed.application.metadataPath)
  await deactivate()
  await f.start()
  assert.deepEqual((await f.request<IntegrationState>(requests.read)).application, installed.application)
  assert.deepEqual((await install(f)).application, installed.application)
  const removal = await f.request<IntegrationPlanView>(requests.plan, { operation: 'remove' })
  assert.deepEqual(removal.conflicts, [])
  assert.equal((await f.request<IntegrationRemoval>(requests.remove, { planId: removal.planId })).state.state, 'disabled')
  assert.equal((await f.request<{ error: { code: string } }>('refra.configuration.read')).error.code, 'integration_required')
  assert.deepEqual((await install(f)).application, installed.application)
  assert.deepEqual(await readFile(installed.application.metadataPath), bytes)
  const trace = (await readFile(f.trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.ok(trace.every(row => row.home === f.home && row.marker === 'worker-routing-preserved'))
  assert.ok(resolveHome.mock.callCount() > 1)
  assert.equal(f.env.HOME, undefined)
  assert.equal(process.env.HOME, originalHome)
  assert.deepEqual(await readdir(f.project), [])
})

for (const issue of ['throws', 'empty', 'relative', 'missing', 'project'] as const) {
  test(`OS user directory ${issue} fails explicitly without installation or project writes`, async t => {
    const f = await fixture(t)
    delete f.env.HOME
    f.deps.homedir = () => {
      if (issue === 'throws') throw new Error('fixture OS user directory lookup failed')
      return issue === 'empty' ? '' : issue === 'relative' ? 'relative-home' : issue === 'project' ? f.project : join(f.root, 'missing-home')
    }
    await f.start()
    await assert.rejects(f.request(requests.plan, { operation: 'install' }), issue === 'throws' ? /fixture OS user directory lookup failed/
      : issue === 'missing' ? { code: 'ENOENT' } : issue === 'project' ? /项目|工作区/ : /用户目录.*绝对/)
    const state = await f.request<IntegrationState>(requests.read)
    assert.equal(state.state, 'unavailable')
    for (const request of ['refra.configuration.read', 'refra.panel.read']) {
      const result = await f.request<{ ok: boolean; error: { code: string; message: string } }>(request)
      assert.equal(result.ok, false)
      assert.equal(result.error.code, 'integration_unavailable')
      assert.equal(result.error.message, state.detail)
    }
    assert.deepEqual(await readdir(f.home), [])
    assert.deepEqual(await readdir(f.project), [])
    assert.deepEqual(f.writes, [])
    assert.equal(f.data.size, 0)
    await assert.rejects(readFile(f.trace), { code: 'ENOENT' })
  })
}

test('OS user directory changes invalidate a preview before publication', async t => {
  const f = await fixture(t), other = join(f.root, 'other-home')
  await mkdir(other)
  delete f.env.HOME
  await f.start()
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  f.deps.homedir = () => other
  await assert.rejects(f.request(requests.apply, { planId: plan.planId }), /上下文|变化/)
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(await readdir(other), [])
  assert.deepEqual(await readdir(f.project), [])
  assert.deepEqual(f.writes, [])
})

test('first preview failures remain unavailable through the official Worker and integration controller', async t => {
  const f = await fixture(t)
  f.env.ORCA_CLI_COMMAND = join(f.root, 'no-cli')
  await f.start()
  const client = createRefraClient({ plugin: { request: f.request } }), ui = createInitialIntegrationState()
  const coordinator = createIntegrationCoordinator({ state: ui, getClient: () => client, now: () => 1000,
    notify() {}, async onInstalledReady() { assert.fail('Failed preview must not enable installation') }, onRemoved() {} })
  const before = await client.readPanel()
  assert.equal(before.ok, false)
  if (before.ok) assert.fail('Unapproved Worker must not expose the application')
  assert.equal(before.error.code, 'integration_required')
  assert.equal(await coordinator.syncFromBusinessFailure(before.error), 'integration')
  assert.equal(await coordinator.planInstall(), false)
  assert.match(ui.error!.message, /找不到可执行程序/)
  const after = await client.readPanel()
  assert.equal(after.ok, false)
  if (after.ok) assert.fail('Failed preview must not expose the application')
  assert.equal(after.error.code, 'integration_unavailable')
  assert.match(after.error.message, /找不到可执行程序/)
  assert.equal(await coordinator.syncFromBusinessFailure(after.error), 'error')
  assert.equal(ui.status?.state, 'unavailable')
  assert.equal(ui.status?.detail, after.error.message)
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(await readdir(f.project), [])
  assert.deepEqual(f.writes, [])
})

test('shared-only Worker plan ignores existing Agent directories and official root overrides', async t => {
  const f = await fixture(t)
  const roots = ['.codex', '.claude', '.orca', '.omp/agent', 'custom-codex', 'custom-claude'].map(path => join(f.home, path))
  for (const path of roots) {
    await mkdir(join(path, 'skills/refra'), { recursive: true })
    await writeFile(join(path, 'skills/refra/SKILL.md'), 'user-owned skill')
  }
  f.env.CODEX_HOME = roots[4]
  f.env.CLAUDE_CONFIG_DIR = roots[5]
  const before = await readdir(f.home, { recursive: true })
  await f.start()
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(plan.files.map(file => file.path).sort(), [
    ...['application.json', 'entry.json', '.refra-owner.json'].map(name => join(f.home, '.local/state/orca-refra', name)),
    ...['SKILL.md', 'install.json', '.refra-owner.json'].map(name => join(f.home, '.agents/skills/refra', name)),
  ].sort())
  assert.deepEqual(await readdir(f.home, { recursive: true }), before)
  for (const path of roots) assert.equal(await readFile(join(path, 'skills/refra/SKILL.md'), 'utf8'), 'user-owned skill')
  assert.deepEqual(f.writes, [])
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'approval_required')
})

test('shared-only Worker plan never resolves official root override paths', async t => {
  const f = await fixture(t), loop = join(f.root, 'config-loop')
  await symlink(loop, loop)
  f.env.CODEX_HOME = 'relative-config-is-not-an-installation-input'
  f.env.CLAUDE_CONFIG_DIR = loop
  await f.start()
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  assert.equal(plan.files.length, 6)
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(f.writes, [])
})

test('Worker-generated plan applies once, persists authorization and inherits routing environment', async t => {
  const f = await fixture(t)
  await f.start()
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.ok(plan.directories.some(path => path.startsWith(f.home)))
  assert.deepEqual(await readdir(f.home), [])
  const result = await f.request<IntegrationState>(requests.apply, { planId: plan.planId })
  assert.equal(result.state, 'ready')
  assert.equal(result.mode, 'application')
  assert.ok(result.application)
  const context = JSON.parse(await readFile(result.application.metadataPath, 'utf8'))
  assert.equal(context.installationId, result.application.installationId)
  assert.equal(f.data.has(authorizationKey), true)
  assert.deepEqual(f.writes, [authorizationKey])
  const empty = await f.request<{value:{project:unknown;revision:number;configuration:unknown}}>('refra.configuration.read')
  assert.equal(empty.value.revision, 0)
  const saved = await f.request<{ok:boolean}>('refra.configuration.save', { project: empty.value.project, expectedRevision: 0, configuration })
  assert.equal(saved.ok, true)
  assert.deepEqual((await f.request<{value:unknown}>('refra.history.list')).value, { items: [], nextCursor: null })
  assert.deepEqual((await f.request<{value:{configuration:unknown}}>('refra.configuration.read')).value.configuration, configuration)
  const trace = (await readFile(f.trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.ok(trace.every(row => row.marker === 'worker-routing-preserved' && row.home === f.home))
  await assert.rejects(f.request(requests.apply, { planId: plan.planId }), /计划|plan/i)
})

for (const change of ['caller', 'expiry', 'focus', 'roots', 'resource', 'file', 'tampered-object'] as const) {
  test(`installation plan refuses ${change} before publishing`, async t => {
    const f = await fixture(t)
    await f.start()
    const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
    let input: unknown = { planId: plan.planId }, caller = 'installation-panel'
    if (change === 'caller') caller = 'unrelated-panel'
    if (change === 'expiry') f.setTime(plan.expiresAt + 1)
    if (change === 'focus') f.setFocus('new-workspace')
    if (change === 'roots') { const other = join(f.root, 'other-project'); await mkdir(other); f.roots.push({ id: 'other', hostId: 'local', kind: 'git', path: other }) }
    if (change === 'resource') await writeFile(join(f.pkg, 'host-cli.mjs'), '// changed after plan\n')
    if (change === 'file') { const app = join(f.home, '.local/state/orca-refra'); await mkdir(app, { recursive: true }); await writeFile(join(app, 'entry.json'), 'foreign after plan') }
    if (change === 'tampered-object') input = { planId: plan.planId, approved: true, home: '/not-authorized', plan: { directories: ['/outside'] } }
    await assert.rejects(f.request(requests.apply, input, caller), /计划|plan|参数|冲突|变化|过期|caller/i)
    assert.equal(f.data.has(identityKey), false)
    assert.equal(f.data.has(authorizationKey), false)
    if (change !== 'file') assert.deepEqual(await readdir(f.home), [])
    else assert.equal(await readFile(join(f.home, '.local/state/orca-refra/entry.json'), 'utf8'), 'foreign after plan')
  })
}

for (const issue of ['cli', 'status', 'truncated', 'electron-node'] as const) {
  test(`installation reports ${issue} unavailable without writes or a project fallback`, async t => {
    const f = await fixture(t)
    if (issue === 'cli') f.env.ORCA_CLI_COMMAND = join(f.root, 'no-cli')
    if (issue === 'status') await writeFile(f.statusFile, JSON.stringify({ ...f.publicStatus, ok: false }))
    if (issue === 'truncated') f.setTruncated(true)
    if (issue === 'electron-node') { await rm(join(f.bin, 'node')); await writeFile(join(f.bin, 'node'), `#!${process.execPath}\nconsole.log('node:24.18.1:true')\n`); await chmod(join(f.bin, 'node'), 0o700) }
    await f.start()
    await assert.rejects(f.request(requests.plan, { operation: 'install' }))
    const state = await f.request<IntegrationState>(requests.read)
    assert.equal(state.state, 'unavailable')
    assert.ok(state.detail)
    const failure = await f.request<{ error: { code: string; message: string } }>('refra.configuration.read')
    assert.equal(failure.error.code, 'integration_unavailable')
    assert.equal(failure.error.message, state.detail)
    assert.deepEqual(await readdir(f.home), [])
    assert.equal(f.data.has(identityKey), false)
    assert.equal(f.data.has(authorizationKey), false)
    assert.deepEqual(await readdir(f.project), [])
  })
}

test('authorized reload and package upgrade reuse IDs; remove disables refresh and preserves edits', async t => {
  const f = await fixture(t)
  await f.start()
  const first = await install(f)
  assert.ok(first.application)
  const identity = JSON.parse(await readFile(first.application.metadataPath, 'utf8'))
  const context = await readFile(first.application.metadataPath)
  const before = createHash('sha256').update(await readFile(join(first.application.installationRoot, 'entry.json'))).digest('hex')
  await deactivate()
  await f.start()
  const reloaded = await f.request<IntegrationState>(requests.read)
  assert.deepEqual(reloaded.application, first.application)
  assert.equal(createHash('sha256').update(await readFile(join(first.application.installationRoot, 'entry.json'))).digest('hex'), before)
  assert.deepEqual(f.writes, [authorizationKey])
  await deactivate()
  const upgraded = join(f.root, 'new-package')
  await cp(f.pkg, upgraded, { recursive: true })
  f.deps.workerURL = pathToFileURL(join(upgraded, 'worker.mjs')).href
  await f.start()
  assert.deepEqual((await f.request<IntegrationState>(requests.read)).application, first.application)
  assert.deepEqual(await readFile(first.application.metadataPath), context)
  const skill = join(f.home, '.agents/skills/refra/SKILL.md')
  await writeFile(skill, 'user modified skill')
  const client = createRefraClient({ plugin: { request: f.request } })
  const ui = createInitialIntegrationState()
  ui.status = await f.request<IntegrationState>(requests.read)
  let removal: IntegrationRemoval | undefined
  const coordinator = createIntegrationCoordinator({ state: ui, getClient: () => client, now: () => 1000,
    notify() {}, async onInstalledReady() {}, onRemoved(value) { removal = value } })
  assert.equal(await coordinator.planRemove(), true)
  assert.deepEqual(ui.pendingPlan?.conflicts, [])
  const planId = ui.pendingPlan!.planId
  assert.equal(await coordinator.applyRemove(), true)
  assert.equal(ui.status?.state, 'disabled')
  assert.ok(removal?.preserved.includes(skill))
  assert.ok(removal?.removed.includes(join(first.application.installationRoot, 'entry.json')))
  assert.ok(removal?.removed.includes(join(f.home, '.agents/skills/refra/install.json')))
  assert.deepEqual(removal?.issues, [])
  const disabledGrant = f.data.get(authorizationKey)
  assert.ok(disabledGrant && typeof disabledGrant === 'object' && 'enabled' in disabledGrant)
  assert.equal(disabledGrant.enabled, false)
  await assert.rejects(f.request(requests.remove, { planId }), /计划|消费/)
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'disabled')
  assert.equal(await readFile(skill, 'utf8'), 'user modified skill')
  assert.deepEqual(JSON.parse(await readFile(first.application.metadataPath, 'utf8')), identity)
  assert.ok(context.length > 0)
  await deactivate()
  const trace = await readFile(f.trace, 'utf8')
  await f.start()
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'disabled')
  assert.equal(await readFile(f.trace, 'utf8'), trace)
  assert.equal(await readFile(skill, 'utf8'), 'user modified skill')
})

for (const blocker of ['publication', 'foreign-application-owner', 'missing-application-owner', 'foreign-skill-owner', 'missing-skill-owner'] as const) {
  test(`remove preserves authorization and files when blocked by ${blocker}`, async t => {
    const f = await fixture(t)
    await f.start()
    const installed = await install(f)
    assert.ok(installed.application)
    const app = installed.application.installationRoot, skill = join(f.home, '.agents/skills/refra')
    const marker = join(blocker.includes('skill') ? skill : app, '.refra-owner.json')
    const claim = join(app, '.refra-installing')
    if (blocker === 'publication') await writeFile(claim, 'interrupted publication')
    else if (blocker.startsWith('missing')) await rm(marker)
    else {
      const owner = JSON.parse(await readFile(marker, 'utf8'))
      await writeFile(marker, JSON.stringify({ ...owner, installationId: 'foreign-installation' }))
    }
    const grant = structuredClone(f.data.get(authorizationKey)), writes = f.writes.length
    const paths = [join(app, 'application.json'), join(app, 'entry.json'), join(skill, 'SKILL.md'), join(skill, 'install.json')]
    const bytes = await Promise.all(paths.map(path => readFile(path)))
    if (blocker.includes('application')) {
      await assert.rejects(f.request(requests.plan, { operation: 'remove' }), /owned|身份/)
    } else {
      const client = createRefraClient({ plugin: { request: f.request } })
      const ui = createInitialIntegrationState()
      ui.status = installed
      const coordinator = createIntegrationCoordinator({ state: ui, getClient: () => client, now: () => 1000,
        notify() {}, async onInstalledReady() {}, onRemoved() { assert.fail('Blocked removal must not complete') } })
      assert.equal(await coordinator.planRemove(), true)
      assert.ok(ui.pendingPlan!.conflicts.length > 0)
      assert.equal(await coordinator.applyRemove(), false)
      await assert.rejects(f.request(requests.remove, { planId: ui.pendingPlan!.planId }), /冲突|占用|owner/)
    }
    assert.deepEqual(f.data.get(authorizationKey), grant)
    assert.equal(f.writes.length, writes)
    assert.deepEqual(await Promise.all(paths.map(path => readFile(path))), bytes)
    if (blocker === 'publication') assert.equal(await readFile(claim, 'utf8'), 'interrupted publication')
    else if (blocker.startsWith('missing')) await assert.rejects(readFile(marker), { code: 'ENOENT' })
    else assert.equal(JSON.parse(await readFile(marker, 'utf8')).installationId, 'foreign-installation')
  })
}

for (const change of ['caller', 'expiry', 'operation', 'publication-after-plan'] as const) {
  test(`remove plan refuses ${change} without disabling authorization or removing entries`, async t => {
    const f = await fixture(t)
    await f.start()
    const installed = await install(f)
    assert.ok(installed.application)
    const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'remove' })
    const grant = structuredClone(f.data.get(authorizationKey)), writes = f.writes.length
    const entry = join(installed.application.installationRoot, 'entry.json'), bytes = await readFile(entry)
    if (change === 'expiry') f.setTime(plan.expiresAt + 1)
    if (change === 'publication-after-plan') await writeFile(join(installed.application.installationRoot, '.refra-installing'), 'new publication')
    await assert.rejects(f.request(change === 'operation' ? requests.apply : requests.remove, { planId: plan.planId }, change === 'caller' ? 'another-panel' : 'installation-panel'), /计划|caller|过期|变化/)
    await assert.rejects(f.request(requests.remove, { planId: plan.planId }), /计划|消费/)
    assert.deepEqual(f.data.get(authorizationKey), grant)
    assert.equal(f.writes.length, writes)
    assert.deepEqual(await readFile(entry), bytes)
  })
}

test('remove reports an unknown authorization write without publishing file removals or retrying the plan', async t => {
  const f = await fixture(t)
  await f.start()
  const installed = await install(f)
  assert.ok(installed.application)
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'remove' })
  const paths = [installed.application.metadataPath, join(installed.application.installationRoot, 'entry.json'), join(f.home, '.agents/skills/refra/SKILL.md'), join(f.home, '.agents/skills/refra/install.json')]
  const bytes = await Promise.all(paths.map(path => readFile(path)))
  const set = f.orca.storage.set
  f.orca.storage.set = async (key, value) => {
    if (key === authorizationKey && value && typeof value === 'object' && 'enabled' in value && value.enabled === false) {
      assert.ok((await readFile(join(installed.application!.installationRoot, '.refra-installing'), 'utf8')).includes('installationId'))
      await set(key, value)
      throw new Error('storage reply lost after write')
    }
    await set(key, value)
  }
  await assert.rejects(f.request(requests.remove, { planId: plan.planId }), /授权.*未知/)
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'unavailable')
  const disabledGrant = f.data.get(authorizationKey)
  assert.ok(disabledGrant && typeof disabledGrant === 'object' && 'enabled' in disabledGrant)
  assert.equal(disabledGrant.enabled, false)
  assert.deepEqual(await Promise.all(paths.map(path => readFile(path))), bytes)
  await assert.rejects(readFile(join(installed.application.installationRoot, '.refra-installing')), { code: 'ENOENT' })
  await assert.rejects(f.request(requests.remove, { planId: plan.planId }), /计划|消费/)
})

test('remove reports a partial failure after authorization without rolling back a concurrent user edit', async t => {
  const f = await fixture(t)
  await f.start()
  const installed = await install(f)
  assert.ok(installed.application)
  const app = installed.application.installationRoot, marker = join(app, '.refra-owner.json')
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'remove' })
  const skill = join(f.home, '.agents/skills/refra/SKILL.md'), originalSkill = await readFile(skill)
  const set = f.orca.storage.set
  f.orca.storage.set = async (key, value) => {
    await set(key, value)
    if (key === authorizationKey && value && typeof value === 'object' && 'enabled' in value && value.enabled === false) {
      await writeFile(marker, 'user changed the marker after authorization')
    }
  }
  await assert.rejects(f.request(requests.remove, { planId: plan.planId }), /移除未完整完成；授权已禁用/)
  const state = await f.request<IntegrationState>(requests.read)
  assert.equal(state.state, 'unavailable')
  assert.match(state.detail!, /部分 owned 文件可能已移除/)
  const disabledGrant = f.data.get(authorizationKey)
  assert.ok(disabledGrant && typeof disabledGrant === 'object' && 'enabled' in disabledGrant)
  assert.equal(disabledGrant.enabled, false)
  await assert.rejects(readFile(join(app, 'entry.json')), { code: 'ENOENT' })
  assert.equal(await readFile(marker, 'utf8'), 'user changed the marker after authorization')
  assert.deepEqual(await readFile(skill), originalSkill)
  await assert.rejects(readFile(join(app, '.refra-installing')), { code: 'ENOENT' })
})

test('missing authorization never automatically reinstalls an existing integration', async t => {
  const f = await fixture(t)
  await f.start()
  const first = await install(f)
  assert.ok(first.application)
  await deactivate()
  f.data.delete(authorizationKey)
  const trace = await readFile(f.trace, 'utf8')
  await f.start()
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'approval_required')
  assert.equal(await readFile(f.trace, 'utf8'), trace)
  assert.deepEqual(f.writes, [authorizationKey])
})

test('obsolete plugin identity cache does not override the authorized application directory identity', async t => {
  const f = await fixture(t)
  await f.start()
  const installed = await install(f)
  assert.ok(installed.application)
  const context = await readFile(installed.application.metadataPath)
  await deactivate()
  f.data.set(identityKey, { version: 1, installationId: 'discarded-plugin-cache', profileId: 'not-the-application' })
  await f.start()
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'ready')
  assert.deepEqual((await f.request<IntegrationState>(requests.read)).application, installed.application)
  assert.deepEqual(await readFile(installed.application.metadataPath), context)
  assert.deepEqual(f.writes, [authorizationKey])
  assert.deepEqual(await readdir(f.project), [])
})

test('root exclusion accepts a null-host local folder without installing', async t => {
  const f = await fixture(t), folder = join(f.root, 'project-group-folder')
  await mkdir(folder)
  f.workspaces.push({ ...f.workspaces[0]!, id: 'group-folder', kind: 'folder', hostId: null, path: folder })
  await f.start()
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  assert.equal(plan.scope, 'user-current-local-instance')
  assert.ok(plan.files.some(file => file.path === join(f.home, '.local/state/orca-refra/application.json')))
  assert.ok(plan.files.some(file => file.path === join(f.home, '.agents/skills/refra/SKILL.md')))
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(await readdir(folder), [])
  assert.deepEqual(await readdir(f.project), [])
  assert.deepEqual(f.writes, [])
  assert.equal((await f.request<IntegrationState>(requests.read)).mode, 'inactive')
})

for (const targetKind of ['application', 'skill'] as const) for (const relation of ['ancestor', 'descendant', 'alias'] as const) {
  test(`root exclusion refuses null-host folder ${relation} of ${targetKind} target`, async t => {
    const f = await fixture(t)
    const target = join(f.home, targetKind === 'application' ? '.local/state/orca-refra' : '.agents/skills/refra')
    const directory = relation === 'ancestor' ? dirname(target) : relation === 'descendant' ? join(target, 'registered-folder') : target
    await mkdir(directory, { recursive: true })
    const path = relation === 'alias' ? join(f.root, 'folder-alias') : directory
    if (relation === 'alias') await symlink(directory, path, 'dir')
    f.workspaces.push({ ...f.workspaces[0]!, id: 'group-folder', kind: 'folder', hostId: null, path })
    const before = await readdir(f.home, { recursive: true })
    await f.start()
    await assert.rejects(f.request(requests.plan, { operation: 'install' }), /重叠/)
    assert.deepEqual(await readdir(f.home, { recursive: true }), before)
    assert.deepEqual(f.writes, [])
  })
}

for (const issue of ['relative', 'missing', 'file'] as const) {
  test(`root exclusion refuses ${issue} null-host folder without ignoring its path`, async t => {
    const f = await fixture(t), path = issue === 'relative' ? 'relative-folder' : join(f.root, 'unresolvable-folder')
    if (issue === 'file') await writeFile(path, 'not a directory')
    f.workspaces.push({ ...f.workspaces[0]!, id: 'group-folder', kind: 'folder', hostId: null, path })
    await f.start()
    await assert.rejects(f.request(requests.plan, { operation: 'install' }), issue === 'relative' ? /规范根/ : issue === 'missing' ? { code: 'ENOENT' } : /目录/)
    assert.deepEqual(await readdir(f.home), [])
    assert.deepEqual(f.writes, [])
  })
}

for (const list of ['workspaces', 'projects'] as const) {
  test(`root exclusion refuses truncated ${list} even with an otherwise safe null-host folder`, async t => {
    const f = await fixture(t), folder = join(f.root, 'project-group-folder')
    await mkdir(folder)
    f.workspaces.push({ ...f.workspaces[0]!, id: 'group-folder', kind: 'folder', hostId: null, path: folder })
    f.truncated[list] = true
    await f.start()
    await assert.rejects(f.request(requests.plan, { operation: 'install' }), /列表不完整/)
    assert.deepEqual(await readdir(f.home), [])
    assert.deepEqual(f.writes, [])
  })
}

test('root exclusion refuses an unnamed worktree host rather than assuming a local folder', async t => {
  const f = await fixture(t)
  f.workspaces[0]!.hostId = null
  await f.start()
  await assert.rejects(f.request(requests.plan, { operation: 'install' }), /workspace\.list.*host/)
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(f.writes, [])
})

test('root exclusion keeps project.list unnamed hosts distinct from workspace folder semantics', async t => {
  const f = await fixture(t)
  f.roots[0]!.kind = 'folder'
  f.roots[0]!.hostId = null
  await f.start()
  await assert.rejects(f.request(requests.plan, { operation: 'install' }), /project\.list.*host/)
  assert.deepEqual(await readdir(f.home), [])
  assert.deepEqual(f.writes, [])
})

for (const hostId of ['ssh:fixture', 'runtime:fixture']) {
  test(`root exclusion does not probe ${hostId} paths in the local filesystem`, async t => {
    const f = await fixture(t), path = join(f.home, '.local/state/orca-refra/remote-missing')
    f.workspaces.push({ ...f.workspaces[0]!, id: 'remote-folder', kind: 'folder', hostId, path })
    f.roots.push({ id: 'remote-project', kind: 'git', hostId, path })
    await f.start()
    const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
    assert.deepEqual(plan.conflicts, [])
    assert.deepEqual(await readdir(f.home), [])
    assert.deepEqual(f.writes, [])
  })
}

test('root exclusion never converts unnamed or remote workspace rows into local business identity', async t => {
  const f = await fixture(t)
  await f.start()
  await install(f)
  const current = await f.request<{value:{project:unknown;revision:number}}>('refra.configuration.read')
  assert.equal((await f.request<{ ok: boolean }>('refra.configuration.save', { project: current.value.project, expectedRevision: 0, configuration })).ok, true)
  const before = [...f.writes]
  f.workspaces[0]!.kind = 'folder'
  for (const hostId of [null, 'ssh:fixture', 'runtime:fixture']) {
    f.workspaces[0]!.hostId = hostId
    const read = await f.request<{ok:boolean;value?:{project:{hostId:string};revision:number;configuration:unknown};error?:{code:string}}>('refra.configuration.read')
    if (hostId === null) {
      assert.equal(read.ok, false)
      assert.equal(read.error?.code, 'project_unresolved')
    } else {
      assert.equal(read.ok, true)
      assert.equal(read.value?.project.hostId, hostId)
      assert.equal(read.value?.revision, 0)
      assert.equal(read.value?.configuration, null)
      assert.equal((await f.request<{ error: { code: string } }>('refra.panel.read')).error.code, 'project_root_unverified')
    }
    const result = await f.request<{ok:boolean;error:{code:string}}>('refra.configuration.save', { project: hostId === null ? current.value.project : read.value!.project, expectedRevision: current.value.revision, configuration })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, hostId === null ? 'project_unresolved' : 'agent_catalog_unavailable')
  }
  assert.deepEqual(f.writes, before)
})
test('a missing installed context disables the live channel without deleting stored application preparation', async t => {
  const f = await fixture(t)
  await f.start()
  const installed = await install(f)
  assert.ok(installed.application)
  const snapshot = await f.request<{value:{project:unknown}}>('refra.configuration.read')
  assert.equal((await f.request<{ok:boolean}>('refra.configuration.save', { project: snapshot.value.project, expectedRevision: 0, configuration })).ok, true)
  const stored = structuredClone([...f.data])
  await rm(installed.application.metadataPath)
  const panel = await f.request<{ok:boolean;error:{code:string}}>('refra.panel.read')
  assert.equal(panel.ok, false)
  assert.equal(panel.error.code, 'integration_unavailable')
  assert.equal((await f.request<IntegrationState>(requests.read)).mode, 'inactive')
  assert.deepEqual([...f.data], stored)
  assert.deepEqual(await readdir(f.project), [])
})

async function historicalLedger(project: string, application: NonNullable<IntegrationState['application']>, closed = true) {
  const sqlite = (await probeSQLite()).sqlite
  assert.ok(sqlite)
  const scope = { projectId: 'fixture', workspaceId: 'fixture-workspace', root: project }
  const dirs = await applicationDirectories(application, { ...scope, projectId: 'repo:fixture' }, true)
  assert.ok(dirs)
  const filename = await regularDatabase(dirs.state)
  const actor = { ...scope, projectId: 'repo:fixture', handle: 'term_reinstall-fixture', incarnationId: 'fixture-original', runId: 'run_reinstall-fixture' }
  let sequence = 0
  function apply(action: HostAction) {
    const command: HostCommand = { protocolVersion: 1, commandId: `reinstall-ledger-${++sequence}`, issuedAt: Date.now(), actor, action,
      runtime: { installationId: application.installationId, profileId: application.profileId } }
    const store = new MeetingStore(sqlite!, filename, scope)
    try {
      savePreparation(store, { revision: 3,
        project: { hostId: 'local', projectId: 'fixture', workspaceId: scope.workspaceId, workspaceName: 'Fixture' }, configuration })
      const result = store.apply(command, () => store.mutate(command))
      assert.ok(result.ok, JSON.stringify(result))
      return result.value
    } finally { store.close() }
  }
  const meeting = apply({ operation: 'create', configurationRevision: 3, requestId: 'retained-reinstall-meeting' })
  assert.equal(meeting.state, 'meeting')
  const close = () => apply({ operation: 'close', meetingId: meeting.meetingId, hostSummary: '保留原会议与配置快照，不重新生成' })
  if (closed) assert.equal(close().state, 'closed')
  return { filename, meetingId: meeting.meetingId, close }
}

test('empty plugin storage and Git/local registrations require fresh approval and keep one application identity and ledger', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = await fixture(t)
  await f.start()
  const original = await install(f)
  assert.ok(original.application)
  const ledger = await historicalLedger(f.project, original.application)
  const history = await readFile(ledger.filename)
  const context = await readFile(original.application.metadataPath)
  const localPackage = join(f.root, 'local-test-package')
  await cp(f.pkg, localPackage, { recursive: true })
  for (const pkg of [f.pkg, localPackage, f.pkg]) {
    await deactivate()
    const registration = new Map<string, unknown>()
    f.useStorage(registration)
    f.deps.workerURL = pathToFileURL(join(pkg, 'worker.mjs')).href
    const paths: string[] = [original.application.metadataPath, join(original.application.installationRoot, 'entry.json'),
      join(original.application.installationRoot, '.refra-owner.json'), join(f.home, '.agents/skills/refra/SKILL.md'),
      join(f.home, '.agents/skills/refra/install.json'), join(f.home, '.agents/skills/refra/.refra-owner.json'), ledger.filename]
    const bytes: Buffer[] = await Promise.all(paths.map(path => readFile(path)))
    const trace = await readFile(f.trace)
    await f.start()
    assert.equal((await f.request<IntegrationState>(requests.read)).state, 'approval_required')
    assert.equal(registration.has(authorizationKey), false)
    assert.equal((await f.request<{ error: { code: string } }>('refra.configuration.read')).error.code, 'integration_required')
    assert.deepEqual(await readFile(f.trace), trace, 'An unapproved registration must not query or refresh the old entry')
    const preview = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
    assert.deepEqual(preview.conflicts, [])
    assert.deepEqual(await Promise.all(paths.map(path => readFile(path))), bytes, 'Preview must not publish an identity or replace any file')
    await assert.rejects(f.request(requests.apply, { planId: preview.planId }, 'another-panel'), /caller|计划/)
    assert.equal(registration.has(authorizationKey), false)
    assert.deepEqual(await Promise.all(paths.map(path => readFile(path))), bytes)
    const installed = await install(f)
    assert.deepEqual(installed.application, original.application)
    assert.ok(registration.has(authorizationKey))
    const entry = JSON.parse(await readFile(join(original.application.installationRoot, 'entry.json'), 'utf8'))
    assert.deepEqual(entry.clientArgv, [process.execPath, join(pkg, 'host-cli.mjs'), '--application'])
    assert.equal(entry.launcherArgv[1], join(pkg, 'skill-client.mjs'))
    const archive = await f.request<{ ok: boolean; value: { items: { meetingId: string }[] } }>('refra.history.list')
    assert.equal(archive.ok, true)
    assert.deepEqual(archive.value.items.map(item => item.meetingId), [ledger.meetingId])
    const detail = await f.request<{ ok: boolean; value: { configuration: unknown; hostSummary: string } }>('refra.meeting.read', { meetingId: ledger.meetingId })
    assert.equal(detail.ok, true)
    assert.deepEqual(detail.value.configuration, { ...configuration, maxDiscussionRounds: 3 })
    assert.equal(detail.value.hostSummary, '保留原会议与配置快照，不重新生成')
    const stable = await Promise.all(paths.map(path => readFile(path)))
    assert.deepEqual((await install(f)).application, original.application)
    assert.deepEqual(await Promise.all(paths.map(path => readFile(path))), stable, 'Repeated approved reinstall must be idempotent')
    assert.deepEqual(await readFile(ledger.filename), history)
    assert.deepEqual(await readFile(original.application.metadataPath), context)
    assert.deepEqual(await readdir(f.project), [])
  }
})

test('an interrupted authorization write leaves a reusable application identity but never grants an unapproved restart', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = await fixture(t)
  await f.start()
  const set = f.orca.storage.set
  f.orca.storage.set = async (key, value) => {
    if (key === authorizationKey) throw new Error('fixture authorization storage unavailable')
    await set(key, value)
  }
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  await assert.rejects(f.request(requests.apply, { planId: plan.planId }), /授权.*未知/)
  const state = await f.request<IntegrationState>(requests.read)
  assert.equal(state.state, 'unavailable')
  assert.match(state.detail!, /授权.*未知/)
  const context = join(f.home, '.local/state/orca-refra/application.json')
  const application = await readApplicationRuntime(context)
  const bytes = await readFile(context)
  assert.equal(f.data.has(authorizationKey), false)
  await assert.rejects(readFile(join(application.installationRoot, '.refra-installing')), { code: 'ENOENT' })
  await deactivate()
  const trace = await readFile(f.trace)
  await f.start()
  assert.equal((await f.request<IntegrationState>(requests.read)).state, 'approval_required')
  assert.deepEqual(await readFile(f.trace), trace)
  assert.deepEqual(await readFile(context), bytes)
  f.orca.storage.set = set
  assert.deepEqual((await install(f)).application, application)
  assert.deepEqual(await readFile(context), bytes)
  assert.deepEqual(await readdir(f.project), [])
})

test('empty registration storage cannot bypass an active meeting when reinstalling the retained application identity', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = await fixture(t)
  await f.start()
  const installed = await install(f)
  assert.ok(installed.application)
  const ledger = await historicalLedger(f.project, installed.application, false)
  const bytes = await readFile(ledger.filename)
  await deactivate()
  const next = new Map<string, unknown>()
  f.useStorage(next)
  await f.start()
  const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'install' })
  assert.deepEqual(plan.conflicts, [])
  await assert.rejects(f.request(requests.apply, { planId: plan.planId }), /活动会议/)
  assert.equal(next.has(authorizationKey), false)
  assert.deepEqual(await readFile(ledger.filename), bytes)
  assert.deepEqual(await readApplicationRuntime(installed.application.metadataPath), installed.application)
  assert.equal(ledger.close().state, 'closed')
  assert.deepEqual((await install(f)).application, installed.application)
  assert.deepEqual(await readdir(f.project), [])
})

for (const scenario of ['unchanged', 'user-edits', 'active-meeting', 'foreign-owner', 'out-of-scope-owned', 'missing-owner'] as const) {
  test(`corrupt identity removal ${scenario} keeps identity and history while respecting ownership`, async t => {
    t.mock.timers.enable({ apis: ['setInterval'] })
    const f = await fixture(t)
    await f.start()
    const installed = await install(f)
    assert.ok(installed.application)
    const runtime = installed.application
    const ledger = await historicalLedger(f.project, runtime, scenario !== 'active-meeting')
    const history = await readFile(ledger.filename)
    const invalid = '{ user-edited invalid application identity\n'
    await writeFile(runtime.metadataPath, invalid)
    const skill = join(f.home, '.agents/skills/refra')
    const marker = join(skill, '.refra-owner.json')
    if (scenario === 'user-edits') {
      await writeFile(join(skill, 'SKILL.md'), 'user-edited skill')
      await writeFile(join(skill, 'install.json'), 'foreign replacement metadata')
      await writeFile(join(skill, 'notes.txt'), 'user notes')
    } else if (scenario === 'foreign-owner' || scenario === 'out-of-scope-owned') {
      const owner = JSON.parse(await readFile(marker, 'utf8'))
      await writeFile(marker, JSON.stringify(scenario === 'foreign-owner' ? { ...owner, installationId: 'foreign-installation' }
        : { ...owner, files: { ...owner.files, '../outside.txt': '0'.repeat(64) } }))
    } else if (scenario === 'missing-owner') await rm(marker)
    const protectedPaths = [runtime.metadataPath, ledger.filename, join(runtime.installationRoot, 'entry.json'), join(skill, 'SKILL.md'), join(skill, 'install.json')]
    const protectedBytes = await Promise.all(protectedPaths.map(path => readFile(path)))
    const grant = structuredClone(f.data.get(authorizationKey))
    assert.equal((await f.request<IntegrationState>(requests.read)).state, 'unavailable')
    assert.equal((await f.request<{ ok: boolean }>('refra.configuration.read')).ok, false)
    await assert.rejects(f.request(requests.plan, { operation: 'install' }), /JSON|json|property/)
    const plan = await f.request<IntegrationPlanView>(requests.plan, { operation: 'remove' })
    if (scenario === 'foreign-owner' || scenario === 'out-of-scope-owned' || scenario === 'missing-owner') {
      assert.ok(plan.conflicts.length > 0)
      await assert.rejects(f.request(requests.remove, { planId: plan.planId }), /冲突|owner|身份/)
      assert.deepEqual(f.data.get(authorizationKey), grant)
      assert.deepEqual(await Promise.all(protectedPaths.map(path => readFile(path))), protectedBytes)
    } else if (scenario === 'active-meeting') {
      await assert.rejects(f.request(requests.remove, { planId: plan.planId }), /活动会议/)
      assert.deepEqual(f.data.get(authorizationKey), grant)
      assert.deepEqual(await Promise.all(protectedPaths.map(path => readFile(path))), protectedBytes)
    } else {
      assert.deepEqual(plan.conflicts, [])
      assert.ok(!plan.files.some(file => file.path === runtime.metadataPath || file.path === ledger.filename))
      if (scenario === 'user-edits') assert.ok(!plan.files.some(file => file.path === join(skill, 'SKILL.md') || file.path === join(skill, 'install.json')))
      const result = await f.request<IntegrationRemoval>(requests.remove, { planId: plan.planId })
      assert.equal(result.state.state, 'disabled')
      assert.ok(result.removed.includes(join(runtime.installationRoot, 'entry.json')))
      if (scenario === 'unchanged') for (const name of ['SKILL.md', 'install.json']) assert.ok(result.removed.includes(join(skill, name)))
      else {
        assert.equal(await readFile(join(skill, 'SKILL.md'), 'utf8'), 'user-edited skill')
        assert.equal(await readFile(join(skill, 'install.json'), 'utf8'), 'foreign replacement metadata')
        assert.equal(await readFile(join(skill, 'notes.txt'), 'utf8'), 'user notes')
      }
      await deactivate()
      await f.start()
      assert.equal((await f.request<IntegrationState>(requests.read)).state, 'disabled')
    }
    assert.equal(await readFile(runtime.metadataPath, 'utf8'), invalid)
    assert.deepEqual(await readFile(ledger.filename), history)
    assert.deepEqual(await readdir(f.project), [])
  })
}
