import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { planUserInstallation, planUserRemoval, applyUserInstallation, removeUserInstallation } from '../src/plugin/user-integration.ts'
import type { InstallationInput } from '../src/plugin/user-integration.ts'
import { resolveSkillEntry, readLocalInstance } from '../src/plugin/skill-entry.ts'
import { readApplicationRuntime } from '../src/plugin/application-runtime.ts'

const exec = promisify(execFile)
const repo = resolve(import.meta.dirname, '..')
const status = (id = 'runtime-A') => ({ ok: true, result: { target: { kind: 'local' }, app: { running: true, pid: process.pid }, runtime: { runtimeId: id, appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId: id } })

async function tree(root: string): Promise<unknown[]> {
  const result: unknown[] = []
  for (const name of (await readdir(root)).sort()) {
    const path = join(root, name), info = await lstat(path, { bigint: true })
    result.push({ name, mode: String(info.mode), mtime: String(info.mtimeNs),
      content: info.isDirectory() ? await tree(path) : info.isSymbolicLink() ? 'link' : createHash('sha256').update(await readFile(path)).digest('hex') })
  }
  return result
}

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-install-')))
  const home = join(root, 'home'), project = join(root, 'project-A'), other = join(root, 'project-B')
  await Promise.all([mkdir(home), mkdir(project), mkdir(other)])
  const input: InstallationInput = { home, projects: { roots: [project], truncated: false }, workspaces: { roots: [other], truncated: false },
    queryStatus: async () => status(), resources: { clientCommand: [process.execPath, join(repo, 'src/plugin/host-cli.ts')], entryCommand: [process.execPath, join(repo, 'src/plugin/skill-client.ts')] } }
  t.after(async () => { await chmod(project, 0o700); await rm(root, { recursive: true, force: true }) })
  return { root, home, project, other, input }
}

test('shared-only plan is read-only and owns exactly two targets and six files', async t => {
  const f = await fixture(t)
  for (const directory of ['.codex', '.claude', '.orca', '.omp/agent']) {
    const skill = join(f.home, directory, 'skills/refra')
    await mkdir(skill, { recursive: true })
    await writeFile(join(skill, 'SKILL.md'), 'user-owned Agent-specific skill')
  }
  const before = await tree(f.root)
  const plan = await planUserInstallation(f.input)
  assert.equal(plan.scope, 'user-current-local-instance')
  assert.deepEqual(plan.conflicts, [])
  assert.deepEqual(plan.targets.map(target => ({ directory: target.directory, hosts: target.hosts, files: target.files.map(file => file.path) })), [
    { directory: join(f.home, '.local/state/orca-refra'), hosts: ['application'], files: ['application.json', 'entry.json', '.refra-owner.json'].map(name => join(f.home, '.local/state/orca-refra', name)) },
    { directory: join(f.home, '.agents/skills/refra'), hosts: ['agents-shared'], files: ['SKILL.md', 'install.json', '.refra-owner.json'].map(name => join(f.home, '.agents/skills/refra', name)) },
  ])
  assert.equal(plan.changes.length, 6)
  assert.ok(plan.changes.every(change => change.action === 'create'))
  assert.deepEqual(plan.transientPaths, [join(f.home, '.local/state/orca-refra/.refra-installing'),
    join(f.home, '.local/state/orca-refra/.refra-preserved-*'), join(f.home, '.agents/skills/refra/.refra-preserved-*')])
  assert.ok(plan.directories.includes(join(f.home, '.agents', 'skills', 'refra')))
  assert.deepEqual(await tree(f.root), before)
  await assert.rejects(applyUserInstallation(plan, { approved: false }), /批准/)
  assert.deepEqual(await tree(f.root), before)
})

test('shared-only plan never probes Agent-specific symlink roots', async t => {
  const f = await fixture(t)
  await mkdir(join(f.home, '.omp'))
  for (const directory of ['.codex', '.claude', '.orca', '.omp/agent']) {
    const path = join(f.home, directory)
    await symlink(path, path)
  }
  const before = await tree(f.home)
  const plan = await planUserInstallation(f.input)
  assert.deepEqual(plan.conflicts, [])
  assert.equal(plan.changes.length, 6)
  assert.deepEqual(await tree(f.home), before)
})

test('policy rejects missing user directory, incomplete lists and every registered project overlap including aliases', async t => {
  const f = await fixture(t)
  for (const override of [{ home: '' }, { home: 'relative' }, { projects: { roots: [], truncated: true } }, { workspaces: { roots: [], truncated: true } },
    { projects: { roots: [f.root], truncated: false } }]) {
    await assert.rejects(planUserInstallation({ ...f.input, ...override }), /用户目录|完整|项目|工作区/)
  }
  const app = join(f.home, '.local', 'state', 'orca-refra')
  await mkdir(join(app, 'registered-project'), { recursive: true })
  await assert.rejects(planUserInstallation({ ...f.input, workspaces: { roots: [join(app, 'registered-project')], truncated: false } }), /项目|工作区/)
  await rm(join(f.home, '.local'), { recursive: true })
  await symlink(f.other, join(f.home, '.local'))
  await assert.rejects(planUserInstallation(f.input), /项目|工作区/)
  await rm(join(f.home, '.local'))
  const nestedSkillProject = join(f.home, '.agents', 'skills', 'refra', 'registered-project')
  await mkdir(nestedSkillProject, { recursive: true })
  await assert.rejects(planUserInstallation({ ...f.input, projects: { roots: [nestedSkillProject], truncated: false } }), /项目|工作区/)
  await rm(join(f.home, '.agents'), { recursive: true })
  await mkdir(join(f.home, '.agents'))
  await symlink(f.other, join(f.home, '.agents', 'skills'))
  await assert.rejects(planUserInstallation(f.input), /项目|工作区/)
})

test('foreign application roots and same-name skills without a marker are conflicts, never adopted', async t => {
  const f = await fixture(t)
  const target = join(f.home, '.agents', 'skills', 'refra')
  await mkdir(target, { recursive: true })
  await writeFile(join(target, 'SKILL.md'), 'foreign skill')
  let plan = await planUserInstallation(f.input)
  assert.ok(plan.conflicts.some(message => message.includes(target)))
  const before = await tree(f.home)
  await assert.rejects(applyUserInstallation(plan, { approved: true }), /冲突/)
  assert.deepEqual(await tree(f.home), before)
  await rm(join(f.home, '.agents'), { recursive: true })
  const app = join(f.home, '.local', 'state', 'orca-refra')
  await mkdir(app, { recursive: true })
  await writeFile(join(app, 'notes'), 'not owned')
  plan = await planUserInstallation(f.input)
  assert.ok(plan.conflicts.some(message => message.includes(app)))
})

test('install, repeat, upgrade, edited conflict and explicit remove preserve users and all history', async t => {
  const f = await fixture(t)
  const agentRoots = ['.codex', '.claude', '.orca', '.omp/agent'].map(path => join(f.home, path))
  for (const path of agentRoots) {
    await mkdir(join(path, 'skills/refra'), { recursive: true })
    await writeFile(join(path, 'settings.json'), 'user settings')
    for (const name of ['SKILL.md', 'install.json', '.refra-owner.json']) await writeFile(join(path, 'skills/refra', name), `user-owned ${name}`)
  }
  const agentBefore = await Promise.all(agentRoots.map(tree))
  const plan = await planUserInstallation(f.input)
  const installed = await applyUserInstallation(plan, { approved: true })
  assert.deepEqual(await readApplicationRuntime(installed.runtime.metadataPath), installed.runtime)
  assert.equal(installed.changed.length, 6)
  assert.deepEqual(await Promise.all(agentRoots.map(tree)), agentBefore)
  const original = await tree(f.home)
  assert.deepEqual((await applyUserInstallation(plan, { approved: true })).changed, [])
  assert.deepEqual(await tree(f.home), original)
  assert.deepEqual(await Promise.all(agentRoots.map(tree)), agentBefore)
  const movedPackage = join(f.root, 'new-package')
  await mkdir(movedPackage)
  const movedEntry = join(movedPackage, 'plugin/skill-client.ts')
  await mkdir(join(movedPackage, 'plugin'))
  await mkdir(join(movedPackage, 'shared'))
  for (const name of ['skill-client.ts', 'skill-entry.ts', 'host-cli-commands.ts', 'host-protocol.ts', 'configuration.ts', 'integration-resources.ts', 'native-process.ts', 'local-paths.ts']) {
    await writeFile(join(movedPackage, 'plugin', name), await readFile(join(repo, 'src/plugin', name)))
  }
  await writeFile(join(movedPackage, 'shared/plugin-contract.ts'), await readFile(join(repo, 'src/shared/plugin-contract.ts')))
  const upgraded = await planUserInstallation({ ...f.input, resources: { clientCommand: [process.execPath, '--trace-warnings', join(repo, 'src/plugin/host-cli.ts')], entryCommand: [process.execPath, movedEntry] } })
  assert.deepEqual(upgraded.identity, plan.identity)
  assert.ok((await applyUserInstallation(upgraded, { approved: true })).changed.some(path => path.endsWith('entry.json')))
  const movedStatusCli = join(f.root, 'moved-status-orca')
  await writeFile(movedStatusCli, `#!${process.execPath}\nconsole.log(${JSON.stringify(JSON.stringify(status()))})\n`)
  await chmod(movedStatusCli, 0o700)
  const movedHelp = await exec(process.execPath, [movedEntry, join(installed.runtime.installationRoot, 'entry.json'), '--help'],
    { env: { ...process.env, ORCA_CLI_COMMAND: movedStatusCli } })
  assert.match(movedHelp.stdout, /Usage/)
  assert.equal(movedHelp.stderr, '')
  assert.deepEqual(await Promise.all(agentRoots.map(tree)), agentBefore)
  const skill = join(f.home, '.agents', 'skills', 'refra')
  await writeFile(join(skill, 'notes.txt'), 'user notes')
  await writeFile(join(skill, 'SKILL.md'), 'user edited skill')
  const history = join(installed.runtime.installationRoot, 'installations', 'history.sqlite')
  await mkdir(join(installed.runtime.installationRoot, 'installations'), { recursive: true })
  await writeFile(history, 'prior history bytes')
  const beforeHistory = await readFile(history)
  const dirty = await planUserInstallation(f.input)
  assert.ok(dirty.conflicts.some(message => message.includes('SKILL.md')))
  await assert.rejects(applyUserInstallation(dirty, { approved: true }), /冲突/)
  const removed = await removeUserInstallation(await planUserRemoval(f.input), { approved: true })
  assert.ok(removed.preserved.includes(join(skill, 'SKILL.md')))
  assert.equal(await readFile(join(skill, 'SKILL.md'), 'utf8'), 'user edited skill')
  assert.equal(await readFile(join(skill, 'notes.txt'), 'utf8'), 'user notes')
  assert.deepEqual(await readFile(history), beforeHistory)
  assert.deepEqual(await readApplicationRuntime(installed.runtime.metadataPath), installed.runtime)
  assert.ok(removed.preserved.includes(installed.runtime.metadataPath))
  assert.deepEqual(await Promise.all(agentRoots.map(tree)), agentBefore)
})

test('a fresh caller status is required and a second instance never wins by mtime', async t => {
  const f = await fixture(t)
  const first = await planUserInstallation(f.input)
  await applyUserInstallation(first, { approved: true })
  const second = await planUserInstallation({ ...f.input, queryStatus: async () => status('runtime-B') })
  assert.deepEqual(second.identity, first.identity)
  assert.ok(second.conflicts.some(message => /实例/.test(message)))
  await assert.rejects(applyUserInstallation(second, { approved: true }), /冲突/)
  const entry = join(first.runtime.installationRoot, 'entry.json')
  await assert.rejects(resolveSkillEntry(entry, async () => status('runtime-B')), /实例/)
  await assert.rejects(readLocalInstance(async () => ({ verified: true, runtimeId: 'runtime-A' })), /status/)
  await assert.rejects(readLocalInstance(async () => ({ ...status(), _meta: { runtimeId: 'runtime-B' } })), /status|实例/)
  await removeUserInstallation(await planUserRemoval(f.input), { approved: true })
  const restarted = await planUserInstallation({ ...f.input, queryStatus: async () => status('runtime-B') })
  assert.deepEqual(restarted.identity, first.identity)
  await applyUserInstallation(restarted, { approved: true })
  assert.equal((await resolveSkillEntry(entry, async () => status('runtime-B'))).runtimeId, 'runtime-B')
})

test('corrupt application identity never resets and interrupted publication can reuse the committed identity', async t => {
  const f = await fixture(t)
  const plan = await planUserInstallation(f.input)
  assert.equal(plan.persistedIdentity, false)
  await assert.rejects(readFile(plan.runtime.metadataPath), { code: 'ENOENT' })
  const skill = join(f.home, '.agents/skills/refra')
  const claim = join(plan.runtime.installationRoot, '.refra-installing')
  f.input.queryStatus = async () => {
    if (existsSync(claim)) await chmod(skill, 0o500)
    return status()
  }
  await assert.rejects(applyUserInstallation(plan, { approved: true }), { code: 'EACCES' })
  assert.deepEqual(await readApplicationRuntime(plan.runtime.metadataPath), plan.runtime)
  await assert.rejects(readFile(claim), { code: 'ENOENT' })
  await chmod(skill, 0o700)
  f.input.queryStatus = async () => status()
  const retry = await planUserInstallation(f.input)
  assert.deepEqual(retry.conflicts, [])
  assert.deepEqual(retry.identity, plan.identity)
  assert.deepEqual((await applyUserInstallation(retry, { approved: true })).runtime, plan.runtime)
  const bytes = await readFile(plan.runtime.metadataPath)
  await writeFile(plan.runtime.metadataPath, '{broken identity')
  const corrupt = await tree(f.home)
  await assert.rejects(planUserInstallation(f.input), /JSON|json|position|property/)
  assert.deepEqual(await tree(f.home), corrupt)
  await writeFile(plan.runtime.metadataPath, bytes)
  assert.deepEqual((await planUserInstallation(f.input)).identity, plan.identity)
})

test('corrupt identity removal plans cannot enable the application or delete modified identity and history', async t => {
  const f = await fixture(t)
  const { runtime } = await applyUserInstallation(await planUserInstallation(f.input), { approved: true })
  const history = join(runtime.installationRoot, 'installations/history.sqlite')
  await mkdir(join(runtime.installationRoot, 'installations'))
  await writeFile(history, 'retained history')
  await writeFile(runtime.metadataPath, '{invalid identity')
  const before = await tree(f.home)
  const plan = await planUserRemoval(f.input)
  assert.deepEqual(plan.removalConflicts, [])
  assert.deepEqual(plan.changes.map(file => file.path).sort(), [join(runtime.installationRoot, 'entry.json'),
    join(f.home, '.agents/skills/refra/SKILL.md'), join(f.home, '.agents/skills/refra/install.json')].sort())
  await assert.rejects(applyUserInstallation(plan, { approved: true }), /移除计划/)
  await assert.rejects(planUserInstallation(f.input), SyntaxError)
  assert.deepEqual(await tree(f.home), before)
  const removed = await removeUserInstallation(plan, { approved: true })
  assert.ok(removed.removed.includes(join(f.home, '.agents/skills/refra/SKILL.md')))
  assert.equal(await readFile(runtime.metadataPath, 'utf8'), '{invalid identity')
  assert.equal(await readFile(history, 'utf8'), 'retained history')
  await assert.rejects(readApplicationRuntime(runtime.metadataPath), SyntaxError)
})

test('apply rejects new foreign files and touched owned files after approval without overwriting them', async t => {
  const f = await fixture(t)
  const plan = await planUserInstallation(f.input)
  const app = plan.runtime.installationRoot
  await mkdir(app, { recursive: true })
  await writeFile(join(app, 'entry.json'), 'foreign after planning')
  await assert.rejects(applyUserInstallation(plan, { approved: true }), /冲突|变化/)
  assert.equal(await readFile(join(app, 'entry.json'), 'utf8'), 'foreign after planning')
  await rm(app, { recursive: true })
  const fresh = await planUserInstallation(f.input)
  await applyUserInstallation(fresh, { approved: true })
  const upgrade = await planUserInstallation({ ...f.input, resources: { ...f.input.resources, clientCommand: [process.execPath, '--trace-warnings', join(repo, 'src/plugin/host-cli.ts')] } })
  const entry = join(app, 'entry.json')
  const content = await readFile(entry)
  await utimes(entry, new Date(1), new Date(1))
  await assert.rejects(applyUserInstallation(upgrade, { approved: true }), /变化/)
  assert.deepEqual(await readFile(entry), content)
})

test('concurrent installers do not replace each other and an interrupted claim is not silently stolen', async t => {
  const f = await fixture(t)
  const plan = await planUserInstallation(f.input)
  const outcomes = await Promise.allSettled([applyUserInstallation(plan, { approved: true }), applyUserInstallation(plan, { approved: true })])
  assert.ok(outcomes.some(result => result.status === 'fulfilled'))
  assert.deepEqual(await readApplicationRuntime(plan.runtime.metadataPath), plan.runtime)
  await writeFile(join(plan.runtime.installationRoot, '.refra-installing'), 'interrupted owner claim')
  const blocked = await planUserInstallation(f.input)
  assert.ok(blocked.conflicts.some(message => /占用|中断/.test(message)))
  await assert.rejects(applyUserInstallation(blocked, { approved: true }), /冲突/)
  assert.equal(await readFile(join(plan.runtime.installationRoot, '.refra-installing'), 'utf8'), 'interrupted owner claim')
})

test('generated metadata resolves and runs NI-04 help with the business project write-denied', async t => {
  const f = await fixture(t)
  await mkdir(join(f.project, '.orca', 'refra-v1'), { recursive: true })
  await writeFile(join(f.project, '.orca', 'refra-v1', 'meetings.sqlite'), 'isolated old-history fingerprint fixture')
  await chmod(f.project, 0o500)
  const before = await tree(f.project)
  const { stdout } = await exec(process.execPath, ['--permission', `--allow-fs-read=${repo}`, `--allow-fs-read=${f.root}`, `--allow-fs-write=${f.home}`, '--allow-child-process', join(repo, 'tests/fixtures/user-installer.mjs')],
    { cwd: f.project, env: { HOME: f.home, FIXTURE_PROJECT: f.project, FIXTURE_REPO: repo }, timeout: 10_000 })
  const result = JSON.parse(stdout)
  assert.match(result.help, /refra --application configuration/)
  assert.equal(result.runtime.metadataPath, join(f.home, '.local', 'state', 'orca-refra', 'application.json'))
  assert.deepEqual(await tree(f.project), before)
  assert.equal(result.projectWriteDenied, true)
  assert.equal(result.route.runtimeId, 'runtime-A')
  assert.deepEqual(result.route.clientArgv.slice(-2), [join(repo, 'src/plugin/host-cli.ts'), '--application'])
})

test('approved reinstall reuses the application identity while a foreign root still cannot be removed', async t => {
  const f = await fixture(t)
  const plan = await planUserInstallation(f.input)
  await applyUserInstallation(plan, { approved: true })
  const history = join(plan.runtime.installationRoot, 'installations/history.sqlite')
  await mkdir(join(plan.runtime.installationRoot, 'installations'))
  await writeFile(history, 'retained complete history')
  const before = await tree(f.home)
  const reinstalled = await planUserInstallation({ ...f.input, resources: { ...f.input.resources,
    clientCommand: [process.execPath, '--trace-warnings', join(repo, 'src/plugin/host-cli.ts')] } })
  assert.deepEqual(reinstalled.conflicts, [])
  assert.deepEqual(reinstalled.runtime, plan.runtime)
  assert.deepEqual(await tree(f.home), before)
  await assert.rejects(applyUserInstallation(reinstalled, { approved: false }), /批准/)
  assert.deepEqual(await tree(f.home), before)
  await applyUserInstallation(reinstalled, { approved: true })
  assert.deepEqual((await resolveSkillEntry(join(plan.runtime.installationRoot, 'entry.json'), async () => status())).clientArgv,
    [...reinstalled.input.resources.clientCommand, '--application'])
  assert.equal(await readFile(history, 'utf8'), 'retained complete history')
  assert.deepEqual((await applyUserInstallation(reinstalled, { approved: true })).changed, [])
  const fresh = await fixture(t)
  const foreignPlan = await planUserInstallation(fresh.input)
  const untouched = await tree(fresh.home)
  await assert.rejects(removeUserInstallation(foreignPlan, { approved: true }), /owned/)
  assert.deepEqual(await tree(fresh.home), untouched)
})

test('approved package argv cannot be changed after planning, and metadata cannot cache caller identity', async t => {
  const f = await fixture(t)
  const plan = await planUserInstallation(f.input)
  f.input.resources = { ...f.input.resources, clientCommand: [process.execPath, '--trace-warnings', join(repo, 'src/plugin/host-cli.ts')] }
  await assert.rejects(applyUserInstallation(plan, { approved: true }), /批准.*内容变化/)
  const fresh = await planUserInstallation(f.input)
  await applyUserInstallation(fresh, { approved: true })
  const entry = join(fresh.runtime.installationRoot, 'entry.json')
  const metadata = JSON.parse(await readFile(entry, 'utf8'))
  await writeFile(entry, JSON.stringify({ ...metadata, terminalId: 'term_must-not-cache', projectId: 'not-a-current-caller' }))
  await assert.rejects(resolveSkillEntry(entry, async () => { throw new Error('Malformed entry must not query status') }), /元数据|身份/)
})

test('a retained application identity can recreate missing generated entries without adopting foreign files or changing history', async t => {
  const f = await fixture(t)
  const initial = await planUserInstallation(f.input)
  const { runtime } = await applyUserInstallation(initial, { approved: true })
  const data = join(runtime.installationRoot, 'installations')
  await mkdir(data)
  const history = join(data, 'history.sqlite')
  await writeFile(history, 'all retained application history')
  const identity = await readFile(runtime.metadataPath)
  await rm(join(runtime.installationRoot, 'entry.json'))
  await rm(join(runtime.installationRoot, '.refra-owner.json'))
  const next = await planUserInstallation(f.input)
  assert.deepEqual(next.conflicts, [])
  assert.deepEqual(next.runtime, runtime)
  await applyUserInstallation(next, { approved: true })
  assert.deepEqual(await readFile(runtime.metadataPath), identity)
  assert.equal(await readFile(history, 'utf8'), 'all retained application history')
  assert.equal((await resolveSkillEntry(join(runtime.installationRoot, 'entry.json'), async () => status())).contextPath, runtime.metadataPath)
  await rm(join(runtime.installationRoot, '.refra-owner.json'))
  await writeFile(join(runtime.installationRoot, 'entry.json'), 'a truly foreign replacement')
  const foreign = await planUserInstallation(f.input)
  assert.ok(foreign.conflicts.some(message => message.includes('entry.json')))
  await assert.rejects(applyUserInstallation(foreign, { approved: true }), /冲突/)
  assert.equal(await readFile(join(runtime.installationRoot, 'entry.json'), 'utf8'), 'a truly foreign replacement')
  assert.deepEqual(await readdir(f.project), [])
})
