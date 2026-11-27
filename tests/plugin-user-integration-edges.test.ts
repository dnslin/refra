import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { applyUserInstallation, planUserInstallation } from '../src/plugin/user-integration.ts'
import type { InstallationInput, InstallationPlan } from '../src/plugin/user-integration.ts'
import { readOwnedFile, resolveSkillEntry } from '../src/plugin/skill-entry.ts'
import { maximumDeliveryBytes } from '../src/plugin/host-protocol.ts'

const repo = resolve(import.meta.dirname, '..')
const limit = 64 * 1024
const status = { ok: true, result: { target: { kind: 'local' }, app: { running: true, pid: process.pid }, runtime: { runtimeId: 'runtime-edges', appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId: 'runtime-edges' } }
const pending = JSON.stringify({ commandId: 'pending-edge-id', result: { ok: false, error: { code: 'receipt_pending', message: 'pending' } } }) + '\n'
type ClientResult = { code: string | number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }

async function tree(root: string): Promise<unknown[]> {
  const rows: unknown[] = []
  for (const name of (await readdir(root)).sort()) {
    const path = join(root, name), info = await lstat(path, { bigint: true })
    rows.push({ name, mode: String(info.mode), mtime: String(info.mtimeNs), content: info.isDirectory()
      ? await tree(path) : createHash('sha256').update(await readFile(path)).digest('hex') })
  }
  return rows
}

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-edges-')))
  const home = join(root, 'home'), project = join(root, 'project')
  await Promise.all([mkdir(home), mkdir(project)])
  t.after(() => rm(root, { recursive: true, force: true }))
  const records = new Map<string, unknown>()
  const core = join(root, 'core.mjs'), cli = join(root, 'fixture-orca'), trace = join(root, 'core-calls')
  await writeFile(core, '')
  await writeFile(cli, `#!${process.execPath}\nimport assert from 'node:assert/strict'; import { appendFileSync } from 'node:fs'; assert.deepEqual(process.argv.slice(2), ['status','--environment','local','--json']); appendFileSync(process.env.STATUS_TRACE, 'status\\n'); if (process.env.HANG_STATUS === '1') { setInterval(() => {}, 1000) } else console.log(${JSON.stringify(JSON.stringify(status))});\n`)
  await chmod(cli, 0o700)
  const input: InstallationInput = { home, projects: { roots: [project], truncated: false }, workspaces: { roots: [], truncated: false },
    store: { async get(key) { return records.get(key) ?? null }, async set(key, value) { records.set(key, structuredClone(value)) } }, queryStatus: async () => status,
    resources: { clientCommand: [process.execPath, core], entryCommand: [process.execPath, join(repo, 'src/plugin/skill-client.ts')] } }
  async function run(body: string, hangStatus = false, operationArgs = ['configuration', '--command-id', 'pending-edge-id']): Promise<ClientResult> {
    await writeFile(core, `import assert from 'node:assert/strict'; import { appendFileSync } from 'node:fs'; const expected = ${JSON.stringify(['--application', ...operationArgs])}; assert.deepEqual(process.argv.slice(2, 2 + expected.length), expected); if (process.argv.length !== expected.length + 2) { assert.equal(process.argv.length, expected.length + 4); assert.equal(process.argv.at(-2), '--command-id'); assert.match(process.argv.at(-1), /^[A-Za-z0-9_-]{1,64}$/) } assert.equal(process.env.ORCA_REFRA_CONTEXT, process.env.EXPECTED_CONTEXT); appendFileSync(process.env.CORE_TRACE, 'core\\n');\n${body}\n`)
    const plan = await planUserInstallation(input)
    assert.deepEqual(plan.conflicts, [])
    await applyUserInstallation(plan, { approved: true })
    const metadata = JSON.parse(await readFile(join(home, '.agents/skills/refra/install.json'), 'utf8')) as { launcherArgv: string[] }
    const [command, ...args] = metadata.launcherArgv
    // The project's ES2022 lib lacks Promise.withResolvers; keep the native callback bridge without changing tsconfig.
    return new Promise<ClientResult>(complete => {
      execFile(command!, [...args, ...operationArgs], { cwd: project, timeout: 35_000, maxBuffer: 8 * maximumDeliveryBytes,
        env: { HOME: home, ORCA_CLI_COMMAND: cli, EXPECTED_CONTEXT: plan.runtime.metadataPath, CORE_TRACE: trace, STATUS_TRACE: join(root, 'status-calls'), HANG_STATUS: hangStatus ? '1' : '0' } },
      (error, stdout, stderr) => complete({ code: error ? error.code ?? null : 0, signal: error?.signal ?? null, stdout, stderr }))
    })
  }
  return { root, home, records, input, core, trace, run }
}

function entryFile(plan: InstallationPlan) {
  const entry = plan.targets.flatMap(target => target.files).find(file => file.path.endsWith('/entry.json'))
  assert.ok(entry)
  return entry
}

for (const [encoding, argument] of [['ASCII', 'x'.repeat(4096)], ['UTF-8', '界'.repeat(1600)]]) {
  for (const installed of [false, true]) {
    test(`metadata oversize ${encoding} ${installed ? 'upgrade' : 'new'} rejects before any writes`, async t => {
      const f = await fixture(t)
      if (installed) await applyUserInstallation(await planUserInstallation(f.input), { approved: true })
      const before = await tree(f.root), stored = structuredClone([...f.records])
      const plan = await planUserInstallation({ ...f.input, resources: { ...f.input.resources,
        clientCommand: [process.execPath, ...Array<string>(20).fill(argument!), f.core] } })
      assert.ok(Buffer.byteLength(entryFile(plan).content, 'utf8') > limit)
      if (encoding === 'UTF-8') assert.ok(entryFile(plan).content.length < limit, 'Character count alone must not decide the limit')
      assert.ok(plan.conflicts.some(message => message.includes('entry.json')), 'The oversize entry must already be a planning conflict')
      await assert.rejects(applyUserInstallation(plan, { approved: true }), /冲突|字节|bytes|KiB/)
      assert.deepEqual([...f.records], stored)
      assert.deepEqual(await tree(f.root), before)
    })
  }
}

for (const marker of ['x', '界']) {
  test(`metadata exact 64KiB boundary (${marker}) resolves, one byte above preserves the installation`, async t => {
    const f = await fixture(t)
    const prefix = [process.execPath, ...Array<string>(15).fill('x'.repeat(4096))]
    const candidate = { ...f.input, resources: { ...f.input.resources, clientCommand: [...prefix, marker, f.core] } }
    const measured = await planUserInstallation(candidate)
    const extra = limit - Buffer.byteLength(entryFile(measured).content, 'utf8')
    assert.ok(extra > 0 && extra + marker.length < 4096)
    candidate.resources.clientCommand = [...prefix, marker + 'x'.repeat(extra), f.core]
    const boundary = await planUserInstallation(candidate)
    assert.equal(Buffer.byteLength(entryFile(boundary).content, 'utf8'), limit)
    assert.deepEqual(boundary.conflicts, [])
    const { runtime } = await applyUserInstallation(boundary, { approved: true })
    const entry = join(runtime.installationRoot, 'entry.json')
    assert.equal(Buffer.byteLength((await readOwnedFile(entry))!.text), limit)
    assert.deepEqual((await resolveSkillEntry(entry, async () => status)).clientArgv, [...candidate.resources.clientCommand, '--application'])
    const before = await tree(f.root), stored = structuredClone([...f.records])
    const larger = await planUserInstallation({ ...candidate, resources: { ...candidate.resources, clientCommand: [...prefix, marker + 'x'.repeat(extra + 1), f.core] } })
    assert.equal(Buffer.byteLength(entryFile(larger).content, 'utf8'), limit + 1)
    assert.ok(larger.conflicts.some(message => message.includes('entry.json')))
    await assert.rejects(applyUserInstallation(larger, { approved: true }), /冲突|字节|bytes|KiB/)
    assert.deepEqual([...f.records], stored)
    assert.deepEqual(await tree(f.root), before)
  })
}

test('independent skill-client forwards successful stdout and stderr exactly', async t => {
  const f = await fixture(t)
  const stdout = JSON.stringify({ commandId: 'completed-edge-id', result: { ok: true, value: { state: 'configuration', topic: '配置 😀' } } }) + '\n'
  const result = await f.run(`process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write('core notice\\n')`)
  assert.deepEqual(result, { code: 0, signal: null, stdout, stderr: 'core notice\n' })
  assert.equal(await readFile(f.trace, 'utf8'), 'core\n')
})

test('independent skill-client preserves complete legal history stdout larger than 64 KiB', async t => {
  const f = await fixture(t)
  const configuration = { topic: '议'.repeat(512), constraints: '约'.repeat(4096), seats: Array.from({ length: 12 }, (_, index) => ({
    seatId: `seat_${index}`, displayName: '席'.repeat(80), role: '角'.repeat(1024), agent: 'omp',
  })) }
  const stdout = JSON.stringify({ commandId: 'pending-edge-id', result: { contractVersion: 1, ok: true, value: {
    state: 'history', meetingId: 'meeting', inputVersion: 1, configurationRevision: 1, topic: configuration.topic, configuration,
    phase: 'awaiting_dispatch', dispatchedCount: 0, answeredCount: 0, budget: null, closedAt: 1, hostSummary: '总'.repeat(4000),
    seatProgress: configuration.seats.map(seat => ({ seatId: seat.seatId, status: 'waiting' })),
  } } }) + '\n'
  assert.ok(Buffer.byteLength(stdout) > 64 * 1024)
  const result = await f.run(`process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write('complete history\\n')`, false,
    ['history', '--meeting-id', 'meeting', '--command-id', 'pending-edge-id'])
  assert.deepEqual(result, { code: 0, signal: null, stdout, stderr: 'complete history\n' })
  assert.equal(await readFile(f.trace, 'utf8'), 'core\n')
})

test('independent skill-client preserves receipt_pending stdout and original exit 2', async t => {
  const f = await fixture(t)
  const result = await f.run(`process.stdout.write(${JSON.stringify(pending)}); process.stderr.write('pending notice\\n'); process.exitCode = 2`)
  assert.equal(result.stdout, pending)
  assert.equal(result.stderr, 'pending notice\n')
  assert.equal(result.code, 2)
  assert.equal(result.signal, null)
  assert.equal(await readFile(f.trace, 'utf8'), 'core\n', 'Pending must not cause an automatic resend')
})

test('independent skill-client preserves an ordinary nonzero completion without forging a receipt', async t => {
  const f = await fixture(t)
  const result = await f.run(`process.stdout.write('plain child output\\n'); process.stderr.write('ordinary failure\\n'); process.exitCode = 7`)
  assert.deepEqual(result, { code: 7, signal: null, stdout: 'plain child output\n', stderr: 'ordinary failure\n' })
  assert.equal(await readFile(f.trace, 'utf8'), 'core\n')
})

// Independent Node processes own these platform timers; parent fake timers cannot exercise their execFile deadlines.
for (const [reason, body] of [
  ['timeout', `process.stdout.write(${JSON.stringify(pending)}); setInterval(() => {}, 1000)`],
  ['signal', `process.stdout.write(${JSON.stringify(pending)}, () => process.kill(process.pid, 'SIGTERM'))`],
  ['output_limit', `process.stdout.write('x'.repeat(${maximumDeliveryBytes + 2}), () => {} )`],
]) {
  test(`independent skill-client reports ${reason} as unknown, not a completed receipt`, { timeout: 40_000 }, async t => {
    const f = await fixture(t)
    const result = await f.run(body!)
    assert.equal(result.code, 1)
    assert.equal(result.signal, null, 'The wrapper must complete instead of hitting the parent test deadline')
    assert.equal(result.stdout, '', 'Incomplete output must not masquerade as a complete protocol receipt')
    const unknown = JSON.parse(result.stderr) as { ok: boolean; commandId: string; error: { code: string; reason: string }; partialStdout: string }
    assert.equal(unknown.ok, false)
    assert.equal(unknown.error.code, 'execution_unknown')
    assert.equal(unknown.error.reason, reason)
    assert.equal(unknown.commandId, 'pending-edge-id')
    if (reason !== 'output_limit') assert.equal(unknown.partialStdout, pending)
    else assert.ok(unknown.partialStdout.length > 0 && Buffer.byteLength(unknown.partialStdout) <= maximumDeliveryBytes + 1)
    assert.equal(await readFile(f.trace, 'utf8'), 'core\n')
  })
}

test('independent skill-client status timeout is unknown and never starts the core client', { timeout: 10_000 }, async t => {
  const f = await fixture(t)
  const result = await f.run(`throw new Error('The core must not run after a status timeout')`, true)
  assert.equal(result.code, 1)
  assert.equal(result.signal, null)
  assert.equal(result.stdout, '')
  assert.equal(JSON.parse(result.stderr).error.reason, 'timeout')
  assert.equal(JSON.parse(result.stderr).error.code, 'execution_unknown')
  assert.equal(JSON.parse(result.stderr).commandId, 'pending-edge-id')
  await assert.rejects(readFile(f.trace), { code: 'ENOENT' })
  assert.equal(await readFile(join(f.root, 'status-calls'), 'utf8'), 'status\n')
})

test('B2 installed skill-client forwards complete meeting argv without shell interpretation', async t => {
  const f = await fixture(t)
  const args = ['open-discussion', '--meeting-id', 'meeting_edge', '--input-version', '1', '--authorization-id', 'auth_edge',
    '--allocate-call-limit', '2', '--concurrency-limit', '1', '--confirm-scope', 'literal ; $(not a command)', '--candidate', '/application/candidate file',
    '--sources', 'source_a,source_b', '--command-id', 'full-command-edge']
  const result = await f.run("process.stdout.write('accepted complete argv\\n')", false, args)
  assert.deepEqual(result, { code: 0, signal: null, stdout: 'accepted complete argv\n', stderr: '' })
  assert.equal(await readFile(f.trace, 'utf8'), 'core\n')
})

for (const args of [['configuration'], ['configuration', '--command-id=equals-original-id']]) {
  test(`B2 installed skill-client preserves ${args.length === 1 ? 'generated' : 'equals-form'} command ID on unknown termination`, async t => {
    const f = await fixture(t)
    const result = await f.run("process.stderr.write(process.argv.at(-1).replace(/^--command-id=/, ''), () => process.kill(process.pid, 'SIGTERM'))", false, args)
    assert.equal(result.code, 1)
    const unknown = JSON.parse(result.stderr)
    assert.equal(unknown.error.code, 'execution_unknown')
    assert.equal(unknown.commandId, unknown.partialStderr)
    if (args.length > 1) assert.equal(unknown.commandId, 'equals-original-id')
    else assert.match(unknown.commandId, /^[A-Za-z0-9_-]{1,64}$/)
  })
}
