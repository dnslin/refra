import { execFile } from 'node:child_process'
import type { ExecFileOptions } from 'node:child_process'
import { constants } from 'node:fs'
import { access, lstat, realpath } from 'node:fs/promises'
import { delimiter, extname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

/** Match Node's Windows env selection, without forwarding duplicate case variants. */
export function processEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (process.platform !== 'win32') return env
  const result: NodeJS.ProcessEnv = {}
  for (const key of Object.keys(env).sort()) {
    const name = key.toUpperCase()
    if (!Object.hasOwn(result, name)) result[name] = env[key]
  }
  return result
}

export function integrationCliCommand(env: NodeJS.ProcessEnv): string {
  return env.ORCA_CLI_COMMAND ?? (env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : process.platform === 'linux' ? 'orca-ide' : 'orca')
}

function nativeCommand(command: string) {
  if (process.platform === 'win32' && !['.exe', '.com'].includes(extname(command).toLowerCase())) {
    throw new Error(`Windows 需要原生 .exe/.com 可执行程序：${command}；Orca 请在设置中注册官方原生 CLI，不执行 .cmd/.bat 或猜测应用内部入口。`)
  }
}

export async function executable(command: string, environment: NodeJS.ProcessEnv): Promise<string> {
  const env = processEnvironment(environment)
  let names = [command]
  if (process.platform === 'win32') {
    if (extname(command)) nativeCommand(command)
    else names = (env.PATHEXT ?? '.COM;.EXE').split(';').map(value => value.toLowerCase())
      .filter(value => value === '.exe' || value === '.com').map(extension => `${command}${extension}`)
  }
  const paths = isAbsolute(command) ? names : (env.PATH ?? '').split(delimiter)
    .map(path => process.platform === 'win32' ? path.replace(/^"(.*)"$/, '$1') : path)
    .filter(isAbsolute).flatMap(path => names.map(name => join(path, name)))
  let denied: Error | undefined
  for (const path of paths) {
    try {
      await access(path, process.platform === 'win32' ? constants.R_OK : constants.X_OK)
      const canonical = await realpath(path)
      if ((await lstat(canonical)).isFile()) return canonical
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'EACCES' || code === 'EPERM') denied = error as Error
      else if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
    }
  }
  if (denied) throw new Error(`无法访问可执行程序 ${command}：${denied.message}`, { cause: denied })
  throw new Error(`找不到可执行程序：${command}${process.platform === 'win32' ? '；需要 PATH 中的独立 node.exe 和官方 Orca 原生 CLI（.exe/.com）' : ''}`)
}

const exec = promisify(execFile)
export function executeNative(file: string, args: string[], options: ExecFileOptions) {
  nativeCommand(file)
  return exec(file, args, { ...options, ...(options.env ? { env: processEnvironment(options.env) } : {}), encoding: 'utf8', shell: false, windowsHide: true })
}
