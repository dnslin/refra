import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import type { TestContext } from 'node:test'
import type { ConfigurationSnapshot, HostAction, HostReceipt, PluginResult, PreparationConfiguration } from '../src/shared/plugin-contract.ts'
import { identifyHost } from '../src/plugin/host-identity.ts'
import { resolveCreateHost } from '../src/plugin/host-bootstrap.ts'
import type { OrcaQuery } from '../src/plugin/host-identity.ts'
import { createHostService, discoverScopes } from '../src/plugin/host-service.ts'
import { deliveryName, listDeliveries, maximumDeliveryBytes, plainDirectory, publishDelivery, readDelivery, regularDatabase, removeDelivery, takeGrant } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { MeetingStore, probeSQLite } from '../src/plugin/meeting-store.ts'
import { applicationState } from './fixtures/application-state.ts'
import { applicationDirectories } from '../src/plugin/application-runtime.ts'
import { savePreparation } from './fixtures/saved-preparation.ts'

const sqlite = (await probeSQLite()).sqlite
assert.ok(sqlite, 'offline suite requires built-in Node SQLite')
const repoId = 'project-demo'
const original = { projectId: `repo:${repoId}`, workspaceId: 'identity:wt2:local:workspace-demo', handle: 'term_original', incarnationId: 'instance-01', runId: 'run_01' }
const stateAction = { operation: 'status' } as const
const bindAction = { operation: 'bind' } as const

for (const filename of [':memory:', '']) {
  test(`SQLite special filename ${filename || '(temporary)'} keeps connections independent and creates no shared file`, () => {
    const scope = { root: tmpdir(), projectId: 'special', workspaceId: 'special-workspace' }
    const first = new MeetingStore(sqlite, filename, scope), second = new MeetingStore(sqlite, filename, scope)
    try {
      const saved = first.saveConfiguration(0, { topic: '只在当前连接', constraints: '', seats: [
        { seatId: 'one', agent: 'claude', displayName: 'Claude', role: '审查' },
        { seatId: 'two', agent: 'codex', displayName: 'Codex', role: '实现' },
      ] })
      assert.ok(saved.ok, JSON.stringify(saved))
      assert.equal(first.readConfiguration().revision, 1)
      assert.deepEqual(second.readConfiguration(), { revision: 0, configuration: null })
    } finally { second.close(); first.close() }
  })
}

test('CLI repo selector resolves to the Worker registered Git repo without changing the storage scope', async t => {
  const f = await fixture(t)
  const projectId = '00000000-0000-4000-8000-000000000001'
  const workspaces = [{ ...f.workspaces[0], projectId }]
  const dirs = await applicationDirectories(f.runtime, { ...f.scope, projectId: `repo:${projectId}` }, true)
  assert.ok(dirs)
  const [scope] = await discoverScopes(workspaces, async () => [{ id: projectId, hostId: 'local', path: f.actor.root, kind: 'git' as const }], f.runtime)
  assert.ok(scope)
  assert.equal(scope.projectId, projectId)
  const command = f.command('first-bind', bindAction)
  command.actor = { ...command.actor, projectId: `repo:${projectId}` }
  const name = deliveryName(command)
  await publishDelivery(dirs.inbox, name, command)
  await f.service().consume(scope, () => true)
  const receipt = await readDelivery(dirs.receipts, name) as ReceiptEnvelope
  assert.deepEqual(receipt.result, { contractVersion: 1, ok: true, value: { state: 'bound' } })
  const mismatched = { ...command, commandId: 'another-project', actor: { ...command.actor, projectId: 'repo:another' } }
  const otherName = deliveryName(mismatched)
  await publishDelivery(dirs.inbox, otherName, mismatched)
  await f.service().consume(scope, () => true)
  assert.equal(errorCode((await readDelivery(dirs.receipts, otherName) as ReceiptEnvelope).result), 'project_root_unverified')
})

test('the first create registers the host only on a successful confirmed revision', async t => {
  const f = await fixture(t)
  const create = { operation: 'create', configurationRevision: 2, requestId: 'change-config-first' } as const
  assert.equal(errorCode(await f.deliver(f.command('stale-first', create))), 'revision_conflict')
  assert.deepEqual(await f.service().view(f.scope), { state: 'unbound', reason: 'host_binding_required' })
  const result = await f.deliver(f.command('confirmed-first', { ...create, configurationRevision: 3, requestId: 'create-first' }))
  assert.ok(result.ok && result.value.state === 'meeting')
  assert.equal(result.value.binding, 'bound')
  assert.equal(result.value.dispatchedCount, 0)
  assert.equal((await f.service().view(f.scope)).state, 'meeting')
})

test('a published legacy failure survives a leftover inbox delivery and cannot register the host', async t => {
  const f = await fixture(t)
  const old = f.command('prior-failure', bindAction)
  const name = deliveryName(old)
  const receipt: ReceiptEnvelope = { commandId: old.commandId, result: {
    contractVersion: 1, ok: false, error: { code: 'project_root_unverified', message: '原始失败' },
  } }
  await publishDelivery(f.dirs.receipts, name, receipt)
  await publishDelivery(f.dirs.inbox, name, old)
  await f.service().consume(f.scope, () => true)
  assert.deepEqual(await readDelivery(f.dirs.receipts, name), receipt)
  assert.equal((await f.service().view(f.scope)).state, 'unbound')
})

test('a SQLite failure writing the create receipt rolls back both meeting and binding', async t => {
  const f = await fixture(t)
  const filename = await regularDatabase(f.dirs.state)
  const store = new MeetingStore(sqlite, filename, f.scope)
  const database = new sqlite.DatabaseSync(filename)
  try {
    database.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON commands BEGIN SELECT RAISE(ABORT, 'receipt write failed'); END;")
    const command = f.command('create-and-rollback', { operation: 'create', configurationRevision: 3, requestId: 'atomic' })
    assert.throws(() => store.apply(command, () => store.mutate(command)), /receipt write failed/)
    assert.equal(store.binding(), null)
    assert.equal(store.meeting(), null)
    assert.equal(database.prepare('SELECT count(*) AS n FROM meeting_hosts').get()?.n, 0)
    assert.equal(store.receipt(command), null)
  } finally { database.close(); store.close() }
})

async function fixture(t: TestContext, configuration?: PreparationConfiguration) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const actor = { ...original, root }
  const scope = { projectId: repoId, workspaceId: actor.workspaceId, root }
  const run = { id: actor.runId, coordinator_handle: actor.handle }
  const { runtime, dirs } = await applicationState(t, scope)
  let incarnationId = actor.incarnationId
  let revision = 3
  let maxDiscussionRounds: number | undefined
  let failQuery = false
  let lookups = 0
  const terminal = () => ({ handle: actor.handle, incarnationId, worktreePath: root, worktreeId: 'raw-test-id',
    executionHostId: 'local', connected: true, orphaned: false })
  const worktree = { id: 'raw-test-id', repoId, projectId: actor.projectId, hostId: 'local', path: root, isMainWorktree: true,
    address: { worktree: actor.workspaceId } }
  const query: OrcaQuery = async args => {
    lookups++
    if (failQuery) throw new Error('transport unavailable')
    if (args[0] === 'terminal') return { terminal: terminal() }
    if (args[0] === 'worktree') return { worktree }
    if (args[0] === 'orchestration' && args.includes('--full')) return { run }
    throw new Error(`unexpected query ${args.join(' ')}`)
  }
  const config = () => ({
    project: { hostId: 'local', projectId: scope.projectId, workspaceId: scope.workspaceId, workspaceName: 'Fixture' },
    revision,
    configuration: configuration ?? { topic: '  讨论事务  ', constraints: '\n😀', ...(maxDiscussionRounds === undefined ? {} : { maxDiscussionRounds }), seats: [
      { seatId: 'a', agent: 'codex', role: '提案', displayName: 'A' },
      { seatId: 'b', agent: 'codex', role: '评审', displayName: 'B' },
    ] },
  } satisfies ConfigurationSnapshot)
  const persist = () => {
    const store = new MeetingStore(sqlite!, join(dirs.state, 'meetings.sqlite'), scope)
    try { savePreparation(store, config()) } finally { store.close() }
  }
  persist()
  const service = (startedAt = 0) => createHostService({ application: runtime, sqlite, startedAt, query,
    changed() {}, report(_operation, error) { throw error } })
  const workspaces = [{ id: scope.workspaceId, projectId: scope.projectId, hostId: 'local', path: root }]
  const projects = async () => [{ id: scope.projectId, hostId: 'local', path: root, kind: 'git' as const }]
  const command = (commandId: string, action: HostAction, issuedAt = Date.now()): HostCommand => ({
    protocolVersion: 1, commandId, issuedAt, actor, action, runtime: { installationId: runtime.installationId, profileId: runtime.profileId },
  })
  async function deliver(item: HostCommand, target = service()) {
    const name = deliveryName(item)
    await publishDelivery(dirs.inbox, name, item)
    await target.consume(scope, () => true)
    return (await readDelivery(dirs.receipts, name) as ReceiptEnvelope).result
  }
  return { runtime, actor, scope, dirs, query, service, workspaces, projects, command, deliver, config, lookups: () => lookups,
    revise: (max?: number) => { revision++; maxDiscussionRounds = max; persist() }, expire: () => { incarnationId = 'instance-replaced' }, unavailable: () => { failQuery = true } }
}

function errorCode(result: PluginResult<HostReceipt>) {
  assert.equal(result.ok, false)
  return result.error.code
}

test('helper requires the originating terminal, coordinator Run and full response shape', async t => {
  const f = await fixture(t)
  assert.deepEqual(await identifyHost(f.actor.handle, f.query), f.actor)
  await assert.rejects(identifyHost(undefined, f.query), /ORCA_TERMINAL_HANDLE/)
  await assert.rejects(identifyHost('term_other', f.query), /协调者 Run/)
  await assert.rejects(identifyHost(f.actor.handle, async () => ({ runId: f.actor.runId })), /--full/)
  await assert.rejects(identifyHost(f.actor.handle, async args => args.includes('run-show')
    ? { run: { id: f.actor.runId, coordinator_handle: 'term_other' } } : f.query(args)), /协调者或状态/)
  await assert.rejects(identifyHost(f.actor.handle, async args => args[0] === 'terminal'
    ? { terminal: { handle: 'term_other' } } : f.query(args)), /终端实例/)
})

test('first inbox discovery only accepts the uniquely registered main root and refuses symlinks', async t => {
  const f = await fixture(t)
  assert.deepEqual(await discoverScopes(f.workspaces, f.projects, f.runtime), [f.scope])
  assert.deepEqual(await discoverScopes(f.workspaces, async () => null, f.runtime), [])
  assert.deepEqual(await discoverScopes(f.workspaces, async () => [{ id: f.scope.projectId, hostId: 'local', path: tmpdir(), kind: 'git' }], f.runtime), [])
  assert.deepEqual(await discoverScopes(f.workspaces, async () => [{ ...(await f.projects())[0], kind: 'folder' }], f.runtime), [])
  const unsafe = await realpath(await mkdtemp(join(tmpdir(), 'refra-unsafe-')))
  t.after(() => rm(unsafe, { recursive: true, force: true }))
  await symlink(f.dirs.inbox, join(unsafe, 'linked-inbox'))
  await assert.rejects(plainDirectory(join(unsafe, 'linked-inbox'), true), /不是已核验/)
  await assert.rejects(readDelivery(f.dirs.inbox, '../outside.json'), /投递文件名/)
  const name = deliveryName(f.command('symlink', bindAction))
  const file = join(unsafe, 'data.json')
  await writeFile(file, '{}')
  await symlink(file, join(f.dirs.inbox, name))
  await assert.rejects(readDelivery(f.dirs.inbox, name), /ELOOP/)
})

test('original key is read after restart; old uncommitted commands do not execute', async t => {
  const f = await fixture(t)
  assert.equal((await f.service().view(f.scope)).state, 'unbound')
  const queued = f.command('first', bindAction)
  const name = deliveryName(queued)
  await publishDelivery(f.dirs.inbox, name, queued)
  await assert.rejects(readDelivery(f.dirs.receipts, name), /ENOENT/)
  await f.service().consume(f.scope, () => true)
  const receipt = await readDelivery(f.dirs.receipts, name) as ReceiptEnvelope
  assert.deepEqual(receipt.result, { contractVersion: 1, ok: true, value: { state: 'bound' } })
  const after = f.lookups()
  const restarted = f.service(Date.now() + 5000)
  await removeDelivery(f.dirs.receipts, name)
  assert.deepEqual(await f.deliver(queued, restarted), receipt.result)
  assert.equal(f.lookups(), after)
  assert.equal(errorCode(await f.deliver(f.command('first', stateAction), restarted)), 'command_id_conflict')
  assert.equal(errorCode(await f.deliver(f.command('never-ran', { operation: 'create', configurationRevision: 3, requestId: 'old' }), restarted)), 'command_expired')
  assert.equal((await restarted.view(f.scope)).state, 'empty')
})

test('exact revision builds an actual zero-dispatch snapshot; close is idempotent and preserves history', async t => {
  const f = await fixture(t)
  await f.deliver(f.command('bind', bindAction))
  f.revise()
  assert.equal(errorCode(await f.deliver(f.command('stale', { operation: 'create', configurationRevision: 3, requestId: 'stale' }))), 'revision_conflict')
  const action = { operation: 'create', configurationRevision: 4, requestId: 'accepted' } as const
  const created = await f.deliver(f.command('created', action))
  assert.ok(created.ok && created.value.state === 'meeting')
  assert.equal(created.value.phase, 'awaiting_dispatch')
  assert.equal(created.value.dispatchedCount, 0)
  assert.equal(created.value.inputVersion, 1)
  assert.deepEqual(created.value.configuration, { ...f.config().configuration, maxDiscussionRounds: 3 })
  assert.deepEqual(await f.deliver(f.command('replay', action)), created)
  assert.equal(errorCode(await f.deliver(f.command('different', { ...action, configurationRevision: 3 }))), 'request_id_conflict')
  assert.equal(errorCode(await f.deliver(f.command('competing', { ...action, requestId: 'other' }))), 'active_meeting_exists')
  const store = new MeetingStore(sqlite, await regularDatabase(f.dirs.state), f.scope)
  const close = { operation: 'close', meetingId: created.value.meetingId } as const
  try {
    assert.equal((await f.service().view(f.scope)).state, 'meeting')
    f.revise(8)
    assert.deepEqual(store.meeting(close.meetingId)?.configuration, created.value.configuration)
    const removed = await f.deliver(f.command('closed', close))
    assert.deepEqual(await f.deliver(f.command('closed-again', close)), removed)
    assert.ok(store.meeting(close.meetingId)?.closedAt)
    assert.equal((await f.service().view(f.scope)).state, 'empty')
    const next = await f.deliver(f.command('new-meeting', { ...action, configurationRevision: 5, requestId: 'next' }))
    assert.ok(next.ok && next.value.state === 'meeting' && next.value.meetingId !== close.meetingId)
    assert.equal(next.value.configuration.maxDiscussionRounds, 8)
    assert.deepEqual(store.meeting(close.meetingId)?.configuration, created.value.configuration)
  } finally { store.close() }
})

for (const [label, text] of [['Han', (length: number) => '汉'.repeat(length)],
  ['JSON escapes', (length: number) => '\u0001'.repeat(length - 2) + '"\\']] as const) {
  test(`maximum twelve-seat ${label} history commits, publishes and leaves no pending inbox`, async t => {
    const configuration: PreparationConfiguration = { topic: text(512), constraints: text(4096), seats: Array.from({ length: 12 }, (_, index) => ({
      seatId: `seat_${index}`, displayName: text(80), role: text(1024), agent: 'codex',
    })) }
    const f = await fixture(t, configuration)
    const created = await f.deliver(f.command('maximum-create', { operation: 'create', configurationRevision: 3, requestId: 'maximum-create' }))
    assert.ok(created.ok && created.value.state === 'meeting')
    const meetingId = created.value.meetingId, hostSummary = text(4000)
    const closed = await f.deliver(f.command('maximum-close', { operation: 'close', meetingId, hostSummary }))
    assert.ok(closed.ok && closed.value.state === 'closed')
    const command = f.command('maximum-history', { operation: 'history', meetingId }), name = deliveryName(command)
    await publishDelivery(f.dirs.inbox, name, command)
    const service = f.service()
    await service.consume(f.scope, () => true)
    await service.consume(f.scope, () => true)
    await service.consume(f.scope, () => true)
    const wire = await readFile(join(f.dirs.receipts, name))
    assert.ok(wire.length > 64 * 1024 && wire.length <= maximumDeliveryBytes)
    const receipt = await readDelivery(f.dirs.receipts, name) as ReceiptEnvelope
    assert.ok(receipt.result.ok && receipt.result.value.state === 'history')
    assert.deepEqual(receipt.result.value.configuration, { ...configuration, maxDiscussionRounds: 3 })
    assert.equal(receipt.result.value.hostSummary, hostSummary)
    assert.equal(receipt.result.value.topic, configuration.topic)
    assert.deepEqual(await listDeliveries(f.dirs.inbox), [])
    const store = new MeetingStore(sqlite, await regularDatabase(f.dirs.state), f.scope, true)
    try { assert.deepEqual(store.receipt(command), receipt.result) } finally { store.close() }
  })
}

test('delivery cap includes repeated catalog IDs, nested JSON, candidate and source IDs, and rejects overflow', async t => {
  const f = await fixture(t), name = deliveryName(f.command('capacity', stateAction))
  // One installed Agent ID can occupy almost the entire bounded 1 MiB catalog response.
  const agent = '"'.repeat((1024 * 1024 - 128) / 2)
  const text = (length: number) => '\u0001'.repeat(length - 2) + '"\\'
  const configuration: PreparationConfiguration = { topic: text(512), constraints: text(4096), seats: Array.from({ length: 12 }, (_, index) => ({
    seatId: `s${index}`.padEnd(64, '_'), displayName: text(80), role: text(1024), agent,
  })) }
  const candidate = { candidateId: 'c'.repeat(64), revision: Number.MAX_SAFE_INTEGER, inputVersion: 1, text: text(4000),
    sourceStatementIds: Array.from({ length: 20 }, (_, index) => `source${index}`.padEnd(64, '_')) }
  const history: ReceiptEnvelope = { commandId: 'capacity', result: { contractVersion: 1, ok: true, value: {
    state: 'history', meetingId: 'm'.repeat(64), inputVersion: 1, topic: configuration.topic, configurationRevision: 3, configuration,
    phase: 'consensus', dispatchedCount: 12, answeredCount: 12, closedAt: Date.now(), hostSummary: text(4000),
    seatProgress: configuration.seats.map(seat => ({ seatId: seat.seatId, status: 'answered' })),
    budget: { callLimit: Number.MAX_SAFE_INTEGER, concurrencyLimit: 12, reservedCount: 24 },
    discussion: { roundId: 'r'.repeat(64), roundNumber: 10, additionalCallLimit: 12, concurrencyLimit: 12, reservedCount: 12, candidate },
    conclusion: { roundId: 'r'.repeat(64), candidateId: candidate.candidateId, candidateRevision: candidate.revision,
      inputVersion: 1, outcome: 'consensus', statementIds: candidate.sourceStatementIds.slice(0, 12) },
  } } }
  assert.ok(Buffer.byteLength(JSON.stringify(history)) > 12 * (1024 * 1024 - 128))
  await publishDelivery(f.dirs.receipts, name, history)
  assert.deepEqual(await readDelivery(f.dirs.receipts, name), history)
  await removeDelivery(f.dirs.receipts, name)
  const grant: ReceiptEnvelope = { commandId: 'capacity', result: { contractVersion: 1, ok: true,
    value: { state: 'claimed', attemptId: 'attempt', executionGranted: false } }, grant: {
    meetingId: 'meeting', inputVersion: 1, seatId: configuration.seats[0].seatId, attemptId: 'attempt', agent, dispatchName: 'refra-attempt',
    spec: JSON.stringify({ topic: configuration.topic, constraints: configuration.constraints, seat: configuration.seats[0], candidate,
      materials: [{ statementId: 'source', seatId: 'seat', text: text(4000) }], confirmedScope: text(1200), question: text(2000) }),
  } }
  await publishDelivery(f.dirs.receipts, name, grant)
  assert.deepEqual(await readDelivery(f.dirs.receipts, name), grant)
  await removeDelivery(f.dirs.receipts, name)
  const bounded: ReceiptEnvelope = { commandId: 'capacity', result: { contractVersion: 1, ok: false,
    error: { code: 'protocol_invalid', message: '' } } }
  assert.ok(!bounded.result.ok)
  bounded.result.error.message = 'x'.repeat(maximumDeliveryBytes - Buffer.byteLength(JSON.stringify(bounded)))
  await publishDelivery(f.dirs.receipts, name, bounded)
  assert.deepEqual(await readDelivery(f.dirs.receipts, name), bounded)
  await removeDelivery(f.dirs.receipts, name)
  bounded.result.error.message += 'x'
  await assert.rejects(publishDelivery(f.dirs.receipts, name, bounded), /协议文件超过/)
  await writeFile(join(f.dirs.receipts, name), JSON.stringify(bounded))
  await assert.rejects(readDelivery(f.dirs.receipts, name), /大小不合规/)
})

test('a started meeting cannot be closed under the zero-dispatch rule', async t => {
  const f = await fixture(t)
  await f.deliver(f.command('bind', bindAction))
  const result = await f.deliver(f.command('create', { operation: 'create', configurationRevision: 3, requestId: 'one' }))
  assert.ok(result.ok && result.value.state === 'meeting')
  const { meetingId } = result.value
  const db = new sqlite.DatabaseSync(await regularDatabase(f.dirs.state))
  try { db.prepare('UPDATE meetings SET dispatched=1 WHERE id=?').run(meetingId) } finally { db.close() }
  assert.equal(errorCode(await f.deliver(f.command('too-late', { operation: 'close', meetingId }))), 'meeting_in_flight')
  assert.equal(errorCode(await f.deliver(f.command('another', { operation: 'create', configurationRevision: 3, requestId: 'two' }))), 'active_meeting_exists')
})

test('replaced or unreachable original host is not automatically rebound', async t => {
  const f = await fixture(t)
  await f.deliver(f.command('bind', bindAction))
  f.expire()
  assert.deepEqual(await f.service().view(f.scope), { state: 'unbound', reason: 'host_binding_expired' })
  assert.equal(errorCode(await f.deliver(f.command('expired', { operation: 'create', configurationRevision: 3, requestId: 'one' }))), 'host_binding_expired')
  const other = f.command('rebind', bindAction)
  other.actor = { ...other.actor, incarnationId: 'instance-replaced' }
  assert.equal(errorCode(await f.deliver(other)), 'host_binding_expired')
  f.unavailable()
  assert.deepEqual(await f.service().view(f.scope), { state: 'unbound', reason: 'host_binding_unverified' })
})

test('two Node processes competing for the same project cannot create two active meetings', async t => {
  const f = await fixture(t)
  const store = new MeetingStore(sqlite, await regularDatabase(f.dirs.state), f.scope)
  store.close()
  const path = await regularDatabase(f.dirs.state)
  const module = new URL('../src/plugin/meeting-store.ts', import.meta.url).href
  const run = promisify(execFile)
  const script = `
    import * as sqlite from 'node:sqlite';
    import { MeetingStore } from ${JSON.stringify(module)};
    const [filename, rawCommand, rawScope] = process.argv.slice(1);
    const command = JSON.parse(rawCommand);
    const store = new MeetingStore(sqlite, filename, JSON.parse(rawScope));
    try { console.log(JSON.stringify(store.apply(command, () => store.mutate(command)))); }
    finally { store.close(); }
  `
  const result = await Promise.all(['a', 'b'].map(async id => {
    const item = f.command(id, { operation: 'create', configurationRevision: 3, requestId: id })
    item.actor = { ...item.actor, handle: `term_${id}`, runId: `run_${id}` }
    const child = await run(process.execPath, ['--input-type=module', '-e', script, path, JSON.stringify(item), JSON.stringify(f.scope)])
    return JSON.parse(child.stdout) as PluginResult<HostReceipt>
  }))
  assert.equal(result.filter(row => row.ok).length, 1)
  assert.equal(result.find(row => !row.ok)?.error.code, 'active_meeting_exists')
})

test('Run bootstrap requires a current confirmed create permit, and a lost response cannot mint a second Run', async t => {
  const f = await fixture(t)
  const { runId, ...origin } = f.actor
  const noRun = (id: string, action: HostAction): HostCommand => ({ ...f.command(id, action), actor: origin })
  const read = await f.deliver(noRun('config-no-run', { operation: 'configuration' }))
  assert.ok(read.ok && read.value.state === 'configuration')
  assert.deepEqual(await f.deliver(noRun('status-no-run', stateAction)), { contractVersion: 1, ok: true, value: { state: 'unbound' } })
  const prep = { operation: 'prepare-create', configurationRevision: 3, requestId: 'new' } as const
  assert.equal(errorCode(await f.deliver(noRun('stale-prep', { ...prep, configurationRevision: 2 }))), 'revision_conflict')
  const unseen = await f.deliver(noRun('unseen-prep-receipt', prep))
  assert.ok(unseen.ok && unseen.value.state === 'bootstrap_granted')
  let launches = 0, approvals = 0, objective: string | undefined, visible = false
  const reserve = async () => {
    const result = await f.deliver(noRun(`prepare-${++approvals}`, prep))
    if (!result.ok) throw new Error(result.error.code)
    assert.equal(result.value.state, 'bootstrap_granted')
    assert.deepEqual(result, unseen)
    if (!await takeGrant(f.dirs.receipts, result.value.grantId)) throw new Error('host_run_pending')
  }
  const query: OrcaQuery = async args => {
    if (args[1] === 'run-create') {
      launches++
      objective = args[args.indexOf('--objective') + 1]
      throw Object.assign(new Error('lost response'), { requestId: 'receipt-id' })
    }
    return { run: visible ? { id: runId, coordinator_handle: origin.handle, objective } : null }
  }
  await assert.rejects(resolveCreateHost(origin, prep.requestId, query, reserve), /request-show --request receipt-id/)
  await assert.rejects(resolveCreateHost(origin, prep.requestId, query, reserve), /host_run_pending/)
  assert.equal(launches, 1)
  visible = true
  assert.deepEqual(await resolveCreateHost(origin, prep.requestId, query, reserve), f.actor)
  assert.equal(launches, 1)
  assert.equal(approvals, 2)
  const created = await f.deliver(f.command('after-recovery', { ...prep, operation: 'create' }))
  assert.ok(created.ok && created.value.state === 'meeting')
})

test('an existing coordinator Run is reused, while a successful fresh bootstrap checks the bound Run', async t => {
  const f = await fixture(t)
  const { runId, ...origin } = f.actor
  assert.deepEqual(await resolveCreateHost(origin, 'reuse', f.query, () => assert.fail('must not reserve')), f.actor)
  let approved = false; let run = null as { id: string; objective: string; coordinator_handle: string } | null
  const query: OrcaQuery = async args => {
    if (args[1] === 'run-create') {
      assert.ok(approved)
      assert.equal(args[args.indexOf('--from') + 1], origin.handle)
      run = { id: runId, objective: args[args.indexOf('--objective') + 1], coordinator_handle: origin.handle }
    }
    return { run }
  }
  assert.deepEqual(await resolveCreateHost(origin, 'fresh', query, async () => { approved = true }), f.actor)
  assert.ok(approved)
})

test('closed legacy ownership is never rewritten and a new Run owns only its own meeting', async t => {
  const f = await fixture(t)
  const filename = await regularDatabase(f.dirs.state)
  const store = new MeetingStore(sqlite, filename, f.scope)
  const use = (id: string, action: HostAction, actor = f.actor) => {
    const cmd = { ...f.command(id, action), actor }
    return store.apply(cmd, () => store.mutate(cmd))
  }
  const db = new sqlite.DatabaseSync(filename)
  const next = { ...f.actor, handle: 'term_new-host', runId: 'run_new', incarnationId: 'instance-next' }
  try {
    use('old-bind', bindAction)
    const old = use('old-create', { operation: 'create', configurationRevision: 3, requestId: 'old' })
    assert.ok(old.ok && old.value.state === 'meeting')
    const oldId = old.value.meetingId
    db.prepare('DELETE FROM meeting_hosts WHERE meeting_id=?').run(oldId)
    const legacy = { ...f.config().configuration }
    db.prepare(`UPDATE meetings SET summary=json_remove(summary,'$.configuration.maxDiscussionRounds') WHERE id=?`).run(oldId)
    assert.equal(errorCode(use('active-create', { operation: 'create', configurationRevision: 3, requestId: 'takeover' }, next)), 'active_meeting_exists')
    assert.equal(errorCode(use('old-close-foreign', { operation: 'close', meetingId: oldId }, next)), 'host_binding_expired')
    assert.ok(use('old-close', { operation: 'close', meetingId: oldId }).ok)
    const historical = store.meeting(oldId)
    assert.deepEqual(historical?.configuration, legacy)
    const fresh = use('new-create', { operation: 'create', configurationRevision: 3, requestId: 'new' }, next)
    assert.ok(fresh.ok && fresh.value.state === 'meeting')
    assert.deepEqual(store.owner(oldId), f.actor)
    assert.deepEqual(store.owner(fresh.value.meetingId), next)
    assert.deepEqual(store.meeting(oldId), historical)
    assert.equal(errorCode(use('new-close-old-host', { operation: 'close', meetingId: fresh.value.meetingId })), 'host_binding_expired')
    assert.equal(errorCode(use('old-history-new-host', { operation: 'history', meetingId: oldId }, next)), 'host_binding_expired')
    assert.ok(use('old-history-its-host', { operation: 'history', meetingId: oldId }).ok)
  } finally { db.close(); store.close() }
})
