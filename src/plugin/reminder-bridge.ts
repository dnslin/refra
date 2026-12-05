import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { record } from './configuration.ts'
import { identifyLocalHost, verifyHost } from './host-identity.ts'
import type { HostIdentity, OrcaQuery } from './host-identity.ts'
import { isMissing, validId } from './host-protocol.ts'
import { samePath } from './local-paths.ts'

const maxBytes = 64 * 1024
export const reminderReceiptTimeout = 60_000
export type ReminderJob = { attemptId: string; meetingId: string; requestId: string; owner: HostIdentity; memberHandles: string[]; cli: string }
export type ReminderReceipt = { attemptId: string; state: 'sent' | 'failed' | 'unknown'; reason?: string; send?: CommandReceipt }
type CommandReceipt = { exitCode: number | null; stdout: string; stderr: string }
export type ReminderRuntime = { node: string; cli: string; runner: string }
export type ReminderBridge = {
  runtime: () => Promise<ReminderRuntime | undefined>
  create: (params: { workspaceId: string; title: string; command: string }) => Promise<{ terminalId: string }>
}

export function reminderDirectory(state: string, attemptId: string) {
  if (!validId(attemptId)) throw new Error('提醒尝试标识无效。')
  return join(state, `reminder-${attemptId}`)
}

async function assertDirectory(path: string) {
  if (!(await lstat(path)).isDirectory() || !samePath(await realpath(path), path)) throw new Error('提醒目录不属于已核验的会议库。')
}

export async function reminderJSON(path: string): Promise<unknown> {
  await assertDirectory(dirname(path))
  const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await fd.stat()
    if (!info.isFile() || info.size > maxBytes) throw new Error('提醒回执不是有界普通文件。')
    return JSON.parse(await fd.readFile('utf8')) as unknown
  } finally { await fd.close() }
}

export async function readReminderReceipt(state: string, attemptId: string): Promise<ReminderReceipt | undefined> {
  try {
    const value = record(await reminderJSON(join(reminderDirectory(state, attemptId), 'receipt.json')))
    if (value?.attemptId !== attemptId || (value.state !== 'sent' && value.state !== 'failed' && value.state !== 'unknown')) {
      throw new Error('提醒回执的尝试标识或状态不匹配。')
    }
    return value as ReminderReceipt
  } catch (error) { if (!isMissing(error)) throw error }
}

async function atomicJSON(path: string, value: unknown) {
  const temporary = `${path}.tmp`
  await writeFile(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
  await rename(temporary, path)
}


const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`

export async function beginReminder(state: string, job: ReminderJob, runtime: ReminderRuntime, bridge: ReminderBridge,
  recordCreation: (receipt: unknown) => void) {
  const directory = reminderDirectory(state, job.attemptId)
  await mkdir(directory, { mode: 0o700 })
  const filename = join(directory, 'job.json')
  await atomicJSON(filename, job)
  const timeout = new AbortController()
  try {
    const created = await Promise.race([
      bridge.create({ workspaceId: job.owner.workspaceId, title: 'Refra提醒', command: `exec ${[runtime.node, runtime.runner, filename].map(quote).join(' ')}` }),
      delay(10_000, undefined, { signal: timeout.signal }).then(() => { throw new Error('terminal.create 结果未确认') }),
    ])
    recordCreation({ created })
    if (!/^term_[\w-]+$/.test(created.terminalId) || [job.owner.handle, ...job.memberHandles].includes(created.terminalId)) {
      throw new Error('terminal.create 未返回独立提醒终端身份。')
    }
    await atomicJSON(join(directory, 'created.json'), created)
  } finally { timeout.abort() }
}

export async function sendReminder(job: ReminderJob, terminalId: string, self: string | undefined, query: OrcaQuery,
  once: () => Promise<boolean>, send: (args: string[]) => Promise<CommandReceipt>, bodyPath: string): Promise<ReminderReceipt> {
  const base = { attemptId: job.attemptId }
  if (!self || self !== terminalId || [job.owner.handle, ...job.memberHandles].includes(self)) {
    return { ...base, state: 'failed', reason: 'bridge_identity' }
  }
  try {
    const shell = await identifyLocalHost(self, query)
    if (shell.handle !== terminalId || shell.root !== job.owner.root || shell.workspaceId !== job.owner.workspaceId
      || shell.projectId !== job.owner.projectId || await verifyHost(job.owner, query) !== 'bound') {
      return { ...base, state: 'failed', reason: 'workspace_or_owner' }
    }
  } catch { return { ...base, state: 'failed', reason: 'identity_lookup' } }
  if (!await once()) return { ...base, state: 'unknown', reason: 'send_already_attempted' }
  const to = `run:${job.owner.runId}`
  const receipt = await send(['orchestration', 'send', '--from', self, '--to', to, '--type', 'status',
    '--subject', 'Refra：有待答追问', '--body-file', bodyPath, '--environment', 'local', '--json', '--full'])
  let committed = false
  try {
    const envelope = record(JSON.parse(receipt.stdout))
    const message = record(record(envelope?.result)?.message)
    committed = receipt.exitCode === 0 && envelope?.ok === true && typeof message?.id === 'string' && /^msg_[\w-]+$/.test(message.id)
      && message.to_handle === to && message.run_id === job.owner.runId && message.from_handle === self
  } catch { /* A transport error or malformed response does not prove the message was rejected. */ }
  return { ...base, state: committed ? 'sent' : 'unknown', send: receipt }
}
