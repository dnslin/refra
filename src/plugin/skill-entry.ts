import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { samePath } from './local-paths.ts'

export const integrationOwner = 'local.refra.user-integration'
export const ownerFilename = '.refra-owner.json'
export const integrationFileByteLimit = 64 * 1024
export type StatusQuery = () => Promise<unknown>
export type FileSnapshot = { text: string; sha: string; mtime: string; inode: string }
export type OwnerRecord = { version: 2; owner: string; installationId: string; profileId: string; runtimeId: string | null; appPid: number | null; files: Record<string, string> }
export type EntryMetadata = { version: 2; installationId: string; profileId: string; runtimeId: string; appPid: number; contextPath: string; clientArgv: string[]; launcherArgv: string[] }
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_:-]{1,160}$/.test(value)
export const validProcessId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 0x7fffffff
export const contentHash = (text: string) => createHash('sha256').update(text).digest('hex')

export async function readLocalInstance(query: StatusQuery): Promise<{ runtimeId: string; appVersion: string; appPid: number }> {
  const response = await query()
  const result = object(response) && object(response.result) ? response.result : undefined
  const runtime = result && object(result.runtime) ? result.runtime : undefined
  const app = result && object(result.app) ? result.app : undefined
  const meta = object(response) && object(response._meta) ? response._meta : undefined
  if (!object(response) || response.ok !== true || !result || !object(result.target) || result.target.kind !== 'local'
    || !runtime || !id(runtime.runtimeId) || meta?.runtimeId !== runtime.runtimeId || typeof runtime.appVersion !== 'string'
    || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(runtime.appVersion)
    || runtime.reachable === false || !app || app.running !== true || !validProcessId(app.pid)) {
    throw new Error('公开 status 未核实同一本机实例；不接受自报 runtimeId 或 verified 标记。')
  }
  return { runtimeId: runtime.runtimeId, appVersion: runtime.appVersion, appPid: app.pid }
}

/** Bounded, no-follow reads shared by the installer and the standalone skill client. */
export async function readOwnedFile(path: string): Promise<FileSnapshot | undefined> {
  // Windows has no O_NOFOLLOW: reject links and verify the opened file is the observed file.
  let observed
  if (process.platform === 'win32') {
    try {
      observed = await lstat(path, { bigint: true })
      if (!observed.isFile()) throw new Error(`接入文件不能是符号链接或目录：${path}`)
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error }
  }
  let file
  try { file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  try {
    const before = await file.stat({ bigint: true })
    if (observed && (observed.ino !== before.ino || observed.dev !== before.dev)) throw new Error(`打开期间接入文件变化：${path}`)
    if (!before.isFile() || before.size > integrationFileByteLimit) throw new Error(`不是最多 ${integrationFileByteLimit} UTF-8 字节的普通接入文件：${path}`)
    const bytes = Buffer.allocUnsafe(Number(before.size) + 1)
    let size = 0
    while (size < bytes.length) {
      const { bytesRead } = await file.read(bytes, size, bytes.length - size)
      if (!bytesRead) break
      size += bytesRead
    }
    const after = await file.stat({ bigint: true })
    if (size !== Number(before.size) || before.mtimeNs !== after.mtimeNs || before.size !== after.size) throw new Error(`读取期间接入文件变化：${path}`)
    const text = bytes.subarray(0, size).toString('utf8')
    return { text, sha: contentHash(text), mtime: String(after.mtimeNs), inode: String(after.ino) }
  } finally { await file.close() }
}

export function parseOwner(text: string): OwnerRecord {
  const item: unknown = JSON.parse(text)
  if (!object(item) || item.version !== 2 || item.owner !== integrationOwner || !id(item.installationId) || !id(item.profileId)
    || (item.runtimeId !== null && !id(item.runtimeId)) || (item.runtimeId === null ? item.appPid !== null : !validProcessId(item.appPid)) || !object(item.files)
    || Object.keys(item).some(key => !['version', 'owner', 'installationId', 'profileId', 'runtimeId', 'appPid', 'files'].includes(key))
    || Object.entries(item.files).some(([name, sha]) => !['application.json', 'entry.json', 'SKILL.md', 'install.json'].includes(name) || typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha))) {
    throw new Error('接入目录没有有效的本组件 owner marker。')
  }
  return item as OwnerRecord
}

export async function resolveSkillEntry(path: string, queryStatus: StatusQuery): Promise<{ runtimeId: string; contextPath: string; clientArgv: string[] }> {
  if (!isAbsolute(path) || !samePath(resolve(path), path) || !samePath(await realpath(path), path)) throw new Error('skill 入口需要规范绝对路径。')
  const entry = await readOwnedFile(path)
  const item: unknown = entry && JSON.parse(entry.text)
  const argv = (value: unknown): value is string[] => Array.isArray(value) && value.length >= 2 && value.length <= 64
    && value.every(part => typeof part === 'string' && part.length > 0 && part.length <= 4096 && !part.includes('\0'))
  if (!object(item) || item.version !== 2 || !id(item.installationId) || !id(item.profileId) || !id(item.runtimeId) || !validProcessId(item.appPid)
    || typeof item.contextPath !== 'string' || !samePath(item.contextPath, join(dirname(path), 'application.json'))
    || !argv(item.clientArgv) || !argv(item.launcherArgv) || !isAbsolute(item.clientArgv[0]!) || item.clientArgv.at(-1) !== '--application'
    || Object.keys(item).some(key => !['version', 'installationId', 'profileId', 'runtimeId', 'appPid', 'contextPath', 'clientArgv', 'launcherArgv'].includes(key))) {
    throw new Error('skill 安装元数据损坏；只支持应用上下文和 argv，不接受终端或项目身份缓存。')
  }
  const ownerFile = await readOwnedFile(join(dirname(path), ownerFilename))
  const owner = ownerFile && parseOwner(ownerFile.text)
  const contextFile = await readOwnedFile(item.contextPath)
  const context: unknown = contextFile && JSON.parse(contextFile.text)
  if (!owner || owner.installationId !== item.installationId || owner.profileId !== item.profileId || owner.runtimeId !== item.runtimeId || owner.appPid !== item.appPid
    || owner.files['entry.json'] !== entry?.sha || owner.files['application.json'] !== contextFile?.sha
    || !object(context) || context.version !== 1 || typeof context.installationRoot !== 'string' || !samePath(context.installationRoot, dirname(path))
    || context.installationId !== item.installationId || context.profileId !== item.profileId
    || Object.keys(context).some(key => !['version', 'installationRoot', 'installationId', 'profileId'].includes(key))) {
    throw new Error('应用上下文/owned 入口未完整发布或已被修改；不会回退项目协议。')
  }
  const current = await readLocalInstance(queryStatus)
  if (current.runtimeId !== item.runtimeId || current.appPid !== item.appPid) throw new Error('当前公开 status 与已安装实例冲突；不选最新或其他 profile。')
  return { runtimeId: current.runtimeId, contextPath: item.contextPath, clientArgv: item.clientArgv }
}
