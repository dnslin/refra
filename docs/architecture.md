# 架构与安全边界

## 单一应用级通道

```text
侧栏安装计划 → 用户确认 → 共享技能与入口元数据
原终端Agent → skill-client → host-cli → 应用级inbox/receipts → Worker → SQLite领域事务
侧栏HTML → 宿主请求桥 → 同一Worker读模型/业务入口
```

用户明确允许直接替换旧实现，不维护项目内协议、旧准备配置读取、双轨入口或历史迁移。缺少可信应用上下文时明确失败，不回落CWD或业务项目目录。

已保存的准备配置与递增revision、会议账本、材料和回执保存在用户级应用目录，按installation/profile/project/workspace隔离。同一应用身份的多个插件注册共用SQLite中的已保存配置；各面板的未保存草稿和各注册的安装授权仍独立。旧插件storage中的准备配置不读取、不迁移；没有保存记录时返回revision 0。业务项目root仅用于身份校验和排除写入。

## 模块边界

| 模块 | 职责 |
|---|---|
| `src/shared/plugin-contract.ts` | 业务请求/结果、工作包和状态合同，contractVersion=1 |
| `src/shared/integration-contract.ts` | 浏览器安全的安装请求与裸结果合同 |
| `src/orca-bridge.ts`、`src/plugin-*.ts` | 正式面板、合同校验、草稿与只读投影，不另算预算或共识 |
| `worker-integration.ts`、`user-integration.ts` | 安装授权、短时计划、owned文件发布/刷新/移除 |
| `component-bootstrap.ts`、`runtime-liveness.ts` | 持久组件身份及保守的实例存活核验 |
| `integration-resources.ts`、`skill-entry.ts` | 包内入口定位、独立Node检查、元数据完整性与实例选路 |
| `skill-client.ts`、`host-cli*.ts` | 原终端命令、内部身份引导、原始回执及应用级材料 |
| `application-runtime.ts`、`host-protocol.ts` | 应用命名空间、路径边界、原子投递及有界读取 |
| `host-service.ts`、`meeting-store.ts` | 唯一服务、SQLite事务、去重及业务投影 |
| `first-round.ts`、`discussion.ts`、`followups.ts` | 提案、严格共识、预算/轮数及追问规则 |
| `host-identity.ts`、`host-bootstrap.ts`、`host-recovery.ts` | 原主持核验、显式建会引导及窄安全恢复 |
| `proposal-evidence.ts` | 真实Task/Dispatch/Message与工作范围核对 |
| `reminder-*.ts` | 自建本机终端、原主持提醒及unknown保护 |

后端文件位于 `src/plugin/`。Node与浏览器分别构建，前端不能导入Node模块。安装接口保持裸结果/抛错语义，由前端桥包装；不能套用业务信封伪造成功。

## 安装与生命周期

- 首次未授权activate不初始化个人技能、应用目录或身份。正常初装6个owned文件，仅涉及共享技能和组件应用根；不扫描各Agent专属技能目录。
- 安装计划60秒有效、单次消费，绑定实际面板及当前Worker生命周期。panel.id不是原主持身份，也不是用户同意证明。
- 文件、包资源、实例、环境或目录集合变化须重新核验。外来文件、用户修改、符号链接别名、目录重叠及未知身份均保守拒绝。
- 发布使用排他占用、捕获旧版本与原子文件操作；用户修改及历史不因刷新或移除被覆盖。安装不等于仅发生6次文件系统操作。
- installationId/profileId是本组件持久命名空间，不冒充宿主原生永久profile身份。runtimeId/PID仅用于临时路由。
- 普通重载保持身份；仅当旧进程经signal 0明确ESRCH等条件满足时，才允许重启路由刷新。活跃、未知、PID复用或身份断链不能自动接管。
- inactive/unavailable/disabled/dispose停止业务消费，不建账本或写回执。apply/remove检查全部应用scope的活动会议，不能靠切换焦点绕过。
- 插件停用不是卸载；显式接入移除和宿主uninstall是不同边界。不能承诺宿主卸载自动删除用户级技能，更不能自动删除历史。

## 派发、证据与一致性

commandId标识一次提交，requestId标识业务意图。普通JSON及文件读取有界，使用规范路径、no-follow与排他发布。原生技能从生成metadata获取argv数组，不拼接用户文本到shell。

仅当次直接claim返回executionGranted=true才能派发一次。回执、重放、旧工作包或已有spec都不能重授执行；材料写失败或执行未知保留原ID及占用，不换ID重试。完整非零子进程输出保留原退出码；超时、信号及不完整输出明确unknown。

模型任务由原终端主持执行，服务核对真实Orca Task/Dispatch/Message，不能伪造回报。所有材料及派发stdout/stderr使用程序生成的应用级路径。status只读核验已有Run，不创建Run；仅明确create可内部引导必要Run。

共识依据当前输入版本、同一候选修订的全体有效常规认可。定向回答与提醒不影响票数；候选正文、正式发言和历史不由前端自行改写。

## 工程约束

UI由agy负责，逻辑与工程由OMP负责，协调者统一合同和验收。测试使用隔离目录及严格宿主替身，不以fixture通过冒充真实宿主验证。生产包不依赖源码目录、node_modules或Vite开发服务器；源码变更不意味着已安装包已更新。

不增加旧协议兼容、运行时业务依赖或额外自主主持。强操作系统沙箱、多profile及任意故障恢复不属于当前保证。
