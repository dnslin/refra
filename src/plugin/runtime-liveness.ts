import { validProcessId } from './skill-entry.ts'

export type SignalProcess = (pid: number, signal: 0) => void
export type ProcessObservation = { state: 'alive' | 'gone' | 'unknown'; reason?: string }

/** Only ESRCH proves absence. A live/reused PID or any permission/observation failure cannot authorize replacement. */
export function observeRuntimeProcess(pid: number, signalProcess: SignalProcess = process.kill): ProcessObservation {
  if (!validProcessId(pid)) return { state: 'unknown', reason: 'invalid_pid' }
  try {
    signalProcess(pid, 0)
    return { state: 'alive' }
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (code === 'ESRCH') return { state: 'gone' }
    return { state: 'unknown', reason: typeof code === 'string' ? code : error instanceof Error ? error.message : String(error) }
  }
}
