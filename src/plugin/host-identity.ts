import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { record } from './configuration.ts'

export type LocalHostIdentity = {
  projectId: string
  workspaceId: string
  root: string
  handle: string
  incarnationId: string
}
export type HostIdentity = LocalHostIdentity & { runId: string }

export function hasRun(actor: LocalHostIdentity & { runId?: string }): actor is HostIdentity {
  return actor.runId !== undefined
}

export type OrcaQuery = (args: string[]) => Promise<unknown>
const execute = promisify(execFile)

export async function workerCliVersion(): Promise<string> {
  const { stdout } = await execute('orca', ['--version'], { timeout: 3000, maxBuffer: 4096 })
  return stdout.trim()
}

// Worker lookups use explicit read selectors, never a borrowed orchestration sender.
export async function queryOrca(args: string[], asCaller = false): Promise<unknown> {
  const env = { ...process.env }
  if (!asCaller) {
    for (const name of Object.keys(env)) if (name.startsWith('ORCA_')) delete env[name]
  }
  try {
    const { stdout } = await execute('orca', [...args, '--environment', 'local', '--json'], {
      env, timeout: 4000, maxBuffer: 1024 * 1024,
    })
    const envelope = record(JSON.parse(stdout))
    if (envelope?.ok === true) return envelope.result
    throw new Error('non-success JSON envelope')
  } catch (error) {
    const cause = error as NodeJS.ErrnoException & { stdout?: string }
    let requestId: unknown
    if (cause.stdout) {
      try { requestId = record(record(record(JSON.parse(cause.stdout))?.error)?.data)?.orchestrationRequestId } catch { /* no usable CLI receipt */ }
    }
    throw Object.assign(new Error(`Orca ${args.slice(0, 2).join(' ')} 查询失败（${cause.code ?? cause.message}）`, { cause: error }),
      { requestId: typeof requestId === 'string' ? requestId : undefined })
  }
}

const hostId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_:-]{1,160}$/.test(value)

// Orca 1.4.274: CLI worktree.projectId is a repo selector; the Worker lists the Git repo's bare id.
export function repositorySelector(repoId: unknown): string | null {
  return typeof repoId === 'string' && /^[a-zA-Z0-9_-]{1,155}$/.test(repoId) ? `repo:${repoId}` : null
}

export async function identifyLocalHost(handle: string | undefined, query: OrcaQuery): Promise<LocalHostIdentity> {
  if (!handle || !/^term_[a-zA-Z0-9-]+$/.test(handle)) throw new Error('缺少原终端的 ORCA_TERMINAL_HANDLE。')
  const [terminalReply, worktreeReply] = await Promise.all([
    query(['terminal', 'show', '--terminal', handle]),
    query(['worktree', 'current']),
  ])
  const terminal = record(record(terminalReply)?.terminal)
  const worktree = record(record(worktreeReply)?.worktree)
  const workspaceId = record(worktree?.address)?.worktree
  const projectId = repositorySelector(worktree?.repoId)
  if (!worktree || worktree.hostId !== 'local' || worktree.isMainWorktree !== true || !projectId || worktree.projectId !== projectId
    || !hostId(workspaceId) || typeof worktree.path !== 'string' || !isAbsolute(worktree.path)
    || terminal?.handle !== handle || terminal.executionHostId !== 'local' || terminal.connected !== true || terminal.orphaned
    || !hostId(terminal.incarnationId) || typeof terminal.worktreePath !== 'string' || !isAbsolute(terminal.worktreePath)
    || (terminal.worktreeId !== worktree.id && terminal.worktreeId !== workspaceId)) {
    throw new Error('终端实例或工作区无法核实；本批仅支持项目的本地主工作区。')
  }
  const root = await realpath(worktree.path)
  if (root !== await realpath(terminal.worktreePath)) throw new Error('当前目录所属工作区与终端工作区不一致。')
  return { projectId, workspaceId, root, handle, incarnationId: terminal.incarnationId }
}

export async function currentCoordinatorRun(handle: string, query: OrcaQuery) {
  const current = record(await query(['orchestration', 'run-current', '--from', handle, '--full']))
  if (current?.run === null) return null
  const run = record(current?.run)
  if (!hostId(run?.id) || run.coordinator_handle !== handle || run.legacy || run.closed_at) {
    throw new Error('原终端没有合法的协调者 Run，或 --full 回执不匹配。')
  }
  const confirmed = record(record(await query(['orchestration', 'run-show', '--id', run.id, '--full']))?.run)
  if (confirmed?.id !== run.id || confirmed.coordinator_handle !== handle || confirmed.legacy || confirmed.closed_at) {
    throw new Error('当前 Run 的协调者或状态已变化。')
  }
  return { id: run.id, objective: confirmed.objective, legacy: confirmed.legacy }
}

export async function identifyHost(handle: string | undefined, query: OrcaQuery): Promise<HostIdentity> {
  if (!handle || !/^term_[a-zA-Z0-9-]+$/.test(handle)) throw new Error('缺少原终端的 ORCA_TERMINAL_HANDLE。')
  const run = await currentCoordinatorRun(handle, query)
  if (!run) throw new Error('原终端没有当前协调者 Run。')
  return { ...await identifyLocalHost(handle, query), runId: run.id }
}

export async function verifyLocalHost(actor: LocalHostIdentity, query: OrcaQuery): Promise<'bound' | 'expired' | 'unverified'> {
  try {
    const terminal = record(record(await query(['terminal', 'show', '--terminal', actor.handle]))?.terminal)
    if (!terminal || terminal.handle !== actor.handle || terminal.incarnationId !== actor.incarnationId
      || terminal.executionHostId !== 'local' || terminal.connected !== true || terminal.orphaned
      || typeof terminal.worktreePath !== 'string' || !isAbsolute(terminal.worktreePath)) return 'expired'
    return await realpath(terminal.worktreePath) === actor.root ? 'bound' : 'expired'
  } catch { return 'unverified' }
}

export async function verifyHost(actor: HostIdentity, query: OrcaQuery): Promise<'bound' | 'expired' | 'unverified'> {
  try {
    const [terminal, runReply] = await Promise.all([
      verifyLocalHost(actor, query),
      query(['orchestration', 'run-show', '--id', actor.runId, '--full']),
    ])
    if (terminal === 'unverified') return terminal
    const run = record(record(runReply)?.run)
    if (run?.id !== actor.runId || run.coordinator_handle !== actor.handle || run.legacy || run.closed_at) return 'expired'
    return terminal
  } catch {
    // Transport errors don't prove the original terminal is dead.
    return 'unverified'
  }
}

async function recoveryTerminal(actor: LocalHostIdentity, query: OrcaQuery) {
  const terminal = record(record(await query(['terminal', 'show', '--terminal', actor.handle]))?.terminal)
  if (terminal?.handle !== actor.handle || terminal.incarnationId !== actor.incarnationId || terminal.executionHostId !== 'local'
    || (terminal.worktreeId !== actor.workspaceId && terminal.worktreeId !== `${actor.projectId.slice(5)}::${actor.root}`)
    || typeof terminal.worktreePath !== 'string' || !isAbsolute(terminal.worktreePath)
    || await realpath(terminal.worktreePath) !== actor.root) return
  return terminal
}

export async function verifyRecoveryCaller(actor: LocalHostIdentity & { runId?: string }, query: OrcaQuery) {
  try {
    const terminal = await recoveryTerminal(actor, query)
    if (terminal?.connected !== true || terminal.writable !== true || terminal.orphaned !== false) return
    const run = await currentCoordinatorRun(actor.handle, query)
    if (actor.runId === undefined && run === null) return { objective: undefined }
    if (run && run.id.startsWith('run_') && actor.runId === run.id && (run.legacy === 0 || run.legacy === false)) {
      return { objective: run.objective }
    }
  } catch { return undefined }
}

export type RecoveryClosure = { state: 'closed'; exitCause: 'operator_close'; consumerGeneration: number }
  | { state: 'live' | 'unverified' }

export async function verifyRecoveryClosure(owner: HostIdentity, query: OrcaQuery): Promise<RecoveryClosure> {
  try {
    const terminal = await recoveryTerminal(owner, query)
    if (terminal?.connected === true || terminal?.writable === true) return { state: 'live' }
    if (terminal?.connected === false && terminal.writable === false && terminal.orphaned === true
      && record(terminal.exitCause)?.kind === 'operator_close') {
      const run = record(record(await query(['orchestration', 'run-show', '--id', owner.runId, '--full']))?.run)
      const generation = run?.consumer_generation
      if (run?.id === owner.runId && run.coordinator_handle === null && (run.legacy === 0 || run.legacy === false)
        && typeof generation === 'number' && Number.isSafeInteger(generation) && generation > 0) {
        return { state: 'closed', exitCause: 'operator_close', consumerGeneration: generation }
      }
    }
  } catch { return { state: 'unverified' } }
  return { state: 'unverified' }
}
