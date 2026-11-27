# 开发、测试与交付

## 工具链

Node.js 24.x（至少24.12）、pnpm 12.4.2；依赖准确版本以package.json与pnpm-lock.yaml为准。单根TypeScript/Vite工程，无额外前端框架或ORM。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm build --isolated
```

类型检查先生成Orca作者类型。隔离构建输出新候选目录；针对实际目录运行 `orca plugin validate <目录> --json` 和 `orca plugin inspect <目录> --json`，不能拿旧dist代替。

普通build/dev会更新dist，已登记开发目录可能自动重载；纯检查使用隔离构建。`pnpm plugin:load`是真实宿主变更，必须明确批准。测试和源码清理不更新当前已安装插件。

## 包结构与权限

正式浏览器入口为index.html → src/plugin-main.ts。包包含manifest、worker.mjs、host-cli.mjs、skill-client.mjs、reminder-runner.mjs、refra-SKILL.md、共享node chunks与assets；无需源码、node_modules或开发服务器。

权限为trusted-worker、workspace:read、storage:own、terminal:send。terminal.create使用terminal:send，没有terminal:create capability。加载权限、具体用户级安装计划和成员调用预算分别批准。

无宿主时正式入口显示不可用，不回退模拟。仓库不保留demo、prototype、历史派工资料或第二套运行时合同；docs只保留产品、架构和本开发文档。

## 测试原则与消融

- 单元及集成测试覆盖身份、安装冲突、用户修改、预算、一次性授权、unknown、严格共识、引用与草稿状态。
- 完整包测试运行真实打包Worker/CLI/client，宿主与模型派发由严格本地替身提供；每场景使用临时HOME、应用根及只读项目。
- mock/fixture或相似测试名称不是删除理由。先核对被测代码是否仍有生产消费者，再做保留/移除对照；必要时在隔离副本注入小型缺陷，观察候选测试是否提供独立保护。
- 删除仅测已移除demo/旧实现的测试；身份、预算、unknown和数据保护断言不能为减少数量被削弱。有限消融不等于全面覆盖率证明。
- 不跳过失败、不降低阈值、不把预期mutation失败记成产品失败；原始日志和退出码保留在Git忽略的本机验证目录。
- `REFRA_TEST_PACKAGE`可指定待测生产包；`REFRA_E2E_EVIDENCE`指定隔离证据目录。不要让测试指向真实用户应用数据。

## 验证范围

下述五任务真实成员证据属于更名前版本，未在Refra中重跑。当前Refra包已另经批准完成正式安装、六文件共享入口启用与原生配置/状态只读验证，isDev=false/running；新配置为空，旧历史保留且未迁移。Refra使用新的插件/技能/应用命名空间，无旧名回退；源码更名本身不等于部署。

Refra首版最终检查：**227/227通过，零失败、零跳过**；类型检查、新随机隔离构建、validate/inspect通过。3条完整包E2E已包含在227项中，并通过REFRA_TEST_PACKAGE测试同一最终产物，不重复计数。

消融前基线237项，删除10条仅覆盖已移除demo实现的测试，保留167条正式后端与60条正式UI测试。原型自身42条历史测试随原型删除，不在根237项基线内。后端两种代表性缺陷（重复划拨已用额度、部分支持冒充共识）在保留候选的22条领域测试中被捕获，移除3条候选后的19条测试却全部通过，因此不删除这些保护；UI三组隔离变异也确认了席位上限、定位竞态和错误投影的代表性独立保护。这是有界实验，不是每条测试独立性的完整证明。

三个工程脚本均有正式消费者，保留构建、开发监听及测试选择/失败传播职责。构建输出移除已废弃HOST/application-service文件的卫生逻辑保留，并在两个独立脏输出副本中验证修前失败、修后通过且未知用户文件不被误删；该实验不计入227项，现有自动包测试只覆盖新输出目录。

本机真实会议验证两席5次成员任务、并发1、一轮交叉：2提案、1定向回答、2常规评审。唯一提醒唤醒原主持，两席认可同一候选修订，服务判共识并闭会。共识只是讨论结论，不代表所有故障注入或强隔离能力已实现。

同用户从开发版转正式安装已经通过：实际isDev=false/running，原生技能configuration/status/history和真实侧栏正常；配置、历史、身份与数据根连续。清理源码不自动重新加载或再次调用成员。冷安装、升级与卸载由用户自行验收，不安排模型/effort或跨平台矩阵。

## 安装与发行注意事项

- 使用当前Orca内置guide/help核对命令。实际本机验证宿主1.4.277；后续观察到磁盘CLI为1.4.278而进程仍为1.4.277，不等于完整版本范围已测。
- `plugin install`支持本机目录/Git/catalog；代码插件须使用当次实际批准回执，核对来源、内容及权限，不复用无关fingerprint。
- 同名dev注册遮蔽installed；多个同名旧注册可能逐层遮蔽。只撤销一个目录不能证明正式版已运行，必须观察isDev=false及实际入口路径。撤销注册不等于删除目录。
- installed不能使用dev request；正式验收通过真实面板或已安装原生技能入口。
- folder安装复制到宿主管理目录，来源目录仍用于后续update。不要将其当临时文件删除。
- 曾出现注册刷新后“plugin is not enabled with current consent”，获批仅重启插件Worker后恢复；失败回执保留，不宣称永久解决宿主内部问题，也不自动重启整个Orca。
- 发生unknown或身份/用户修改冲突时停止，不重装、删除marker、复制授权或回滚历史来绕过。恢复运行来源、用户级文件写入和历史删除仍按具体批准范围执行。
- 正式安装不等于公开发布。release-entry基于已提交HEAD，不能以未提交工作树冒充；commit、push、tag、catalog变更按用户明确要求执行。

## 仓库卫生

依赖、dist、.orca、.local、环境文件、密钥及本机回执不提交；保留锁文件与可复现的测试夹具。提交前核对暂存清单、秘密/个人路径、文档链接、类型、测试及实际隔离包。tasks最终保持空目录，不把本机派工材料重新加入发布源码。
