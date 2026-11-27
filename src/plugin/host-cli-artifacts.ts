import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProposalWork } from '../shared/plugin-contract.ts'
import { plainDirectory, validId } from './host-protocol.ts'
import type { Directories } from './host-protocol.ts'

export type ArtifactRequest = { operation: 'artifact'; meetingId: string; attemptId?: string; kind: 'candidate' | 'summary' | 'stdout' | 'stderr' }

async function materialDirectory(dirs: Directories, meetingId: string, attemptId?: string) {
  if (!validId(meetingId) || (attemptId !== undefined && !validId(attemptId))) throw new Error('材料需要合法的会议与尝试标识。')
  const artifacts = await plainDirectory(join(dirs.state, 'artifacts'), true)
  const meeting = await plainDirectory(join(artifacts, meetingId), true)
  const group = await plainDirectory(join(meeting, attemptId === undefined ? 'materials' : 'attempts'), true)
  return plainDirectory(join(group, attemptId ?? randomUUID()), true)
}

export async function writeClaimArtifacts(dirs: Directories, work: ProposalWork): Promise<ProposalWork> {
  const directory = await materialDirectory(dirs, work.meetingId, work.attemptId)
  const artifacts = { specPath: join(directory, 'spec.txt'), stdoutPath: join(directory, 'stdout.txt'),
    stderrPath: join(directory, 'stderr.txt'), summaryPath: join(directory, 'summary.txt') }
  await writeFile(artifacts.specPath, work.spec, { flag: 'wx', mode: 0o600 })
  return { ...work, artifacts }
}

export async function writeHostArtifact(dirs: Directories, request: ArtifactRequest): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const value of process.stdin) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value)
    size += chunk.length
    if (size > 64 * 1024) throw new Error('材料超过 64 KiB；未写入，不截断。')
    chunks.push(chunk)
  }
  const content = Buffer.concat(chunks, size)
  if (request.kind === 'candidate' || request.kind === 'summary') {
    const text = content.toString('utf8')
    if (!text.trim() || text.length > 4000) throw new Error('候选与总结需要 1–4000 字符；未写入，不截断。')
  }
  const directory = await materialDirectory(dirs, request.meetingId, request.attemptId)
  const path = join(directory, `${request.kind}.txt`)
  await writeFile(path, content, { flag: 'wx', mode: 0o600 })
  return path
}
