---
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
