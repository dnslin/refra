import { randomUUID } from 'node:crypto'
import { link, mkdtemp, open, readdir, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { readInstalledApplication } from './application-runtime.ts'
import type { ApplicationRuntime } from './application-runtime.ts'
import { plainDirectory, isMissing } from './host-protocol.ts'
import { contentHash, integrationFileByteLimit, integrationOwner, ownerFilename, parseOwner, readLocalInstance, readOwnedFile } from './skill-entry.ts'
import type { EntryMetadata, FileSnapshot, OwnerRecord, StatusQuery } from './skill-entry.ts'
import { observeRuntimeProcess } from './runtime-liveness.ts'
import type { SignalProcess } from './runtime-liveness.ts'

export type InstallationInput = {
  home: string | undefined
  projects: { roots: string[]; truncated: boolean }
  workspaces: { roots: string[]; truncated: boolean }
  queryStatus: StatusQuery
  signalProcess?: SignalProcess
  resources: { clientCommand: string[]; entryCommand: string[]; skillTemplate?: string }
}
type PlannedFile = { path: string; content: string; previous?: FileSnapshot }
type Target = { directory: string; hosts: string[]; files: PlannedFile[]; owner?: OwnerRecord }
export type InstallationPlan = {
  operation: 'install' | 'remove'
  scope: 'user-current-local-instance'
  input: InstallationInput
  identity: Pick<ApplicationRuntime, 'version' | 'installationId' | 'profileId'>
  runtime: ApplicationRuntime
  runtimeId: string
  appPid: number
  persistedIdentity: boolean
  directories: string[]
  transientPaths: string[]
  targets: Target[]
  changes: { path: string; action: 'create' | 'update' }[]
  conflicts: string[]
  removalConflicts: string[]
}
const claimName = '.refra-installing'
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
export const skillTemplate = `---
name: refra
description: 在当前 Orca 原终端读取已保存Refra配置、按明确批准主持提案与交叉讨论、处理定向追问、停止闭会、核对历史或原ID未知回执时使用。工程派工与保存配置不发起会议。
---

# 原终端Refra主持

## 入口与授权

只使用本技能目录 install.json 的 launcherArgv 数组。用原终端的程序执行工具按数组调用并追加业务参数；禁止把议题、确认文字、路径或成员内容拼进 shell。保留原终端的完整环境。程序核验当前 Orca 本机实例、终端实例、本地主工作区和协调者 Run；不要传 --from、project、profile 或应用上下文覆盖，不向用户索要技术 ID、路径或手工 bind。

用户级安装只需一次。保存准备配置不是开会。工程开发、测试、安装预检、读取本技能、configuration 或 help 均不授权创建会议、创建 Run、领取工作或调用成员。只有用户明确要求主持会议才进入建会步骤；真实成员调用还须下述当次确认。

缺安装、实例冲突、权限不足或入口不可达时报告原错误。不要复制 HOST、查找项目旧协议、写业务项目或运行归档流程。命令与参数细节由 launcherArgv 追加 --help 读取；主持自行执行，不让用户填写命令模板。

所有会议材料、spec、候选、派发 stdout/stderr、总结与回执只落应用目录。即使成员共享业务工作区，也不得往项目创建临时 receipts、spec、summary、技能或数据库。程序返回的绝对路径是本次材料位置，不是用户填写字段。

## 1. 确认当次配置并创建

执行 configuration，读取 result.value.revision 与 configuration。未准备时请用户在侧栏保存议题、约束和至少两个席位。用自然语言列出这次的确切 revision、议题、约束、全体席位与角色、最多讨论轮数、整场成员调用总额和同时在途上限，取得明确批准后才 create。独立提案不占讨论轮数；默认最多 3 轮，合法 1–10。版本冲突必须重读并重确认，不悄换 revision。

创建参数为 create、--revision、已确认版本、--request-id、该次唯一意图ID、--call-limit、已批准总次数、--concurrency-limit、已批准并发数。另加 --command-id 固定此次提交ID。只有明确批准定向追问且有总额度时才加 --allow-followups；额度共同覆盖提案、讨论和追问。未批准调用可省略额度创建，但不领取成员工作。至少给首轮每席保留一次调用。

create 自动关联原主持；已有可核验 Run 就复用，否则由内部 prepare-create 一次引导原终端 Run。prepare-create/prepare-recover 不是外部命令，也不是额外会议授权。成功以真实返回的 meetingId、inputVersion、席位和预算为准。

## 2. 独立提案与真实 Orca 派发

对 waiting 席位调用 claim，携带 --meeting-id、--input-version、--seat-id、--request-id 与固定 --command-id。每次执行前检查用户是否已叫停。只有这次调用直接成功返回 result.value.executionGranted=true 及 work，才执行一次该工作；已领取、receipt、重放、超时、unknown 或仅有 spec 文件都没有执行授权。不要换 ID 或重新 claim 绕过丢失授权。

程序已把 work.spec 原样写到 work.artifacts.specPath。使用 work.agent、work.dispatchName 与该绝对 specPath，原样构造 Orca 参数数组：

[
  "orchestration", "worker-start", "--environment", "local", "--worktree", "current",
  "--agent", work.agent, "--task-title", work.dispatchName,
  "--spec-file", work.artifacts.specPath, "--json", "--full"
]

使用原终端对应的 Orca 可执行程序与完整环境，通过 shell=false 的子进程实际执行此数组。每个 work 只启动一次新的成员终端，不借用工程 worker、既有终端或别的席位材料。按批准并发控制在途；CLI 自身不会启动成员。独立提案不追加任何同伴提案；共享工作区不是文件读取沙箱。

执行前以排他新建方式（例如 open 的 wx）打开 work.artifacts.stdoutPath/stderrPath，把真实子进程两个输出流直接写入对应文件。保留真实退出码；信号、超时或退出码未取到时为 unknown。文件创建失败就不启动成员，记录原授权丢失事实，不重新领取。输出写入失败或派发回执不完整时保留 unknown，不伪造成功、不截断回执。

随后调用 dispatch，携带 work 的 --meeting-id、--input-version、--seat-id、--attempt-id，以及 --exit-code 实际退出码（不明为 unknown）、--stdout 绝对stdoutPath、--stderr 绝对stderrPath。缺失输出文件可以省略对应参数，不能填假内容。dispatched 仅代表派发已核验，不是成员已经回答。unknown 时停止新增领取；只用原 attempt 登记后来取得的真实证据，不再 worker-start。

仅收到这个成员的真实 worker_done 后，取 Orca 原信中的真实 messageId、taskId、dispatchId，调用 report 并带原工作范围。服务从原 Run 邮箱核对原信与派发事实；不得编造 task/dispatch/message、代写成员答案或把工具接收回执当成完成。查不到原信就报告待核对。status 到 proposals_complete 仅是独立提案收齐，还不是共识或闭会。

## 3. 有版本的交叉讨论

首轮收齐后先处理可领取的定向追问。通过 statements 的 --after 和 statement 的 --offset 读取完整发言与真实 source ID，不截断材料。拟定候选原文，明确这是待评方案，不是成员的票。

将候选作为 stdin 交给同一 launcherArgv 的 artifact --meeting-id MEETING --kind candidate；从返回 path 取得应用级绝对位置。artifact 不启动 Run、不领取额度，也不接受输出路径。不要先把候选写到项目。

每轮调用 open-discussion，带 --meeting-id、--input-version、--authorization-id、--allocate-call-limit、--concurrency-limit、--confirm-scope、--candidate 返回路径、--sources 逗号分隔的来源ID。--allocate-call-limit 从已批准未使用总额度划拨，不增加总额。只有用户明确批准新增次数才加 --additional-call-limit；原批准只限首轮时先确认讨论范围。每轮不得突破冻结的轮数上限，不覆盖原配置、原提案或旧候选。

从 discussion 回执读取 roundId 及 candidate 的 id/revision。本轮 claim、dispatch、report 都带完整 --round-id、--candidate-id、--candidate-revision；工作包与引用原样传递，不使用上一轮材料。按第2节实际派发并登记。成员须针对这一精确候选修订明确 endorse/object/abstain，并给理由与可选建议；建议不自动修改候选或形成新票。

至少两席，只有全体在场席位明确认可同一精确修订才是 consensus。两赞成一反对、弃权或缺票都不是共识。反对/弃权形成 disagreement，缺报告仍未完成。status 以保存结论为准；达到轮数上限仍有分歧就按分歧收口，共识后不再开轮，不把多数意见改称共识。

## 4. 定向追问只回答一个目标

收到Refra提醒或每次继续派发/开轮前，用 claim-followup --meeting-id MEETING --command-id 固定ID 检查待答项。提醒只带标识，不是工作包、唤醒证明或额度。no_work 就不派发。首轮盲提尚未收齐或已有本批在途时先处理原任务，不向首轮泄漏引用材料。

仅在这次直接获得 executionGranted=true 时按第2节执行 work；只启动 work 指定的单一席位。dispatch/report 额外带 work.followup 的 --followup-request-id 与 --reference-statement-id；存在 work.followup.candidate 时，再带其 --round-id、--candidate-id、--candidate-revision。这是回答上下文，不是投票，也不让其他成员重答。成员按 work.spec 的 followup 格式返回真实回答；新发言关联原引用，不重写原发言、不计共识。

登记真实回答后再检查下一项。sent、unknown、dispatched、answered 是不同事实；提醒发出不代表主持已执行。提醒或派发未知都不重发。未决追问阻止发布结论与闭会，不能替成员宣布回答或失败。

## 5. 停止、闭会与历史

用户叫停时立即 stop --meeting-id MEETING，不再消费已发工作包或开启新调用。stop 阻止后续领取并取消尚未领取的追问，但不会替 Orca 取消已经在途的成员；对应真实回报仍须登记。

根据保存结论与原文闭会。总结用 artifact --meeting-id MEETING --kind summary 从 stdin 写入应用目录；零成员、无 attempt 时同样支持。将返回 path 作为 close --meeting-id MEETING --summary PATH 的参数，也可省略总结。总结不能替票或改变结论。尚可派发时先 stop；未知、在途或未决追问必须先核对事实，不能强关。

成功后用 history --meeting-id MEETING 及 statements/statement 核对新历史；旧轮可加 --round-id。已闭历史不重开，不读取、迁移或删除旧磁盘协议数据。

## 未知结果与窄恢复

任意提交未知时保留原 commandId，用同一 launcherArgv 追加 receipt、--command-id、原ID 只读核对。receipt 永远不重新授予工作。子进程未知会同时保留原ID、已取得的部分 stdout/stderr 与失败原因，不从部分输出推定成功，不换 ID 重发。材料写失败也已消耗一次领取，不自动补授。

Run 引导未知时先在同一原终端只读核对 run-current --full；错误含 Orca 请求ID时可用 request-show --request 原ID。找不到确切同一次 Run 就停止，不手工 run-create/run-use 绕过。已确认后仅继续原意图与原参数。

只有用户明确要求当前对话接续，才使用 recover-host；从当前状态和原 Orca 事实取得 meeting、旧 owner/run 与确认依据，不让用户填写ID。参数为 --meeting-id、--request-id、--expected-owner、--expected-run、--confirm-recovery。仅支持操作者明确关闭旧终端、旧 Run 无协调者、首轮全部入库、无讨论授权及任何追问/提醒和未决尝试的既有窄窗口。活跃、断联或未知都不能绕过。恢复只换主持，不增加预算、不重做提案、不自动派发；失败保留原事实并报告。
`

function contains(root: string, path: string): boolean {
  const part = relative(root, path)
  return part === '' || (!isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`))
}

async function prospective(path: string): Promise<string> {
  if (!isAbsolute(path)) throw new Error(`用户级目录必须绝对：${path}`)
  try { return await realpath(path) } catch (error) {
    if (!isMissing(error)) throw error
    return join(await prospective(dirname(path)), basename(path))
  }
}

async function missingDirectories(path: string): Promise<string[]> {
  try { await plainDirectory(path, false); return [] } catch (error) {
    if (!isMissing(error)) throw error
    return [...await missingDirectories(dirname(path)), path]
  }
}

function same(a: FileSnapshot | undefined, b: FileSnapshot | undefined): boolean {
  return a === undefined ? b === undefined : !!b && a.sha === b.sha && a.mtime === b.mtime && a.inode === b.inode
}

async function makePlan(input: InstallationInput, candidate?: InstallationPlan['identity'], heldClaim = false, operation: InstallationPlan['operation'] = 'install'): Promise<InstallationPlan> {
  if (!input.home || !isAbsolute(input.home)) throw new Error('缺少绝对 HOME；不回退当前项目或系统默认 HOME。')
  if (input.projects.truncated !== false || input.workspaces.truncated !== false) throw new Error('项目/工作区根列表不完整；拒绝生成写入计划。')
  const home = await realpath(input.home)
  await plainDirectory(home, false)
  const roots = await Promise.all([...input.projects.roots, ...input.workspaces.roots].map(async root => {
    if (!isAbsolute(root)) throw new Error('已登记项目/工作区缺少规范根。')
    const canonical = await realpath(root)
    await plainDirectory(canonical, false)
    return canonical
  }))
  if (roots.some(root => contains(root, home))) throw new Error('HOME 位于已登记项目/工作区内。')
  const app = await prospective(join(home, '.local', 'state', 'orca-refra'))
  const skill = await prospective(join(home, '.agents', 'skills', 'refra'))
  if (contains(app, skill) || contains(skill, app)) throw new Error(`应用根与技能目标重叠：${skill}`)
  const selected = new Map([[app, ['application']], [skill, ['agents-shared']]])
  for (const target of selected.keys()) {
    if (roots.some(root => contains(root, target) || contains(target, root))) throw new Error(`用户级目标与已登记项目/工作区重叠：${target}`)
  }
  for (const command of [input.resources.clientCommand, input.resources.entryCommand]) {
    if (command.length < 2 || command.length > 60 || !command.every(part => typeof part === 'string' && part.length > 0 && part.length <= 4096 && !part.includes('\0'))
      || !isAbsolute(command[0]!) || !isAbsolute(command.at(-1)!)) throw new Error('包资源需要程序提供的绝对运行时/脚本 argv。')
  }
  let stored: ApplicationRuntime | undefined
  let removalOwner: OwnerRecord | undefined
  if (operation === 'remove') {
    const marker = await readOwnedFile(join(app, ownerFilename))
    if (!marker) throw new Error('没有本组件 owned 应用根；不能生成移除计划。')
    removalOwner = parseOwner(marker.text)
    try { stored = await readInstalledApplication(app) } catch (error) {
      // Only removal can use existing ownership to locate retained history; it never repairs or enables an application identity.
      if (!(error instanceof SyntaxError)) throw error
    }
    if (!stored && !await readOwnedFile(join(app, 'application.json'))) throw new Error('owned 应用缺少 application.json；不能确认移除范围。')
  } else stored = await readInstalledApplication(app)
  // A first-install plan holds only an unpublished candidate; application.json remains the sole runnable identity.
  const identity = stored ? { version: 1 as const, installationId: stored.installationId, profileId: stored.profileId }
    : removalOwner ? { version: 1 as const, installationId: removalOwner.installationId, profileId: removalOwner.profileId }
      : candidate ?? { version: 1 as const, installationId: randomUUID(), profileId: randomUUID() }
  const { runtimeId, appPid } = await readLocalInstance(input.queryStatus)
  const runtime: ApplicationRuntime = { version: 1, installationRoot: app, installationId: identity.installationId, profileId: identity.profileId, metadataPath: join(app, 'application.json') }
  const entry: EntryMetadata = { version: 2, installationId: identity.installationId, profileId: identity.profileId, runtimeId, appPid, contextPath: runtime.metadataPath,
    clientArgv: [...input.resources.clientCommand, '--application'], launcherArgv: [...input.resources.entryCommand, join(app, 'entry.json')] }
  const context = { version: 1, installationRoot: app, installationId: identity.installationId, profileId: identity.profileId }
  const conflicts: string[] = [], removalConflicts: string[] = [], targets: Target[] = [], directories: string[] = []
  const blockingConflict = (message: string) => { conflicts.push(message); removalConflicts.push(message) }
  for (const [directory, hosts] of selected) {
    const contents: Record<string, string> = hosts.includes('application') ? { 'application.json': json(context), 'entry.json': json(entry) } : { 'SKILL.md': input.resources.skillTemplate ?? skillTemplate, 'install.json': json(entry) }
    const files: PlannedFile[] = []
    let owner: OwnerRecord | undefined, marker: FileSnapshot | undefined
    try {
      directories.push(...await missingDirectories(directory), directory)
      const existing = (await readdir(directory).catch((error): string[] => { if (isMissing(error)) return []; throw error }))
        .filter(name => !(heldClaim && directory === app && name === claimName))
      if (existing.includes(claimName)) blockingConflict(`发布占用/中断记录尚在；未判断其进程仍运行：${join(directory, claimName)}`)
      marker = await readOwnedFile(join(directory, ownerFilename))
      if (marker) {
        owner = parseOwner(marker.text)
        if (!stored && operation === 'install') blockingConflict(`既有 owned 安装缺少应用身份文件 application.json：${directory}`)
        if (owner.installationId !== identity.installationId || owner.profileId !== identity.profileId) blockingConflict(`目录属于另一个组件身份：${directory}`)
        if (owner.runtimeId !== null && (owner.runtimeId !== runtimeId || owner.appPid !== appPid)) {
          if (owner.runtimeId === runtimeId || owner.appPid === appPid) blockingConflict(`实例/PID 变化无法证明旧应用已退出：${directory}`)
          else {
            const previous = observeRuntimeProcess(owner.appPid!, input.signalProcess)
            if (previous.state !== 'gone') blockingConflict(`旧实例仍存活或状态 unknown（${previous.reason ?? previous.state}），拒绝覆盖：${directory}`)
          }
        }
        for (const [name, hash] of Object.entries(owner.files)) {
          const current = await readOwnedFile(join(directory, name))
          if (!(name in contents)) blockingConflict(`owned 文件清单不合规：${join(directory, name)}`)
          else if (current && current.sha !== hash && current.sha !== contentHash(contents[name]!)) conflicts.push(`owned 文件被用户修改：${join(directory, name)}`)
        }
      } else if (existing.length && !(directory === app && stored)) blockingConflict(`非空外来目录没有本组件 owner marker：${directory}`)
      for (const [name, content] of Object.entries(contents)) {
        const path = join(directory, name), previous = await readOwnedFile(path)
        if (previous && !owner?.files[name] && !(stored && path === stored.metadataPath)) blockingConflict(`外来同名文件不属于本组件：${path}`)
        files.push({ path, content, previous })
      }
    } catch (error) {
      blockingConflict(`${directory}：${error instanceof Error ? error.message : String(error)}`)
    }
    const next: OwnerRecord = { version: 2, owner: integrationOwner, installationId: identity.installationId, profileId: identity.profileId, runtimeId, appPid,
      files: Object.fromEntries(Object.entries(contents).map(([name, content]) => [name, contentHash(content)])) }
    files.push({ path: join(directory, ownerFilename), content: json(next), previous: marker })
    for (const file of files) {
      const bytes = Buffer.byteLength(file.content, 'utf8')
      if (bytes > integrationFileByteLimit) conflicts.push(`生成文件超过 ${integrationFileByteLimit} UTF-8 字节：${file.path}（${bytes} 字节）`)
    }
    targets.push({ directory, hosts, files, owner })
  }
  return { operation, scope: 'user-current-local-instance', input, identity, runtime, runtimeId, appPid, persistedIdentity: stored !== undefined, directories: [...new Set(directories)], targets, conflicts, removalConflicts,
    transientPaths: [join(app, claimName), ...targets.map(target => join(target.directory, '.refra-preserved-*'))],
    changes: targets.flatMap(target => target.files.filter(file => operation === 'remove'
      ? file.path !== runtime.metadataPath && basename(file.path) !== ownerFilename && !!file.previous && file.previous.sha === target.owner?.files[basename(file.path)]
      : file.previous?.sha !== contentHash(file.content))
      .map(file => ({ path: file.path, action: file.previous ? 'update' as const : 'create' as const }))) }
}

export async function planUserInstallation(input: InstallationInput, candidate?: InstallationPlan['identity']): Promise<InstallationPlan> {
  return makePlan(input, candidate)
}

export async function planUserRemoval(input: InstallationInput): Promise<InstallationPlan> {
  return makePlan(input, undefined, false, 'remove')
}

/** Never rename over a published destination. Captured versions remain available, including late edits through old file descriptors. */
async function publish(path: string, content: string | undefined, previous: FileSnapshot | undefined, changed: string[], preserved: string[]) {
  const current = await readOwnedFile(path)
  if (!same(previous, current)) throw new Error(`批准后文件变化，未覆盖：${path}`)
  if (content !== undefined && current?.sha === contentHash(content)) return
  if (!current && content === undefined) return
  const stage = await mkdtemp(join(dirname(path), '.refra-preserved-'))
  const incoming = join(stage, 'incoming'), captured = join(stage, 'previous')
  if (content !== undefined) await writeFile(incoming, content, { flag: 'wx', mode: 0o600 })
  if (current) {
    await rename(path, captured)
    preserved.push(captured)
    if (!same(current, await readOwnedFile(captured))) {
      try { await link(captured, path) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
      throw new Error(`捕获到并发修改，原文件已保留：${captured}`)
    }
  }
  if (content !== undefined) {
    try { await link(incoming, path) } catch (cause) {
      throw new Error(`不替换发布失败；外来目标和捕获版本均保留：${path}；${stage}`, { cause })
    }
    await unlink(incoming)
  }
  if (!current) await rmdir(stage)
  changed.push(path)
}

async function checkPlan(plan: InstallationPlan, heldClaim = false): Promise<InstallationPlan> {
  const current = await makePlan(plan.input, plan.identity, heldClaim, plan.operation)
  if (current.identity.installationId !== plan.identity.installationId || current.identity.profileId !== plan.identity.profileId
    || (plan.persistedIdentity && !current.persistedIdentity) || current.appPid !== plan.appPid
    || current.runtimeId !== plan.runtimeId || JSON.stringify(current.targets.map(target => target.directory)) !== JSON.stringify(plan.targets.map(target => target.directory))) {
    throw new Error('批准后的身份、实例或目标目录变化；请重新生成计划。')
  }
  if (JSON.stringify(current.targets.map(target => target.files.map(file => file.content))) !== JSON.stringify(plan.targets.map(target => target.files.map(file => file.content)))) {
    throw new Error('批准后的包资源或安装内容变化；请重新生成计划。')
  }
  return current
}

async function claim(plan: InstallationPlan, create: boolean): Promise<() => Promise<void>> {
  if (create) for (const directory of plan.directories) await plainDirectory(directory, true)
  else await plainDirectory(plan.runtime.installationRoot, false)
  const path = join(plan.runtime.installationRoot, claimName)
  const file = await open(path, 'wx', 0o600)
  const text = json({ owner: integrationOwner, installationId: plan.identity.installationId, profileId: plan.identity.profileId })
  try { await file.writeFile(text) } finally { await file.close() }
  const snapshot = await readOwnedFile(path)
  return async () => {
    if (!same(snapshot, await readOwnedFile(path))) throw new Error(`发布占用文件被替换，已保留：${path}`)
    await unlink(path)
  }
}

function checkApprovedFiles(plan: InstallationPlan, current: InstallationPlan) {
  for (let target = 0; target < current.targets.length; target++) {
    for (let index = 0; index < current.targets[target]!.files.length; index++) {
      const file = current.targets[target]!.files[index]!, prior = plan.targets[target]!.files[index]!
      if (file.previous?.sha !== contentHash(file.content) && !same(prior.previous, file.previous)) throw new Error(`批准后文件变化：${file.path}`)
    }
  }
}

function checkRefreshOwnership(plan: InstallationPlan) {
  if (!plan.persistedIdentity) throw new Error('自动刷新需要既有持久身份；不会自动安装或重建身份。')
  for (const target of plan.targets) {
    const owner = target.owner
    if (!owner || owner.runtimeId === null || owner.installationId !== plan.identity.installationId || owner.profileId !== plan.identity.profileId
      || target.files.slice(0, -1).some(file => !owner.files[basename(file.path)])) {
      throw new Error(`自动刷新仅适用于仍启用的 owned 安装；不会新增目标或重新启用已移除接入：${target.directory}`)
    }
  }
}

async function publishInstallation(plan: InstallationPlan, refresh: boolean): Promise<{ runtime: ApplicationRuntime; changed: string[]; preserved: string[] }> {
  if (plan.operation !== 'install') throw new Error('移除计划不能用于安装或启用应用。')
  if (plan.conflicts.length) throw new Error(`安装计划存在冲突：\n${plan.conflicts.join('\n')}`)
  const current = await checkPlan(plan)
  if (current.conflicts.length) throw new Error(`安装计划出现冲突：\n${current.conflicts.join('\n')}`)
  if (refresh) checkRefreshOwnership(current)
  checkApprovedFiles(plan, current)
  if (!current.changes.length) return { runtime: current.runtime, changed: [], preserved: [] }
  const release = await claim(current, true)
  const changed: string[] = [], preserved: string[] = []
  try {
    const locked = await checkPlan(plan, true)
    if (locked.conflicts.length) throw new Error(`发布占用内重新核验冲突：\n${locked.conflicts.join('\n')}`)
    if (refresh) checkRefreshOwnership(locked)
    checkApprovedFiles(plan, locked)
    const runtime = locked.runtime
    const authoritative = await readInstalledApplication(runtime.installationRoot)
    if ((locked.persistedIdentity && !authoritative) || (authoritative &&
      (authoritative.installationId !== runtime.installationId || authoritative.profileId !== runtime.profileId))) {
      throw new Error('批准后的应用身份文件缺失或变化；不会重建身份或改写历史。')
    }
    const authority = locked.targets.flatMap(target => target.files).find(file => file.path === runtime.metadataPath)!
    await publish(authority.path, authority.content, authority.previous, changed, preserved)
    for (const target of locked.targets) {
      const marker = target.files.at(-1)!
      if (!marker.previous) await publish(marker.path, marker.content, undefined, changed, preserved)
      for (const file of target.files.slice(0, -1)) {
        if (file.path !== runtime.metadataPath) await publish(file.path, file.content, file.previous, changed, preserved)
      }
      if (marker.previous) await publish(marker.path, marker.content, marker.previous, changed, preserved)
    }
    return { runtime, changed, preserved }
  } finally { await release() }
}

export async function applyUserInstallation(plan: InstallationPlan, approval: { approved: boolean }): Promise<{ runtime: ApplicationRuntime; changed: string[]; preserved: string[] }> {
  if (approval.approved !== true) throw new Error('用户级文件发布需要调用方显式批准该安装计划。')
  return publishInstallation(plan, false)
}

/** Program-driven refresh of an existing installation; ownership and OS observations, not a takeover flag, authorize route changes. */
export async function refreshUserInstallation(input: InstallationInput): Promise<{ runtime: ApplicationRuntime; changed: string[]; preserved: string[] }> {
  const plan = await makePlan(input)
  checkRefreshOwnership(plan)
  return publishInstallation(plan, true)
}

function checkRemoval(plan: InstallationPlan) {
  const application = plan.targets.find(target => target.hosts.includes('application'))?.owner
  if (plan.operation !== 'remove' || !application || application.installationId !== plan.identity.installationId || application.profileId !== plan.identity.profileId) {
    throw new Error('没有本组件 owned 应用根；不会在外来目录创建移除占用文件。')
  }
  if (plan.removalConflicts.length) throw new Error(`移除计划存在冲突：\n${plan.removalConflicts.join('\n')}`)
}

export async function removeUserInstallation(plan: InstallationPlan, approval: { approved: boolean; beforeRemove?: () => Promise<void> }): Promise<{ removed: string[]; preserved: string[]; issues: { path: string; message: string }[] }> {
  if (approval.approved !== true) throw new Error('移除用户级接入需要调用方显式批准。')
  const current = await checkPlan(plan)
  checkRemoval(current)
  const release = await claim(current, false)
  const removed: string[] = [], preserved: string[] = []
  const issues: { path: string; message: string }[] = []
  try {
    const locked = await checkPlan(plan, true)
    checkRemoval(locked)
    await approval.beforeRemove?.()
    for (const target of locked.targets) {
      if (!target.owner || target.owner.installationId !== plan.identity.installationId || target.owner.profileId !== plan.identity.profileId) {
        preserved.push(target.directory)
        continue
      }
      const remaining: Record<string, string> = {}
      for (const [name, hash] of Object.entries(target.owner.files)) {
        const path = join(target.directory, name)
        if (path === plan.runtime.metadataPath) {
          remaining[name] = hash
          preserved.push(path)
          continue
        }
        let snapshot: FileSnapshot | undefined
        try { snapshot = await readOwnedFile(path) } catch (error) {
          remaining[name] = hash
          preserved.push(path)
          issues.push({ path, message: error instanceof Error ? error.message : String(error) })
          continue
        }
        if (!snapshot) continue
        const approved = plan.targets.find(row => row.directory === target.directory)?.files.find(file => file.path === path)
        const unchanged = approved?.previous ? same(approved.previous, snapshot) : !!approved && contentHash(approved.content) === snapshot.sha
        if (snapshot.sha !== hash || !unchanged) { remaining[name] = hash; preserved.push(path); continue }
        await publish(path, undefined, snapshot, removed, preserved)
      }
      const marker = target.files.at(-1)!
      await publish(marker.path, json({ ...target.owner, runtimeId: null, appPid: null, files: remaining }), marker.previous, [], preserved)
      for (const name of await readdir(target.directory)) {
        if (name !== ownerFilename && name !== claimName && !removed.includes(join(target.directory, name)) && !preserved.includes(join(target.directory, name))) preserved.push(join(target.directory, name))
      }
    }
    return { removed, preserved, issues }
  } finally { await release() }
}
