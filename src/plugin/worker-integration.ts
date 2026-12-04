import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import type { IntegrationPlanView, IntegrationStatus } from '../shared/integration-contract.ts'
import type { OrcaWorkerApi } from 'orca/worker'
import { record } from './configuration.ts'
import { validId } from './host-protocol.ts'
import { readApplicationRuntime } from './application-runtime.ts'
import type { ApplicationRuntime } from './application-runtime.ts'
import { applyUserInstallation, planUserInstallation, planUserRemoval, refreshUserInstallation, removeUserInstallation } from './user-integration.ts'
import type { InstallationInput, InstallationPlan } from './user-integration.ts'
import { loadIntegrationResources, queryIntegrationCli, queryIntegrationResult } from './integration-resources.ts'
import type { SignalProcess } from './runtime-liveness.ts'
import { processEnvironment } from './native-process.ts'

const authorizationKey = 'refra.integration.authorization.v1'
type Authorization = { version: 1; enabled: boolean; installationId: string; profileId: string }
export type IntegrationState = IntegrationStatus & { application?: ApplicationRuntime }
export type WorkerIntegrationDependencies = { env?: NodeJS.ProcessEnv; homedir?: () => string; workerURL?: string; now?: () => number; signalProcess?: SignalProcess }
type Prepared = { plan: InstallationPlan; stamp: string; env: NodeJS.ProcessEnv; resources: IntegrationPlanView['resources'] }
type Pending = Prepared & { id: string; caller: string; issuedAt: number; expiresAt: number; operation: 'install' | 'remove' }

export function createWorkerIntegration(orca: Pick<OrcaWorkerApi, 'host' | 'storage'>, workerURL: string, sqliteAvailable: boolean,
  dependencies: WorkerIntegrationDependencies, beforeChange: (application: ApplicationRuntime) => Promise<void>) {
  const now = dependencies.now ?? Date.now
  let state: IntegrationState = { state: 'approval_required', mode: 'inactive' }, pending: Pending | undefined, active = true
  let applicationEnv: NodeJS.ProcessEnv | undefined
  let lastAuthorization: Authorization | null | undefined
  const unavailable = (error: unknown) => {
    state = { state: 'unavailable', mode: 'inactive', detail: error instanceof Error ? error.message : String(error) }
    applicationEnv = undefined
  }
  const requireActive = () => { if (!active) throw new Error('本 Worker 已停止；安装计划不可重用。') }
  async function authorization(): Promise<Authorization | null> {
    try {
      const raw = await orca.storage.get(authorizationKey)
      if (raw === null) {
        lastAuthorization = null
        if (state.state === 'ready') { state = { state: 'approval_required', mode: 'inactive' }; applicationEnv = undefined }
        return null
      }
      const item = record(raw)
      if (item?.version !== 1 || typeof item.enabled !== 'boolean' || !validId(item.installationId) || !validId(item.profileId)
        || Object.keys(item).some(key => !['version', 'enabled', 'installationId', 'profileId'].includes(key))) throw new Error('安装授权记录损坏或读取未确认；不会自动重新安装。')
      lastAuthorization = { version: 1, enabled: item.enabled, installationId: item.installationId, profileId: item.profileId }
      if (!item.enabled && state.state === 'ready') { state = { state: 'disabled', mode: 'inactive' }; applicationEnv = undefined }
      return lastAuthorization
    } catch (error) { lastAuthorization = undefined; unavailable(error); throw error }
  }
  async function saveAuthorization(value: Authorization) {
    try {
      if (JSON.stringify(await authorization()) !== JSON.stringify(value)) await orca.storage.set(authorizationKey, value)
      if (JSON.stringify(await authorization()) !== JSON.stringify(value)) throw new Error('安装授权读回不一致。')
    } catch (cause) { throw new Error('安装授权写入/读回结果未知；应用通道未启用。', { cause }) }
  }
  async function prepare(operation: InstallationPlan['operation'] = 'install', candidate?: InstallationPlan['identity']): Promise<Prepared> {
    const env = { ...processEnvironment(dependencies.env ?? process.env) }
    const home = (dependencies.env ? env.HOME : undefined) ?? (dependencies.homedir ?? homedir)()
    if (!home || !isAbsolute(home)) throw new Error('当前用户目录必须是非空绝对路径；不会回落项目目录。')
    env.HOME = home
    const [workspaces, projects, focus] = await Promise.all([
      orca.host.call('workspace.list'), orca.host.call('project.list'), orca.host.call('workspace.readContext'),
    ])
    if (workspaces.truncated !== false || projects.truncated !== false) throw new Error('项目/工作区列表不完整，不能生成安装计划。')
    if (projects.projects.some(row => row.hostId === null)) throw new Error('project.list 中存在空 hostId；该接口应返回已命名的 host，不能生成安装计划。')
    if (workspaces.workspaces.some(row => row.hostId === null && row.kind !== 'folder')) throw new Error('workspace.list 中非 folder 行缺少 hostId，不能确认登记根归属。')
    const resources = await loadIntegrationResources(dependencies.workerURL ?? workerURL, env)
    // These roots only exclude installation writes; they never establish business host identity.
    // workspace.list permits unnamed local folders, unlike project.list's named-host contract.
    const input: InstallationInput = { home,
      projects: { roots: projects.projects.filter(row => row.hostId === 'local').map(row => row.path).sort(), truncated: false },
      workspaces: { roots: workspaces.workspaces.filter(row => row.hostId === 'local' || (row.hostId === null && row.kind === 'folder')).map(row => row.path).sort(), truncated: false },
      queryStatus: () => queryIntegrationCli(env, ['status']), signalProcess: dependencies.signalProcess,
      resources: { clientCommand: [resources.node, resources.client], entryCommand: [resources.node, resources.launcher], skillTemplate: resources.template } }
    const plan = await (operation === 'remove' ? planUserRemoval(input) : planUserInstallation(input, candidate))
    const stamp = JSON.stringify({ resources: resources.fingerprint, focus: focus?.workspaceId ?? null,
      environment: [home, env.PATH, env.PATHEXT, env.ORCA_CLI_COMMAND, env.ORCA_DEV_REPO_ROOT, env.ORCA_USER_DATA_PATH],
      roots: [input.projects, input.workspaces], authorization: await authorization(), identity: plan.identity, persistedIdentity: plan.persistedIdentity,
      runtimeId: plan.runtimeId, appPid: plan.appPid,
      targets: plan.targets.map(target => ({ directory: target.directory, files: target.files })), conflicts: plan.conflicts })
    return { plan, stamp, env, resources: { node: resources.node, cli: resources.cli, client: resources.client, launcher: resources.launcher } }
  }
  const ready = (application: ApplicationRuntime, env: NodeJS.ProcessEnv) => {
    applicationEnv = env
    state = { state: 'ready', mode: 'application', application }
  }
  async function start() {
    try {
      const grant = await authorization()
      if (!grant) { state = { state: 'approval_required', mode: 'inactive' }; return }
      if (!grant.enabled) { state = { state: 'disabled', mode: 'inactive' }; return }
      if (!sqliteAvailable) throw new Error('当前 Worker 缺少 SQLite，应用配置通道不可用。')
      const current = await prepare()
      if (!current.plan.persistedIdentity || current.plan.identity.installationId !== grant.installationId
        || current.plan.identity.profileId !== grant.profileId) throw new Error('安装授权与应用身份不一致；不会自动重建身份或安装。')
      const result = await refreshUserInstallation(current.plan.input)
      requireActive()
      ready(result.runtime, current.env)
    } catch (error) { unavailable(error) }
  }
  async function validate() {
    if (!active || state.state !== 'ready') return
    const current = state.application
    try {
      const grant = await authorization()
      if (!grant?.enabled) return
      if (!current || current.installationId !== grant.installationId || current.profileId !== grant.profileId) {
        throw new Error('安装授权或应用身份已失效；保留原会议，不继续派发。')
      }
      const runtime = await readApplicationRuntime(current.metadataPath)
      if (runtime.installationRoot !== current.installationRoot || runtime.installationId !== current.installationId
        || runtime.profileId !== current.profileId) throw new Error('应用安装上下文已变化；保留原会议，不继续派发。')
    } catch (error) { unavailable(error) }
  }
  async function planRequest(input: unknown, caller: string): Promise<IntegrationPlanView> {
    requireActive()
    const args = record(input)
    if (!caller || !args || (args.operation !== 'install' && args.operation !== 'remove') || Object.keys(args).some(key => key !== 'operation')) throw new Error('安装计划参数无效；不接受目录、身份或 argv。')
    const operation = args.operation
    pending = undefined
    try {
      if (operation === 'install' && !sqliteAvailable) throw new Error('当前 Worker 缺少 SQLite，不能安装不可用的应用通道。')
      const current = await prepare(operation)
      if (operation === 'remove') {
        const owner = current.plan.targets.find(target => target.hosts.includes('application'))?.owner
        if (owner?.installationId !== current.plan.identity.installationId || owner.profileId !== current.plan.identity.profileId) throw new Error('没有可移除的本组件 owned 安装身份。')
      }
      requireActive()
      const issuedAt = now(), expiresAt = issuedAt + 60_000, id = randomUUID()
      pending = { ...current, id, caller, operation, issuedAt, expiresAt }
      return { planId: id, operation, expiresAt, scope: current.plan.scope, directories: current.plan.directories,
        files: current.plan.changes, conflicts: operation === 'remove' ? current.plan.removalConflicts : current.plan.conflicts, resources: current.resources }
    } catch (error) { unavailable(error); throw error }
  }
  async function take(input: unknown, caller: string, operation: 'install' | 'remove') {
    requireActive()
    const args = record(input)
    if (!args || typeof args.planId !== 'string' || args.planId.length > 64 || Object.keys(args).some(key => key !== 'planId')) throw new Error('安装参数只允许 Worker 生成的 planId。')
    const saved = pending
    pending = undefined
    if (!saved || saved.id !== args.planId || saved.caller !== caller || saved.operation !== operation) throw new Error('安装计划不存在、已消费或 caller/操作不匹配。')
    if (now() < saved.issuedAt || now() > saved.expiresAt) throw new Error('安装计划已过期；请重新生成。')
    const current = await prepare(operation, saved.plan.identity)
    requireActive()
    if (now() < saved.issuedAt || now() > saved.expiresAt) throw new Error('安装计划在重新核验期间过期；请重新生成。')
    if (current.stamp !== saved.stamp) throw new Error('计划的上下文、文件或资源已变化；必须重新生成计划。')
    return current
  }
  async function apply(input: unknown, caller: string): Promise<IntegrationState> {
    const current = await take(input, caller, 'install')
    await beforeChange(current.plan.runtime)
    applicationEnv = undefined
    state = { state: 'unavailable', mode: 'inactive', detail: '安装发布进行中。' }
    try {
      const result = await applyUserInstallation(current.plan, { approved: true })
      await saveAuthorization({ version: 1, enabled: true, installationId: result.runtime.installationId, profileId: result.runtime.profileId })
      requireActive()
      ready(result.runtime, current.env)
      return state
    } catch (error) { unavailable(error); throw error }
  }
  async function remove(input: unknown, caller: string) {
    const current = await take(input, caller, 'remove')
    let removalStarted = false
    try {
      const result = await removeUserInstallation(current.plan, { approved: true, beforeRemove: async () => {
        await beforeChange(current.plan.runtime)
        requireActive()
        removalStarted = true
        await saveAuthorization({ version: 1, enabled: false, installationId: current.plan.identity.installationId, profileId: current.plan.identity.profileId })
        state = { state: 'disabled', mode: 'inactive' }
        applicationEnv = undefined
      } })
      return { ...result, state }
    } catch (cause) {
      if (!removalStarted) throw cause
      const error = state.state === 'disabled' ? new Error(`移除未完整完成；授权已禁用，部分 owned 文件可能已移除：${cause instanceof Error ? cause.message : String(cause)}`, { cause }) : cause
      unavailable(error)
      throw error
    }
  }
  return { start, validate, plan: planRequest, apply, remove, read: () => state,
    failureCode: (): 'integration_required' | 'integration_unavailable' => state.state === 'approval_required' || state.state === 'disabled' ? 'integration_required' : 'integration_unavailable',
    application: () => active && state.state === 'ready' && lastAuthorization?.enabled === true ? state.application : undefined,
    query: (args: string[]) => { if (!applicationEnv) throw new Error('应用配置通道不可用。'); return queryIntegrationResult(applicationEnv, args) },
    dispose() { active = false; pending = undefined; unavailable(new Error('本 Worker 已停止；安装计划与应用通道不可用。')) } }
}
