# Refra

面向Orca的独立多Agent讨论插件：原终端Agent主持，多席位先独立提案，再交叉评审；侧栏查看发言、引用点名追问及闭会历史。

## 首版能力

- 使用共享用户级技能 `~/.agents/skills/refra`，不复制HOST、不手填路径/技术ID、不先bind。
- 协议、SQLite、材料及回执置于 `~/.local/state/orca-refra`，不向业务项目写运行文件。
- 席位来自Orca实际Agent目录，使用Agent默认模型/effort；支持角色预设和自定义。
- 原主持确认当次保存配置、调用总额和并发后建会；保存配置本身不启动成员。
- 严格全员认可同一候选修订才判共识。定向回答不计票、不增加轮数；派发未知不盲目重试。
- 完整会议主链在更名前版本完成过真实成员验收；当前Refra包已完成本机正式安装、共享技能启用及原生入口只读验证，未重跑成员会议，不将旧版成员验收等同于新版全场景通过。

## 使用

1. 首次在侧栏审阅并确认用户级接入计划。
2. 保存议题、约束、席位和最多交叉轮数。
3. 在原终端使用refra技能，确认当次配置与调用范围后开始。
4. 在侧栏查看、引用发言并点名一个席位回应；结束后回看历史。

首版支持本机Orca管理的终端主持，不另建自主主持。技能是否在既有对话中即时热加载取决于Agent自身。冷安装、升级、卸载由用户自行验收；不提供模型参数配置、跨平台矩阵、通用故障自动恢复、会议中全局条件编辑或专门导出。

## 开发

Node.js 24.x（至少24.12）、pnpm 12.4.2。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm build --isolated
```

针对隔离构建输出的实际目录运行 `orca plugin validate` / `inspect`。普通build/dev会更新dist，若已登记开发加载可能热重载；源码和测试变更不自动更新已安装插件。

权限：trusted-worker、workspace:read、storage:own、terminal:send。trusted-worker拥有当前账户权限，不是文件沙箱；本插件提醒仅使用自建本机终端。安装/加载授权不代替成员调用预算。

## 文档与结构

- [产品与使用](docs/product.md)：流程、会议规则及首版范围。
- [架构与安全边界](docs/architecture.md)：单通道、模块、身份与生命周期。
- [开发、测试与交付](docs/development.md)：工具链、消融原则和安装发行注意事项。

`src/`为正式实现，`tests/`为生产回归，`scripts/`为必要工程工具。UI交由agy，逻辑与工程交由OMP，协调者负责接口与验收。

不维护旧通道或项目内协议兼容。依赖、构建产物、本机证据和清理备份均被Git忽略，不作为源码发布。
