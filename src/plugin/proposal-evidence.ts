import { realpath } from 'node:fs/promises'
import type { DiscussionVote, HostAction } from '../shared/plugin-contract.ts'
import { record } from './configuration.ts'
import type { HostIdentity, OrcaQuery } from './host-identity.ts'

export type Target = { agent: string; terminal: string | null; taskId: string | null; dispatchId: string | null }
export type DispatchProof = { status: 'failed' | 'unknown' | 'mismatch' }
  | { status: 'dispatched'; agent: string; terminal: string; taskId: string; dispatchId: string }
type MemberMessage = { from: string; payload: unknown; body: unknown }
export type MemberProof = ({ status: 'failed' } | { status: 'unverified' }
  | { status: 'answered'; proposal: string; vote?: DiscussionVote }) & { original?: MemberMessage }
type Dispatch = Extract<HostAction, { operation: 'dispatch' }>
type Report = Extract<HostAction, { operation: 'report' }>

function parseJSON(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) as unknown } catch { return null }
}

export async function proveDispatch(action: Dispatch, actor: HostIdentity, target: Target | undefined, query: OrcaQuery, name: string): Promise<DispatchProof> {
  if (!target) return { status: 'mismatch' }
  const envelope = record(parseJSON(action.stdout))
  const result = record(envelope?.result)
  if (result?.runId !== undefined && result.runId !== actor.runId) return { status: 'mismatch' }
  if (action.exitCode !== 0 || !result || envelope?.ok !== true || result.state !== 'ready') {
    // Only a documented preflight rejection is known not to have launched a worker. A timeout is not evidence of failure.
    const code = record(envelope?.error)?.code
    return { status: action.exitCode !== null && action.exitCode !== 0 && envelope?.ok === false && code === 'invalid_argument' && !result
      ? 'failed' : 'unknown' }
  }
  const launch = record(result.launch)
  if (result.runId !== actor.runId || record(result.mode)?.mode !== 'terminal' || result.stage !== 'input_accepted'
    || record(launch?.requested)?.agent !== target.agent || record(launch?.effective)?.agent !== target.agent
    || typeof result.taskId !== 'string' || !/^task_[a-zA-Z0-9_-]+$/.test(result.taskId)
    || typeof result.dispatchId !== 'string' || !/^ctx_[a-zA-Z0-9_-]+$/.test(result.dispatchId)
    || !Array.isArray(result.effects)) return { status: 'mismatch' }
  const effects = result.effects.map(record)
  const terminals = effects.filter(effect => effect?.role === 'agent' && effect.kind === 'terminal')
  const accepted = effects.filter(effect => effect?.kind === 'dispatch_input' && effect.role === 'agent')
  const terminal = terminals[0]?.id
  if (terminals.length !== 1 || terminals[0]?.action !== 'created' || typeof terminal !== 'string' || !/^term_[\w-]+$/.test(terminal)
    || terminal === actor.handle || accepted.length !== 1 || accepted[0]?.id !== terminal || accepted[0]?.state !== 'accepted') {
    return { status: 'mismatch' }
  }
  let observed, taskList
  try {
    const [workerReply, taskReply] = await Promise.all([
      query(['orchestration', 'worker-show', '--dispatch', result.dispatchId, '--full']),
      query(['orchestration', 'task-list', '--run', actor.runId, '--brief', '--full']),
    ])
    observed = record(workerReply)
    taskList = record(taskReply)
  }
  catch { return { status: 'unknown' } }
  const dispatch = record(observed?.dispatch)
  const worker = record(observed?.worker)
  const options = record(worker?.startOptions)
  const verifiedLaunch = record(options?.launch)
  if (!Array.isArray(taskList?.tasks)) return { status: 'unknown' }
  const tasks = taskList.tasks.map(record).filter(task => task?.id === result.taskId)
  if (!tasks.length) return { status: 'unknown' }
  if (tasks.length !== 1 || tasks[0]?.run_id !== actor.runId || tasks[0]?.task_title !== name
    || tasks[0]?.created_by_terminal_handle !== actor.handle) return { status: 'mismatch' }
  if (dispatch?.id !== result.dispatchId || dispatch.taskId !== result.taskId || dispatch.runId !== actor.runId
    || dispatch.assigneeHandle !== terminal || worker?.agentTerminalHandle !== terminal
    || options?.agent !== target.agent || options.resolvedWorktreeId !== worker?.worktreeId
    || record(verifiedLaunch?.effective)?.agent !== target.agent) return { status: 'mismatch' }
  const worktreeId = worker?.worktreeId
  if (worktreeId !== actor.workspaceId) {
    const prefix = `${actor.projectId.slice(5)}::`
    if (typeof worktreeId !== 'string' || !worktreeId.startsWith(prefix)
      || await realpath(worktreeId.slice(prefix.length)).catch(() => null) !== actor.root) return { status: 'mismatch' }
  }
  return { status: 'dispatched', agent: target.agent, terminal, taskId: result.taskId, dispatchId: result.dispatchId }
}

export async function proveReport(action: Report, actor: HostIdentity, target: Target | undefined, query: OrcaQuery): Promise<MemberProof> {
  if (!target?.terminal || target.taskId !== action.taskId || target.dispatchId !== action.dispatchId) return { status: 'unverified' }
  let response
  try {
    response = record(await query(['orchestration', 'inbox', '--terminal', `run:${actor.runId}`, '--run', actor.runId, '--limit', '50', '--full']))
  } catch { return { status: 'unverified' } }
  if (!Array.isArray(response?.messages)) return { status: 'unverified' }
  const entry = response.messages.map(record).find(item => item?.id === action.messageId)
  const payload = record(parseJSON(entry?.payload))
  if (!entry || entry.run_id !== actor.runId || entry.type !== 'worker_done'
    || (entry.from_handle !== target.terminal && entry.from_handle !== `dispatch:${action.dispatchId}`)
    || payload?.taskId !== action.taskId || payload.dispatchId !== action.dispatchId) return { status: 'unverified' }
  const original = { from: String(entry.from_handle), payload: entry.payload, body: entry.body }
  if (payload.outcome === 'failed') return { status: 'failed', original }
  const body = record(parseJSON(entry.body))
  if (payload.outcome !== 'succeeded' || body?.meetingId !== action.meetingId || body.inputVersion !== action.inputVersion
    || body.seatId !== action.seatId || body.attemptId !== action.attemptId || body.taskId !== action.taskId
    || body.dispatchId !== action.dispatchId) return { status: 'unverified', original }
  if (action.followup) {
    const ref = record(body.followup)
    const candidate = record(ref?.candidate)
    const expected = action.followup.candidate
    const answer = body.answer
    if (body.kind !== 'followup' || body.discussion !== undefined || ref?.requestId !== action.followup.requestId
      || ref.referenceStatementId !== action.followup.referenceStatementId
      || (expected ? candidate?.roundId !== expected.roundId || candidate.candidateId !== expected.candidateId
        || candidate.candidateRevision !== expected.candidateRevision : ref.candidate !== undefined)
      || typeof answer !== 'string' || !answer.trim() || answer.length > 4000 || answer.includes('\0')
      || Buffer.from(answer).toString() !== answer) return { status: 'unverified', original }
    return { status: 'answered', proposal: answer, original }
  }
  if (body.followup !== undefined) return { status: 'unverified', original }
  if (action.discussion) {
    const ref = record(body.discussion)
    const { stance, reason, suggestion } = body
    if (body.kind !== 'discussion' || ref?.roundId !== action.discussion.roundId || ref.candidateId !== action.discussion.candidateId
      || ref.candidateRevision !== action.discussion.candidateRevision
      || (stance !== 'endorse' && stance !== 'object' && stance !== 'abstain')
      || typeof reason !== 'string' || !reason.trim() || reason.length > 4000
      || (suggestion !== undefined && (typeof suggestion !== 'string' || suggestion.length > 1200))) return { status: 'unverified', original }
    return { status: 'answered', proposal: reason, vote: { stance, reason, ...(suggestion !== undefined ? { suggestion } : {}) }, original }
  }
  if (body.discussion !== undefined || (body.kind !== undefined && body.kind !== 'proposal') || typeof body.proposal !== 'string'
    || !body.proposal.trim() || body.proposal.length > 4000) return { status: 'unverified', original }
  return { status: 'answered', proposal: body.proposal, original }
}
