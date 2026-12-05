import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { record } from './configuration.ts'
import { executable, executeNative, integrationCliCommand, processEnvironment } from './native-process.ts'
import { samePath } from './local-paths.ts'

export type IntegrationResources = { node: string; cli: string; template: string; client: string; launcher: string; fingerprint: string }

export async function queryIntegrationCli(env: NodeJS.ProcessEnv, args: string[]): Promise<unknown> {
  env = processEnvironment(env)
  const cli = await executable(integrationCliCommand(env), env)
  const { stdout } = await executeNative(cli, [...args, '--environment', 'local', '--json'], { env, timeout: 4000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 })
  return JSON.parse(stdout) as unknown
}

export async function queryIntegrationResult(env: NodeJS.ProcessEnv, args: string[]): Promise<unknown> {
  const envelope = record(await queryIntegrationCli(env, args))
  if (envelope?.ok !== true) throw new Error('公开 Orca 查询未返回成功信封。')
  return envelope.result
}

export async function loadIntegrationResources(workerURL: string, env: NodeJS.ProcessEnv): Promise<IntegrationResources> {
  if (!['darwin', 'linux', 'win32'].includes(process.platform)) throw new Error('当前用户级安装仅支持本机 macOS/Linux/Windows。')
  env = processEnvironment(env)
  const node = await executable(process.platform === 'win32' ? 'node.exe' : 'node', env)
  // The Worker may be Electron. Probe the selected independent program, never assume the Worker's execPath is Node.
  const { stdout } = await executeNative(node, ['-p', 'process.release.name+":"+process.versions.node+":"+String(!!process.versions.electron)'], { env, timeout: 2000, killSignal: 'SIGKILL', maxBuffer: 4096 })
  const version = /^node:(\d+)\.(\d+)\.\d+:false$/.exec(stdout.trim())
  if (!version || Number(version[1]) < 24 || (Number(version[1]) === 24 && Number(version[2]) < 12)) throw new Error('未核验可用的独立 Node >=24.12；不猜测 Electron Node 模式。')
  const cli = await executable(integrationCliCommand(env), env)
  const worker = await realpath(fileURLToPath(workerURL)), root = dirname(worker)
  const client = join(root, 'host-cli.mjs'), launcher = join(root, 'skill-client.mjs'), templatePath = join(root, 'refra-SKILL.md')
  const chunks = (await readdir(root)).filter(name => name.startsWith('node-') && name.endsWith('.mjs')).sort().map(name => join(root, name))
  const fingerprints: unknown[] = []
  let template = ''
  for (const path of [worker, client, launcher, templatePath, join(root, 'reminder-runner.mjs'), ...chunks]) {
    const before = await lstat(path, { bigint: true })
    if (!before.isFile() || before.size > 4n * 1024n * 1024n || !samePath(await realpath(path), path)) throw new Error(`不是有界普通包资源：${path}`)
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
