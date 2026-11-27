import { discussionRoundRange } from '../shared/plugin-contract.ts'
import type { FieldError, PreparationConfiguration, PreparationSeat, ProjectIdentity } from '../shared/plugin-contract.ts'

export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

export function identity(value: unknown): ProjectIdentity | undefined {
  const item = record(value)
  if (item && typeof item.hostId === 'string' && item.hostId.trim()
    && typeof item.projectId === 'string' && item.projectId.trim()
    && typeof item.workspaceId === 'string' && item.workspaceId.trim()) {
    return { hostId: item.hostId, projectId: item.projectId, workspaceId: item.workspaceId }
  }
}

export function validRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isAgentId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/[\s\p{Cc}]/u.test(value)
}

// Existing records can contain an empty role written before the save requirement was added.
export function parseConfiguration(input: unknown, { requireRole = false } = {}): { configuration: PreparationConfiguration } | { fields: FieldError[] } {
  const fields: FieldError[] = []
  const source = record(input)
  if (!source) return { fields: [{ field: 'configuration', code: 'invalid', message: '配置必须是对象。' }] }
  const text = (value: unknown, field: string, label: string, max: number, required = false): string => {
    if (typeof value !== 'string') {
      fields.push({ field, code: 'invalid', message: `${label}必须是文本。` })
      return ''
    }
    if (required && !value.trim()) fields.push({ field, code: 'required', message: `请输入${label}。` })
    else if (value.length > max) fields.push({ field, code: 'too_long', message: `${label}不能超过 ${max} 个字符单位。` })
    return value
  }
  const topic = text(source.topic, 'topic', '议题', 512, true)
  const constraints = text(source.constraints, 'constraints', '约束', 4096)
  const maxDiscussionRounds = source.maxDiscussionRounds
  const validRoundLimit = typeof maxDiscussionRounds === 'number' && Number.isInteger(maxDiscussionRounds)
    && maxDiscussionRounds >= discussionRoundRange.min && maxDiscussionRounds <= discussionRoundRange.max
  if (maxDiscussionRounds !== undefined && !validRoundLimit) {
    fields.push({ field: 'maxDiscussionRounds', code: 'invalid', message: '最多交叉讨论轮数须为 1 至 10 的整数。' })
  }
  const seats: PreparationSeat[] = []
  if (!Array.isArray(source.seats)) fields.push({ field: 'seats', code: 'invalid', message: '席位必须是列表。' })
  else if (source.seats.length < 2) fields.push({ field: 'seats', code: 'too_few', message: '至少配置两个席位。' })
  else if (source.seats.length > 12) fields.push({ field: 'seats', code: 'too_many', message: '准备配置最多容纳 12 个席位。' })
  else {
    const ids = new Set<string>()
    for (const [index, item] of source.seats.entries()) {
      const seat = record(item)
      const field = `seats.${index}`
      if (!seat) {
        fields.push({ field, code: 'invalid', message: '席位必须是对象。' })
        continue
      }
      const { agent, seatId } = seat
      const displayName = text(seat.displayName, `${field}.displayName`, '席位名称', 80, true)
      const role = text(seat.role, `${field}.role`, '角色说明', 1024, requireRole)
      if (typeof seatId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(seatId)) {
        fields.push({ field: `${field}.seatId`, code: 'invalid', message: '席位标识须为 1–64 个字母、数字、短横线或下划线。' })
        continue
      }
      if (ids.has(seatId)) fields.push({ field: `${field}.seatId`, code: 'duplicate', message: '席位标识不能重复。' })
      ids.add(seatId)
      if (!isAgentId(agent)) fields.push({ field: `${field}.agent`, code: 'invalid', message: 'Agent 标识无效。' })
      else seats.push({ seatId, displayName, agent, role })
    }
  }
  return fields.length ? { fields } : { configuration: { topic, constraints, seats, ...(validRoundLimit ? { maxDiscussionRounds } : {}) } }
}
