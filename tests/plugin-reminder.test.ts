import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { beginReminder, readReminderReceipt, sendReminder } from '../src/plugin/reminder-bridge.ts'
import type { ReminderJob } from '../src/plugin/reminder-bridge.ts'
import { getReminderRuntime } from '../src/plugin/reminder-runtime.ts'
import { runReminder } from '../src/plugin/reminder-runner.ts'

test('bridge verifies three handles and original Run before committing at most one send', { timeout: 2000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-reminder-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const owner = { projectId: 'repo:round', workspaceId: 'wt', root, handle: 'term_original', incarnationId: 'original', runId: 'run_original' }
  const job: ReminderJob = { attemptId: 'attempt', meetingId: 'meeting', requestId: 'request', owner, memberHandles: ['term_member'], cli: '/test/orca' }
  let runCoordinator = owner.handle, bridgeHandle = 'term_bridge', acquired = false, sends = 0
  async function query(args: string[]) {
    if (args[0] === 'terminal') {
      const handle = args[3] === owner.handle ? owner.handle : bridgeHandle
      return { terminal: { handle, executionHostId: 'local', connected: true, worktreePath: root, worktreeId: 'wt',
        incarnationId: handle === owner.handle ? owner.incarnationId : 'new-shell' } }
    }
    if (args[0] === 'worktree') return { worktree: { id: 'wt', address: { worktree: 'wt' }, path: root, projectId: owner.projectId,
      repoId: 'round', hostId: 'local', isMainWorktree: true } }
    assert.equal(args[1], 'run-show')
    return { run: { id: owner.runId, coordinator_handle: runCoordinator } }
  }
  const once = async () => { if (acquired) return false; acquired = true; return true }
  const send = async (args: string[]) => {
    sends++
    assert.deepEqual(args, ['orchestration', 'send', '--from', 'term_bridge', '--to', `run:${owner.runId}`, '--type', 'status',
      '--subject', 'Refra：有待答追问', '--body-file', '/test/body', '--environment', 'local', '--json', '--full'])
    return { exitCode: null, stdout: '', stderr: 'timed out' }
  }
  const tell = (created: string, shell?: string) => sendReminder(job, created, shell, query, once, send, '/test/body')
  for (const shell of [undefined, owner.handle, 'term_member', 'term_other']) assert.equal((await tell('term_bridge', shell)).state, 'failed')
  bridgeHandle = 'term_other'
  assert.equal((await tell('term_bridge', 'term_bridge')).state, 'failed')
  bridgeHandle = 'term_bridge'
  runCoordinator = 'term_replacement'
  assert.equal((await tell('term_bridge', 'term_bridge')).state, 'failed')
  assert.equal(sends, 0)
  runCoordinator = owner.handle
  assert.equal((await tell('term_bridge', 'term_bridge')).state, 'unknown')
  assert.equal((await tell('term_bridge', 'term_bridge')).reason, 'send_already_attempted')
  assert.equal(sends, 1)
  const receipt = await sendReminder(job, 'term_bridge', 'term_bridge', query, async () => true, async () => ({ exitCode: 0, stderr: '',
    stdout: JSON.stringify({ ok: true, result: { message: { id: 'msg_one', to_handle: 'run:run_original', from_handle: 'term_bridge', run_id: 'run_original' } } }) }), '/test/body')
  assert.equal(receipt.state, 'sent')
})

test('application runner discovers independent Node and sends only from the plugin-created terminal', { timeout: 5000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-reminder-runner-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, "application's 目录"), project = join(root, 'business'), bin = join(root, 'bin'), pack = join(root, 'package')
  await Promise.all([mkdir(home), mkdir(project), mkdir(bin), mkdir(pack)])
  await writeFile(join(project, 'unchanged'), 'business bytes')
  for (const name of ['worker.mjs', 'host-cli.mjs', 'skill-client.mjs', 'reminder-runner.mjs']) await writeFile(join(pack, name), 'export {}')
  await writeFile(join(pack, 'refra-SKILL.md'), 'installed skill')
  await symlink(process.execPath, join(bin, 'node'))
  const cli = join(bin, 'orca')
  await writeFile(cli, `#!${process.execPath}\n${await readFile(new URL('./fixtures/package-orca.mjs', import.meta.url), 'utf8')}`)
  await chmod(cli, 0o700)
  const env = { HOME: home, PATH: bin, ORCA_CLI_COMMAND: cli, ORCA_TERMINAL_HANDLE: 'term_fixture-bridge', PACKAGE_TEST_ROOT: project,
    PACKAGE_TEST_CALLS: join(home, 'calls.jsonl'), PACKAGE_TEST_MESSAGES: join(home, 'messages.jsonl') }
  const worker = pathToFileURL(join(pack, 'worker.mjs')).href
  const runtime = await getReminderRuntime(worker, env)
  assert.deepEqual(runtime, { node: await realpath(process.execPath), cli, runner: join(pack, 'reminder-runner.mjs') })
  assert.equal(await getReminderRuntime(worker, { ...env, PATH: '' }), undefined)
  const job: ReminderJob = { attemptId: 'once', meetingId: 'meeting', requestId: 'original-request', cli,
    owner: { projectId: 'repo:fixture', workspaceId: 'fixture-workspace', root: project, handle: 'term_fixture-host', incarnationId: 'instance-term_fixture-host', runId: 'run_fixture' }, memberHandles: ['term_member'] }
  let launches = 0, filename = '', creation: unknown
  await beginReminder(home, job, runtime!, { runtime: async () => runtime, create: async params => {
    launches++
    assert.equal(params.workspaceId, job.owner.workspaceId)
    assert.ok(params.command.includes("'\\''"), 'shell-quoted controlled paths retain apostrophes')
    assert.doesNotMatch(params.command, /original-request|HOST|worker-start/)
    filename = join(home, 'reminder-once/job.json')
    assert.deepEqual(JSON.parse(await readFile(filename, 'utf8')), job)
    return { terminalId: 'term_fixture-bridge' }
  } }, value => { creation = value })
  assert.equal(launches, 1)
  assert.deepEqual(creation, { created: { terminalId: 'term_fixture-bridge' } })
  const repo = join(import.meta.dirname, '..'), runner = join(repo, 'src/plugin/reminder-runner.ts')
  const flags = ['--permission', `--allow-fs-read=${root}`, `--allow-fs-read=${repo}`, `--allow-fs-read=${process.execPath}`, `--allow-fs-write=${home}`, '--allow-child-process']
  const restricted = { ...env, NODE_OPTIONS: flags.map(value => JSON.stringify(value)).join(' ') }
  await promisify(execFile)(process.execPath, [runner, filename], { cwd: project, env: restricted, timeout: 3000 })
  assert.equal((await readReminderReceipt(home, 'once'))?.state, 'sent')
  assert.equal((await runReminder(filename, env)).state, 'sent')
  const messages = (await readFile(env.PACKAGE_TEST_MESSAGES, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(messages.length, 1)
  assert.match(messages[0].body, /已安装的 refra 技能.*requestId=original-request/)
  assert.match(messages[0].body, /不增加模型调用预算/)
  assert.doesNotMatch(messages[0].body, /HOST|bind|复制/)
  assert.deepEqual((await readdir(project)), ['unchanged'])
  assert.equal(await readFile(join(project, 'unchanged'), 'utf8'), 'business bytes')
  for (const args of (await readFile(env.PACKAGE_TEST_CALLS, 'utf8')).trim().split('\n').map(line => JSON.parse(line))) {
    assert.ok(['terminal', 'worktree', 'orchestration'].includes(args[0]))
    if (args[1] === 'send') assert.equal(args[args.indexOf('--body-file') + 1], join(home, 'reminder-once/body.txt'))
  }
})

test('unknown send is durable and a restarted runner never sends twice', { timeout: 3000 }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-reminder-once-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = join(root, 'reminder-attempt')
  await mkdir(directory)
  const cli = join(root, 'orca')
  await writeFile(cli, `#!${process.execPath}\n${await readFile(new URL('./fixtures/package-orca.mjs', import.meta.url), 'utf8')}`)
  await chmod(cli, 0o700)
  const job: ReminderJob = { attemptId: 'attempt', meetingId: 'meeting', requestId: 'same-request', cli,
    owner: { projectId: 'repo:fixture', workspaceId: 'fixture-workspace', root, handle: 'term_fixture-host', incarnationId: 'instance-term_fixture-host', runId: 'run_fixture' }, memberHandles: [] }
  const filename = join(directory, 'job.json')
  await writeFile(filename, JSON.stringify(job))
  await writeFile(join(directory, 'created.json'), JSON.stringify({ terminalId: 'term_fixture-bridge' }))
  const env = { HOME: root, PATH: '', ORCA_TERMINAL_HANDLE: 'term_fixture-bridge', PACKAGE_TEST_ROOT: root,
    PACKAGE_TEST_CALLS: join(root, 'calls.jsonl'), PACKAGE_TEST_MESSAGES: join(root, 'messages.jsonl'), PACKAGE_TEST_SEND_UNKNOWN: '1' }
  assert.equal((await runReminder(filename, env)).state, 'unknown')
  assert.equal((await runReminder(filename, env)).state, 'unknown')
  assert.equal((await readFile(env.PACKAGE_TEST_MESSAGES, 'utf8')).trim().split('\n').length, 1)
  await rm(join(directory, 'receipt.json'))
  assert.equal((await runReminder(filename, env)).reason, 'send_already_attempted')
  assert.equal((await readFile(env.PACKAGE_TEST_MESSAGES, 'utf8')).trim().split('\n').length, 1)
})
