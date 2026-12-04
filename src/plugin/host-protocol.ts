import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, realpath, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { contractVersion } from '../shared/plugin-contract.ts'
import type { DiscussionRef, HostAction, HostReceipt, PluginResult, ProposalWork } from '../shared/plugin-contract.ts'
import { record, validRevision } from './configuration.ts'
import type { LocalHostIdentity } from './host-identity.ts'
import { samePath } from './local-paths.ts'

export const commandLifetime = 30_000
// The production Agent catalog query is bounded at 1 MiB, but IDs have no length cap.
// A summary/history can repeat one catalog ID in all 12 seats; a work grant has
// at most three encoded copies (agent plus the JSON-within-spec seat).
// Text uses <=6 JSON bytes per UTF-16 unit, doubled conservatively for nested spec
// JSON: repeated topic, constraints, 12 names/roles, candidate, summary, scope and
// followup question. Discussion materials already have a 42 KiB nested-JSON cap.
// The final 64 KiB covers keys, fixed prompts, numeric values, paths and bounded
// IDs (including 20 candidate sources, 12 conclusion sources and seat progress).
export const maximumDeliveryBytes = 12 * 1024 * 1024
  + 2 * 6 * (2 * 512 + 4096 + 12 * (80 + 1024) + 2 * 4000 + 1200 + 2000)
  + 2 * 42 * 1024 + 64 * 1024
export const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)
const hostToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_:-]{1,160}$/.test(value)
const deliveryPattern = /^[A-Za-z0-9_-]{1,64}\.[0-9a-f]{64}\.json$/
export type Directories = { state: string; inbox: string; receipts: string }
export type HostCommand = { protocolVersion: 1; commandId: string; issuedAt: number; actor: LocalHostIdentity & { runId?: string }; action: HostAction;
  runtime: { installationId: string; profileId: string } }
export type ReceiptEnvelope = { commandId: string; result: PluginResult<HostReceipt>; grant?: ProposalWork }

export function validRecoveryConfirmation(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 1200 && !value.includes('\0')
}

export function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}

export async function plainDirectory(path: string, create: boolean) {
  if (create) {
    try { await mkdir(path, { mode: 0o700 }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  if (!(await lstat(path)).isDirectory() || !samePath(await realpath(path), path)) throw new Error(`不是已核验的协议目录：${path}`)
  return path
}


export async function regularDatabase(state: string): Promise<string> {
  const path = join(state, 'meetings.sqlite')
  for (const filename of [path, `${path}-journal`, `${path}-wal`, `${path}-shm`]) {
    try {
      if (!(await lstat(filename)).isFile()) throw new Error(`数据库文件不是普通文件：${filename}`)
    } catch (error) { if (!isMissing(error)) throw error }
  }
  return path
}

function parseDiscussion(value: unknown): DiscussionRef | undefined {
  const ref = record(value)
  if (validId(ref?.roundId) && validId(ref.candidateId) && validRevision(ref.candidateRevision) && ref.candidateRevision > 0) {
    return { roundId: ref.roundId, candidateId: ref.candidateId, candidateRevision: ref.candidateRevision }
  }
}

export function parseCommand(value: unknown): HostCommand | null {
  const item = record(value)
  const actor = record(item?.actor)
  const action = record(item?.action)
  const runtime = record(item?.runtime)
  if (!runtime || !validId(runtime.installationId) || !validId(runtime.profileId)
    || Object.keys(runtime).some(key => !['installationId', 'profileId'].includes(key))) return null
  const discussion = parseDiscussion(action?.discussion)
  if (action?.discussion !== undefined && !discussion) return null
  if (action?.followup !== undefined && (discussion || (action.operation !== 'dispatch' && action.operation !== 'report'))) return null
  if (item?.protocolVersion !== contractVersion || !validId(item.commandId) || !validRevision(item.issuedAt)
    || !actor || !hostToken(actor.projectId) || !hostToken(actor.workspaceId) || typeof actor.root !== 'string'
    || actor.root.length > 4096 || !isAbsolute(actor.root) || !hostToken(actor.handle) || !actor.handle.startsWith('term_')
    || !hostToken(actor.incarnationId)
    || (actor.runId === undefined ? !['status', 'configuration', 'prepare-create', 'prepare-recover'].includes(String(action?.operation))
      : !hostToken(actor.runId) || action?.operation === 'prepare-recover')) return null
  let command: HostAction
  switch (action?.operation) {
    case 'bind': case 'status': case 'configuration': command = { operation: action.operation }; break
    case 'create': case 'prepare-create':
      if (!validRevision(action.configurationRevision) || !validId(action.requestId)) return null
      command = { operation: action.operation, configurationRevision: action.configurationRevision, requestId: action.requestId }
      if (action.limits !== undefined) {
        const limits = record(action.limits)
        if (!validRevision(limits?.callLimit) || !validRevision(limits?.concurrencyLimit) || limits.concurrencyLimit < 1
          || limits.callLimit < limits.concurrencyLimit) return null
        command.limits = { callLimit: limits.callLimit, concurrencyLimit: limits.concurrencyLimit }
      }
      if (action.allowFollowups !== undefined) {
        if (action.allowFollowups !== true || !command.limits) return null
        command.allowFollowups = true
      }
      break
    case 'recover-host': case 'prepare-recover': {
      const { meetingId, requestId, expectedOwner, expectedRun, confirmation } = action
      if (!validId(meetingId) || !validId(requestId) || !hostToken(expectedOwner) || !expectedOwner.startsWith('term_')
        || !hostToken(expectedRun) || !expectedRun.startsWith('run_') || !validRecoveryConfirmation(confirmation)) return null
      command = { operation: action.operation, meetingId, requestId, expectedOwner, expectedRun, confirmation }
      break
    }
    case 'open-discussion': {
      const { meetingId, inputVersion, authorizationId, additionalCallLimit, allocatedCallLimit, concurrencyLimit,
        candidateText, scopeConfirmation, sourceStatementIds } = action
      const allocation = allocatedCallLimit === undefined ? 0 : allocatedCallLimit
      if (!validId(meetingId) || !validRevision(inputVersion) || !inputVersion || !validId(authorizationId)
        || !validRevision(additionalCallLimit) || !validRevision(allocation) || !Number.isSafeInteger(additionalCallLimit + allocation)
        || !validRevision(concurrencyLimit) || concurrencyLimit < 1 || concurrencyLimit > additionalCallLimit + allocation
        || typeof candidateText !== 'string' || !candidateText.trim() || candidateText.length > 4000
        || typeof scopeConfirmation !== 'string' || !scopeConfirmation.trim() || scopeConfirmation.length > 1200
        || !Array.isArray(sourceStatementIds) || sourceStatementIds.length < 1 || sourceStatementIds.length > 20
        || !sourceStatementIds.every(validId) || new Set(sourceStatementIds).size !== sourceStatementIds.length) return null
      command = { operation: action.operation, meetingId, inputVersion, authorizationId, additionalCallLimit,
        ...(allocation ? { allocatedCallLimit: allocation } : {}), concurrencyLimit, candidateText, scopeConfirmation, sourceStatementIds }
      break
    }
    case 'claim-followup':
      if (!validId(action.meetingId)) return null
      command = { operation: 'claim-followup', meetingId: action.meetingId }
      break
    case 'claim':
      if (!validId(action.meetingId) || !validRevision(action.inputVersion) || !action.inputVersion || !validId(action.seatId)
        || !validId(action.requestId)) return null
      command = { operation: action.operation, meetingId: action.meetingId, inputVersion: action.inputVersion,
        seatId: action.seatId, requestId: action.requestId, ...(discussion ? { discussion } : {}) }
      break
    case 'dispatch': case 'report': {
      if (!validId(action.meetingId) || !validRevision(action.inputVersion) || !action.inputVersion
        || !validId(action.seatId) || !validId(action.attemptId)) return null
      const ref = record(action.followup)
      const candidate = parseDiscussion(ref?.candidate)
      if (action.followup !== undefined && (!validId(ref?.requestId) || !validId(ref.referenceStatementId)
        || (ref.candidate !== undefined && !candidate))) return null
      const followup = ref ? { requestId: ref.requestId as string, referenceStatementId: ref.referenceStatementId as string,
        ...(candidate ? { candidate } : {}) } : undefined
      const scope = { meetingId: action.meetingId, inputVersion: action.inputVersion, seatId: action.seatId,
        attemptId: action.attemptId, ...(discussion ? { discussion } : {}), ...(followup ? { followup } : {}) }
      if (action.operation === 'dispatch') {
        if (!(action.exitCode === null || (validRevision(action.exitCode) && action.exitCode <= 255))
          || typeof action.stdout !== 'string' || typeof action.stderr !== 'string') return null
        command = { ...scope, operation: action.operation, exitCode: action.exitCode, stdout: action.stdout, stderr: action.stderr }
      } else {
        if (!validId(action.messageId) || !validId(action.taskId) || !validId(action.dispatchId)) return null
        command = { ...scope, operation: action.operation, messageId: action.messageId, taskId: action.taskId, dispatchId: action.dispatchId }
      }
      break
    }
    case 'statements':
      if (!validId(action.meetingId) || (action.after !== undefined && !validRevision(action.after))) return null
      command = { operation: action.operation, meetingId: action.meetingId, ...(action.after !== undefined ? { after: action.after } : {}) }
      break
    case 'statement':
      if (!validId(action.meetingId) || !validId(action.statementId) || (action.offset !== undefined && !validRevision(action.offset))) return null
      command = { operation: action.operation, meetingId: action.meetingId, statementId: action.statementId,
        ...(action.offset !== undefined ? { offset: action.offset } : {}) }
      break
    case 'history':
      if (!validId(action.meetingId) || (action.roundId !== undefined && !validId(action.roundId))) return null
      command = { operation: action.operation, meetingId: action.meetingId, ...(action.roundId ? { roundId: action.roundId } : {}) }
      break
    case 'close': case 'stop':
      if (!validId(action.meetingId)) return null
      if (action.hostSummary !== undefined) {
        if (action.operation !== 'close' || typeof action.hostSummary !== 'string' || !action.hostSummary.trim()
          || action.hostSummary.length > 4000) return null
        command = { operation: 'close', meetingId: action.meetingId, hostSummary: action.hostSummary }
      } else command = { operation: action.operation, meetingId: action.meetingId }
      break
    default: return null
  }
  return { protocolVersion: contractVersion, commandId: item.commandId, issuedAt: item.issuedAt, action: command,
    actor: { projectId: actor.projectId, workspaceId: actor.workspaceId, root: actor.root, handle: actor.handle,
      incarnationId: actor.incarnationId, ...(typeof actor.runId === 'string' ? { runId: actor.runId } : {}) },
    runtime: { installationId: runtime.installationId as string, profileId: runtime.profileId as string } }
}

export function deliveryName(command: HostCommand): string {
  const parsed = parseCommand(command)
  if (!parsed) throw new Error('无效的协议命令。')
  const { actor, action, runtime } = parsed
  const digest = createHash('sha256').update(JSON.stringify({ actor, action, ...(runtime ? { runtime } : {}) })).digest('hex')
  return `${parsed.commandId}.${digest}.json`
}

export async function readDelivery(directory: string, name: string): Promise<unknown> {
  if (!deliveryPattern.test(name)) throw new Error('无效的投递文件名。')
  const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > maximumDeliveryBytes) throw new Error('协议文件类型或大小不合规。')
    const bytes = Buffer.allocUnsafe(info.size + 1)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    if (offset !== info.size) throw new Error('读取期间协议文件大小变化。')
    return JSON.parse(bytes.subarray(0, offset).toString('utf8')) as unknown
  } finally { await file.close() }
}

export async function publishDelivery(directory: string, name: string, data: HostCommand | ReceiptEnvelope) {
  if (!deliveryPattern.test(name)) throw new Error('无效的投递文件名。')
  const body = JSON.stringify(data)
  if (Buffer.byteLength(body) > maximumDeliveryBytes) throw new Error(`协议文件超过 ${maximumDeliveryBytes} UTF-8 字节。`)
  const temporary = join(directory, `.${randomUUID()}.tmp`)
  await writeFile(temporary, body, { flag: 'wx', mode: 0o600 })
  try {
    // Hard-link publication is atomic and does not replace a previous delivery of the same intent.
    await link(temporary, join(directory, name))
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    await readDelivery(directory, name)
    return false
  } finally { await unlink(temporary) }
}

export async function takeGrant(directory: string, attemptId: string): Promise<boolean> {
  if (!validId(attemptId)) throw new Error('无效的派发授权标识。')
  try {
    await mkdir(join(directory, `.grant-${attemptId}`), { mode: 0o700 })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

export async function listDeliveries(directory: string): Promise<string[]> {
  const names = await readdir(directory)
  return names.filter(name => deliveryPattern.test(name)).sort()
}

export async function removeDelivery(directory: string, name: string) {
  if (!deliveryPattern.test(name)) throw new Error('无效的投递文件名。')
  try { await unlink(join(directory, name)) } catch (error) { if (!isMissing(error)) throw error }
}
