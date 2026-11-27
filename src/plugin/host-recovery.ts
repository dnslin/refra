import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { HostRecoveryIntent, HostRecoveryReceipt } from '../shared/plugin-contract.ts'
import type { HostIdentity, RecoveryClosure } from './host-identity.ts'

export function recoveryObjective({ meetingId, requestId }: HostRecoveryIntent) {
  return `Refra recovery ${meetingId} ${requestId}`
}

export function initHostRecoveries(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS host_recoveries (
    seq INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, meeting_id TEXT NOT NULL,
    intent TEXT NOT NULL, old_host TEXT NOT NULL, new_host TEXT, grant_id TEXT, checked_at INTEGER NOT NULL,
    checks TEXT NOT NULL, recovered_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS host_recoveries_meeting ON host_recoveries(meeting_id,seq);
  CREATE UNIQUE INDEX IF NOT EXISTS one_pending_host_recovery ON host_recoveries(meeting_id) WHERE new_host IS NULL;`)
}

type Recovery = { request_id: string; meeting_id: string; intent: string; old_host: string; new_host: string | null;
  grant_id: string | null; recovered_at: number | null }

export class HostRecoveries {
  private readonly db: DatabaseSync
  private readonly exists: boolean

  constructor(db: DatabaseSync) {
    this.db = db
    this.exists = !!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='host_recoveries' AND type='table'").get()
  }

  owner(meetingId: string): HostIdentity | undefined {
    if (!this.exists) return
    const row = this.db.prepare(`SELECT new_host FROM host_recoveries WHERE meeting_id=? AND new_host IS NOT NULL
      ORDER BY seq DESC LIMIT 1`).get(meetingId)
    if (row) return JSON.parse(String(row.new_host)) as HostIdentity
  }

  request(requestId: string) {
    return this.db.prepare('SELECT * FROM host_recoveries WHERE request_id=?').get(requestId) as Recovery | undefined
  }

  pending(meetingId: string) {
    return this.db.prepare('SELECT 1 FROM host_recoveries WHERE meeting_id=? AND new_host IS NULL').get(meetingId)
  }

  receipt(request: Recovery): HostRecoveryReceipt {
    const { handle: oldHandle, runId: oldRun, incarnationId: oldInstance } = JSON.parse(request.old_host) as HostIdentity
    const { handle, runId, incarnationId } = JSON.parse(request.new_host!) as HostIdentity
    return { state: 'host_recovered', meetingId: request.meeting_id, requestId: request.request_id, recoveredAt: request.recovered_at!,
      oldOwner: { handle: oldHandle, runId: oldRun, incarnationId: oldInstance }, newOwner: { handle, runId, incarnationId } }
  }

  record(action: HostRecoveryIntent, intent: string, old: HostIdentity, closure: Extract<RecoveryClosure, { state: 'closed' }>,
    newHost: HostIdentity | undefined, pending: boolean) {
    const now = Date.now()
    const checks = JSON.stringify({ oldRunUnbound: true, closure, newLocalTerminalVerified: true,
      newRunVerified: !!newHost, proposalsComplete: true, noDiscussion: true, noFollowups: true, noUnsettledAttempts: true })
    const oldHost = JSON.stringify(old)
    if (!newHost) {
      const grant = randomUUID()
      this.db.prepare(`INSERT INTO host_recoveries (request_id,meeting_id,intent,old_host,grant_id,checked_at,checks)
        VALUES (?,?,?,?,?,?,?)`).run(action.requestId, action.meetingId, intent, oldHost, grant, now, checks)
      return { state: 'bootstrap_granted', grantId: grant } as const
    }
    const next = JSON.stringify(newHost)
    if (pending) {
      this.db.prepare(`UPDATE host_recoveries SET new_host=?, recovered_at=?, checked_at=?, checks=? WHERE request_id=?`)
        .run(next, now, now, checks, action.requestId)
    } else {
      this.db.prepare(`INSERT INTO host_recoveries (request_id,meeting_id,intent,old_host,new_host,checked_at,checks,recovered_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(action.requestId, action.meetingId, intent, oldHost, next, now, checks, now)
    }
    return this.receipt({ request_id: action.requestId, meeting_id: action.meetingId, intent, old_host: oldHost, new_host: next,
      grant_id: null, recovered_at: now })
  }
}
