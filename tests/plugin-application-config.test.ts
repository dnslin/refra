import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import { after, before } from 'node:test'
import type { TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import { applicationDirectories, readApplicationRuntime } from '../src/plugin/application-runtime.ts'
import { createHostService, discoverScopes } from '../src/plugin/host-service.ts'
import { deliveryName, publishDelivery, readDelivery, regularDatabase } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'
import { savePreparation } from './fixtures/saved-preparation.ts'

const exec = promisify(execFile)
const repo = resolve(import.meta.dirname, '..')

let temporary: string, packaged: string
const sqlite = (await probeSQLite()).sqlite
assert.ok(sqlite)
const actorIdentity = { projectId: 'repo:fixture', workspaceId: 'fixture-workspace', handle: 'term_fixture-host', incarnationId: 'instance-term_fixture-host' }
const preparation = { topic: '  应用级配置 😀  ', constraints: '\n保留原文\n', seats: [
  { seatId: 'seat-a', displayName: 'A', agent: 'codex', role: '提案' },
  { seatId: 'seat-b', displayName: 'B', agent: 'codex', role: '评审' },
] }

before(async () => {
  temporary = await realpath(await mkdtemp(join(tmpdir(), 'refra-application-')))
  const { stdout } = await exec(process.execPath, ['scripts/build-plugin.ts', '--isolated'], { cwd: repo, timeout: 60_000 })
  const output = stdout.match(/^Orca plugin package: (.+)$/m)?.[1]
  assert.ok(output, stdout)
  assert.ok(output.startsWith(join(repo, '.orca', 'refra-ordinary-')), output)
  packaged = join(temporary, "package host's 空格")
  try { await cp(output, packaged, { recursive: true }) } finally { await rm(output, { recursive: true, force: true }) }
})
after(async () => { if (temporary) await rm(temporary, { recursive: true, force: true }) })

async function permissions(root: string, writable: boolean): Promise<void> {
  await chmod(root, writable ? 0o700 : 0o500)
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) await permissions(path, writable)
    else if (entry.isFile()) await chmod(path, writable ? 0o600 : 0o400)
  }
}

async function projectTree(root: string, prefix = ''): Promise<unknown[]> {
  const info = await lstat(root, { bigint: true })
  const rows: unknown[] = [{ path: prefix, mode: String(info.mode), mtime: String(info.mtimeNs), kind: 'directory' }]
  for (const name of (await readdir(root)).sort()) {
    const path = join(root, name), relative = prefix ? `${prefix}/${name}` : name
    const stat = await lstat(path, { bigint: true })
    if (stat.isDirectory()) rows.push(...await projectTree(path, relative))
    else rows.push({ path: relative, mode: String(stat.mode), mtime: String(stat.mtimeNs), kind: stat.isSymbolicLink() ? 'link' : 'file',
      content: stat.isSymbolicLink() ? await readlink(path) : createHash('sha256').update(await readFile(path)).digest('hex') })
  }
  return rows
}

async function fixture(t: TestContext) {
  const path = await realpath(await mkdtemp(join(temporary, 'scenario-')))
  const project = join(path, 'project'), application = join(path, 'application'), bin = join(path, 'bin')
  await mkdir(join(project, 'nested'), { recursive: true })
  await mkdir(application)
  await mkdir(bin)
  await symlink(process.execPath, join(bin, 'node'))
  await writeFile(join(bin, 'orca'), `#!${process.execPath}\n${await readFile(join(repo, 'tests/fixtures/package-orca.mjs'), 'utf8')}`)
  await chmod(join(bin, 'orca'), 0o700)
  const context = join(application, 'installation.json')
  const metadata = { version: 1, installationRoot: application, installationId: 'fixture-install', profileId: 'fixture-profile' }
  await writeFile(context, JSON.stringify(metadata))
  const env = { PATH: bin, HOME: path, ORCA_CLI_COMMAND: join(bin, 'orca'), ORCA_TERMINAL_HANDLE: actorIdentity.handle, ORCA_REFRA_CONTEXT: context,
    PACKAGE_TEST_ROOT: project, PACKAGE_TEST_PACKAGE: packaged, PACKAGE_TEST_REPO: repo,
    PACKAGE_TEST_CALLS: join(application, 'calls.jsonl'), PACKAGE_TEST_MESSAGES: join(application, 'messages.jsonl') }
  const flags = ['--permission', `--allow-fs-read=${temporary}`, `--allow-fs-write=${application}`, '--allow-child-process']
  t.after(() => permissions(project, true))
  const client = (args: string[], override: NodeJS.ProcessEnv = {}) => exec(process.execPath, [...flags, join(packaged, 'host-cli.mjs'), ...args],
    { cwd: join(project, 'nested'), env: { ...env, ...override }, timeout: 15_000 })
  return { path, project, application, context, metadata, env, client }
}

async function refused(promise: Promise<unknown>, pattern: RegExp, code = 1) {
  await assert.rejects(promise, (error: Error & { code?: string | number; stderr?: string; stdout?: string }) => {
    assert.equal(error.code, code, error.stderr)
    assert.match((error.stderr ?? '') + (error.stdout ?? ''), pattern)
    return true
  })
}



test('application client refuses missing context, legacy fallback, incomplete actions and an explicit from override', async t => {
  const f = await fixture(t)
  await permissions(f.project, false)
  const before = await projectTree(f.project)
  await refused(f.client(['--application', 'configuration'], { ORCA_REFRA_CONTEXT: undefined }), /缺少.*ORCA_REFRA_CONTEXT/)
  await refused(f.client(['--application', 'configuration'], { ORCA_REFRA_CONTEXT: 'relative.json' }), /规范绝对/)
  await refused(f.client(['configuration']), /不会降级项目协议/)
  for (const operation of ['create', 'claim', 'recover-host', 'history']) await refused(f.client(['--application', operation]), /缺少 --/)
  await refused(f.client(['--application', 'bind']), /不支持的主持命令/)
  await refused(f.client(['--application', 'configuration', '--from', 'term_other']), /Unknown option.*from/)
  assert.deepEqual(await projectTree(f.project), before)
  assert.ok(!(await readdir(f.application)).includes('calls.jsonl'))
})

test('application context rejects relative, missing, escaped and project-contained roots including symlink aliases', async t => {
  for (const kind of ['relative', 'missing', 'no-root', 'escape-id', 'outside-metadata', 'equal', 'project', 'alias', 'child-link']) {
    const f = await fixture(t)
    let context = f.context
    const metadata = { ...f.metadata }
    if (kind === 'relative') metadata.installationRoot = '.'
    if (kind === 'missing') metadata.installationRoot = join(f.path, 'missing-installation')
    if (kind === 'escape-id') metadata.installationId = '../escape'
    if (kind === 'outside-metadata') context = join(f.path, 'outside.json')
    if (['equal', 'project', 'alias'].includes(kind)) {
      metadata.installationRoot = kind === 'equal' ? f.project : join(f.project, 'nested')
      context = join(metadata.installationRoot, 'installation.json')
      if (kind === 'alias') {
        metadata.installationRoot = join(f.path, 'project-alias')
        await symlink(join(f.project, 'nested'), metadata.installationRoot)
      }
    }
    if (kind === 'child-link') {
      await mkdir(join(f.application, 'installations'))
      await symlink(f.project, join(f.application, 'installations', metadata.installationId))
    }
    await writeFile(context, JSON.stringify(kind === 'no-root' ? { version: 1, installationId: metadata.installationId, profileId: metadata.profileId } : metadata))
    await permissions(f.project, false)
    const before = await projectTree(f.project)
    await refused(f.client(['--application', 'configuration'], { ORCA_REFRA_CONTEXT: context }), /规范|ENOENT|安装元数据|越出|业务项目内|协议目录/)
    assert.deepEqual(await projectTree(f.project), before, kind)
  }
})

test('application client retains original terminal root and workspace verification', async t => {
  const f = await fixture(t)
  const other = join(f.path, 'other-project')
  await mkdir(other)
  await refused(f.client(['--application', 'configuration'], { PACKAGE_TEST_TERMINAL_ROOT: other }), /工作区.*不一致/)
  await refused(f.client(['--application', 'configuration'], { PACKAGE_TEST_TERMINAL_WORKSPACE: 'another-workspace' }), /终端实例或工作区无法核实/)
  assert.deepEqual(await readdir(f.project), ['nested'])
  assert.ok(!(await readdir(f.application)).includes('installations'))
})

test('application service rejects cross-scope and unverified commands while preserving pending and expiry semantics', async t => {
  const f = await fixture(t)
  await permissions(f.project, false)
  const before = await projectTree(f.project)
  const runtime = await readApplicationRuntime(f.context)
  const actor = { ...actorIdentity, root: f.project }
  const scope = { projectId: 'fixture', workspaceId: actor.workspaceId, root: actor.root }
  const dirs = await applicationDirectories(runtime, actor, true)
  assert.ok(dirs)
  const stamp = { installationId: runtime.installationId, profileId: runtime.profileId }
  const command = (id: string): HostCommand => ({ protocolVersion: 1, commandId: id, issuedAt: Date.now(), actor, action: { operation: 'configuration' }, runtime: stamp })
  const store = new MeetingStore(sqlite!, await regularDatabase(dirs.state), scope)
  try { savePreparation(store, { project: { hostId: 'local', projectId: scope.projectId, workspaceId: scope.workspaceId, workspaceName: 'Fixture' }, revision: 17, configuration: preparation }) } finally { store.close() }
  const errors: string[] = []
  const service = (startedAt = 0) => createHostService({ application: runtime, sqlite, startedAt,
    query: async args => { assert.deepEqual(args.slice(0, 2), ['terminal', 'show']); return { terminal: { ...actor, executionHostId: 'local', connected: true, worktreePath: actor.root } } },
    changed() { throw new Error('Configuration must not emit a business change') }, report(_operation, error) { errors.push(String(error)) } })
  async function deliver(item: HostCommand, target = service()) {
    const name = deliveryName(item)
    await publishDelivery(dirs!.inbox, name, item)
    await target.consume(scope, () => true)
    return (await readDelivery(dirs!.receipts, name) as ReceiptEnvelope).result
  }
  const complete = command('missing-runtime'), malformed: Record<string, unknown> = { ...complete }
  delete malformed.runtime
  const malformedName = deliveryName(complete)
  await writeFile(join(dirs.inbox, malformedName), JSON.stringify(malformed))
  await service().consume(scope, () => true)
  assert.equal((await readDelivery(dirs.receipts, malformedName) as ReceiptEnvelope).result.ok, false)
  assert.equal((await deliver({ ...command('wrong-profile'), runtime: { ...stamp, profileId: 'other-profile' } })).ok, false)
  for (const identity of [{ projectId: 'repo:other' }, { workspaceId: 'other-workspace' }, { root: f.path }]) {
    const result = await deliver({ ...command(`wrong-scope-${Object.keys(identity)[0]}`), actor: { ...actor, ...identity } })
    assert.equal(result.ok, false)
    if (result.ok) assert.fail('Wrong scopes must be rejected')
    assert.equal(result.error.code, 'project_root_unverified')
  }
  const blocked = await deliver({ ...command('write-replay'), actor: { ...actor, runId: 'run_fixture' }, action: { operation: 'stop', meetingId: 'not-created' } })
  assert.equal(blocked.ok, false)
  if (blocked.ok) assert.fail('Unverified host mutations must fail')
  assert.equal(blocked.error.code, 'host_binding_unverified')
  const good = command('same-id')
  const saved = await deliver(good)
  assert.ok(saved.ok && saved.value.state === 'configuration')
  assert.equal(saved.value.revision, 17)
  assert.deepEqual(saved.value.configuration, preparation)
  const conflicting = await deliver({ ...good, actor: { ...actor, incarnationId: 'other-incarnation' } })
  assert.equal(conflicting.ok, false)
  if (conflicting.ok) assert.fail('Changed content must conflict with a previous command id')
  assert.equal(conflicting.error.code, 'command_id_conflict')
  const queued = command('expired')
  const expired = await deliver(queued, service(queued.issuedAt + 1))
  assert.equal(expired.ok, false)
  if (expired.ok) assert.fail('Old Worker commands must expire')
  assert.equal(expired.error.code, 'command_expired')
  const database = new sqlite!.DatabaseSync(await regularDatabase(dirs.state))
  database.exec("CREATE TRIGGER reject_config_receipt BEFORE INSERT ON commands BEGIN SELECT RAISE(ABORT, 'fixture uncertain commit'); END;")
  database.close()
  const pending = command('unknown-original-id')
  const pendingName = deliveryName(pending)
  await publishDelivery(dirs.inbox, pendingName, pending)
  await service().consume(scope, () => true)
  assert.ok(errors.some(error => error.includes('fixture uncertain commit')))
  assert.ok((await readdir(dirs.inbox)).includes(pendingName))
  await refused(f.client(['--application', 'receipt', '--command-id', pending.commandId]), /receipt_pending/, 2)
  const workspaces = [{ id: scope.workspaceId, projectId: scope.projectId, hostId: 'local', path: scope.root }]
  assert.deepEqual(await discoverScopes(workspaces, async () => [{ id: scope.projectId, hostId: 'local', kind: 'git' as const, path: scope.root }], runtime), [scope])
  assert.deepEqual(await discoverScopes(workspaces, async () => [{ id: scope.projectId, hostId: 'local', kind: 'git' as const, path: f.application }], runtime), [])
  assert.deepEqual(await projectTree(f.project), before)
})

test('application directories isolate installation profile, project and workspace without reading another profile receipt', async t => {
  const f = await fixture(t)
  const runtime = await readApplicationRuntime(f.context)
  const actor = { ...actorIdentity, root: f.project }
  const dirs = await applicationDirectories(runtime, actor, true)
  assert.ok(dirs)
  const item: HostCommand = { protocolVersion: 1, commandId: 'profile-private', issuedAt: Date.now(), actor, action: { operation: 'configuration' },
    runtime: { installationId: runtime.installationId, profileId: runtime.profileId } }
  await publishDelivery(dirs.receipts, deliveryName(item), { commandId: item.commandId, result: { contractVersion: 1, ok: false,
    error: { code: 'storage_unavailable', message: 'private-profile-receipt' } } })
  await refused(f.client(['--application', 'receipt', '--command-id', item.commandId]), /private-profile-receipt/)
  for (const identity of [{ ...actor, projectId: 'repo:other' }, { ...actor, workspaceId: 'other-workspace' }]) {
    const isolated = await applicationDirectories(runtime, identity, true)
    assert.ok(isolated)
    assert.notEqual(isolated.state, dirs.state)
    assert.deepEqual(await readdir(isolated.receipts), [])
  }
  for (const override of [{ profileId: 'other-profile' }, { installationId: 'other-installation' }]) {
    const context = join(f.application, `${Object.keys(override)[0]}.json`)
    await writeFile(context, JSON.stringify({ ...f.metadata, ...override }))
    const isolated = await applicationDirectories(await readApplicationRuntime(context), actor, true)
    assert.ok(isolated)
    assert.notEqual(isolated.state, dirs.state)
    await refused(f.client(['--application', 'receipt', '--command-id', item.commandId], { ORCA_REFRA_CONTEXT: context }), /receipt_pending/, 2)
  }
  assert.deepEqual(await readdir(f.project), ['nested'])
})
