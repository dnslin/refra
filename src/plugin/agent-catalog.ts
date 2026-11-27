import type { AvailableAgent, AvailableAgents } from '../shared/plugin-contract.ts'
import { isAgentId, record } from './configuration.ts'
import type { OrcaQuery } from './host-identity.ts'

// `agents.list` is about running sessions. Orca CLI's `agent installed` is the local launch catalog.
export async function readAgentCatalog(query: OrcaQuery): Promise<AvailableAgents> {
  let response: unknown
  try {
    response = await query(['agent', 'installed'])
  } catch (error) {
    // CLI diagnostics can contain local paths or raw output; don't forward either to the panel or logs.
    throw new Error('无法执行 Orca agent installed 或读取其结果。', { cause: error })
  }
  const rows = record(response)?.agents
  if (!Array.isArray(rows)) throw new Error('Orca Agent 目录没有返回 agents 列表。')
  const agents: AvailableAgent[] = []
  const seen = new Set<string>()
  for (const [index, item] of rows.entries()) {
    const row = record(item)
    if (!row || !isAgentId(row.id) || typeof row.name !== 'string' || !row.name.trim() || typeof row.default !== 'boolean') {
      throw new Error(`Orca Agent 目录第 ${index + 1} 项格式无效。`)
    }
    if (seen.has(row.id)) throw new Error(`Orca Agent 目录第 ${index + 1} 项的标识重复。`)
    seen.add(row.id)
    agents.push({ id: row.id, name: row.name, default: row.default })
  }
  return { agents }
}
