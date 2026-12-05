import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { record } from './configuration.ts'
import type { LocalHostIdentity } from './host-identity.ts'
import { isMissing, plainDirectory, validId } from './host-protocol.ts'
import type { Directories } from './host-protocol.ts'
import { samePath } from './local-paths.ts'

export type ApplicationRuntime = {
  version: 1
  installationRoot: string
  installationId: string
  profileId: string
  metadataPath: string
}

function contains(root: string, target: string): boolean {
  const path = relative(root, target)
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`))
}

export async function readApplicationRuntime(filename: string | undefined): Promise<ApplicationRuntime> {
  if (!filename || !isAbsolute(filename) || !samePath(resolve(filename), filename)) throw new Error('应用级入口缺少规范绝对 ORCA_REFRA_CONTEXT 安装元数据路径；未提交命令，不会回退项目目录。')
  if (!samePath(await realpath(filename), filename)) throw new Error('应用级安装元数据不能经过符号链接。')
  const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  let value: Record<string, unknown> | undefined
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > 8192) throw new Error('应用级安装元数据必须是最多 8 KiB 的普通文件。')
    value = record(JSON.parse(await file.readFile('utf8')))
  } finally { await file.close() }
  if (value?.version !== 1 || typeof value.installationRoot !== 'string' || !isAbsolute(value.installationRoot)
    || !samePath(resolve(value.installationRoot), value.installationRoot) || !validId(value.installationId) || !validId(value.profileId)
    || Object.keys(value).some(key => !['version', 'installationRoot', 'installationId', 'profileId'].includes(key))) {
    throw new Error('应用级安装元数据需要 version=1、现存规范绝对 installationRoot、稳定 installationId 和 profileId。')
  }
  await plainDirectory(value.installationRoot, false)
  if (!contains(value.installationRoot, filename)) throw new Error('安装元数据越出 installationRoot。')
  return { version: 1, installationRoot: value.installationRoot, installationId: value.installationId, profileId: value.profileId, metadataPath: filename }
}

/** The application data directory owns the installation identity, not a plugin registration's storage. */
export async function readInstalledApplication(root: string): Promise<ApplicationRuntime | undefined> {
  let runtime: ApplicationRuntime
  try { runtime = await readApplicationRuntime(join(root, 'application.json')) } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
  if (!samePath(runtime.installationRoot, root)) throw new Error(`应用身份记录的 installationRoot 与应用目录不一致：${root}`)
  return runtime
}

/** scope is the verified CLI selector identity, never a model-supplied root or id. */
export async function applicationDirectories(runtime: ApplicationRuntime, scope: Pick<LocalHostIdentity, 'root' | 'projectId' | 'workspaceId'>,
  create = false): Promise<Directories | null> {
  if (!isAbsolute(scope.root) || !samePath(await realpath(scope.root), scope.root)) throw new Error('业务项目必须是身份核验后的规范根目录。')
  await plainDirectory(runtime.installationRoot, false)
  const key = createHash('sha256').update(JSON.stringify(['local', scope.projectId, scope.workspaceId])).digest('hex')
  const components = ['installations', runtime.installationId, 'profiles', runtime.profileId, 'protocol-v1', 'local', key]
  const state = join(runtime.installationRoot, ...components)
  if (!contains(runtime.installationRoot, state) || contains(scope.root, runtime.installationRoot)
    || contains(scope.root, runtime.metadataPath) || contains(scope.root, state)) {
    throw new Error('应用级安装根或运行目标等于/位于业务项目内，或越出安装根；拒绝写入项目。')
  }
  try {
    let directory = runtime.installationRoot
    for (const name of components) directory = await plainDirectory(join(directory, name), create)
    const inbox = await plainDirectory(join(state, 'inbox'), create)
    const receipts = await plainDirectory(join(state, 'receipts'), create)
    return { state, inbox, receipts }
  } catch (error) {
    if (!create && isMissing(error)) return null
    throw error
  }
}
