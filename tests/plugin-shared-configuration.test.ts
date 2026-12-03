import assert from 'node:assert/strict'
import { cp, mkdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { createHostService } from '../src/plugin/host-service.ts'
import type { TestContext } from 'node:test'
import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import type { ConfigurationSnapshot, HostAction, PluginResult, PreparationConfiguration } from '../src/shared/plugin-contract.ts'
import type { IntegrationPlanView } from '../src/shared/integration-contract.ts'
import type { IntegrationState } from '../src/plugin/worker-integration.ts'
import { workerInstallation } from './fixtures/worker-installation.ts'
import { applicationDirectories } from '../src/plugin/application-runtime.ts'
import { deliveryName, publishDelivery, readDelivery, regularDatabase } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'

const project = { hostId: 'local', projectId: 'shared-project', workspaceId: 'shared-workspace' }
const configuration = (topic: string): PreparationConfiguration => ({ topic, constraints: '', seats: [0, 1].map(i => ({
  seatId: `seat-${i}`, displayName: `席位 ${i}`, agent: 'test-agent', role: '评审',
})) })
function value<T>(result: PluginResult<T>): T { assert.ok(result.ok, JSON.stringify(result)); return result.value }

async function fixture(t: TestContext) {
  const callbacks: (() => void)[] = []
  t.mock.method(globalThis, 'setInterval', (callback: () => void) => { callbacks.push(callback); return { unref() {} } })
  t.mock.method(globalThis, 'clearInterval', () => {})
  const installation = await workerInstallation()
  const root = join(installation.root, 'business')
  await mkdir(root)
  const packageB = join(installation.root, 'package-b')
  await cp(installation.pkg, packageB, { recursive: true })
  const workers: { deactivate(): Promise<void> }[] = []
  t.after(async () => { for (const worker of workers) await worker.deactivate(); await installation.dispose() })
  const hosts = []
  for (const label of ['A', 'B']) {
    // Separate module instances exercise independent Worker registration lifecycles; a static import would share stop state.
    const worker = await import(new URL(`../src/plugin/worker.ts?shared=${label}-${installation.root}`, import.meta.url).href)
    workers.push(worker)
    const handlers = new Map<string, (input: unknown, context: PanelRequestContext) => unknown>()
    const storage = new Map<string, unknown>(), logs: string[] = []
    const context = { panel: { id: `panel-${label}`, surface: 'panel' as const, contributionId: 'refra' }, signal: new AbortController().signal }
    const orca = {
      grantedCapabilities: ['workspace:read', 'storage:own'],
      host: { async call(method: string) {
        if (method === 'workspace.readContext') return { workspaceId: project.workspaceId }
        if (method === 'workspace.list') return { truncated: false, workspaces: [{ id: project.workspaceId, projectId: project.projectId, hostId: 'local', kind: 'worktree', path: root, name: 'Synthetic' }] }
        if (method === 'project.list') return { truncated: false, projects: [{ id: project.projectId, hostId: 'local', kind: 'git', path: root }] }
        if (method === 'statusBar.update') return { ok: true }
        throw new Error(`Unexpected host call ${method}`)
      } },
      storage: { async get(key: string) { return storage.get(key) ?? null }, async set(key: string, next: unknown) { storage.set(key, structuredClone(next)) } },
      panels: { handle(name: string, handler: (input: unknown, context: PanelRequestContext) => unknown) { handlers.set(name, handler); return { dispose() { handlers.delete(name) } } }, post() {} },
      events: { on() { return { dispose() {} } } }, log(message: string) { logs.push(message) },
    }
    await worker.default(orca as unknown as OrcaWorkerApi, async () => ({ agents: [{ id: 'test-agent', name: 'Test', default: true }] }),
      { ...installation.dependencies, ...(label === 'B' ? { workerURL: pathToFileURL(join(packageB, 'worker.mjs')).href } : {}) })
    const request = async <T>(name: string, input?: unknown): Promise<T> => {
      assert.ok(handlers.has(name), name)
      return await handlers.get(name)!(input, context) as T
    }
    const plan = await request<IntegrationPlanView>('refra.integration.plan', { operation: 'install' })
    assert.deepEqual(plan.conflicts, [])
    const state = await request<IntegrationState>('refra.integration.apply', { planId: plan.planId })
    assert.equal(state.state, 'ready', state.detail)
    hosts.push({ request, storage, state, logs, tick: callbacks.at(-1)!,
      read: async () => value(await request<PluginResult<ConfigurationSnapshot>>('refra.configuration.read')),
      save: (expectedRevision: number, topic: string) => request<PluginResult<{ revision: number }>>('refra.configuration.save', { project, expectedRevision, configuration: configuration(topic) }),
    })
  }
  const [a, b] = hosts
  assert.deepEqual(a.state.application, b.state.application)
  const runtime = a.state.application!
  const actor = { projectId: 'repo:shared-project', workspaceId: project.workspaceId, root: await realpath(root), handle: 'term_fixture', incarnationId: 'fixture-instance', runId: 'run_fixture' }
  await installation.setEvidence({
    [JSON.stringify(['terminal', 'show', '--terminal', actor.handle])]: { terminal: { ...actor, executionHostId: 'local', connected: true, worktreePath: actor.root } },
    [JSON.stringify(['orchestration', 'run-show', '--id', actor.runId, '--full'])]: { run: { id: actor.runId, coordinator_handle: actor.handle } },
  })
  let sequence = 0
  async function send(host: typeof a, action: HostAction) {
    const dirs = await applicationDirectories(runtime, actor, true)
    assert.ok(dirs)
    const command: HostCommand = { protocolVersion: 1, commandId: `shared-${++sequence}`, issuedAt: Date.now(), actor, action,
      runtime: { installationId: runtime.installationId, profileId: runtime.profileId } }
    const name = deliveryName(command)
    await publishDelivery(dirs.inbox, name, command)
    host.tick()
    await host.request('refra.panel.read')
    return (await readDelivery(dirs.receipts, name) as ReceiptEnvelope).result
  }
  return { a, b, runtime, actor, send }
}

for (const consumer of ['a', 'b'] as const) test(`two real Workers share saved preparation and ${consumer.toUpperCase()} freezes only the approved revision`, async t => {
  const f = await fixture(t)
  assert.equal(value(await f.a.save(0, 'A')).revision, 1)
  assert.deepEqual(await f.b.read(), await f.a.read())
  assert.equal(value(await f.b.save(1, 'Approved B')).revision, 2)
  for (const host of [f.a, f.b]) {
    const snapshot = await host.read()
    assert.equal(snapshot.revision, 2)
    assert.equal(snapshot.configuration?.topic, 'Approved B')
    const stale = await host.save(1, 'stale')
    assert.ok(!stale.ok && stale.error.code === 'revision_conflict')
  }
  const stale = await f.send(f[consumer], { operation: 'create', configurationRevision: 1, requestId: 'stale' })
  assert.ok(!stale.ok && stale.error.code === 'revision_conflict')
  const approved = value(await f.send(f[consumer], { operation: 'create', configurationRevision: 2, requestId: 'approved', limits: { callLimit: 2, concurrencyLimit: 1 } }))
  assert.equal(approved.state, 'meeting')
  assert.equal(approved.configurationRevision, 2)
  assert.equal(approved.configuration.topic, 'Approved B')
  assert.equal(value(await f.a.save(2, 'Later draft')).revision, 3)
  const detail = value(await f.b.request<PluginResult<{ configuration: PreparationConfiguration }>>('refra.meeting.read', { meetingId: approved.meetingId }))
  assert.equal(detail.configuration.topic, 'Approved B')
})

test('two Worker saves against one revision have exactly one winner', async t => {
  const { a, b } = await fixture(t)
  const results = await Promise.all([a.save(0, 'Concurrent A'), b.save(0, 'Concurrent B')])
  assert.equal(results.filter(result => result.ok).length, 1)
  assert.equal(results.filter(result => !result.ok && result.error.code === 'revision_conflict').length, 1)
  const snapshot = await a.read()
  assert.equal(snapshot.revision, 1)
  assert.equal(snapshot.configuration?.topic, results[0].ok ? 'Concurrent A' : 'Concurrent B')
  assert.deepEqual(await b.read(), snapshot)
})

test('create rechecks configuration inside its commit after a concurrent save', async t => {
  const f = await fixture(t)
  value(await f.a.save(0, 'Previously approved'))
  const { sqlite } = await probeSQLite()
  assert.ok(sqlite)
  const dirs = await applicationDirectories(f.runtime, f.actor)
  assert.ok(dirs)
  const filename = await regularDatabase(dirs.state)
  const original = MeetingStore.prototype.apply
  let interleaved = false
  t.mock.method(MeetingStore.prototype, 'apply', function (this: MeetingStore, command: HostCommand, verified: Parameters<MeetingStore['apply']>[1]) {
    if (command.action.operation === 'create' && !interleaved) {
      interleaved = true
      const store = new MeetingStore(sqlite, filename, { ...f.actor, projectId: project.projectId })
      try { value(store.saveConfiguration(1, configuration('Saved during verification'))) } finally { store.close() }
    }
    return original.call(this, command, verified)
  })
  const result = await f.send(f.a, { operation: 'create', configurationRevision: 1, requestId: 'raced' })
  assert.ok(!result.ok && result.error.code === 'revision_conflict')
  assert.equal(interleaved, true)
  assert.equal((await f.b.read()).configuration?.topic, 'Saved during verification')
  const created = value(await f.send(f.b, { operation: 'create', configurationRevision: 2, requestId: 'approved-latest' }))
  assert.equal(created.state, 'meeting')
  assert.equal(created.configuration.topic, 'Saved during verification')
})

test('reads ignore old registration drafts without initializing storage; saves isolate runtime and project scopes', async t => {
  const f = await fixture(t)
  const oldKey = `preparation-v2-${createHash('sha256').update(JSON.stringify([f.runtime.installationId, f.runtime.profileId, project.hostId, project.projectId, project.workspaceId])).digest('hex')}`
  f.a.storage.set(oldKey, { revision: 9, configuration: configuration('Obsolete local preparation') })
  for (const host of [f.a, f.b]) {
    const snapshot = await host.read()
    assert.equal(snapshot.revision, 0)
    assert.equal(snapshot.configuration, null)
  }
  assert.equal(await applicationDirectories(f.runtime, f.actor), null)
  value(await f.a.save(0, 'Only authoritative preparation'))
  const scope = { ...f.actor, projectId: project.projectId }
  const { sqlite } = await probeSQLite()
  assert.ok(sqlite)
  const service = (application = f.runtime) => createHostService({ application, sqlite, startedAt: 0,
    query: async () => assert.fail('Preparation does not query a host or Run'), changed() {}, report: (_operation, error) => { throw error } })
  for (const other of [{ ...scope, projectId: 'another-project' }, { ...scope, workspaceId: 'another-workspace' }]) {
    assert.deepEqual(await service().readConfiguration(other), { revision: 0, configuration: null })
    value(await service().saveConfiguration(other, 0, configuration('Other scope')))
    assert.equal((await service().readConfiguration(scope)).configuration?.topic, 'Only authoritative preparation')
  }
  for (const override of [{ profileId: 'another-profile' }, { installationId: 'another-installation' }]) {
    const isolated = service({ ...f.runtime, ...override })
    assert.deepEqual(await isolated.readConfiguration(scope), { revision: 0, configuration: null })
    value(await isolated.saveConfiguration(scope, 0, configuration('Other runtime')))
    assert.equal((await service().readConfiguration(scope)).configuration?.topic, 'Only authoritative preparation')
  }
  const dirs = await applicationDirectories(f.runtime, f.actor)
  assert.ok(dirs)
  const db = new sqlite.DatabaseSync(await regularDatabase(dirs.state))
  try {
    for (const table of ['meetings', 'run_bootstraps', 'first_round_policy', 'commands']) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0)
  } finally { db.close() }
})
