import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { contractVersion } from '../shared/plugin-contract.ts'
import type { HostAction, ProposalWork } from '../shared/plugin-contract.ts'
import { record } from './configuration.ts'
import { currentCoordinatorRun, identifyLocalHost } from './host-identity.ts'
import type { LocalHostIdentity } from './host-identity.ts'
import { resolveCreateHost, resolveRecoveryHost } from './host-bootstrap.ts'
import { parseHostArguments, usage } from './host-cli-commands.ts'
import { writeClaimArtifacts, writeHostArtifact } from './host-cli-artifacts.ts'
import { queryIntegrationResult } from './integration-resources.ts'
import { deliveryName, isMissing, listDeliveries, parseCommand, publishDelivery, readDelivery, takeGrant } from './host-protocol.ts'
import type { Directories, HostCommand, ReceiptEnvelope } from './host-protocol.ts'
import { failure } from './meeting-store.ts'
import { applicationDirectories, readApplicationRuntime } from './application-runtime.ts'

async function readReceipt(directory: string, filename: string, commandId: string): Promise<ReceiptEnvelope | null> {
  try {
    const value = record(await readDelivery(directory, filename)), result = record(value?.result)
    if (value?.commandId !== commandId || result?.contractVersion !== contractVersion || typeof result.ok !== 'boolean') throw new Error('回执标识或协议版本无效。')
    return value as ReceiptEnvelope
  } catch (error) { if (!isMissing(error)) throw error; return null }
}
function print(receipt: ReceiptEnvelope, work?: ProposalWork) {
  const result = receipt.result.ok && receipt.result.value.state === 'claimed'
    ? { ...receipt.result, value: { state: 'claimed', attemptId: receipt.result.value.attemptId, executionGranted: !!work, ...(work ? { work } : {}) } }
    : receipt.result
  console.log(JSON.stringify({ commandId: receipt.commandId, result }))
  if (!receipt.result.ok) process.exitCode = receipt.result.error.code === 'receipt_pending' ? 2 : 1
}
const pending = (commandId: string, detail = ''): ReceiptEnvelope => ({ commandId, result: failure('receipt_pending', `尚未确认原回执；请保留 commandId 核对，不要盲重发。${detail}`) })
const preparationId = (commandId: string) => `prepare-${createHash('sha256').update(commandId).digest('hex').slice(0, 56)}`
async function exchange(dirs: Directories, delivery: HostCommand): Promise<{ receipt: ReceiptEnvelope; fresh: boolean }> {
  const filename = deliveryName(delivery), previous = await readReceipt(dirs.receipts, filename, delivery.commandId)
  if (previous) return { receipt: previous, fresh: false }
  await publishDelivery(dirs.inbox, filename, delivery)
  const deadline = Date.now() + 12_000
  while (Date.now() < deadline) {
    const response = await readReceipt(dirs.receipts, filename, delivery.commandId)
    if (response) return { receipt: response, fresh: true }
    await delay(50)
  }
  return { receipt: pending(delivery.commandId), fresh: false }
}

async function main(argv: string[]) {
  if (!argv.length || argv[0] === '--help' || argv[0] === 'help') { console.log(usage); return }
  if (argv[0] !== '--application') throw new Error('唯一入口需要 --application 和安装上下文；不会降级项目协议。')
  const [operation, ...args] = argv.slice(1)
  if (operation === '--help' || operation === 'help') { console.log(usage); return }
  const { commandId, action } = await parseHostArguments(operation, args)
  const runtime = await readApplicationRuntime(process.env.ORCA_REFRA_CONTEXT)
  const query = async (args: string[]) => {
    try { return await queryIntegrationResult(process.env, args) } catch (error) {
      const cause = record(error)
      if (typeof cause?.stdout === 'string') {
        try {
          const id = record(record(record(JSON.parse(cause.stdout))?.error)?.data)?.orchestrationRequestId
          if (typeof id === 'string') Object.assign(error as object, { requestId: id })
        } catch { /* No usable Orca request receipt. */ }
      }
      throw error
    }
  }
  const origin = await identifyLocalHost(process.env.ORCA_TERMINAL_HANDLE, query)
  const dirs = await applicationDirectories(runtime, origin, action !== 'receipt')
  if (!dirs) { print(pending(commandId)); return }
  if (action === 'receipt') {
    const all = await listDeliveries(dirs.receipts)
    const originals = all.filter(name => name.startsWith(`${commandId}.`))
    const names = originals.length ? originals : all.filter(name => name.startsWith(`${preparationId(commandId)}.`))
    if (names.length > 1) { print({ commandId, result: failure('command_id_conflict', '同一 commandId 有多个回执。') }); return }
    const receipt = names.length ? await readReceipt(dirs.receipts, names[0]!, originals.length ? commandId : preparationId(commandId)) : null
    print(receipt ? { ...receipt, commandId } : pending(commandId))
    return
  }
  if (action.operation === 'artifact') {
    const path = await writeHostArtifact(dirs, action)
    console.log(JSON.stringify({ commandId, path }))
    return
  }
  const command = (actor: LocalHostIdentity & { runId?: string }, action: HostAction, id = commandId): HostCommand => {
    const parsed = parseCommand({ protocolVersion: contractVersion, commandId: id, issuedAt: Date.now(), actor, action,
      runtime: { installationId: runtime.installationId, profileId: runtime.profileId } })
    if (!parsed) throw new Error('命令字段不符合主持协议；未提交。')
    return parsed
  }
  let bootstrapFailure: ReceiptEnvelope | undefined
  try {
    const reserve = async (prepare: HostAction) => {
      const { receipt } = await exchange(dirs, command(origin, prepare, preparationId(commandId)))
      if (!receipt.result.ok || receipt.result.value.state !== 'bootstrap_granted') {
        bootstrapFailure = { ...receipt, commandId }
        throw new Error('Run 引导未获授权。')
      }
      if (!await takeGrant(dirs.receipts, receipt.result.value.grantId)) throw new Error('Run 引导已使用，结果尚未确认；请核对原 run-current，不重新创建。')
    }
    const actor = action.operation === 'create' ? await resolveCreateHost(origin, action.requestId, query,
      () => reserve({ ...action, operation: 'prepare-create' }))
      : action.operation === 'recover-host' ? await resolveRecoveryHost(origin, action, query,
        () => reserve({ ...action, operation: 'prepare-recover' }))
      : action.operation === 'configuration' ? origin
      : { ...origin, runId: (await currentCoordinatorRun(origin.handle, query))?.id }
    const delivery = command(actor, action)
    const claim = action.operation === 'claim' || action.operation === 'claim-followup'
    const direct = !claim || await takeGrant(dirs.receipts, `claim-${createHash('sha256').update(commandId).digest('hex').slice(0, 58)}`)
    const { receipt, fresh } = await exchange(dirs, delivery)
    const work = direct && fresh && claim && receipt.result.ok
      && receipt.result.value.state === 'claimed' && receipt.grant && await takeGrant(dirs.receipts, receipt.grant.attemptId)
      ? await writeClaimArtifacts(dirs, receipt.grant) : undefined
    print(receipt, work)
  } catch (error) {
    print(bootstrapFailure ?? pending(commandId, error instanceof Error ? error.message : String(error)))
  }
}
try { await main(process.argv.slice(2)) } catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
