import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

const repo = process.env.FIXTURE_REPO
const home = process.env.HOME
const project = process.env.FIXTURE_PROJECT
const { planUserInstallation, applyUserInstallation } = await import(pathToFileURL(join(repo, 'src/plugin/user-integration.ts')))
const { resolveSkillEntry } = await import(pathToFileURL(join(repo, 'src/plugin/skill-entry.ts')))
const { readApplicationRuntime } = await import(pathToFileURL(join(repo, 'src/plugin/application-runtime.ts')))
const status = { ok: true, result: { target: { kind: 'local' }, app: { running: true, pid: process.pid }, runtime: { runtimeId: 'runtime-A', appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId: 'runtime-A' } }
const records = new Map()
const flags = ['--permission', `--allow-fs-read=${repo}`, `--allow-fs-read=${home}`, `--allow-fs-read=${project}`, `--allow-fs-write=${home}`, '--allow-child-process']
const input = { home, projects: { roots: [project], truncated: false }, workspaces: { roots: [project], truncated: false }, queryStatus: async () => status,
  store: { async get(key) { return records.get(key) ?? null }, async set(key, value) { records.set(key, value) } },
  resources: { clientCommand: [process.execPath, ...flags, join(repo, 'src/plugin/host-cli.ts')], entryCommand: [process.execPath, ...flags, join(repo, 'src/plugin/skill-client.ts')] } }
await assert.rejects(writeFile(join(project, 'must-not-write'), 'forbidden'), { code: 'ERR_ACCESS_DENIED' })
const plan = await planUserInstallation(input)
assert.deepEqual(plan.conflicts, [])
const { runtime } = await applyUserInstallation(plan, { approved: true })
assert.deepEqual(await readApplicationRuntime(runtime.metadataPath), runtime)
const entryPath = join(runtime.installationRoot, 'entry.json')
const route = await resolveSkillEntry(entryPath, async () => status)
const cli = join(home, 'fixture-orca')
await writeFile(cli, `#!${process.execPath}
import assert from 'node:assert/strict';
const argv = process.argv.slice(2); assert.deepEqual(argv.splice(-3), ['--environment', 'local', '--json']);
let result;
if (JSON.stringify(argv) === JSON.stringify(['status'])) { console.log(${JSON.stringify(JSON.stringify(status))}); process.exit(0) }
assert.equal(process.env.ORCA_TERMINAL_HANDLE, 'term_fixture-not-cached');
if (JSON.stringify(argv) === JSON.stringify(['terminal', 'show', '--terminal', 'term_fixture-not-cached'])) result = { terminal: { handle: 'term_fixture-not-cached', incarnationId: 'fixture-original', worktreeId: 'identity:fixture', executionHostId: 'local', connected: true, orphaned: false, worktreePath: ${JSON.stringify(project)} } };
else if (JSON.stringify(argv) === JSON.stringify(['worktree', 'current'])) result = { worktree: { id: 'fixture::project', hostId: 'local', repoId: 'fixture', projectId: 'repo:fixture', address: { worktree: 'identity:fixture' }, path: ${JSON.stringify(project)}, isMainWorktree: true } };
else throw new Error('Unexpected live-CLI substitute action');
console.log(JSON.stringify({ ok: true, result }));
`)
await chmod(cli, 0o700)
const installed = JSON.parse(await readFile(join(home, '.agents', 'skills', 'refra', 'install.json'), 'utf8'))
const [command, ...args] = installed.launcherArgv
const { stdout: help } = await promisify(execFile)(command, [...args, '--help'], { cwd: project,
  env: { HOME: home, ORCA_CLI_COMMAND: cli, ORCA_TERMINAL_HANDLE: 'term_fixture-not-cached' }, timeout: 5000 })
assert.match(help, /refra --application configuration/)
await assert.rejects(promisify(execFile)(command, [...args, 'create'], { cwd: project,
  env: { HOME: home, ORCA_CLI_COMMAND: cli }, timeout: 5000 }), error => {
    assert.match(error.stderr, /缺少 --revision/)
    return true
  })
const material = promisify(execFile)(command, [...args, 'artifact', '--meeting-id', 'zero-member-fixture', '--kind', 'summary'], { cwd: project,
  env: { HOME: home, ORCA_CLI_COMMAND: cli, ORCA_TERMINAL_HANDLE: 'term_fixture-not-cached' }, timeout: 5000 })
material.child.stdin.end('由已安装技能入口写入的主持总结')
const artifact = JSON.parse((await material).stdout)
assert.ok(artifact.path.startsWith(runtime.installationRoot + '/installations/'))
assert.equal(await readFile(artifact.path, 'utf8'), '由已安装技能入口写入的主持总结')
console.log(JSON.stringify({ runtime, route, help, projectWriteDenied: true, plan: { scope: plan.scope, directories: plan.directories, changes: plan.changes } }))
