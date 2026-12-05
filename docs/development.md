# 开发、测试与交付

## 工具链

Node.js 24.x（至少24.12）、pnpm 12.4.2；依赖准确版本以package.json与pnpm-lock.yaml为准。单根TypeScript/Vite工程，无额外前端框架或ORM。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm build --isolated
```

类型检查使用仓库内的Orca官方生成类型快照，不需要桌面Orca。隔离构建输出新候选目录；本机有Orca时，针对实际目录运行 `orca plugin validate <目录> --json` 和 `orca plugin inspect <目录> --json`，不能拿旧dist代替。

普通build/dev会更新dist，已登记开发目录可能自动重载；纯检查使用隔离构建。`pnpm plugin:load`是真实宿主变更，必须明确批准。测试和源码清理不更新当前已安装插件。

## GitHub Actions CI

`.github/workflows/ci.yml`在pull request、推送main和手动`workflow_dispatch`时运行。`ubuntu-24.04`完整测试与`windows-2025`原生安装验证分别使用package.json的Node范围与pnpm版本，以`--frozen-lockfile --ignore-scripts`安装，不发布、打标签、部署或安装插件。

CI先执行完整类型检查和浏览器加Node隔离构建，再将`REFRA_TEST_PACKAGE`指向同次输出运行完整`pnpm test`。测试入口的HOME是临时目录；包级场景另用各自的隔离HOME与合成宿主，实际运行构建后的Worker、CLI和client。Node 24自带SQLite；测试会实际打开数据库，不以跳过SQLite测试代替支持。

Windows任务构建完整包，使用系统.NET Framework编译只返回合成公开响应的Orca原生exe，再运行`node --test tests/windows-installation.native.ts`。该文件不匹配POSIX完整测试的`*.test.ts`选择，直接在非Windows运行会明确失败。原生任务覆盖真实node.exe、Path/PATHEXT、无HOME的USERPROFILE解析、带空格中文路径、特殊参数、安装授权与重复安装/移除、身份和SQLite保留、安装后help及只读入口；不连接真实Orca、不创建Run或调用模型。macOS上的POSIX通过不能代替此任务通过。

Windows只调用官方原生CLI，不执行cmd/bat，也不猜测Electron内部入口。[Orca 1.4.287 launcher](https://github.com/stablyai/orca/blob/v1.4.287/resources/win32/bin/orca.cmd)本身将命令交给同目录`orca.exe`；[宿主CLI路径约定](https://github.com/stablyai/orca/blob/v1.4.287/src/main/cli/launchers/orca-cli-child-path.ts)提供`ORCA_CLI_COMMAND`。缺程序或访问权限时保留错误，不绕过宿主拒绝。包无需额外运行依赖或用户node_modules。

Windows提醒创建尚不可用：当前公开`terminal.create`插件API只有command字符串，没有shell/argv。`getReminderRuntime`在win32返回不可用；既有能力检查据此返回`reminder_unavailable`并拒绝新增追问，不排队、不创建POSIX提醒终端，也不通过CLI绕过插件权限。原生测试使用合成保留账本验证会议本身允许追问时仍被此真实运行能力拒绝；不调用模型。

测试运行器保留Node默认的并行文件隔离，实时输出文件开始位置；整轮240秒仍未结束时列出未完成文件与测试并中止，以非零状态失败，不跳过、延长单项超时或强制当作成功。包级fixture在Worker退出或请求管道失败时拒绝未完成请求，避免原始错误变成永久等待。

本地等价复现（Bash；先完成上方锁文件安装）：

```sh
LOG=$(mktemp)
pnpm build --isolated > "$LOG" && cat "$LOG"
PACKAGE=$(sed -n 's/^Orca plugin package: //p' "$LOG")
test -n "$PACKAGE" && test -f "$PACKAGE/worker.mjs"
TEST_HOME=$(mktemp -d)
HOME="$TEST_HOME" REFRA_TEST_PACKAGE="$PACKAGE" pnpm test
```

只在每一步成功后继续。CI覆盖完整源码测试、类型和实际包结构；不等同于真实`orca plugin validate`、插件加载、界面验收、用户级安装或成员调用。真实宿主验收仍按当次批准另做。

### Orca类型来源与更新

`types/orca/`是未经手写裁剪的`orca plugin types`输出，包含全部六组作者声明及生成的tsconfig；`source.json`记录生成版本与官方源码链接，`LICENSE`保留上游许可。初始版本为Orca 1.4.287，不包含本机路径或应用身份。普通typecheck/build不会隐式更新快照。

维护者在已安装目标版本Orca的本机运行`pnpm plugin:types`，从真实CLI重新生成`.orca/types`并更新快照和来源版本，然后审阅类型差异、运行`pnpm typecheck`及完整测试后提交。Linux使用`orca-ide`，也可通过`ORCA_CLI_COMMAND`指定可执行文件；此命令不启动或连接桌面宿主。

官方[插件指南](https://github.com/stablyai/orca/blob/v1.4.287/skill-guides/orca-plugin-authoring.md)要求类型匹配实际Orca。[CLI文档](https://orca.dev/docs/cli/overview)说明CLI随桌面应用分发；公开的[1.4.287 server包](https://github.com/stablyai/orca/releases/tag/v1.4.287)虽有离线CLI，但该包的`plugin types`因缺少`resources/plugins/declarative/orca.d.ts`失败。因此CI不下载桌面应用或猜测npm包，使用受控快照；快照检查不证明未来宿主API兼容。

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

前一轮设计消融逐项验证了全仓审查中的13项判断。保存竞态、重启接入丢草稿、回执超限、历史追问污染及分页/正文问题在真实源码与隔离宿主替身中复现；焦点丢失另用真实浏览器复现。邮箱窗口和启用后新增重叠登记根仍有真实宿主语义未验证，不能把替身实验称为宿主验收。消融还证明：直接删除正文过期保护会让旧回执覆盖新缓存，直接删除全部pending投影会错误展示已收口结论。当轮仅采用缓存entry身份替代全局正文序号、合并空队列判断，并移除无消费者的旧CLI函数；未删除预算、unknown、归属和单次授权保护。原始命令、退出码及对照观察保存在被忽略的本机验证目录。

本机真实会议验证两席5次成员任务、并发1、一轮交叉：2提案、1定向回答、2常规评审。唯一提醒唤醒原主持，两席认可同一候选修订，服务判共识并闭会。共识只是讨论结论，不代表所有故障注入或强隔离能力已实现。

同用户从开发版转正式安装已经通过：实际isDev=false/running，原生技能configuration/status/history和真实侧栏正常；配置、历史、身份与数据根连续。清理源码不自动重新加载或再次调用成员。冷安装、升级与卸载由用户自行验收，不安排模型/effort或跨平台矩阵。

## 已复现问题的源码修复

- 保存回执使用独立生命周期；同项目后台读取不取消成功回执，切换项目或显式重读仍拒绝旧保存结果。重新启用接入保留未保存草稿，并刷新Agent目录。
- 文件发布、读取和原生客户端输出共用按现有合同推导的有限容量，覆盖最大配置、总结和JSON转义；仍拒绝超限数据，不把合法长历史永久留在pending。
- 旧轮预算与未决追问投影按已有候选轮次截止，当前调度继续使用共享预算和未决保护。结果未知的追问锁定原正文、目标和请求ID，只允许原请求核对。
- 分页外引用只保存目标ID，复用普通发言的正文缓存、错误和续读操作。未加载的票据不再显示缺票，结论页可继续加载依据；共识仍只由服务判定。
- 后台刷新保留同一编辑范围内的表单和存活控件，不以重建后重新focus掩盖节点删除。真实项目、会议及追问范围切换仍替换对应编辑区。
- 移除计划区分可保留的用户编辑与真正阻断冲突；已有独占占用和锁内复核成功后才禁用授权，已知前置失败不先改授权。
- 活动会议等已知前置条件拒绝移除时保留原运行状态；开始尝试授权写入后，未知结果或部分移除失败仍转为不可用，不放行真实不确定状态。
- 重复定位共享同一正文缓存条目的在途读取，首段返回后才聚焦和开始高亮；不重发读取，也不新增定位状态机。

这些源码修复不更新已安装插件，不授权真实成员调用，也不扩大到仍待宿主核验的两项边界判断。

## 安装与发行注意事项

- 使用当前Orca内置guide/help核对命令。实际本机验证宿主1.4.277；后续观察到磁盘CLI为1.4.278而进程仍为1.4.277，不等于完整版本范围已测。
- `plugin install`支持本机目录/Git/catalog；代码插件须使用当次实际批准回执，核对来源、内容及权限，不复用无关fingerprint。
- 同名dev注册遮蔽installed；多个同名旧注册可能逐层遮蔽。只撤销一个目录不能证明正式版已运行，必须观察isDev=false及实际入口路径。撤销注册不等于删除目录。
- installed不能使用dev request；正式验收通过真实面板或已安装原生技能入口。
- folder安装复制到宿主管理目录，来源目录仍用于后续update。不要将其当临时文件删除。
- 曾出现注册刷新后“plugin is not enabled with current consent”，获批仅重启插件Worker后恢复；失败回执保留，不宣称永久解决宿主内部问题，也不自动重启整个Orca。
- 发生unknown或身份/用户修改冲突时停止，不重装、删除marker、复制授权或回滚历史来绕过。恢复运行来源、用户级文件写入和历史删除仍按具体批准范围执行。
- 正式安装不等于公开发布。release-entry基于已提交HEAD，不能以未提交工作树冒充；commit、push、tag、catalog变更按用户明确要求执行。

### 无 Actions 的本机发行

Git URL安装优先选择最新的 `vX.Y.Z` 标签，没有标签时才使用默认分支。标签必须指向根目录包含 `worker.mjs`、已编译的 `index.html`、assets、共享Node chunks及其余运行文件的发行提交，不能直接打在源码提交上。GitHub Actions和GitHub Release页面都不是安装前提。

先完成源码修改、类型检查与隔离构建，并以实际输出的包目录运行针对性包测试。确认源码已提交后，在另一个Git目录创建发行提交；`main`不提交dist，也不切换成构建产物。以下命令在源码仓库运行，`PACKAGE`填写本次隔离构建输出的绝对路径，`VERSION`必须等于包清单的version：

```sh
VERSION=0.1.0
PACKAGE=/absolute/path/from/isolated-build
REFRA_TEST_PACKAGE="$PACKAGE" node --test --test-name-pattern='^package ' tests/plugin-integration-package.test.ts
RELEASE=$(mktemp -d "$PWD/.orca/refra-release-XXXXXX")
git clone --no-checkout . "$RELEASE"
git -C "$RELEASE" branch -m release
git -C "$RELEASE" remote set-url origin "$(git remote get-url origin)"
cp -R "$PACKAGE/." "$RELEASE/"
cp .gitignore "$RELEASE/"
git -C "$RELEASE" add -A
git -C "$RELEASE" commit -m "release: Refra v$VERSION" -m "Source: $(git rev-parse HEAD)"
orca plugin release-entry "$RELEASE" --json
git -C "$RELEASE" tag -a "v$VERSION" -m "Refra v$VERSION"
git fetch "$RELEASE" "refs/tags/v$VERSION:refs/tags/v$VERSION"
git push --atomic origin main "refs/tags/v$VERSION"
```

上述Git提交、标签和推送是显式发布操作，执行前按当次范围批准。只有前一步成功后才继续，不覆盖已有版本标签；后续更新使用新的version和标签。发行提交以前述源码HEAD为父提交，但它的文件树只包含完整包，因此源码分支不受影响。未批准推送时只保留本地候选，不宣称URL已经修复。

推送后运行 `orca plugin install https://github.com/dnslin/refra --json` 做预检。预期返回所发版本的 `approval_required`；不带批准指纹不会安装或替换已运行插件。真实安装、Worker启动和共享技能启用仍须分别批准。

## 仓库卫生

依赖、dist、.orca、.local、环境文件、密钥及本机回执不提交；保留锁文件与可复现的测试夹具。提交前核对暂存清单、秘密/个人路径、文档链接、类型、测试及实际隔离包。tasks最终保持空目录，不把本机派工材料重新加入发布源码。
