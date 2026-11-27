import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { record } from './configuration.ts'
import { isMissing } from './host-protocol.ts'

const exec = promisify(execFile)
export type IntegrationResources = { node: string; cli: string; template: string; client: string; launcher: string; fingerprint: string }

async function executable(command: string, env: NodeJS.ProcessEnv): Promise<string> {
  const paths = isAbsolute(command) ? [command] : (env.PATH ?? '').split(delimiter).filter(isAbsolute).map(path => join(path, command))
  for (const path of paths) {
    try { await access(path, constants.X_OK); return await realpath(path) } catch (error) {
      if (!isMissing(error) && !(error instanceof Error && 'code' in error && error.code === 'EACCES')) throw error
    }
  }
  throw new Error(`找不到可执行程序：${command}`)
}

export async function queryIntegrationCli(env: NodeJS.ProcessEnv, args: string[]): Promise<unknown> {
  const command = env.ORCA_CLI_COMMAND ?? (env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : process.platform === 'linux' ? 'orca-ide' : 'orca')
  const cli = await executable(command, env)
  const { stdout } = await exec(cli, [...args, '--environment', 'local', '--json'], { env, shell: false, timeout: 4000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 })
  return JSON.parse(stdout) as unknown
}

export async function queryIntegrationResult(env: NodeJS.ProcessEnv, args: string[]): Promise<unknown> {
  const envelope = record(await queryIntegrationCli(env, args))
  if (envelope?.ok !== true) throw new Error('公开 Orca 查询未返回成功信封。')
  return envelope.result
}

export async function loadIntegrationResources(workerURL: string, env: NodeJS.ProcessEnv): Promise<IntegrationResources> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') throw new Error('当前用户级安装仅支持本机 macOS/Linux。')
  const node = await executable('node', env)
  // The Worker may be Electron. Probe the selected independent program, never assume the Worker's execPath is Node.
  const { stdout } = await exec(node, ['-p', 'process.release.name+":"+process.versions.node+":"+String(!!process.versions.electron)'], { env, shell: false, timeout: 2000, killSignal: 'SIGKILL', maxBuffer: 4096 })
  const version = /^node:(\d+)\.(\d+)\.\d+:false$/.exec(stdout.trim())
  if (!version || Number(version[1]) < 24 || (Number(version[1]) === 24 && Number(version[2]) < 12)) throw new Error('未核验可用的独立 Node >=24.12；不猜测 Electron Node 模式。')
  const cliCommand = env.ORCA_CLI_COMMAND ?? (env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : process.platform === 'linux' ? 'orca-ide' : 'orca')
  const cli = await executable(cliCommand, env)
  const worker = await realpath(fileURLToPath(workerURL)), root = dirname(worker)
  const client = join(root, 'host-cli.mjs'), launcher = join(root, 'skill-client.mjs'), templatePath = join(root, 'refra-SKILL.md')
  const chunks = (await readdir(root)).filter(name => name.startsWith('node-') && name.endsWith('.mjs')).sort().map(name => join(root, name))
  const fingerprints: unknown[] = []
  let template = ''
  for (const path of [worker, client, launcher, templatePath, join(root, 'reminder-runner.mjs'), ...chunks]) {
    const before = await lstat(path, { bigint: true })
    if (!before.isFile() || before.size > 4n * 1024n * 1024n || await realpath(path) !== path) throw new Error(`不是有界普通包资源：${path}`)
    const bytes = await readFile(path)
    const after = await lstat(path, { bigint: true })
    if (after.ino !== before.ino || after.mtimeNs !== before.mtimeNs || bytes.length !== Number(before.size)) throw new Error(`读取期间包资源变化：${path}`)
    fingerprints.push({ path, inode: String(after.ino), mtime: String(after.mtimeNs), sha: createHash('sha256').update(bytes).digest('hex') })
    if (path === templatePath) template = bytes.toString('utf8')
  }
  if (!template.trim()) throw new Error('包内原生 skill 模板为空。')
  const nodeInfo = await lstat(node, { bigint: true }), cliInfo = await lstat(cli, { bigint: true })
  fingerprints.push({ node, version: stdout.trim(), inode: String(nodeInfo.ino), mtime: String(nodeInfo.mtimeNs), cli, cliInode: String(cliInfo.ino), cliMtime: String(cliInfo.mtimeNs) })
  return { node, cli, template, client, launcher, fingerprint: JSON.stringify(fingerprints) }
}
