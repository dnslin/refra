import { record } from './configuration.ts'
import type { HostRecoveryIntent } from '../shared/plugin-contract.ts'
import { recoveryObjective } from './host-recovery.ts'
import { currentCoordinatorRun } from './host-identity.ts'
import type { HostIdentity, LocalHostIdentity, OrcaQuery } from './host-identity.ts'

export function resolveCreateHost(actor: LocalHostIdentity, requestId: string, query: OrcaQuery, reserve: () => Promise<void>) {
  return resolveHostRun(actor, `Refra ${requestId}`, query, reserve)
}

export function resolveRecoveryHost(actor: LocalHostIdentity, action: HostRecoveryIntent, query: OrcaQuery, reserve: () => Promise<void>) {
  return resolveHostRun(actor, recoveryObjective(action), query, reserve, true)
}

async function resolveHostRun(actor: LocalHostIdentity, objective: string, query: OrcaQuery,
  reserve: () => Promise<void>, matchAppeared = false): Promise<HostIdentity> {
  const current = () => currentCoordinatorRun(actor.handle, query)
  const run = await current()
  if (run) return { ...actor, runId: run.id }
  await reserve()
  const appeared = await current()
  if (appeared) {
    if (matchAppeared && appeared.objective !== objective) throw new Error('当前 Run 不是原恢复引导；请核对原 run-current，不重新创建。')
    return { ...actor, runId: appeared.id }
  }
  let reply: Record<string, unknown> | undefined
  let request: string | undefined
  try {
    reply = record(record(await query(['orchestration', 'run-create', '--from', actor.handle, '--objective', objective, '--full']))?.run)
  } catch (error) {
    const id = record(error)?.requestId
    if (typeof id === 'string') request = id
  }
  // Recover an uncertain reply by reading, never by starting another Run.
  const confirmed = await current().catch(() => null)
  if (confirmed?.objective === objective && (!reply || reply.id === confirmed.id)) return { ...actor, runId: confirmed.id }
  throw new Error(`Run 创建结果未确认；不重新创建。先在原终端核对 run-current${request ? ` 或 request-show --request ${request}` : ''}。`)
}
