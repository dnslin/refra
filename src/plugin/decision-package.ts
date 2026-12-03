import type { DecisionPackage, DecisionPackageResult, DiscussionRef, PluginResult } from '../shared/plugin-contract.ts'
import { failure, success } from './meeting-store.ts'
import type { MeetingStore } from './meeting-store.ts'

export function collectDecisionPackage(store: MeetingStore, meetingId: string): PluginResult<DecisionPackageResult> {
  let stage = '读取会议'
  try {
    const saved = store.meeting(meetingId)
    if (!saved) return failure('meeting_not_found', `找不到会议 ${meetingId}。`)
    if (saved.closedAt === null) return failure('meeting_not_closed', `会议 ${meetingId} 尚未正式闭会，不能读取完整决策包。`)
    const meeting = { ...store.visible(saved), closedAt: saved.closedAt }
    const data: DecisionPackage = { readAt: Date.now(), meeting, rounds: [], statements: [], followups: [] }

    stage = '枚举全部讨论轮次'
    for (const plan of store.discussions.list(meetingId)) {
      const roundId = plan.round.roundId
      stage = `读取轮次 ${roundId} 的正式投影`
      const history = store.meeting(meetingId, roundId)
      if (!history) return failure('storage_unavailable', `会议 ${meetingId}：${stage}时找不到已枚举轮次。`)
      const projected = store.visible(history)
      if (!projected.discussion) return failure('storage_unavailable', `会议 ${meetingId}：${stage}缺少候选。`)
      data.rounds.push({ round: projected.discussion, scopeConfirmation: plan.scopeConfirmation,
        materialStatementIds: plan.materials.map(material => material.statementId), phase: projected.phase,
        ...(projected.conclusion ? { conclusion: projected.conclusion } : {}), seatProgress: projected.seatProgress, budget: projected.budget })
    }

    let after = 0
    do {
      stage = `读取发言列表（游标 ${after}）`
      const page = store.firstRound.list({ meetingId, after }, store.discussions.exists)
      if (!page.ok) return failure(page.error.code, `会议 ${meetingId}：${stage}失败：${page.error.message}`)
      for (const item of page.value.items) {
        stage = `读取发言 ${item.statementId} 的完整正文和建议`
        const row = store.firstRound.statement(meetingId, item.statementId, store.discussions.exists)
        if (!row) return failure('statement_not_found', `会议 ${meetingId}：${stage}时找不到已枚举发言。`)
        if (row.round_id && item.kind !== 'discussion') {
          return failure('storage_unavailable', `会议 ${meetingId}：${stage}缺少正式立场。`)
        }
        const { preview: _preview, ...label } = item
        data.statements.push({ ...label, text: row.body, ...(row.suggestion != null ? { suggestion: row.suggestion } : {}) })
      }
      if (page.value.nextCursor === null) break
      after = page.value.nextCursor
    } while (true)

    after = 0
    do {
      stage = `读取追问列表（游标 ${after}）`
      const page = store.followups.list(meetingId, after)
      for (const item of page.items) {
        stage = `读取追问 ${item.requestId} 的问题和候选背景`
        const detail = store.followups.read(meetingId, item.requestId)
        if (!detail) return failure('followup_not_found', `会议 ${meetingId}：${stage}时找不到已枚举追问。`)
        data.followups.push(detail)
      }
      if (page.nextCursor === null) break
      after = page.nextCursor
    } while (true)

    stage = '关联正式材料来源'
    const statements = new Map(data.statements.map(statement => [statement.statementId, statement]))
    const rounds = new Map(data.rounds.map(round => [round.round.roundId, round.round]))
    const followups = new Map(data.followups.map(followup => [followup.requestId, followup]))
    const requireStatement = (id: string, source: string) => statements.has(id) ? undefined
      : failure('statement_not_found', `会议 ${meetingId}：${stage}，${source}引用的发言 ${id} 不存在或不属于本会。`)
    const requireRound = (ref: DiscussionRef, source: string) => {
      const round = rounds.get(ref.roundId)
      return round && round.candidate.candidateId === ref.candidateId && round.candidate.revision === ref.candidateRevision ? undefined
        : failure('discussion_mismatch', `会议 ${meetingId}：${stage}，${source}引用的轮次 ${ref.roundId}、候选 ${ref.candidateId} 第 ${ref.candidateRevision} 版不存在或不匹配。`)
    }
    for (const round of data.rounds) {
      const source = `轮次 ${round.round.roundId}`
      for (const ids of [round.round.candidate.sourceStatementIds, round.materialStatementIds, round.conclusion?.statementIds]) {
        if (!ids) continue
        for (const id of ids) {
          const missing = requireStatement(id, source)
          if (missing) return missing
        }
      }
    }
    if (meeting.discussion) {
      const missing = requireRound({ roundId: meeting.discussion.roundId, candidateId: meeting.discussion.candidate.candidateId,
        candidateRevision: meeting.discussion.candidate.revision }, '会议当前候选')
      if (missing) return missing
    }
    if (meeting.conclusion) {
      const missing = requireRound(meeting.conclusion, '会议结论')
      if (missing) return missing
      for (const id of meeting.conclusion.statementIds) {
        const missing = requireStatement(id, '会议结论')
        if (missing) return missing
      }
    }
    for (const statement of data.statements) {
      if (statement.kind === 'discussion' || statement.kind === 'followup_answer' && statement.candidate) {
        const missing = requireRound(statement.kind === 'discussion' ? statement : statement.candidate!, `发言 ${statement.statementId}`)
        if (missing) return missing
      }
      if (statement.kind === 'followup_answer') {
        if (!followups.has(statement.requestId)) return failure('followup_not_found', `会议 ${meetingId}：${stage}，回答 ${statement.statementId} 的追问 ${statement.requestId} 不存在。`)
        const missing = requireStatement(statement.referenceStatementId, `回答 ${statement.statementId}`)
        if (missing) return missing
      }
    }
    for (const followup of data.followups) {
      const source = `追问 ${followup.requestId}`
      const missing = requireStatement(followup.referenceStatementId, source)
      if (missing) return missing
      if (followup.candidate) {
        const missing = requireRound(followup.candidate, source)
        if (missing) return missing
      }
      if (followup.answerStatementId) {
        const missing = requireStatement(followup.answerStatementId, source)
        if (missing) return missing
      }
    }
    stage = '核对已回答的正式正文'
    const missing = store.firstRound.missingAnsweredStatement(meetingId, store.discussions.exists)
    if (missing) {
      const context = missing.round_id ? `讨论轮次 ${missing.round_id}` : missing.followup_request ? `追问 ${missing.followup_request}` : '首轮'
      return failure('statement_not_found', `会议 ${meetingId}：${stage}，${context}、席位 ${missing.seat_id}、输入版本 ${missing.input_version}、attempt ${missing.id} 已回答但缺少正文。`)
    }
    stage = '生成 Markdown'
    return success({ package: data, markdown: decisionMarkdown(data) })
  } catch (error) {
    throw new Error(`会议 ${meetingId}：${stage}失败。`, { cause: error })
  }
}

function literal(text: string, language = 'text'): string {
  let length = 3
  for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1)
  const fence = '`'.repeat(length)
  return `${fence}${language}\n${text}\n${fence}`
}
const metadata = (value: unknown) => literal(JSON.stringify(value, null, 2), 'json')

function decisionMarkdown(data: DecisionPackage): string {
  const { configuration, discussion, conclusion, hostSummary, ...meeting } = data.meeting
  const lines = ['# Refra 已闭会议完整决策包', '', '## 会议信息', metadata({ readAt: data.readAt, ...meeting }),
    '', '## 会议配置', metadata(configuration), '', '## 会议结论',
    conclusion ? metadata(conclusion) : '服务未返回正式结论。']
  if (discussion) lines.push('当前候选引用：', metadata({ roundId: discussion.roundId,
    candidateId: discussion.candidate.candidateId, candidateRevision: discussion.candidate.revision }))
  lines.push('', '## 候选方案')
  if (!data.rounds.length) lines.push('没有正式候选轮次。')
  for (const item of data.rounds) {
    const { round, scopeConfirmation, ...state } = item
    const { candidate, ...limits } = round
    const { text, ...reference } = candidate
    lines.push('', `### 第 ${round.roundNumber} 轮 · 候选第 ${candidate.revision} 版`,
      metadata({ ...limits, candidate: reference, ...state }), '评审范围：', literal(scopeConfirmation), '候选原文：', literal(text))
  }
  lines.push('', '## 全部正式发言', '成员建议保留为建议，不代表执行承诺，也不表示异议已解决。')
  if (!data.statements.length) lines.push('没有正式发言。')
  for (const [index, statement] of data.statements.entries()) {
    const { text, suggestion, ...source } = statement
    const kind = statement.kind === 'proposal' ? '首轮提案' : statement.kind === 'discussion' ? '讨论表态' : '追问回答（不投票）'
    lines.push('', `### 发言 ${index + 1} · ${kind}`, metadata(source), '正文：', literal(text))
    if (suggestion !== undefined) lines.push('成员建议：', literal(suggestion))
  }
  lines.push('', '## 全部追问', '回答正文保留在“全部正式发言”中，使用 answerStatementId 关联。提醒为读取时的运行状态，不是决策材料修订。')
  if (!data.followups.length) lines.push('没有追问记录。')
  for (const [index, followup] of data.followups.entries()) {
    const { question, ...source } = followup
    lines.push('', `### 追问 ${index + 1}`, metadata(source), '问题原文：', literal(question))
    if (!followup.answerStatementId) lines.push('本条追问没有正式回答记录；状态和原因见上方记录。')
  }
  lines.push('', '## 原主持总结', '主持整理，非成员表态。', hostSummary === undefined ? '未保存原主持总结。' : literal(hostSummary), '')
  return lines.join('\n\n')
}
