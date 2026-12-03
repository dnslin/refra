import assert from 'node:assert/strict'
import { readdir, realpath, writeFile } from 'node:fs/promises'
import test, { after } from 'node:test'
import type { JsonValue, OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import activate, { deactivate } from '../src/plugin/worker.ts'
import { contractVersion, pluginRequests } from '../src/shared/plugin-contract.ts'
import type { ConfigurationSnapshot, DecisionPackageResult, PluginResult, PreparationConfiguration, ProjectIdentity } from '../src/shared/plugin-contract.ts'
import type { IntegrationPlanView } from '../src/shared/integration-contract.ts'
import type { IntegrationState } from '../src/plugin/worker-integration.ts'
import { workerInstallation } from './fixtures/worker-installation.ts'
import { applicationDirectories } from '../src/plugin/application-runtime.ts'
import { deliveryName, publishDelivery, readDelivery, regularDatabase } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import type { HostAction, PanelSnapshot, ProposalWork } from '../src/shared/plugin-contract.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'

const cleanups: (() => Promise<void>)[] = []
after(async () => { for (const cleanup of cleanups) await cleanup() })

const first = { hostId: 'local', projectId: 'project-a', workspaceId: 'workspace-a' }
const second = { hostId: 'local', projectId: 'project-a', workspaceId: 'workspace-b' }
const third = { hostId: 'local', projectId: 'project-b', workspaceId: 'workspace-c' }
const configuration: PreparationConfiguration = {
  topic: '选择数据格式', constraints: '  保留首尾空格和换行\n😀  ',
  seats: [
    { seatId: 'a', displayName: '席位一', agent: 'codex', role: '提出方案' },
    { seatId: 'b', displayName: '席位二', agent: 'codex', role: '评估风险' },
  ],
}

const catalog = [
  { id: 'codex', name: 'Codex', default: true },
  { id: 'antigravity', name: 'Antigravity', default: false },
  { id: 'new-agent-v2', name: '新增 Agent', default: false },
]

function standInHost(roots = { a: import.meta.dirname, b: import.meta.dirname }) {
  const handlers = new Map<string, (input: unknown, context: PanelRequestContext) => unknown>()
  const commands = new Map<string, (args: unknown) => unknown>()
  const calls: string[] = []
  const context: PanelRequestContext = {
    panel: { id: 'test-panel', surface: 'panel', contributionId: 'refra' },
    signal: new AbortController().signal,
  }
  const data = new Map<string, JsonValue>()
  const installationData = new Map<string, JsonValue>()
  let installation: Awaited<ReturnType<typeof workerInstallation>> | undefined
  const posts: { event: string; payload: unknown }[] = []
  const created: unknown[] = []
  const capabilities = ['workspace:read', 'storage:own']
  const statuses: string[] = []
  const logs: string[] = []
  const rows = [first, second, third].map(({ hostId, projectId, workspaceId }) => ({
    id: workspaceId, hostId, projectId, name: workspaceId, kind: 'worktree', path: projectId === first.projectId ? roots.a : roots.b, branch: 'main',
  }))
  let active: string | null = first.workspaceId
  let truncated = false
  let nextFocus: string | undefined
  let catalogResponse: unknown = { agents: catalog }
  let catalogError: Error | undefined
  let catalogQueries = 0
  let onWorkspaceChanged: (() => unknown) | undefined
  function callHost(method: string, params?: { text?: string; workspaceId?: string; command?: string }) {
    calls.push(`host:${method}`)
    switch (method) {
      case 'workspace.readContext':
        return active === null ? null : { workspaceId: active, branch: 'main', displayName: active, terminals: [] }
      case 'workspace.list': {
        if (nextFocus !== undefined) {
          active = nextFocus
          nextFocus = undefined
        }
        return { workspaces: rows, truncated }
      }
      case 'project.list':
        return { projects: [first, third].map(item => ({ id: item.projectId, hostId: 'local', kind: 'git', path: item.projectId === first.projectId ? roots.a : roots.b })), truncated: false }
      case 'statusBar.update':
        statuses.push(params?.text ?? '')
        return { ok: true }
      case 'terminal.create':
        created.push(params)
        return { terminalId: `term_reminder-${created.length}` }
      default:
        throw new Error(`Unexpected host operation: ${method}`)
    }
  }
  const orca = {
    grantedCapabilities: capabilities,
    commands: {
      register(name: string, handler: (args: unknown) => unknown) {
        commands.set(name, handler)
        return { dispose: () => { commands.delete(name) } }
      },
    },
    host: { call: async (method: string, params?: { text?: string; workspaceId?: string; command?: string }) => callHost(method, params) },
    storage: {
      async get(key: string) {
        calls.push('storage:get')
        return (key.startsWith('preparation-v2-') ? data : installationData).get(key) ?? null
      },
      async set(key: string, value: JsonValue) {
        calls.push('storage:set')
        const target = key.startsWith('preparation-v2-') ? data : installationData
        target.set(key, structuredClone(value))
      },
    },
    panels: {
      handle(name: string, handler: (input: unknown, context: PanelRequestContext) => unknown) {
        handlers.set(name, handler)
        return { dispose: () => { handlers.delete(name) } }
      },
      post(event: string, payload: unknown) { posts.push({ event, payload }) },
    },
    events: {
      on(_name: string, handler: () => unknown) {
        onWorkspaceChanged = handler
        return { dispose: () => { onWorkspaceChanged = undefined } }
      },
    },
    log: (message: string) => { logs.push(message) },
  }
  async function database() {
    const state = await handlers.get('refra.integration.read')!(undefined, context) as IntegrationState
    assert.ok(state.application)
    const row = rows.find(row => row.id === active)!
    const scope = { projectId: row.projectId, workspaceId: row.id, root: await realpath(row.path) }
    const dirs = await applicationDirectories(state.application, { ...scope, projectId: `repo:${row.projectId}` }, true)
    assert.ok(dirs)
    return { scope, filename: await regularDatabase(dirs.state) }
  }
  return {
    async start() {
      if (!installation) { installation = await workerInstallation(); cleanups.push(installation.dispose) }
      await activate(orca as unknown as OrcaWorkerApi, async args => {
        assert.deepEqual(args, ['agent', 'installed'])
        calls.push('agents:query')
        catalogQueries++
        if (catalogError) throw catalogError
        return catalogResponse
      }, installation.dependencies)
      const reader = handlers.get('refra.integration.read')!
      const state = await reader(undefined, context) as IntegrationState
      if (state.state === 'approval_required') {
        const plan = await handlers.get('refra.integration.plan')!({ operation: 'install' }, context) as IntegrationPlanView
        assert.deepEqual(plan.conflicts, [])
        const installed = await handlers.get('refra.integration.apply')!({ planId: plan.planId }, context) as IntegrationState
        assert.equal(installed.state, 'ready')
      } else assert.equal(state.state, 'ready', state.detail)
    },
    setCatalog: (value: unknown) => { catalogResponse = value },
    setCatalogError: (error?: Error) => { catalogError = error },
    catalogQueries: () => catalogQueries,
    data, installationData, logs, statuses, rows,
    commands, calls,
    posts, created, capabilities,
    setEvidence: (responses: Record<string, unknown>) => installation!.setEvidence(responses),
    setActive: (workspaceId: string | null) => { active = workspaceId },
    setTruncated: (value: boolean) => { truncated = value },
    async setUnavailable() { await writeFile((await database()).filename, 'fixture corrupt SQLite') },
    async refuseWrites(value: boolean) {
      const { sqlite } = await probeSQLite()
      assert.ok(sqlite)
      const { scope, filename } = await database()
      const store = new MeetingStore(sqlite, filename, scope)
      store.close()
      const db = new sqlite.DatabaseSync(filename)
      try { db.exec(value ? "CREATE TRIGGER refuse_preparation BEFORE INSERT ON preparation BEGIN SELECT RAISE(ABORT, 'write refused'); END;" : 'DROP TRIGGER refuse_preparation') } finally { db.close() }
    },
    switchOnList: (workspaceId: string) => { nextFocus = workspaceId },
    async focus(workspaceId: string) { active = workspaceId; await onWorkspaceChanged?.() },
    async request(name: string, input?: unknown) {
      const handler = handlers.get(name)
      assert.ok(handler, `handler unavailable: ${name}`)
      return handler(input, context)
    },
  }
}

const save = (project: ProjectIdentity = first, expectedRevision = 0) => ({ project, expectedRevision, configuration })



test('saving preparation uses the installed namespace and survives a Worker restart without starting a meeting', async () => {
  const host = standInHost()
  await host.start()
  try {
    assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /"state":"unbound"/)
    assert.deepEqual(await host.request(pluginRequests.saveConfiguration, save()), {
      ok: true, contractVersion, value: { project: first, revision: 1 },
    })
    assert.equal(host.statuses.at(-1), 'Refra · 配置已保存')
    await deactivate()
    await assert.rejects(host.request(pluginRequests.readConfiguration), /handler unavailable/)
    await host.start()
    const restored = await host.request(pluginRequests.readConfiguration)
    assert.deepEqual(restored, { ok: true, contractVersion,
      value: { project: { ...first, workspaceName: first.workspaceId }, revision: 1, configuration } })
    const panel = await host.request(pluginRequests.readPanel)
    assert.match(JSON.stringify(panel), /"state":"unbound"/)
    assert.doesNotMatch(JSON.stringify(panel), /meetingId|timeline/)
  } finally { await deactivate() }
})

test('configuration is isolated by workspace and project; stale saves cannot follow focus', async () => {
  const host = standInHost()
  await host.start()
  try {
    await host.request(pluginRequests.saveConfiguration, save())
    await host.focus(second.workspaceId)
    assert.equal(host.statuses.at(-1), 'Refra · 配置尚未保存')
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /"configuration":null/)
    assert.match(JSON.stringify(await host.request(pluginRequests.saveConfiguration, save(first, 1))), /project_changed/)
    await host.request(pluginRequests.saveConfiguration, save(second))
    await host.focus(third.workspaceId)
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /"configuration":null/)
    await host.focus(first.workspaceId)
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /"revision":1/)
  } finally { await deactivate() }
})

test('a path-based host workspace can save without exposing its raw path to the frame', async () => {
  const host = standInHost()
  const rawId = 'worktree:project-a:/fixture/private-folder'
  host.rows[0] = { ...host.rows[0], id: rawId }
  host.setActive(rawId)
  await host.start()
  try {
    const snapshot = await host.request(pluginRequests.readConfiguration) as PluginResult<ConfigurationSnapshot>
    assert.ok(snapshot.ok)
    assert.doesNotMatch(JSON.stringify(snapshot), /\/fixture\/private-folder/)
    const stored = await host.request(pluginRequests.saveConfiguration, save(snapshot.value.project))
    assert.match(JSON.stringify(stored), /"revision":1/)
  } finally { await deactivate() }
})

test('ambiguous, truncated, missing and changing host context is not an empty meeting', async () => {
  const host = standInHost()
  await host.start()
  try {
    host.setActive(null)
    assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /project_unresolved/)
    host.setActive(first.workspaceId)
    host.setTruncated(true)
    assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /project_unresolved/)
    host.setTruncated(false)
    host.rows.push({ ...host.rows[0] })
    assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /project_unresolved/)
    host.rows.pop()
    host.switchOnList(second.workspaceId)
    assert.match(JSON.stringify(await host.request(pluginRequests.saveConfiguration, save())), /project_changed/)
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /"configuration":null/)
  } finally { await deactivate() }
})

test('invalid fields and storage faults do not commit, and concurrent saves cannot overwrite', async () => {
  const host = standInHost()
  await host.start()
  try {
    const invalid = { ...save(), configuration: { ...configuration, topic: ' ', seats: [configuration.seats[0], configuration.seats[0]] } }
    const rejected = JSON.stringify(await host.request(pluginRequests.saveConfiguration, invalid))
    assert.match(rejected, /"field":"topic"/)
    assert.match(rejected, /"field":"seats\.1\.seatId"/)
    await host.refuseWrites(true)
    assert.match(JSON.stringify(await host.request(pluginRequests.saveConfiguration, save())), /storage_unavailable/)
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /"revision":0/)
    await host.refuseWrites(false)
    const results = await Promise.all([
      host.request(pluginRequests.saveConfiguration, save()),
      host.request(pluginRequests.saveConfiguration, { ...save(), configuration: { ...configuration, topic: '不能覆盖' } }),
    ])
    assert.match(JSON.stringify(results[0]), /"revision":1/)
    assert.match(JSON.stringify(results[1]), /revision_conflict/)
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /选择数据格式/)
    await host.setUnavailable()
    assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /storage_unavailable/)
  } finally { await deactivate() }
})

test('preparations preserve a supplied round limit and leave already-saved legacy settings untouched', async () => {
  const host = standInHost()
  await host.start()
  try {
    assert.equal((await host.request(pluginRequests.saveConfiguration, save()) as PluginResult<unknown>).ok, true)
    const legacy = await host.request(pluginRequests.readConfiguration) as PluginResult<ConfigurationSnapshot>
    assert.ok(legacy.ok)
    assert.deepEqual(legacy.value.configuration, configuration)
    for (const n of [null, '3', 0, 11, 2.5]) {
      const invalid = await host.request(pluginRequests.saveConfiguration,
        { ...save(first, 1), configuration: { ...configuration, maxDiscussionRounds: n } }) as PluginResult<unknown>
      assert.ok(!invalid.ok)
      assert.equal(invalid.error.fields?.[0]?.field, 'maxDiscussionRounds')
    }
    for (const [revision, n] of [[1, 1], [2, 10]]) {
      const next = { ...configuration, maxDiscussionRounds: n }
      assert.equal((await host.request(pluginRequests.saveConfiguration,
        { ...save(first, revision), configuration: next }) as PluginResult<unknown>).ok, true)
      const read = await host.request(pluginRequests.readConfiguration) as PluginResult<ConfigurationSnapshot>
      assert.ok(read.ok)
      assert.equal(read.value.revision, revision + 1)
      assert.deepEqual(read.value.configuration, next)
    }
  } finally { await deactivate() }
})

test('directory returns only display metadata, and saving accepts new installed IDs without changing text', async () => {
  const host = standInHost()
  host.setCatalog({ agents: catalog.map(agent => ({ ...agent, path: '/private/bin', account: 'test-account' })) })
  const configured = { ...configuration, seats: [
    { ...configuration.seats[0], agent: 'antigravity', role: '  自定义角色\n📌  ' },
    { ...configuration.seats[1], agent: 'new-agent-v2' },
  ] }
  await host.start()
  try {
    await host.request(pluginRequests.readPanel)
    await host.request(pluginRequests.readConfiguration)
    assert.equal(host.catalogQueries(), 0)
    const directory = await host.request(pluginRequests.listAvailableAgents)
    assert.deepEqual(directory, { contractVersion, ok: true, value: { agents: catalog } })
    assert.deepEqual(await host.request(pluginRequests.saveConfiguration, { ...save(), configuration: configured }), {
      contractVersion, ok: true, value: { project: first, revision: 1 },
    })
    assert.equal(host.catalogQueries(), 2)
    const restored = await host.request(pluginRequests.readConfiguration) as PluginResult<ConfigurationSnapshot>
    assert.ok(restored.ok)
    assert.deepEqual(restored.value.configuration, configured)
    assert.equal(host.catalogQueries(), 2)
  } finally { await deactivate() }
})

test('empty, malformed and failing directories stay distinct and can be retried', async () => {
  const host = standInHost()
  await host.start()
  try {
    host.setCatalog({ agents: [] })
    assert.deepEqual(await host.request(pluginRequests.listAvailableAgents), { contractVersion, ok: true, value: { agents: [] } })
    const rejected = await host.request(pluginRequests.saveConfiguration, save()) as PluginResult<unknown>
    assert.ok(!rejected.ok)
    assert.equal(rejected.error.code, 'agent_unavailable')
    assert.deepEqual(rejected.error.fields?.map(field => field.field), ['seats.0.agent', 'seats.1.agent'])

    for (const invalid of [{ agents: [catalog[0], catalog[0]] }, { agents: [{ ...catalog[0], default: 'yes' }] }, { output: [] }]) {
      host.setCatalog(invalid)
      assert.match(JSON.stringify(await host.request(pluginRequests.listAvailableAgents)), /agent_catalog_unavailable/)
    }
    host.setCatalogError(new Error('CLI failure; do not return host-private details'))
    const failed = JSON.stringify(await host.request(pluginRequests.saveConfiguration, save()))
    assert.match(failed, /agent_catalog_unavailable/)
    assert.doesNotMatch(failed, /host-private/)
    assert.match(JSON.stringify(await host.request(pluginRequests.readConfiguration)), /"configuration":null/)

    host.setCatalogError()
    host.setCatalog({ agents: catalog })
    assert.deepEqual(await host.request(pluginRequests.listAvailableAgents), { contractVersion, ok: true, value: { agents: catalog } })
  } finally { await deactivate() }
})

test('a previously offered Agent cannot overwrite installed preparation after removal', async () => {
  const host = standInHost()
  await host.start()
  try {
    const configured = { ...configuration, seats: [
      { ...configuration.seats[0], agent: 'antigravity' }, configuration.seats[1],
    ] }
    await host.request(pluginRequests.listAvailableAgents)
    const saved = await host.request(pluginRequests.saveConfiguration, { ...save(), configuration: configured }) as PluginResult<unknown>
    assert.ok(saved.ok)
    host.setCatalog({ agents: [catalog[0]] })
    const read = await host.request(pluginRequests.readConfiguration) as PluginResult<ConfigurationSnapshot>
    assert.ok(read.ok)
    assert.deepEqual(read.value.configuration, configured)
    const attempt = { ...save(first, 1), configuration: configured }
    const removed = await host.request(pluginRequests.saveConfiguration, attempt) as PluginResult<unknown>
    assert.ok(!removed.ok)
    assert.equal(removed.error.code, 'agent_unavailable')
    assert.equal(removed.error.fields?.[0].field, 'seats.0.agent')
    const blankRole = { ...configuration, seats: [{ ...configuration.seats[0], role: '  \n' }, configuration.seats[1]] }
    const invalid = await host.request(pluginRequests.saveConfiguration, { ...save(first, 1), configuration: blankRole }) as PluginResult<unknown>
    assert.ok(!invalid.ok)
    assert.equal(invalid.error.fields?.[0].field, 'seats.0.role')
    assert.deepEqual(await host.request(pluginRequests.readConfiguration), read)
  } finally { await deactivate() }
})


test('Worker consumes the complete application lifecycle and protects active meetings during installation changes', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() })
  const host = standInHost()
  host.rows.splice(1)
  await host.start()
  try {
    const state = await host.request('refra.integration.read') as IntegrationState
    assert.ok(state.application)
    const actor = { projectId: 'repo:project-a', workspaceId: first.workspaceId, root: await realpath(import.meta.dirname),
      handle: 'term_original', incarnationId: 'worker-instance', runId: 'run_worker' }
    const responses: Record<string, unknown> = {
      [JSON.stringify(['terminal', 'show', '--terminal', actor.handle])]: { terminal: { ...actor, executionHostId: 'local', connected: true, worktreePath: actor.root } },
      [JSON.stringify(['orchestration', 'run-show', '--id', actor.runId, '--full'])]: { run: { id: actor.runId, coordinator_handle: actor.handle } },
    }
    await host.setEvidence(responses)
    const dirs = await applicationDirectories(state.application, actor, true)
    assert.ok(dirs)
    let sequence = 0
    async function send(action: HostAction, commandId = `worker-${++sequence}`) {
      const command: HostCommand = { protocolVersion: 1, commandId, issuedAt: Date.now(), actor, action,
        runtime: { installationId: state.application!.installationId, profileId: state.application!.profileId } }
      const name = deliveryName(command)
      await publishDelivery(dirs!.inbox, name, command)
      t.mock.timers.tick(1000)
      await host.request(pluginRequests.readPanel)
      return await readDelivery(dirs!.receipts, name) as ReceiptEnvelope
    }
    function value<T>(result: PluginResult<T>) { assert.ok(result.ok, JSON.stringify(result)); return result.value }
    const stale = await send({ operation: 'create', configurationRevision: 1, requestId: 'unsaved', limits: { callLimit: 5, concurrencyLimit: 2 } })
    assert.ok(!stale.result.ok && stale.result.error.code === 'revision_conflict')
    value(await host.request(pluginRequests.saveConfiguration, save()) as PluginResult<unknown>)
    const created = value((await send({ operation: 'create', configurationRevision: 1, requestId: 'full', limits: { callLimit: 5, concurrencyLimit: 2 }, allowFollowups: true })).result)
    assert.equal(created.state, 'meeting')
    const { meetingId, inputVersion } = created
    assert.equal(created.binding, 'bound')
    assert.equal(created.budget?.callLimit, 5)
    const unclosed = await host.request(pluginRequests.readDecisionPackage, { meetingId }) as PluginResult<DecisionPackageResult>
    assert.ok(!unclosed.ok && unclosed.error.code === 'meeting_not_closed')
    const invalid = await host.request(pluginRequests.readDecisionPackage, { meetingId: '' }) as PluginResult<DecisionPackageResult>
    assert.ok(!invalid.ok && invalid.error.code === 'invalid_input')
    const panel = value(await host.request(pluginRequests.readPanel) as PluginResult<PanelSnapshot>)
    assert.equal(panel.state, 'meeting')
    assert.equal(panel.project.projectId, first.projectId)
    const [row] = host.rows.splice(0)
    const plan = await host.request('refra.integration.plan', { operation: 'remove' }) as IntegrationPlanView
    await assert.rejects(host.request('refra.integration.remove', { planId: plan.planId }), /活动会议/)
    host.rows.push(row)
    assert.equal((await host.request('refra.integration.read') as IntegrationState).state, 'ready')
    const refresh = await host.request('refra.integration.plan', { operation: 'install' }) as IntegrationPlanView
    await assert.rejects(host.request('refra.integration.apply', { planId: refresh.planId }), /活动会议/)
    const tasks: unknown[] = [], messages: unknown[] = []
    async function answer(work: ProposalWork) {
      const key = work.attemptId
      const taskId = `task_${key}`, dispatchId = `ctx_${key}`, terminal = `term_${key}`, messageId = `msg_${key}`
      const launch = { requested: { agent: work.agent }, effective: { agent: work.agent } }
      tasks.push({ id: taskId, run_id: actor.runId, created_by_terminal_handle: actor.handle, task_title: work.dispatchName })
      responses[JSON.stringify(['orchestration', 'task-list', '--run', actor.runId, '--brief', '--full'])] = { tasks }
      responses[JSON.stringify(['orchestration', 'worker-show', '--dispatch', dispatchId, '--full'])] = {
        dispatch: { id: dispatchId, taskId, runId: actor.runId, assigneeHandle: terminal },
        worker: { agentTerminalHandle: terminal, worktreeId: actor.workspaceId,
          startOptions: { launch, agent: work.agent, resolvedWorktreeId: actor.workspaceId } },
      }
      await host.setEvidence(responses)
      const { meetingId, inputVersion, seatId, attemptId, discussion, followup } = work
      const attempt = { meetingId, inputVersion, seatId, attemptId, ...(discussion ? { discussion } : {}), ...(followup ? { followup } : {}) }
      const dispatch = value((await send({ operation: 'dispatch', ...attempt, exitCode: 0, stderr: '', stdout: JSON.stringify({ ok: true, result: {
        runId: actor.runId, taskId, dispatchId, stage: 'input_accepted', state: 'ready', mode: { mode: 'terminal' }, launch,
        effects: [{ kind: 'terminal', role: 'agent', action: 'created', id: terminal }, { kind: 'dispatch_input', role: 'agent', id: terminal, state: 'accepted' }],
      } }) })).result)
      assert.equal(dispatch.state, 'dispatch_recorded')
      messages.push({ id: messageId, run_id: actor.runId, from_handle: terminal, type: 'worker_done',
        payload: JSON.stringify({ taskId, dispatchId, outcome: 'succeeded' }), body: JSON.stringify({ ...attempt, taskId, dispatchId,
          ...(followup ? { kind: 'followup', answer: '定向回答' } : discussion ? { kind: 'discussion', stance: 'endorse', reason: '支持此候选' } : { proposal: `独立提案 ${seatId}` }) }) })
      responses[JSON.stringify(['orchestration', 'inbox', '--terminal', `run:${actor.runId}`, '--run', actor.runId, '--limit', '50', '--full'])] = { messages }
      await host.setEvidence(responses)
      const report = value((await send({ operation: 'report', ...attempt, messageId, taskId, dispatchId })).result)
      assert.equal(report.state, 'report_recorded')
      return report.statementId
    }
    const proposalIds: string[] = []
    for (const seatId of ['a', 'b']) {
      const claim = { operation: 'claim', meetingId, inputVersion, seatId, requestId: `claim-${seatId}` } as const
      const receipt = await send(claim)
      assert.ok(receipt.grant)
      if (seatId === 'a') {
        const authorization = host.installationData.get('refra.integration.authorization.v1')!
        const lastEvent = host.posts.length
        host.installationData.delete('refra.integration.authorization.v1')
        assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /integration_required/)
        assert.deepEqual(host.posts.slice(lastEvent), [{ event: 'refra.panel.changed', payload: { projectId: first.projectId } }])
        const paused: HostCommand = { protocolVersion: 1, commandId: 'paused-claim', issuedAt: Date.now(), actor,
          action: { operation: 'claim', meetingId, inputVersion, seatId: 'b', requestId: 'paused-new-claim' },
          runtime: { installationId: state.application!.installationId, profileId: state.application!.profileId } }
        await publishDelivery(dirs.inbox, deliveryName(paused), paused)
        t.mock.timers.tick(1000)
        await host.request(pluginRequests.readPanel)
        await assert.rejects(readDelivery(dirs.receipts, deliveryName(paused)), { code: 'ENOENT' })
        assert.equal(host.created.length, 0)
        host.installationData.set('refra.integration.authorization.v1', authorization)
        await deactivate()
        await host.start()
        const resumed = value(await host.request(pluginRequests.readPanel) as PluginResult<PanelSnapshot>)
        assert.equal(resumed.state, 'meeting')
        assert.equal(resumed.meetingId, meetingId)
        assert.equal(resumed.budget?.reservedCount, 1)
        assert.equal((await send(claim)).grant, undefined)
        const expired = await readDelivery(dirs.receipts, deliveryName(paused)) as ReceiptEnvelope
        assert.ok(!expired.result.ok && expired.result.error.code === 'command_expired')
      }
      assert.doesNotMatch(receipt.grant.spec, /独立提案 a/)
      const replay = await send(claim)
      assert.equal(replay.grant, undefined)
      proposalIds.push(await answer(receipt.grant))
    }
    const statements = value(await host.request(pluginRequests.listStatements, { meetingId }) as PluginResult<{items:{statementId:string}[]}>)
    assert.deepEqual(statements.items.map(item => item.statementId), proposalIds)
    const question = { meetingId, inputVersion, targetSeatId: 'b', referenceStatementId: proposalIds[0], requestId: 'worker-question', question: '只追问第二席位' }
    assert.deepEqual(value(await host.request(pluginRequests.followupCapability, question) as PluginResult<unknown>), { enabled: false, reason: 'permission_required' })
    host.capabilities.push('terminal:send')
    assert.deepEqual(value(await host.request(pluginRequests.followupCapability, question) as PluginResult<unknown>), { enabled: true })
    value(await host.request(pluginRequests.submitFollowup, question) as PluginResult<unknown>)
    value(await host.request(pluginRequests.submitFollowup, question) as PluginResult<unknown>)
    t.mock.timers.tick(1000)
    await host.request(pluginRequests.readPanel)
    assert.equal(host.created.length, 1)
    t.mock.timers.tick(1000)
    await host.request(pluginRequests.readPanel)
    assert.equal(host.created.length, 1)
    const followup = await send({ operation: 'claim-followup', meetingId })
    assert.ok(followup.grant?.followup)
    assert.equal(followup.grant.seatId, 'b')
    await answer(followup.grant)
    const detail = value(await host.request(pluginRequests.readFollowup, question) as PluginResult<{phase:string;question:string}>)
    assert.equal(detail.phase, 'answered')
    assert.equal(detail.question, question.question)
    const opened = value((await send({ operation: 'open-discussion', meetingId, inputVersion, authorizationId: 'round-one', additionalCallLimit: 0,
      allocatedCallLimit: 2, concurrencyLimit: 2, scopeConfirmation: '只讨论当前输入', candidateText: '版本化候选', sourceStatementIds: proposalIds })).result)
    assert.equal(opened.state, 'discussion_opened')
    const { roundId, candidate } = opened.discussion
    const discussion = { roundId, candidateId: candidate.candidateId, candidateRevision: candidate.revision }
    for (const seatId of ['a', 'b']) {
      const receipt = await send({ operation: 'claim', meetingId, inputVersion, seatId, requestId: `vote-${seatId}`, discussion })
      assert.ok(receipt.grant)
      await answer(receipt.grant)
    }
    const concluded = value(await host.request(pluginRequests.readPanel) as PluginResult<PanelSnapshot>)
    assert.equal(concluded.state, 'meeting')
    assert.equal(concluded.phase, 'consensus')
    value((await send({ operation: 'close', meetingId, hostSummary: 'fixture收口结论' })).result)
    const history = value(await host.request(pluginRequests.listHistory) as PluginResult<{items:{meetingId:string}[]}>)
    assert.equal(history.items[0].meetingId, meetingId)
    const archived = value(await host.request(pluginRequests.readMeeting, { meetingId }) as PluginResult<{hostSummary:string}>)
    assert.equal(archived.hostSummary, 'fixture收口结论')
    const configBeforePackage = structuredClone([...host.data])
    const terminalsBeforePackage = host.created.length
    const complete = value(await host.request(pluginRequests.readDecisionPackage, { meetingId }) as PluginResult<DecisionPackageResult>)
    assert.equal(complete.package.meeting.hostSummary, 'fixture收口结论')
    assert.equal(complete.package.meeting.conclusion?.outcome, 'consensus')
    assert.equal(complete.package.rounds[0].round.candidate.text, '版本化候选')
    assert.deepEqual(complete.package.statements.filter(item => item.kind === 'proposal').map(item => item.statementId), proposalIds)
    assert.equal(complete.package.statements.length, 5)
    assert.equal(complete.package.followups[0].question, question.question)
    assert.equal(complete.package.followups[0].candidate, undefined)
    assert.ok(complete.markdown.includes('fixture收口结论') && complete.markdown.includes('只追问第二席位'))
    assert.deepEqual([...host.data], configBeforePackage)
    assert.equal(host.created.length, terminalsBeforePackage)
    const missingPackage = await host.request(pluginRequests.readDecisionPackage, { meetingId: 'absent-meeting' }) as PluginResult<DecisionPackageResult>
    assert.ok(!missingPackage.ok && missingPackage.error.code === 'meeting_not_found')
    assert.ok(host.posts.some(post => post.event === 'refra.panel.changed' && post.payload && typeof post.payload === 'object'
      && 'projectId' in post.payload && post.payload.projectId === first.projectId))
    const removal = await host.request('refra.integration.plan', { operation: 'remove' }) as IntegrationPlanView
    await host.request('refra.integration.remove', { planId: removal.planId })
    assert.match(JSON.stringify(await host.request(pluginRequests.readPanel)), /integration_required/)
    assert.ok((await readdir(dirs.state)).includes('meetings.sqlite'))
  } finally { await deactivate() }
})
