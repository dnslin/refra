import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { DiscussionRef, DiscussionRound, HostAction, HostReceipt, MeetingConclusion, MeetingSummary, PluginResult } from '../shared/plugin-contract.ts'
import { failure, success } from './meeting-store.ts'

type OpenDiscussion = Extract<HostAction, { operation: 'open-discussion' }>
type Material = { statementId: string; seatId: string; text: string }
export type SavedDiscussion = { round: DiscussionRound; scopeConfirmation: string; materials: Material[] }

export function initDiscussion(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS discussion_rounds (
      id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL, number INTEGER NOT NULL,
      authorization_id TEXT NOT NULL, request TEXT NOT NULL, plan TEXT NOT NULL,
      UNIQUE(meeting_id, number), UNIQUE(meeting_id, authorization_id)
    );
    CREATE TABLE IF NOT EXISTS discussion_votes (statement_id TEXT PRIMARY KEY, stance TEXT NOT NULL, suggestion TEXT);
    CREATE TABLE IF NOT EXISTS meeting_summaries (meeting_id TEXT PRIMARY KEY, body TEXT NOT NULL);
  `)
}

export function discussionRef(round: DiscussionRound): DiscussionRef {
  return { roundId: round.roundId, candidateId: round.candidate.candidateId, candidateRevision: round.candidate.revision }
}

export class Discussions {
  readonly #db: DatabaseSync
  readonly exists: boolean

  constructor(db: DatabaseSync) {
    this.#db = db
    this.exists = !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='discussion_rounds'").get()
  }

  list(meetingId: string): SavedDiscussion[] {
    if (!this.exists) return []
    return this.#db.prepare('SELECT plan FROM discussion_rounds WHERE meeting_id=? ORDER BY number ASC').all(meetingId)
      .map(row => JSON.parse(String(row.plan)) as SavedDiscussion)
  }

  latest(meetingId: string): SavedDiscussion | undefined {
    if (!this.exists) return
    const row = this.#db.prepare('SELECT plan FROM discussion_rounds WHERE meeting_id=? ORDER BY number DESC LIMIT 1').get(meetingId)
    if (row) return JSON.parse(String(row.plan)) as SavedDiscussion
  }

  byId(meetingId: string, roundId: string): SavedDiscussion | undefined {
    if (!this.exists) return
    const row = this.#db.prepare('SELECT plan FROM discussion_rounds WHERE meeting_id=? AND id=?').get(meetingId, roundId)
    if (!row) return
    return JSON.parse(String(row.plan)) as SavedDiscussion
  }

  resolve(meetingId: string, inputVersion: number, ref: DiscussionRef): SavedDiscussion | undefined {
    const plan = this.byId(meetingId, ref.roundId)
    if (!plan) return
    const { candidate } = plan.round
    if (candidate.inputVersion === inputVersion && candidate.candidateId === ref.candidateId && candidate.revision === ref.candidateRevision) return plan
  }

  open(meeting: MeetingSummary, action: OpenDiscussion, followupPending: boolean): PluginResult<HostReceipt> {
    const request = JSON.stringify(action)
    const prior = this.#db.prepare('SELECT plan,request FROM discussion_rounds WHERE meeting_id=? AND authorization_id=?')
      .get(meeting.meetingId, action.authorizationId)
    if (prior) return prior.request === request
      ? success({ state: 'discussion_opened', discussion: (JSON.parse(String(prior.plan)) as SavedDiscussion).round })
      : failure('request_id_conflict', '同一追加授权对应不同的候选、范围或额度。')
    if (followupPending) return failure('followup_pending', '先处理待答追问，再开启新讨论轮。')
    if (action.inputVersion !== meeting.inputVersion) return failure('discussion_mismatch', '授权议题版本不匹配。')
    if (meeting.phase !== 'proposals_complete' && meeting.phase !== 'disagreement') {
      return failure('discussion_not_ready', '上一轮尚未有效收齐，或已经达成共识。')
    }
    const previous = meeting.discussion
    const roundNumber = (previous?.roundNumber ?? 0) + 1
    if (meeting.configuration.maxDiscussionRounds !== undefined && roundNumber > meeting.configuration.maxDiscussionRounds) {
      return failure('discussion_round_limit', '已达该会议的交叉讨论轮数上限。')
    }
    const budget = meeting.budget
    const allocated = action.allocatedCallLimit ?? 0
    const roundCalls = allocated + action.additionalCallLimit
    if (allocated > (budget ? budget.callLimit - budget.reservedCount : 0)) {
      return failure('budget_exhausted', '已批准但未使用的调用额度不足，须减少划拨或取得新增批准。')
    }
    if (!Number.isSafeInteger((budget?.callLimit ?? 0) + action.additionalCallLimit)) {
      return failure('invalid_input', '累计预算超过安全上限。')
    }
    const rows = this.#db.prepare(`SELECT s.id,s.body,s.meeting_id,a.seat_id,v.stance,v.suggestion FROM first_round_statements s
      JOIN first_round_attempts a ON a.id=s.attempt_id LEFT JOIN discussion_votes v ON v.statement_id=s.id
      WHERE a.input_version=? AND (s.meeting_id=? OR (s.meeting_id IN
        (SELECT id FROM discussion_rounds WHERE meeting_id=? UNION ALL SELECT id FROM followups WHERE meeting_id=?)
        AND s.id IN (SELECT value FROM json_each(?)))) ORDER BY s.seq`)
      .all(meeting.inputVersion, meeting.meetingId, meeting.meetingId, meeting.meetingId, JSON.stringify(action.sourceStatementIds))
    const byId = new Map(rows.map(row => [row.id, row]))
    if (!action.sourceStatementIds.every(id => byId.has(id))) return failure('discussion_mismatch', '候选引用不是本会当前版本的已验证发言。')
    const materials: Material[] = rows.map(row => ({ statementId: String(row.id), seatId: String(row.seat_id), text: String(row.body),
      ...(row.stance ? { stance: row.stance, suggestion: row.suggestion } : {}) }))
    // Reserve space for the local seat, constraints, format and envelope. Never drop an authorized source.
    if (Buffer.byteLength(JSON.stringify(JSON.stringify({ materials, candidateText: action.candidateText, scopeConfirmation: action.scopeConfirmation,
      topic: meeting.topic, constraints: meeting.configuration.constraints }))) > 42 * 1024) {
      return failure('materials_too_large', '完整授权材料过长，未开启讨论或追加额度。')
    }
    const round: DiscussionRound = { roundId: randomUUID(), roundNumber,
      additionalCallLimit: action.additionalCallLimit, ...(allocated ? { allocatedCallLimit: allocated } : {}),
      concurrencyLimit: action.concurrencyLimit, reservedCount: 0,
      candidate: { candidateId: previous?.candidate.candidateId ?? randomUUID(), revision: (previous?.candidate.revision ?? 0) + 1,
        inputVersion: action.inputVersion, text: action.candidateText, sourceStatementIds: action.sourceStatementIds } }
    const plan: SavedDiscussion = { round, scopeConfirmation: action.scopeConfirmation, materials }
    this.#db.prepare('INSERT INTO discussion_rounds VALUES (?,?,?,?,?,?)')
      .run(round.roundId, meeting.meetingId, round.roundNumber, action.authorizationId, request, JSON.stringify(plan))
    this.#db.prepare('INSERT INTO first_round_policy (meeting_id,call_limit,concurrency_limit) VALUES (?,?,?)')
      .run(round.roundId, roundCalls, action.concurrencyLimit)
    return success({ state: 'discussion_opened', discussion: round })
  }

  project(first: MeetingSummary, progress: MeetingSummary, round: DiscussionRound): MeetingSummary {
    const totals = this.#db.prepare(`SELECT coalesce(sum(json_extract(plan,'$.round.additionalCallLimit')),0) AS calls
      FROM discussion_rounds WHERE meeting_id=? AND number<=?`).get(first.meetingId, round.roundNumber)
    const reservations = this.#db.prepare(`SELECT count(*) AS n FROM first_round_attempts a
      JOIN discussion_rounds d ON d.id=a.meeting_id WHERE d.meeting_id=? AND d.number<=?`).get(first.meetingId, round.roundNumber)
    const current = { ...round, reservedCount: progress.budget?.reservedCount ?? 0 }
    const conclusion = this.#conclusion(progress, round)
    return { ...first, phase: first.phase === 'stopped' ? 'stopped' : conclusion?.outcome
      ?? (progress.phase === 'needs_attention' ? 'needs_attention' : 'discussion_running'),
      dispatchedCount: progress.dispatchedCount, answeredCount: progress.answeredCount, seatProgress: progress.seatProgress,
      discussion: current, ...(conclusion ? { conclusion } : {}), budget: {
        callLimit: (first.budget?.callLimit ?? 0) + Number(totals?.calls), concurrencyLimit: round.concurrencyLimit,
        reservedCount: (first.budget?.reservedCount ?? 0) + Number(reservations?.n),
      } }
  }

  #conclusion(progress: MeetingSummary, round: DiscussionRound): MeetingConclusion | undefined {
    if (progress.seatProgress.length < 2 || !progress.seatProgress.every(seat => seat.status === 'answered')) return
    const votes = this.#db.prepare(`SELECT s.id,v.stance,a.seat_id FROM first_round_statements s
      JOIN first_round_attempts a ON a.id=s.attempt_id JOIN discussion_votes v ON v.statement_id=s.id
      WHERE s.meeting_id=? AND a.input_version=? ORDER BY s.seq`).all(round.roundId, round.candidate.inputVersion)
    const seats = new Set(votes.map(vote => vote.seat_id))
    if (votes.length !== progress.seatProgress.length || !progress.seatProgress.every(seat => seats.has(seat.seatId))) return
    return { ...discussionRef(round), inputVersion: round.candidate.inputVersion,
      outcome: votes.every(vote => vote.stance === 'endorse') ? 'consensus' : 'disagreement',
      statementIds: votes.map(vote => String(vote.id)) }
  }

  hostSummary(meetingId: string): string | undefined {
    if (!this.exists) return
    const row = this.#db.prepare('SELECT body FROM meeting_summaries WHERE meeting_id=?').get(meetingId)
    if (row) return String(row.body)
  }

  saveSummary(meetingId: string, text: string) {
    this.#db.prepare('INSERT INTO meeting_summaries VALUES (?,?)').run(meetingId, text)
  }
}
