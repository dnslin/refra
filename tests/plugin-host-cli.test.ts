import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { watch } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { TestContext } from 'node:test'
import type { ConfigurationSnapshot, HostAction, ProposalWork } from '../src/shared/plugin-contract.ts'
import { applicationDirectories } from '../src/plugin/application-runtime.ts'
import { deliveryName, listDeliveries, parseCommand, publishDelivery, readDelivery, removeDelivery } from '../src/plugin/host-protocol.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { MeetingStore, probeSQLite, success } from '../src/plugin/meeting-store.ts'
import type { HostIdentity } from '../src/plugin/host-identity.ts'
import { savePreparation } from './fixtures/saved-preparation.ts'

const repo = resolve(import.meta.dirname, '..')
type Completed = { code: string | number; stdout: string; stderr: string }

async function fixture(t: TestContext, initialRun = true) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-cli-')))
  const home = join(root, 'home'), project = join(root, 'project'), application = join(home, 'application')
  await mkdir(application, { recursive: true }); await mkdir(project)
  await writeFile(join(project, 'user-file'), 'must stay unchanged')
  const metadataPath = join(application, 'application.json')
  const runtime = { version: 1 as const, installationRoot: application, installationId: 'cli-install', profileId: 'cli-profile', metadataPath }
  await writeFile(metadataPath, JSON.stringify({ version: runtime.version, installationRoot: application, installationId: runtime.installationId, profileId: runtime.profileId }))
  const actor = { projectId: 'repo:cli', workspaceId: 'identity:cli', root: project, handle: 'term_fixture', incarnationId: 'cli-original' }
  const dirs = (await applicationDirectories(runtime, actor, true))!
  const cli = join(home, 'fixture-orca'), runPath = join(home, 'run.json'), trace = join(home, 'orca.log')
  if (initialRun) await writeFile(runPath, JSON.stringify({ id: 'run_cli', coordinator_handle: actor.handle, legacy: 0 }))
  await writeFile(cli, `#!${process.execPath}
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2); assert.deepEqual(args.splice(-3), ['--environment','local','--json']);
assert.equal(process.env.ORCA_TERMINAL_HANDLE, 'term_fixture'); assert.equal(process.env.ORCA_CALLER_MARKER, 'inherited');
appendFileSync(${JSON.stringify(trace)}, JSON.stringify(args)+'\\n');
const root = ${JSON.stringify(project)}, path = ${JSON.stringify(runPath)};
const current = () => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
let result;
if (args[0] === 'orchestration' && process.env.FIXTURE_FAIL_RUN_QUERY === args[1]) throw new Error('fixture Run query failed');
if (JSON.stringify(args) === JSON.stringify(['terminal','show','--terminal','term_fixture'])) result = { terminal: { handle: 'term_fixture', incarnationId: 'cli-original', worktreeId: 'identity:cli', executionHostId: 'local', connected: true, orphaned: false, worktreePath: root } };
else if (JSON.stringify(args) === JSON.stringify(['worktree','current'])) result = { worktree: { id: 'cli::'+root, hostId: 'local', repoId: 'cli', projectId: 'repo:cli', address: { worktree: 'identity:cli' }, path: root, isMainWorktree: true } };
else if (JSON.stringify(args) === JSON.stringify(['orchestration','run-current','--from','term_fixture','--full'])) result = { run: current() };
else if (JSON.stringify(args) === JSON.stringify(['orchestration','run-show','--id','run_cli','--full'])) result = { run: existsSync(path+'.confirmed') ? JSON.parse(readFileSync(path+'.confirmed', 'utf8')) : current() };
else if (args[0] === 'orchestration' && args[1] === 'run-create' && args[2] === '--from' && args[3] === 'term_fixture' && args[4] === '--objective' && args[6] === '--full' && args.length === 7) {
  assert.equal(current(), null); const run = { id: 'run_cli', coordinator_handle: 'term_fixture', legacy: 0, objective: args[5] }; writeFileSync(path, JSON.stringify(run)); result = { run };
} else throw new Error('Unexpected Orca action: '+JSON.stringify(args));
console.log(JSON.stringify({ ok: true, result }));
`)
  await chmod(cli, 0o700)
  const commands: HostCommand[] = [], errors: unknown[] = []
  let reply: (command: HostCommand) => ReceiptEnvelope = command => ({ commandId: command.commandId,
    result: success(command.action.operation.startsWith('prepare-') ? { state: 'bootstrap_granted', grantId: 'bootstrap-cli' } : { state: 'empty' }) })
  let draining = Promise.resolve()
  let abortOnDelivery: (() => void) | undefined
  let paused = false
  const watcher = watch(dirs.inbox, () => {
    draining = draining.then(async () => {
      if (paused) return
      for (const name of await listDeliveries(dirs.inbox)) {
        const command = parseCommand(await readDelivery(dirs.inbox, name))
        assert.ok(command); assert.equal(deliveryName(command), name)
        commands.push(command)
        if (abortOnDelivery) {
          paused = true
          const abort = abortOnDelivery
          abortOnDelivery = undefined
          abort()
          return
        }
        await publishDelivery(dirs.receipts, name, reply(command)); await removeDelivery(dirs.inbox, name)
      }
    }).catch(error => { errors.push(error) })
  })
  await chmod(project, 0o500)
  t.after(async () => { watcher.close(); await draining; await chmod(project, 0o700); await rm(root, { recursive: true, force: true }) })
  // The project's ES2022 lib lacks Promise.withResolvers; adapt execFile's callback directly.
  const run = (args: string[], env: NodeJS.ProcessEnv = {}, input = ''): Promise<Completed> => new Promise(complete => {
    const child = execFile(process.execPath, ['--permission', `--allow-fs-read=${repo}`, `--allow-fs-read=${root}`, `--allow-fs-write=${home}`, '--allow-child-process', join(repo, 'src/plugin/host-cli.ts'), '--application', ...args],
      { cwd: project, timeout: 5000, env: { ...process.env, HOME: home, ORCA_CLI_COMMAND: cli, ORCA_TERMINAL_HANDLE: actor.handle,
        ORCA_CALLER_MARKER: 'inherited', ORCA_REFRA_CONTEXT: metadataPath, ...env } },
      (error, stdout, stderr) => complete({ code: error ? error.code ?? 'unknown' : 0, stdout, stderr }))
    child.stdin?.on('error', () => { /* The CLI may reject arguments before consuming input. */ })
    child.stdin?.end(input)
    if (env.FIXTURE_ABORT_AFTER_DELIVERY === '1') abortOnDelivery = () => { child.kill('SIGKILL') }
  })
  return { root, home, project, dirs, commands, errors, runPath, run, trace, actor, runtime,
    respond: (next: typeof reply) => { reply = next; paused = false },
    result: async (args: string[]) => { const result = await run(args); assert.equal(result.code, 0, result.stderr); assert.deepEqual(errors, []); return JSON.parse(result.stdout) as ReceiptEnvelope },
  }
}

async function statusFixture(t: TestContext, { initialRun = true, owner = {} }: { initialRun?: boolean; owner?: Partial<HostIdentity> } = {}) {
  const f = await fixture(t, initialRun)
  const { sqlite } = await probeSQLite()
  assert.ok(sqlite)
  const database = join(f.dirs.state, 'status.sqlite')
  const config: ConfigurationSnapshot = { revision: 7, project: { ...f.actor, hostId: 'local', workspaceName: 'CLI status fixture' },
    configuration: { topic: 'isolated status fixture', constraints: '', seats: [
      { seatId: 'one', displayName: 'one', agent: 'omp', role: 'one' },
      { seatId: 'two', displayName: 'two', agent: 'omp', role: 'two' },
    ] } }
  const setup: HostCommand = { protocolVersion: 1, commandId: 'status-fixture-setup', issuedAt: Date.now(),
    actor: { ...f.actor, runId: 'run_cli', ...owner },
    runtime: { installationId: f.runtime.installationId, profileId: f.runtime.profileId },
    action: { operation: 'create', configurationRevision: 7, requestId: 'status-fixture-setup' } }
  const saved = new MeetingStore(sqlite, database, f.actor)
  try { savePreparation(saved, config); assert.ok(saved.apply(setup, () => saved.mutate(setup)).ok) } finally { saved.close() }
  f.respond(command => {
    const store = new MeetingStore(sqlite, database, f.actor, true)
    try { return { commandId: command.commandId, result: store.mutate(command) } } finally { store.close() }
  })
  return { ...f, database }
}

const scope = ['--meeting-id', 'meeting_cli', '--input-version', '2', '--seat-id', 'seat_cli']
const attempt = [...scope, '--attempt-id', 'attempt_cli']
const discussion = ['--round-id', 'round_cli', '--candidate-id', 'candidate_cli', '--candidate-revision', '3']

test('B1 CLI exposes all HostActions through the application channel with exact references and file contents', async t => {
  const f = await fixture(t)
  const candidate = join(f.home, 'candidate ; literal.txt'), summary = join(f.home, 'summary.txt')
  const stdout = join(f.home, 'stdout.txt'), stderr = join(f.home, 'stderr.txt')
  await writeFile(candidate, '候选原文\n$(not shell)'); await writeFile(summary, '主持总结')
  await writeFile(stdout, '真实 stdout\n'); await writeFile(stderr, '真实 stderr\n')
  const ref = { roundId: 'round_cli', candidateId: 'candidate_cli', candidateRevision: 3 }
  const base = { meetingId: 'meeting_cli', inputVersion: 2, seatId: 'seat_cli', attemptId: 'attempt_cli' }
  const cases: [string[], HostAction][] = [
    [['configuration'], { operation: 'configuration' }], [['status'], { operation: 'status' }],
    [['create', '--revision', '7', '--request-id', 'create_cli', '--call-limit', '9', '--concurrency-limit', '2', '--allow-followups'], { operation: 'create', configurationRevision: 7, requestId: 'create_cli', limits: { callLimit: 9, concurrencyLimit: 2 }, allowFollowups: true }],
    [['history', '--meeting-id', 'meeting_cli', '--round-id', 'round_cli'], { operation: 'history', meetingId: 'meeting_cli', roundId: 'round_cli' }],
    [['statements', '--meeting-id', 'meeting_cli', '--after', '4'], { operation: 'statements', meetingId: 'meeting_cli', after: 4 }],
    [['statement', '--meeting-id', 'meeting_cli', '--statement-id', 'statement_cli', '--offset', '5'], { operation: 'statement', meetingId: 'meeting_cli', statementId: 'statement_cli', offset: 5 }],
    [['claim', ...scope, '--request-id', 'claim_cli'], { operation: 'claim', meetingId: 'meeting_cli', inputVersion: 2, seatId: 'seat_cli', requestId: 'claim_cli' }],
    [['claim', ...scope, ...discussion, '--request-id', 'discuss_cli'], { operation: 'claim', meetingId: 'meeting_cli', inputVersion: 2, seatId: 'seat_cli', requestId: 'discuss_cli', discussion: ref }],
    [['claim-followup', '--meeting-id', 'meeting_cli'], { operation: 'claim-followup', meetingId: 'meeting_cli' }],
    [['open-discussion', '--meeting-id', 'meeting_cli', '--input-version', '2', '--authorization-id', 'auth_cli', '--allocate-call-limit', '3', '--additional-call-limit', '1', '--concurrency-limit', '2', '--confirm-scope', '本次已批准范围', '--candidate', candidate, '--sources', 'statement_a,statement_b'], { operation: 'open-discussion', meetingId: 'meeting_cli', inputVersion: 2, authorizationId: 'auth_cli', allocatedCallLimit: 3, additionalCallLimit: 1, concurrencyLimit: 2, scopeConfirmation: '本次已批准范围', candidateText: '候选原文\n$(not shell)', sourceStatementIds: ['statement_a', 'statement_b'] }],
    [['dispatch', ...attempt, ...discussion, '--exit-code', '0', '--stdout', stdout, '--stderr', stderr], { operation: 'dispatch', ...base, discussion: ref, exitCode: 0, stdout: '真实 stdout\n', stderr: '真实 stderr\n' }],
    [['dispatch', ...attempt, ...discussion, '--followup-request-id', 'question_cli', '--reference-statement-id', 'source_cli', '--exit-code', 'unknown'], { operation: 'dispatch', ...base, followup: { requestId: 'question_cli', referenceStatementId: 'source_cli', candidate: ref }, exitCode: null, stdout: '', stderr: '' }],
    [['report', ...attempt, ...discussion, '--followup-request-id', 'question_cli', '--reference-statement-id', 'source_cli', '--message-id', 'message_cli', '--task-id', 'task_cli', '--dispatch-id', 'dispatch_cli'], { operation: 'report', ...base, followup: { requestId: 'question_cli', referenceStatementId: 'source_cli', candidate: ref }, messageId: 'message_cli', taskId: 'task_cli', dispatchId: 'dispatch_cli' }],
    [['stop', '--meeting-id', 'meeting_cli'], { operation: 'stop', meetingId: 'meeting_cli' }],
    [['close', '--meeting-id', 'meeting_cli', '--summary', summary], { operation: 'close', meetingId: 'meeting_cli', hostSummary: '主持总结' }],
    [['recover-host', '--meeting-id', 'meeting_cli', '--request-id', 'recover_cli', '--expected-owner', 'term_old', '--expected-run', 'run_old', '--confirm-recovery', '明确接续此会议'], { operation: 'recover-host', meetingId: 'meeting_cli', requestId: 'recover_cli', expectedOwner: 'term_old', expectedRun: 'run_old', confirmation: '明确接续此会议' }],
  ]
  for (const [index, [args, action]] of cases.entries()) {
    const receipt = await f.result([...args, '--command-id', `cli_${index}`])
    assert.equal(receipt.commandId, `cli_${index}`)
    assert.deepEqual(f.commands.at(-1)?.action, action)
    assert.deepEqual(f.commands.at(-1)?.runtime, { installationId: 'cli-install', profileId: 'cli-profile' })
    assert.equal(f.commands.at(-1)?.actor.handle, 'term_fixture')
  }
  assert.deepEqual(await readdir(f.project), ['user-file'])
  assert.equal(await readFile(join(f.project, 'user-file'), 'utf8'), 'must stay unchanged')
})

test('B1 CLI preserves a legal twelve-seat history receipt larger than 64 KiB', async t => {
  const f = await fixture(t)
  const configuration = { topic: '议'.repeat(512), constraints: '约'.repeat(4096), seats: Array.from({ length: 12 }, (_, index) => ({
    seatId: `seat_${index}`, displayName: '席'.repeat(80), role: '角'.repeat(1024), agent: 'omp',
  })) }
  const receipt: ReceiptEnvelope = { commandId: 'large-history', result: success({ state: 'history', meetingId: 'meeting_cli', inputVersion: 1,
    topic: configuration.topic, configurationRevision: 1, configuration, phase: 'awaiting_dispatch', dispatchedCount: 0, answeredCount: 0,
    budget: null, seatProgress: configuration.seats.map(seat => ({ seatId: seat.seatId, status: 'waiting' })), closedAt: 1, hostSummary: '总'.repeat(4000) }) }
  f.respond(() => receipt)
  const result = await f.run(['history', '--meeting-id', 'meeting_cli', '--command-id', receipt.commandId])
  assert.equal(result.code, 0, result.stderr)
  assert.ok(Buffer.byteLength(result.stdout) > 64 * 1024)
  assert.deepEqual(JSON.parse(result.stdout), receipt)
  assert.deepEqual(f.errors, [])
  assert.deepEqual(await listDeliveries(f.dirs.inbox), [])
})

for (const operation of ['create', 'recover-host']) {
  test(`B1 ${operation} bootstraps one original-terminal Run using an internal one-use grant`, async t => {
    const f = await fixture(t, false)
    const args = operation === 'create' ? ['create', '--revision', '7', '--request-id', 'bootstrap_cli']
      : ['recover-host', '--meeting-id', 'meeting_cli', '--request-id', 'bootstrap_cli', '--expected-owner', 'term_old', '--expected-run', 'run_old', '--confirm-recovery', '明确接续']
    await f.result(args)
    assert.deepEqual(f.commands.map(command => command.action.operation), [operation === 'create' ? 'prepare-create' : 'prepare-recover', operation])
    assert.equal(f.commands[0]?.actor.runId, undefined)
    assert.equal(f.commands[1]?.actor.runId, 'run_cli')
    const queries = (await readFile(f.trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as string[])
    assert.equal(queries.filter(args => args[1] === 'run-create').length, 1)
    assert.ok(queries.every(args => !args.includes('worker-start')))
  })
}

test('B1 CLI rejects sender, project, profile and internal-bootstrap overrides without submission', async t => {
  const f = await fixture(t)
  for (const args of [['status', '--from', 'term_forged'], ['configuration', '--project', 'other'], ['status', '--profile', 'other'], ['prepare-create'], ['prepare-recover'], ['bind']]) {
    const result = await f.run(args)
    assert.equal(result.code, 1)
    assert.equal(result.stdout, '')
  }
  assert.deepEqual(f.commands, [])
  const missing = await f.run(['configuration'], { ORCA_TERMINAL_HANDLE: undefined })
  assert.equal(missing.code, 1); assert.match(missing.stderr, /ORCA_TERMINAL_HANDLE/)
  const context = await f.run(['configuration'], { ORCA_REFRA_CONTEXT: undefined })
  assert.equal(context.code, 1); assert.match(context.stderr, /ORCA_REFRA_CONTEXT/)
})

test('B1 receipt only reconciles the original command and cannot submit a new action', async t => {
  const f = await fixture(t)
  await f.result(['status', '--command-id', 'original_cli'])
  const receipt = await f.result(['receipt', '--command-id', 'original_cli'])
  assert.equal(receipt.commandId, 'original_cli'); assert.equal(f.commands.length, 1)
  const pending = await f.run(['receipt', '--command-id', 'unknown_cli'])
  assert.equal(pending.code, 2)
  assert.equal(JSON.parse(pending.stdout).commandId, 'unknown_cli')
  assert.equal(JSON.parse(pending.stdout).result.error.code, 'receipt_pending')
  assert.equal(f.commands.length, 1)
})

const claimedWork: ProposalWork = { meetingId: 'meeting_cli', inputVersion: 2, seatId: 'seat_cli', attemptId: 'attempt_cli',
  agent: 'omp', dispatchName: 'Refra attempt_cli', spec: '唯一原始任务材料\n$(not a shell command)',
  followup: { requestId: 'question_cli', referenceStatementId: 'source_cli', candidate: { roundId: 'round_cli', candidateId: 'candidate_cli', candidateRevision: 3 } } }

test('B2 direct followup claim grants once with exact application artifacts; receipt and replay never authorize', async t => {
  const f = await fixture(t)
  f.respond(command => ({ commandId: command.commandId, result: success({ state: 'claimed', attemptId: claimedWork.attemptId, executionGranted: false }), grant: claimedWork }))
  const args = ['claim-followup', '--meeting-id', 'meeting_cli', '--command-id', 'one_grant']
  const direct = await f.result(args)
  assert.ok(direct.result.ok && direct.result.value.state === 'claimed' && direct.result.value.executionGranted)
  const work = direct.result.value.work
  assert.deepEqual(work.followup, claimedWork.followup)
  assert.ok(work.artifacts)
  assert.equal(await readFile(work.artifacts.specPath, 'utf8'), claimedWork.spec)
  for (const path of Object.values(work.artifacts)) assert.ok(path.startsWith(`${f.dirs.state}/artifacts/`))
  assert.equal((await f.result(args)).result.ok, true)
  const replay = await f.result(['receipt', '--command-id', 'one_grant'])
  assert.ok(replay.result.ok && replay.result.value.state === 'claimed')
  assert.equal(replay.result.value.executionGranted, false)
  assert.equal('work' in replay.result.value, false)
  const changedId = await f.result(['claim-followup', '--meeting-id', 'meeting_cli', '--command-id', 'same_attempt'])
  assert.ok(changedId.result.ok && changedId.result.value.state === 'claimed')
  assert.equal(changedId.result.value.executionGranted, false)
  assert.equal('work' in changedId.result.value, false)
  assert.deepEqual(await readdir(f.project), ['user-file'])
})

test('B2 concurrent duplicate claims cannot both execute', async t => {
  const f = await fixture(t)
  f.respond(command => ({ commandId: command.commandId, result: success({ state: 'claimed', attemptId: claimedWork.attemptId, executionGranted: false }), grant: claimedWork }))
  const args = ['claim-followup', '--meeting-id', 'meeting_cli', '--command-id', 'parallel_grant']
  const receipts = await Promise.all([f.result(args), f.result(args)])
  assert.equal(receipts.filter(receipt => receipt.result.ok && receipt.result.value.state === 'claimed' && receipt.result.value.executionGranted).length, 1)
})

test('B2 material write failure consumes the claim without inventing execution or replacing foreign files', async t => {
  const f = await fixture(t)
  f.respond(command => ({ commandId: command.commandId, result: success({ state: 'claimed', attemptId: claimedWork.attemptId, executionGranted: false }), grant: claimedWork }))
  await writeFile(join(f.dirs.state, 'artifacts'), 'foreign file')
  const args = ['claim-followup', '--meeting-id', 'meeting_cli', '--command-id', 'failed_material']
  const failed = await f.run(args)
  assert.equal(failed.code, 2)
  const unknown = JSON.parse(failed.stdout)
  assert.equal(unknown.commandId, 'failed_material'); assert.equal(unknown.result.error.code, 'receipt_pending')
  assert.match(unknown.result.error.message, /artifacts/)
  assert.equal(await readFile(join(f.dirs.state, 'artifacts'), 'utf8'), 'foreign file')
  await rm(join(f.dirs.state, 'artifacts'))
  const replay = await f.result(args)
  assert.ok(replay.result.ok && replay.result.value.state === 'claimed')
  assert.equal(replay.result.value.executionGranted, false)
  assert.equal('work' in replay.result.value, false)
  assert.equal((await readdir(f.dirs.state)).includes('artifacts'), false)
})

test('B2 controlled artifact stdin supports a zero-member summary without project writes or foreign overwrite', async t => {
  const f = await fixture(t)
  const write = await f.run(['artifact', '--meeting-id', 'meeting_cli', '--kind', 'summary'], {}, '无需成员的主持总结\n')
  assert.equal(write.code, 0, write.stderr)
  const artifact = JSON.parse(write.stdout)
  assert.ok(artifact.path.startsWith(`${f.dirs.state}/artifacts/`))
  assert.equal(await readFile(artifact.path, 'utf8'), '无需成员的主持总结\n')
  const stdoutArgs = ['artifact', '--meeting-id', 'meeting_cli', '--attempt-id', 'attempt_cli', '--kind', 'stdout']
  const first = await f.run(stdoutArgs, {}, '真实派发stdout')
  assert.equal(first.code, 0, first.stderr)
  const path = JSON.parse(first.stdout).path
  const repeated = await f.run(stdoutArgs, {}, '不可覆盖')
  assert.equal(repeated.code, 1)
  assert.equal(await readFile(path, 'utf8'), '真实派发stdout')
  for (const args of [['artifact', '--meeting-id', '../outside', '--kind', 'summary'], ['artifact', '--meeting-id', 'meeting_cli', '--kind', 'summary', '--output', join(f.project, 'forbidden')]]) {
    assert.equal((await f.run(args, {}, 'not written')).code, 1)
  }
  assert.equal((await f.run(['artifact', '--meeting-id', 'meeting_cli', '--kind', 'summary'], {}, 'x'.repeat(4001))).code, 1)
  assert.deepEqual(f.commands, [], 'Artifact writes must not submit domain commands or reserve member calls')
  assert.deepEqual(await readdir(f.project), ['user-file'])
})

test('B2 an unknown interrupted claim cannot gain execution when replayed before its receipt exists', async t => {
  const f = await fixture(t)
  const args = ['claim-followup', '--meeting-id', 'meeting_cli', '--command-id', 'interrupted_claim']
  const interrupted = await f.run(args, { FIXTURE_ABORT_AFTER_DELIVERY: '1' })
  assert.notEqual(interrupted.code, 0)
  assert.equal(interrupted.stdout, '')
  f.respond(command => ({ commandId: command.commandId, result: success({ state: 'claimed', attemptId: claimedWork.attemptId, executionGranted: false }), grant: claimedWork }))
  const replay = await f.result(args)
  assert.ok(replay.result.ok && replay.result.value.state === 'claimed')
  assert.equal(replay.result.value.executionGranted, false)
  assert.equal('work' in replay.result.value, false)
  assert.equal((await readdir(f.dirs.state)).includes('artifacts'), false)
})

test('status projection returns bound for the verified existing original coordinator Run without changing the meeting', async t => {
  const f = await statusFixture(t)
  const before = await readFile(f.database)
  const receipt = await f.result(['status', '--command-id', 'original-status'])
  assert.ok(receipt.result.ok && receipt.result.value.state === 'meeting')
  assert.equal(receipt.result.value.binding, 'bound')
  assert.deepEqual(f.commands.map(command => command.action.operation), ['status'])
  const queries = (await readFile(f.trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as string[])
  assert.deepEqual(queries.filter(args => args[0] === 'orchestration').map(args => args[1]), ['run-current', 'run-show'])
  assert.deepEqual(await readFile(f.database), before)
})

test('status projection with no Run stays read-only and configuration does not query or create a Run', async t => {
  const f = await statusFixture(t, { initialRun: false })
  const before = await readFile(f.database)
  const config = await f.run(['configuration', '--command-id', 'runless-config'], { FIXTURE_FAIL_RUN_QUERY: 'run-current' })
  assert.equal(config.code, 0, config.stderr)
  assert.equal(JSON.parse(config.stdout).result.value.state, 'configuration')
  const configQueries = (await readFile(f.trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as string[])
  assert.ok(configQueries.every(args => args[0] !== 'orchestration'))
  const receipt = await f.result(['status', '--command-id', 'runless-status'])
  assert.ok(receipt.result.ok && receipt.result.value.state === 'meeting')
  assert.equal(receipt.result.value.binding, 'unverified')
  assert.deepEqual(f.commands.map(command => command.action.operation), ['configuration', 'status'])
  const queries = (await readFile(f.trace, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as string[])
  assert.ok(queries.every(args => args[0] !== 'orchestration' || ['run-current', 'run-show'].includes(args[1]!)))
  await assert.rejects(readFile(f.runPath), { code: 'ENOENT' })
  assert.deepEqual(await readFile(f.database), before)
})

for (const owner of [{ runId: 'run_another' }, { handle: 'term_another' }, { incarnationId: 'another-instance' }]) {
  test(`status projection does not call another ${Object.keys(owner)[0]} bound`, async t => {
    const f = await statusFixture(t, { owner })
    const before = await readFile(f.database)
    const receipt = await f.result(['status', '--command-id', 'different-owner-status'])
    assert.ok(receipt.result.ok && receipt.result.value.state === 'meeting')
    assert.equal(receipt.result.value.binding, 'unverified')
    assert.deepEqual(await readFile(f.database), before)
  })
}

for (const query of ['run-current', 'run-show']) {
  test(`status projection does not fabricate a verified identity when ${query} fails`, async t => {
    const f = await statusFixture(t)
    const before = await readFile(f.database)
    const result = await f.run(['status', '--command-id', 'failed-run-status'], { FIXTURE_FAIL_RUN_QUERY: query })
    assert.equal(result.code, 2)
    const receipt = JSON.parse(result.stdout)
    assert.equal(receipt.commandId, 'failed-run-status')
    assert.equal(receipt.result.ok, false)
    assert.equal(receipt.result.error.code, 'receipt_pending')
    assert.match(receipt.result.error.message, /fixture Run query failed/)
    assert.deepEqual(f.commands, [])
    assert.deepEqual(await readFile(f.database), before)
  })
}

test('status projection rejects a Run whose confirmation belongs to another coordinator', async t => {
  const f = await statusFixture(t)
  await writeFile(f.runPath + '.confirmed', JSON.stringify({ id: 'run_cli', coordinator_handle: 'term_another', legacy: 0 }))
  const result = await f.run(['status', '--command-id', 'changed-run-status'])
  assert.equal(result.code, 2)
  const receipt = JSON.parse(result.stdout)
  assert.equal(receipt.commandId, 'changed-run-status')
  assert.equal(receipt.result.ok, false)
  assert.match(receipt.result.error.message, /当前 Run 的协调者或状态已变化/)
  assert.deepEqual(f.commands, [])
})
