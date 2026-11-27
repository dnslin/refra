import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { TestContext } from 'node:test'
import * as integration from '../src/plugin/user-integration.ts'
import type { InstallationInput } from '../src/plugin/user-integration.ts'
import { parseOwner, readLocalInstance, resolveSkillEntry } from '../src/plugin/skill-entry.ts'

const repo = resolve(import.meta.dirname, '..')
const key = 'refra.bootstrap.identity.v1'
const status = (runtimeId = 'runtime-A', pid = 41001) => ({ ok: true, result: { target: { kind: 'local' }, app: { running: true, pid }, runtime: { runtimeId, appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId } })
type ProcessState = 'running' | 'gone' | 'denied' | 'io-error'

async function files(root: string, prefix = ''): Promise<unknown[]> {
  const rows: unknown[] = []
  for (const name of (await readdir(root)).sort()) {
    const path = join(root, name), label = join(prefix, name), info = await lstat(path, { bigint: true })
    if (info.isDirectory()) rows.push(...await files(path, label))
    else rows.push({ path: label, mode: String(info.mode), mtime: String(info.mtimeNs), sha: createHash('sha256').update(await readFile(path)).digest('hex') })
  }
  return rows
}

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-restart-')))
  const home = join(root, 'home'), project = join(root, 'business')
  await Promise.all([mkdir(home), mkdir(project)])
  t.after(() => rm(root, { recursive: true, force: true }))
  const records = new Map<string, unknown>(), processes = new Map<number, ProcessState>([[41001, 'running'], [41002, 'running'], [41003, 'running']])
  const calls: { pid: number; signal: number; locked: boolean }[] = []
  let writes = 0, response = status()
  let duringProbe: (() => void) | undefined
  const app = join(home, '.local/state/orca-refra'), claim = join(app, '.refra-installing')
  const input: InstallationInput = { home, projects: { roots: [project], truncated: false }, workspaces: { roots: [], truncated: false },
    store: { async get(name) { return records.get(name) ?? null }, async set(name, value) { writes++; records.set(name, structuredClone(value)) } },
    queryStatus: async () => structuredClone(response),
    signalProcess(pid: number, signal: 0) {
      calls.push({ pid, signal, locked: existsSync(claim) })
      assert.equal(signal, 0)
      assert.ok(processes.has(pid), `Unexpected PID observation ${pid}`)
      duringProbe?.()
      const state = processes.get(pid)
      if (state !== 'running') throw Object.assign(new Error(`fixture process ${state}`), { code: state === 'gone' ? 'ESRCH' : state === 'denied' ? 'EPERM' : 'EIO' })
    },
    resources: { clientCommand: [process.execPath, join(repo, 'src/plugin/host-cli.ts')], entryCommand: [process.execPath, join(repo, 'src/plugin/skill-client.ts')] } }
  const first = await integration.planUserInstallation(input)
  const installed = await integration.applyUserInstallation(first, { approved: true })
  const history = join(app, 'installations/history.sqlite')
  await mkdir(join(app, 'installations'))
  await writeFile(history, 'fixture historical bytes: never migrate or reset')
  return { root, home, app, claim, history, input, first, installed, records, processes, calls,
    writes: () => writes, setStatus: (id: string, pid: number) => { response = status(id, pid) }, onProbe: (callback: () => void) => { duringProbe = callback } }
}

test('normal restart preflight accepts a proven exited app and refreshes without remove or user input', async t => {
  const f = await fixture(t)
  const oldContext = await readFile(f.installed.runtime.metadataPath)
  const oldHistory = await readFile(f.history), identity = structuredClone(f.records.get(key))
  f.processes.set(41001, 'gone')
  f.setStatus('runtime-B', 41002)
  const plan = await integration.planUserInstallation(f.input)
  assert.deepEqual(plan.conflicts, [], 'ESRCH for the recorded old app PID must permit normal restart planning')
  const restarted = await integration.refreshUserInstallation(f.input)
  assert.deepEqual(restarted.runtime, f.installed.runtime)
  assert.deepEqual(f.records.get(key), identity)
  assert.equal(f.writes(), 1)
  assert.deepEqual(await readFile(f.installed.runtime.metadataPath), oldContext)
  assert.deepEqual(await readFile(f.history), oldHistory)
  const entry = join(f.app, 'entry.json')
  assert.equal((await resolveSkillEntry(entry, async () => status('runtime-B', 41002))).runtimeId, 'runtime-B')
  await assert.rejects(resolveSkillEntry(entry, async () => status()), /实例/)
  assert.ok(f.calls.some(call => call.locked), 'The old process must be observed again while publication is exclusively held')
  assert.ok(f.calls.every(call => call.pid === 41001 && call.signal === 0))
})

test('same runtime worker reload and package upgrade retain IDs and avoid duplicate writes', async t => {
  const f = await fixture(t)
  const before = await files(f.home)
  const unchanged = await integration.refreshUserInstallation(f.input)
  assert.deepEqual(unchanged.changed, [])
  assert.deepEqual(await files(f.home), before)
  const upgraded = { ...f.input, resources: { ...f.input.resources, clientCommand: [process.execPath, '--trace-warnings', join(repo, 'src/plugin/host-cli.ts')] } }
  const result = await integration.refreshUserInstallation(upgraded)
  assert.deepEqual(result.runtime, f.installed.runtime)
  assert.ok(result.changed.includes(join(f.app, 'entry.json')))
  const afterUpgrade = await files(f.home)
  assert.deepEqual((await integration.refreshUserInstallation(upgraded)).changed, [])
  assert.deepEqual(await files(f.home), afterUpgrade)
  assert.equal(f.writes(), 1)
  assert.deepEqual(f.calls, [], 'Same-instance refresh does not need a PID takeover observation')
})

for (const state of ['running', 'denied', 'io-error'] as const) {
  test(`old PID ${state} refuses automatic restart while preserving metadata and history`, async t => {
    const f = await fixture(t)
    const before = await files(f.home), identity = structuredClone(f.records.get(key))
    f.processes.set(41001, state)
    f.setStatus('runtime-B', 41002)
    await assert.rejects(integration.refreshUserInstallation(f.input), /冲突|实例|unknown|存活/)
    assert.deepEqual(await files(f.home), before)
    assert.deepEqual(f.records.get(key), identity)
    assert.equal(f.writes(), 1)
  })
}

test('PID reuse and same-process hot runtime changes remain conservative conflicts', async t => {
  const f = await fixture(t)
  const before = await files(f.home)
  f.processes.set(41001, 'running') // A reused PID is indistinguishable from an old app that is still running.
  f.setStatus('runtime-B', 41002)
  await assert.rejects(integration.refreshUserInstallation(f.input), /冲突|实例|存活/)
  f.processes.set(41001, 'gone')
  f.setStatus('runtime-B', 41001)
  await assert.rejects(integration.refreshUserInstallation(f.input), /冲突|实例|PID/)
  f.setStatus('runtime-A', 41002)
  await assert.rejects(integration.refreshUserInstallation(f.input), /冲突|实例|PID/)
  assert.deepEqual(await files(f.home), before)
})

test('old process state is rechecked under the existing publication claim', async t => {
  const f = await fixture(t)
  f.processes.set(41001, 'gone')
  f.setStatus('runtime-B', 41002)
  const planned = await integration.planUserInstallation(f.input)
  assert.deepEqual(planned.conflicts, [])
  const before = await files(f.home)
  f.onProbe(() => { if (existsSync(f.claim)) f.processes.set(41001, 'running') })
  await assert.rejects(integration.applyUserInstallation(planned, { approved: true }), /冲突|实例|存活/)
  assert.ok(f.calls.some(call => call.locked))
  assert.deepEqual(await files(f.home), before)
  assert.equal(existsSync(f.claim), false)
  assert.equal(f.writes(), 1)
})

test('identity loss and another namespace never reinitialize IDs during refresh', async t => {
  const f = await fixture(t)
  f.processes.set(41001, 'gone')
  f.setStatus('runtime-B', 41002)
  const planned = await integration.planUserInstallation(f.input)
  const before = await files(f.home)
  const other = { ...f.input, store: { async get() { return null }, async set() { throw new Error('Must not initialize another namespace') } } }
  await assert.rejects(integration.refreshUserInstallation(other), /身份|owned|安装|冲突/)
  f.records.clear()
  await assert.rejects(integration.applyUserInstallation(planned, { approved: true }), /身份|连续/)
  assert.equal(f.records.size, 0)
  assert.deepEqual(await files(f.home), before)
  assert.equal(f.writes(), 1)
})

test('identity lost after the locked observation is not silently restored by bootstrap', async t => {
  const f = await fixture(t)
  f.processes.set(41001, 'gone')
  f.setStatus('runtime-B', 41002)
  const before = await files(f.home)
  f.onProbe(() => { if (existsSync(f.claim)) f.records.clear() })
  await assert.rejects(integration.refreshUserInstallation(f.input), /身份|连续/)
  assert.equal(f.records.size, 0)
  assert.equal(f.writes(), 1)
  assert.deepEqual(await files(f.home), before)
})

test('restart never bypasses edited owned files or re-enables removed integration', async t => {
  const f = await fixture(t)
  f.processes.set(41001, 'gone')
  f.setStatus('runtime-B', 41002)
  const skill = join(f.home, '.agents/skills/refra/SKILL.md')
  const original = await readFile(skill)
  await writeFile(skill, 'user changed the instruction')
  const before = await files(f.home)
  await assert.rejects(integration.refreshUserInstallation(f.input), /冲突|修改/)
  assert.deepEqual(await files(f.home), before)
  await writeFile(skill, original)
  const removal = await integration.planUserInstallation(f.input)
  await integration.removeUserInstallation(removal, { approved: true })
  await assert.rejects(integration.refreshUserInstallation(f.input), /移除|安装|owned/)
  assert.equal(f.writes(), 1)
})

test('concurrent restart candidates cannot replace the winning active instance', async t => {
  const f = await fixture(t)
  f.processes.set(41001, 'gone')
  const b = { ...f.input, queryStatus: async () => status('runtime-B', 41002) }, c = { ...f.input, queryStatus: async () => status('runtime-C', 41003) }
  const [planB, planC] = await Promise.all([integration.planUserInstallation(b), integration.planUserInstallation(c)])
  assert.deepEqual(planB.conflicts, [])
  assert.deepEqual(planC.conflicts, [])
  const results = await Promise.allSettled([integration.applyUserInstallation(planB, { approved: true }), integration.applyUserInstallation(planC, { approved: true })])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  const entry = join(f.app, 'entry.json'), published = JSON.parse(await readFile(entry, 'utf8'))
  const winner = published.runtimeId === 'runtime-B' ? b : c, loser = published.runtimeId === 'runtime-B' ? c : b
  assert.equal((await resolveSkillEntry(entry, winner.queryStatus)).runtimeId, published.runtimeId)
  await assert.rejects(resolveSkillEntry(entry, loser.queryStatus), /实例/)
  assert.deepEqual(JSON.parse(await readFile(f.installed.runtime.metadataPath, 'utf8')).installationId, f.first.identity.installationId)
  assert.equal(f.writes(), 1)
  assert.equal(await readFile(f.history, 'utf8'), 'fixture historical bytes: never migrate or reset')
})

test('missing or invalid public PIDs and unpublished v1 ownership are not takeover evidence', async () => {
  for (const pid of [undefined, null, 0, -1, 1.5, '41001', 2 ** 32]) {
    const response = status()
    await assert.rejects(readLocalInstance(async () => ({ ...response, result: { ...response.result, app: { running: true, pid } } })), /status|PID/)
  }
  assert.throws(() => parseOwner(JSON.stringify({ version: 1, owner: 'local.refra.user-integration', installationId: 'old', profileId: 'old', runtimeId: 'old', files: {} })), /owner|版本/)
})


test('shared-only automatic refresh ignores newly created Agent-specific roots', async t => {
  const f = await fixture(t)
  for (const directory of ['.codex', '.claude', '.orca', '.omp/agent']) {
    const path = join(f.home, directory, 'skills/refra')
    await mkdir(path, { recursive: true })
    await writeFile(join(path, 'SKILL.md'), 'user-owned skill')
  }
  const before = await files(f.home)
  assert.deepEqual((await integration.refreshUserInstallation(f.input)).changed, [])
  assert.deepEqual(await files(f.home), before)
  assert.equal(f.writes(), 1)
})

test('remove revalidates ownership under its single publication claim before changing authorization', async t => {
  const f = await fixture(t)
  const plan = await integration.planUserInstallation(f.input)
  const marker = join(f.home, '.agents/skills/refra/.refra-owner.json')
  const owner = JSON.parse(await readFile(marker, 'utf8'))
  const entry = await readFile(join(f.app, 'entry.json'))
  f.input.queryStatus = async () => {
    if (existsSync(f.claim)) await writeFile(marker, JSON.stringify({ ...owner, installationId: 'foreign-installation' }))
    return status()
  }
  let removalAuthorized = false
  await assert.rejects(integration.removeUserInstallation(plan, { approved: true, async beforeRemove() { removalAuthorized = true } }), /冲突|身份/)
  assert.equal(removalAuthorized, false)
  assert.deepEqual(await readFile(join(f.app, 'entry.json')), entry)
  assert.equal(JSON.parse(await readFile(marker, 'utf8')).installationId, 'foreign-installation')
  assert.equal(existsSync(f.claim), false)
})

test('remove holds the publication claim before authorization and preserves edits made during authorization', async t => {
  const f = await fixture(t)
  const plan = await integration.planUserInstallation(f.input)
  const skill = join(f.home, '.agents/skills/refra/SKILL.md')
  const removed = await integration.removeUserInstallation(plan, { approved: true, async beforeRemove() {
    assert.ok(existsSync(f.claim))
    await assert.rejects(writeFile(f.claim, 'competing publication', { flag: 'wx' }), { code: 'EEXIST' })
    await writeFile(skill, 'user edit while authorization is saved')
  } })
  assert.equal(await readFile(skill, 'utf8'), 'user edit while authorization is saved')
  assert.ok(removed.preserved.includes(skill))
  assert.ok(removed.removed.includes(join(f.app, 'entry.json')))
  assert.equal(existsSync(f.claim), false)
})

test('edited owned files only block installation while publication claims also block removal authorization', async t => {
  const f = await fixture(t)
  const skill = join(f.home, '.agents/skills/refra/SKILL.md')
  await writeFile(skill, 'user modified the owned skill')
  const dirty = await integration.planUserInstallation(f.input)
  assert.ok(dirty.conflicts.some(message => message.includes('SKILL.md')))
  assert.deepEqual(dirty.removalConflicts, [])
  await assert.rejects(integration.applyUserInstallation(dirty, { approved: true }), /冲突/)
  await assert.rejects(integration.refreshUserInstallation(f.input), /冲突/)
  await writeFile(f.claim, 'interrupted publication')
  const blocked = await integration.planUserInstallation(f.input)
  assert.ok(blocked.removalConflicts.some(message => /占用|中断/.test(message)))
  let removalAuthorized = false
  await assert.rejects(integration.removeUserInstallation(blocked, { approved: true, async beforeRemove() { removalAuthorized = true } }), /冲突|占用/)
  assert.equal(removalAuthorized, false)
  assert.equal(await readFile(f.claim, 'utf8'), 'interrupted publication')
  assert.equal(await readFile(skill, 'utf8'), 'user modified the owned skill')
})
