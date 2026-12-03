import assert from 'node:assert/strict'
import test from 'node:test'
import { createRefraClient } from '../src/orca-bridge.ts'
import { contractVersion, pluginRequests } from '../src/shared/plugin-contract.ts'
import type { DecisionPackageResult, DiscussionRef, DiscussionRound } from '../src/shared/plugin-contract.ts'

function packageFixture(): DecisionPackageResult {
  const ref: DiscussionRef = { roundId: 'round-1', candidateId: 'candidate-1', candidateRevision: 1 }
  const round: DiscussionRound = { roundId: ref.roundId, roundNumber: 1, additionalCallLimit: 2, concurrencyLimit: 1, reservedCount: 2,
    candidate: { candidateId: ref.candidateId, revision: 1, inputVersion: 1, text: '候选\n\n```sql\nSELECT 1;\n```', sourceStatementIds: ['proposal-1'] } }
  const conclusion = { ...ref, inputVersion: 1, outcome: 'consensus' as const, statementIds: ['vote-a', 'vote-b'] }
  const seatProgress = [{ seatId: 'a', status: 'answered' as const }, { seatId: 'b', status: 'answered' as const }]
  const budget = { callLimit: 5, concurrencyLimit: 1, reservedCount: 5 }
  return { markdown: '# 已闭会议\n\n保留正文与来源', package: {
    readAt: 100, meeting: { meetingId: 'meeting-1', closedAt: 99, inputVersion: 1, topic: '桥测试议题', phase: 'consensus',
      configurationRevision: 3, configuration: { topic: '桥测试议题', constraints: '保留空白\n😀', seats: [
        { seatId: 'a', displayName: '甲', agent: 'omp', role: '设计' }, { seatId: 'b', displayName: '乙', agent: 'agy', role: '审查' },
      ] }, dispatchedCount: 2, answeredCount: 2, budget, seatProgress, discussion: round, conclusion },
    rounds: [{ round, scopeConfirmation: '本轮批准', materialStatementIds: ['proposal-1'], phase: 'consensus', conclusion, seatProgress, budget }],
    statements: [{ kind: 'proposal', statementId: 'proposal-1', seatId: 'a', inputVersion: 1, text: '原提案' },
      { kind: 'discussion', ...ref, statementId: 'vote-a', seatId: 'a', inputVersion: 1, stance: 'endorse', text: '完整理由\n\n😀', suggestion: '  保留建议  ' },
      { kind: 'discussion', ...ref, statementId: 'vote-b', seatId: 'b', inputVersion: 1, stance: 'endorse', text: '另一席理由' },
      { kind: 'followup_answer', statementId: 'answer-1', seatId: 'b', inputVersion: 1, requestId: 'question-1',
        referenceStatementId: 'vote-a', candidate: ref, text: '回答不是一票' }],
    followups: [{ meetingId: 'meeting-1', inputVersion: 1, targetSeatId: 'b', referenceStatementId: 'vote-a', requestId: 'question-1',
      phase: 'answered', createdAt: 80, reminder: 'sent', answerStatementId: 'answer-1', question: '追问\n正文', candidate: ref }],
  } }
}

test('decision package bridge forwards the selected ID and preserves full nested data without preview conversion', async () => {
  const result = packageFixture()
  const calls: { name: string; input: unknown }[] = []
  const client = createRefraClient({ plugin: { request: async (name, input) => {
    calls.push({ name, input })
    return { contractVersion, ok: true, value: result }
  } } })
  const response = await client.readDecisionPackage('meeting-1')
  assert.deepEqual(response, { ok: true, value: result })
  assert.deepEqual(calls, [{ name: pluginRequests.readDecisionPackage, input: { meetingId: 'meeting-1' } }])
  assert.ok(response.ok)
  assert.equal(response.value.package.statements[1].text, '完整理由\n\n😀')
  assert.equal(response.value.package.statements[1].suggestion, '  保留建议  ')
  assert.deepEqual(response.value.package.followups[0].candidate, { roundId: 'round-1', candidateId: 'candidate-1', candidateRevision: 1 })
})

test('decision package bridge rejects malformed nested results and unclosed packages', async () => {
  const original = packageFixture()
  let raw: unknown
  const client = createRefraClient({ plugin: { request: async () => raw } })
  const malformed = [
    { ...original, markdown: null },
    { ...original, package: { ...original.package, readAt: NaN } },
    { ...original, package: { ...original.package, meeting: { ...original.package.meeting, closedAt: null } } },
    { ...original, package: { ...original.package, rounds: undefined } },
    { ...original, package: { ...original.package, rounds: [{ ...original.package.rounds[0], materialStatementIds: [3] }] } },
    { ...original, package: { ...original.package, rounds: [{ ...original.package.rounds[0], budget: { callLimit: 'five' } }] } },
    { ...original, package: { ...original.package, statements: [{ ...original.package.statements[1], text: undefined, preview: '不足以代替正文' }] } },
    { ...original, package: { ...original.package, statements: [{ ...original.package.statements[1], stance: 'support' }] } },
    { ...original, package: { ...original.package, statements: [{ ...original.package.statements[1], suggestion: 123 }] } },
    { ...original, package: { ...original.package, followups: [{ ...original.package.followups[0], question: undefined }] } },
    { ...original, package: { ...original.package, followups: [{ ...original.package.followups[0], candidate: { roundId: 'round-1' } }] } },
  ]
  for (const value of malformed) {
    raw = { contractVersion, ok: true, value }
    const response = await client.readDecisionPackage('meeting-1')
    assert.ok(!response.ok && response.error.code === 'invalid_response', JSON.stringify(value))
  }
})

test('decision package bridge preserves service failures and distinguishes contract and transport failures', async () => {
  let raw: unknown = { contractVersion, ok: false, error: { code: 'meeting_not_closed', message: '该会议尚未正式闭会' } }
  const client = createRefraClient({ plugin: { request: async () => raw } })
  assert.deepEqual(await client.readDecisionPackage('meeting-1'), { ok: false, error: { code: 'meeting_not_closed', message: '该会议尚未正式闭会' } })
  raw = { contractVersion: 99, ok: true, value: packageFixture() }
  const wrongVersion = await client.readDecisionPackage('meeting-1')
  assert.ok(!wrongVersion.ok && wrongVersion.error.code === 'contract_version_unsupported')
  const disconnected = createRefraClient({ plugin: { request: async () => { throw new Error('frame disconnected') } } })
  const failed = await disconnected.readDecisionPackage('meeting-1')
  assert.ok(!failed.ok && failed.error.code === 'transport_error')
})

test('followup detail bridge accepts absent candidate context and validates context when present', async () => {
  const detail = packageFixture().package.followups[0]
  const { candidate: _candidate, ...blind } = detail
  let value: unknown = blind
  const client = createRefraClient({ plugin: { request: async () => ({ contractVersion, ok: true, value }) } })
  assert.deepEqual(await client.readFollowup({ meetingId: detail.meetingId, requestId: detail.requestId }), { ok: true, value: blind })
  value = detail
  assert.deepEqual(await client.readFollowup({ meetingId: detail.meetingId, requestId: detail.requestId }), { ok: true, value: detail })
  value = { ...detail, candidate: { ...detail.candidate, candidateRevision: 'wrong' } }
  const failed = await client.readFollowup({ meetingId: detail.meetingId, requestId: detail.requestId })
  assert.ok(!failed.ok && failed.error.code === 'invalid_response')
})
