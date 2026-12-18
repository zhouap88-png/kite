# Kite 功能模块地图 (FEATURE_MAP)

> **定位**：本文件是 Kite 仓库的**架构模块真相源与多 Agent 并行协作边界契约**。打开本文件应能在 30 秒内看清「现在全局缺什么」「有哪些模块」「每个模块的接口边界在哪」。（面向产品与用户的完整能力清单与缺口报告另见 [CAPABILITIES.md](./CAPABILITIES.md)。）
>
> **状态标签枚举（严禁自造标签）**：`稳定` | `进行中` | `实验` | `待重构` | `缺口`
>
> **强制维护规则（人类与所有协作 Agent 必须遵守）**：
> 1. **触发条件**：每次**新增/删除模块**、**调整模块职责边界**或**变更对外接口**（导出函数/类型、IPC 通道、HTTP 路由、CLI 参数）时，**必须在同一次 Commit / PR 内同步更新本文件**；仅修改模块内部实现且不触碰对外边界的改动无需更新。
> 2. **粒度红线**：始终保持**业务/技术子系统级模块粒度**（当前 13 个模块），严禁退化为逐文件罗列的目录清单。
> 3. **双向核验**：每次更新时必须同步刷新顶部「全局缺口汇总清单」，显式覆盖三类缺口：**① 代码内 `TODO/FIXME`/版本占位**、**② 存在但缺测试/缺文档/未接入调用**、**③ 反向检查（地图/文档/配置写了但代码中找不到）**。

---

## 一、全局缺口汇总清单（按严重度 P0 → P2 排序）

### P0 · 核心链路断路（模块/界面已存在，但主流程未打通）

当前 **0 项 P0 断路缺口**（13 个核心子系统模块全部处于 `稳定` 状态）。

> 注：**GAP-01 / GAP-06（飞书外部 IM 双向投影与回调闭环）已在 `P-07` 关闭**——`packages/core/src/channels/channel-adapter.ts` 已移除 `// v0.2` 占位，真实实现 `FeishuChannelBridge`（支持群自定义机器人 Webhook HMAC-SHA256 加签交互卡片推送 + 飞书自建应用 OpenAPI `tenant_access_token` 换取与 `chat_id` 卡片投递，严格过滤 `tool_trace` 与 `sourceChannel === 'feishu'` 防回声环路），由 `RelayOrchestrator.emit` 自动触发投影；`packages/server` 新增 `POST /api/webhooks/feishu`（支持 `KITE_FEISHU_VERIFICATION_TOKEN` 验签、`url_verification` 握手、交互卡片「批准放行/打回修改」回调驱动 `resolveGate`、以及群内回复 `im.message.receive_v1` 按 `externalMsgId` 幂等回流），由 `feishu-bridge.test.ts` 与 `feishu-webhook.test.mjs` 实测覆盖（实连外部飞书租户仅需在设置页填入真实群 Webhook 或企业自建应用凭据）。

> 注：**GAP-11 / GAP-12 / GAP-13（Hub 只读、Hub 评审看不到本机改动、本机执行不回传）已在 P1 关闭**——Hub 上执行的角色一律经 `restrictToHubReadOnly()`（`packages/core/src/execution-owner.ts:37`）收窄到 `HUB_READ_ONLY_TOOLS`，外部 CLI 角色（`mustRunOnOwnerMachine()`）也派发到本机；Hub 评审的 `git_diff` 读持棒人本机上传的需求分支 diff（`readUploadedDiff`，`packages/core/src/orchestrator.ts:3198`）；本机执行经 `createRemoteDispatchBridge()`（`packages/core/src/runtime/remote-dispatch-bridge.ts:45`）回传执行轨迹、`check_ac_item` / `attach_evidence` / `handoff_baton` 和分支状态；持棒人离线时派发排队，上线后由 `flushQueuedDispatches()` 自动开始。
> 注：**GAP-02（桌面端未接入多端 SSE 同步）已关闭**——`packages/server` 新增企业轻中台账号与 Session 鉴权（`hub_users`/`hub_sessions` + `scrypt` 密码哈希 + 公司邀请口令注册/登录 + 员工自动注册为企业成员并实时广播 `actor_joined`/`presence_changed`），桌面端新增 `DesktopHubClient`（`safeStorage` 钥匙串加密保存登录态 + HTTP/SSE 实时代理 + 原生 `@` 通知）与 `HubAuthModal` 登录弹窗，支持在本地单机与企业中台间无缝切换。
> 注：**GAP-03（MCP 仅探测不接入）已关闭**——`iter/harness-phase1` 新增 stdio / HTTP MCP 客户端（`runtime/mcp-client.ts`）及 `buildMcpRuntimeTools()`，工作区 `.kite/mcp.json` / `.mcp.json` 配置的 MCP Server 会在 NativeRuntime 真实模型运行时连接并按角色白名单注册为 `mcp__<server>__<tool>` 工具；Demo 模式不连接，脱敏边界仍由 `loadWorkspaceMcpServers()` 保持。

> 注：**GAP-04（Runner 注册无心跳超时清理）已关闭**——`packages/server/src/index.ts` 新增 `runnerTtlMs`（默认 `90_000`ms，支持 `KITE_RUNNER_TTL_MS`）与 `pruneStaleRunners()`，在周期巡检、`/api/health` 与 `/api/runners` 读取时自动驱逐失联超时节点，由 `web-and-runners.test.mjs` 验证。

### P1 · 能力半成品或缺少自动化测试防线

| 编号 | 缺口分类 | 所属模块 | 客观现状与源码证据 |
| :--- | :--- | :--- | :--- |
| **GAP-05** | ② 缺自动化测试 | `M-10` 桌面端主进程 IPC | `packages/core`（62 个文件 / 272 项）、`packages/server`（11 个文件 / 24 项）、`packages/eval`（3 项）与 `packages/desktop` Renderer 组件层（20 个文件 / 44 项，全仓合计 **343 项**）均有自动化测试。Electron Main IPC 层（`packages/desktop/src/main/index.ts` 共 81 个 handler，含本机执行派发、仓库匹配/克隆弹窗、`@研发` 发送前推送校验、交棒自动提交推送、分支状态定时上报与在线更新替换）暂无自动化单测覆盖。 |
| **GAP-14** | ② 双端交互代差 | `M-09` Web 协同工作台 | 服务端 API 已支持 `GET /api/inbox`、`POST /fork`、`tool-approval` 与门控 `nextActorId`，但内嵌零安装页面 `packages/server/src/web-ui.ts` 尚未跟进展示「待我处理 Inbox」、消息 GFM Markdown 渲染、`tool_approval_card` 审批按钮、门控指定下一棒接收人下拉框与一键会话分叉。 |
| **GAP-15** | ② 模型半收口 | `M-01` / `M-03` 持棒归属 | UI 层已完成工作模式胶囊与门控真人接棒置顶（`M-03`），但数据库 `requirements.batonActorId` 在自动流转分支仍会写入内置虚拟 `agent` ID，且 Hub 跨机代码派发暂按 `resolveRunOwner`（最近发言/审批的真人）推断目标机器，尚未拆分为持久化的唯一人类 `ownerActorId` + `activeMode`。 |

### P2 · 文档缺失与反向检查悬空项（地图/文档/声明写了但代码里找不到）

| 编号 | 缺口分类 | 所属模块 | 客观现状与源码证据 |
| :--- | :--- | :--- | :--- |
| **GAP-10** | ① 代码内 `TODO/FIXME` 扫描基线 | 全仓 | 全仓 `packages/*/src` 源码检索 `TODO\|FIXME\|XXX\|HACK\|// v0.2` 当前为 **0 条**。 |

> 注：**GAP-07（`packages/desktop/package.json` 未使用 `zustand` 依赖）已关闭**——已在 `P-01` 移除 `zustand` 并同步 `pnpm-lock.yaml`。
> 注：**GAP-08（服务端缺少环境变量与部署说明文档）与 GAP-09（README 旧视频占位引用）均已关闭**——`README.md` 与 `README.zh-CN.md` 已替换为实测架构预览图 `docs/assets/hero-banner.svg`，并完整补充 `packages/server` 全部 13 个 `KITE_*` 环境变量对照表、PostgreSQL 启动命令、零安装 Web 工作台访问方式及 `@relay-space/eval` CLI 参数。

---

## 二、模块总览索引

| 模块 ID | 模块名称 | 一句话职责 | 状态 |
| :--- | :--- | :--- | :---: |
| **M-01** | [领域模型与持久化存储](#m-01-领域模型与持久化存储-core--storage--schema) | 定义全量跨端共享类型契约，并基于内嵌 `sql.js` (SQLite) 提供零原生编译的本地持久化与崩溃容错读取。 | `稳定` |
| **M-02** | [接力状态机与 Brigade 派生工作流](#m-02-接力状态机与-brigade-派生工作流-core--relay--brigade-state-machine) | 纯函数实现需求意图分级、阶段流转门控、派生「球在谁手里」状态与 AC 证据完备度程序化审计。 | `稳定` |
| **M-03** | [需求编排中枢与活文档引擎](#m-03-需求编排中枢与活文档引擎-core--relay-orchestrator--living-spec) | 串联需求生命周期、人机群聊接力、Living Spec 双向落盘、子任务超限升级、修复前滚、发版说明与站会摘要。 | `稳定` |
| **M-04** | [上下文编译器、技能记忆与 MCP 连接](#m-04-上下文编译器技能记忆与-mcp-连接-core--context-memory--mcp-discovery) | 按字符预算裁剪群聊噪音，拼装 Living Spec、技能索引、自定义专家目录、`.kite/memory.md` 与工作区 MCP 清单，并连接 stdio/HTTP MCP Server 注册外部工具 | `稳定` |
| **M-05** | [内置原生与外部 CLI 双模运行时](#m-05-内置原生与外部-cli-双模运行时-core--native--external-cli-runtimes) | 提供基于 Vercel AI SDK 的内置多模型/零 Key Demo 运行时（含隔离 Subagent 与工具超步自动总结）及 `Claude Code / Codex / Qoder CN` 无头沙箱 CLI 适配器。 | `稳定` |
| **M-06** | [沙箱工具箱与命令安全策略](#m-06-沙箱工具箱与命令安全策略-core--runtime-tools--command-policy) | 向 Agent 暴露角色白名单受控的文件/Git/Spec/证据工具，按三档权限模式（每次询问/自动审批/完全访问）触发交互审批卡，并通过多段拆解策略拦截高危 Shell。 | `稳定` |
| **M-07** | [Git Worktree 隔离、快照回滚与 PR 协同](#m-07-git-worktree-隔离快照回滚与-pr-协同-core--worktree-checkpoints--pr-sync) | 管理每需求独立 Git Worktree、防符号链接逃逸与 `.git/` 只读保护、运行前自动 Checkpoint 快照回退、GitHub/零 `glab` GitLab MR 推送与本地合并主分支。 | `稳定` |
| **M-08** | [外部 IM 渠道投影桥接](#m-08-外部-im-渠道投影桥接-core--external-im-channel-bridge) | 实现桌面群聊与飞书群机器人的双向交互卡片投影、HMAC-SHA256 签名与 `tool_trace` 降噪防环路过滤。 | `稳定` |
| **M-09** | [多端实时同步、零安装网页协同台与 Runner 注册服务端](#m-09-多端实时同步零安装网页协同台与-runner-注册服务端-server--multi-client-sync-hub--web-workbench) | 提供带同源/Origin/Host/Bearer 防护的 HTTP REST + SSE 协同中台、零安装 Web 工作台与带 TTL 清理的 Runner 注册表。 | `稳定` |
| **M-10** | [macOS 桌面宿主与安全 IPC 桥](#m-10-macos-桌面宿主与安全-ipc-桥-desktop--electron-main--preload-bridge) | 管理 macOS 毛玻璃窗口生命周期、系统原生 `@` 通知、文件导出对话框、优雅退出排空及 `window.relayApi` 类型安全桥。 | `稳定` |
| **M-11** | [需求作战群与活文档共编工作台](#m-11-需求作战群与活文档共编工作台-desktop--requirement-room--living-spec-ui) | 渲染贴边液态玻璃可折叠侧边栏、顶部阶段进度条、瀑布流 Agent Trace、GFM Markdown 群聊、交互审批/交付卡、双层模型权限输入框、对话刻度尺与三模式 Living Spec 面板。 | `稳定` |
| **M-12** | [项目管理、全屏设置中心与全局命令面板](#m-12-项目管理全屏设置中心与全局命令面板-desktop--project-board-settings--cmdk) | 提供四视图项目管理与每日站会、全屏分类设置中心（常规/多模型/Skill 技能库/MCP 服务与连通测试/通知/角色/飞书协同/Git）与全局 `⌘K` 命令面板。 | `稳定` |
| **M-13** | [Harness 内部回归评测套件](#m-13-harness-内部回归评测套件-eval--benchmark-scorecard) | 基于隔离微仓库提供可复现的 Harness 基准回归评测（沙箱防逃逸、宿主门禁、原子编辑、行切片注入、Trace 断点续跑）与量化记分卡。 | `稳定` |

---

## 三、分模块详细契约

### M-01 · 领域模型与持久化存储 (`Core · Storage & Schema`)
- **职责**：维护全仓统一的数据结构契约（Workspace、Project、Milestone、Requirement、Living Spec、Message、Subtask、Evidence、Checkpoint、Actor、AgentRun）及基于 WASM `sql.js` 的嵌入式 SQLite 增删改查、原子落盘、JSON 列损坏容错（`safeJsonParse`）与同毫秒 `rowid` 稳定时间线排序。
- **入口文件**：`packages/core/src/types.ts`、`packages/core/src/db/database.ts`
- **关键文件**：`packages/core/src/types.ts`、`packages/core/src/db/database.ts`、`packages/core/src/presets/roles.ts`、`packages/core/src/shared.ts`
- **对外接口**：
  - 类型导出：`Workspace`（含 `remoteUrl`，按 `origin` 跨机器识别同一仓库）、`Project`、`Milestone`、`Requirement`、`RequirementSpec`、`AcItem`、`Message`（含 `tool_approval_card`；AI 消息 payload 可带 `executedBy`，人类消息 payload 可带安全校验后的 `attachments: ImageAttachment[]` 及群聊来源安全元数据）、`ImageAttachment`、`ToolApprovalCardPayload`、`Actor`、`RuntimeType`（`native | workbuddy | codebuddy | claude_code | codex | qoder | acp`）、`AgentRun`、`Subtask`、`VerificationEvidence`、`GitCheckpoint`、`ModelProfile`、`ModelTier`、`OrgSecurityPosture`、`MemoryProxyConfig`、`PermissionMode`、`AppSettings`（含 `piiRedactionEnabled`、`orgSecurityPosture`、`feishuConnectionMode`、`feishuGroupOwnerToolsOnly`、`memoryProxy`）、`RuntimeEvent`、`ExecutionLocation`（`'hub' | 'host:<机器名>'`）、`ExecutedBy`（`ownerActorId / ownerName / mode / location`）、`TaskDispatchEnvelope`（含 `mode`、`remoteUrl`、`baseBranch`、`baseCommit`）等（通过 `@relay-space/core` 与浏览器安全的 `@relay-space/core/shared` 双入口导出）。
  - 类与预设：`RelayDatabase.open(dbPath)` 及各实体 CRUD 方法（`workspaces.remote_url` 列，老库自动补列；含 `upgradeBuiltinActorCapabilities()` 自动幂等补齐内置角色 `mcp / upsert_skill / upsert_mcp_server` 授权，跳过损坏空权限记录）；`PRESET_ACTORS` 默认角色集。
- **依赖**：`sql.js`、`nanoid`、Node `node:fs` / `node:path`（仅 `database.ts`；`types.ts` 与 `shared.ts` 零 Node 依赖以供前端 Renderer 直接引用）。
- **状态**：`稳定`（含 `database-resilience.test.ts` 损坏容错与同毫秒排序单测覆盖）。
- **已知缺口**：无。

---

### M-02 · 接力状态机与 Brigade 派生工作流 (`Core · Relay & Brigade State Machine`)
- **职责**：以纯函数（零 I/O、前后端同构复用）管理需求意图双层关键词自动分级（`lite` vs `full`）、阶段合法转移与人工门控判定（`G1/G2/G3`）、角色 `@` 词边界解析、上下文预算估算、AC 实证完备度审计，以及遵循 Brigade「派生状态不落盘」原则实时计算「球在谁手里」与聚焦视图分组。
- **入口文件**：`packages/core/src/state-machine/relay-rules.ts`、`packages/core/src/state-machine/brigade-workflow.ts`
- **关键文件**：`packages/core/src/state-machine/relay-rules.ts`、`packages/core/src/state-machine/brigade-workflow.ts`、`packages/core/src/state-machine/diff-parser.ts`、`packages/core/src/execution-owner.ts`、`packages/core/src/shared.ts`
- **对外接口**：
  - `classifyRequirementIntent(title, initialPrompt)`、`requiresHumanGate(from, to, tier)`、`canTransitionStage(from, to)`、`parseMentionedRole(text)`、`parseSlashModeCommand(text)`、`WORK_MODE_OPTIONS`、`matchMentionedActors(text, actors)`、`cyclePriority(current)`、`nextAcId(existing)`、`estimateContextBudget(latestSpec, messages, maxDialogueChars?, droppedMessages?, pinnedChars?, maxRecentMessages?)`、`auditAcEvidenceReadiness(spec, evidences)`、`sanitizeImageAttachments(raw)`、`readImageAttachments(payload)`；
  - `parseUnifiedDiff(rawDiff)`、`formatDiffLineRangeRef(filePath, startLine, endLine?)`（前后端同构统一 Diff 结构化解析与行号切片引用构造）；
  - `deriveRequirementWorkflow(req, subtasks, actorsById)`、`focusGroupOf(req, derived)`、`isActiveWorkItem(req)`、`isOpenBug(req)`、`deriveParallelMissionBadge(req)`；
  - 执行归属（`execution-owner.ts`）：`isCodeWritingActor(actor)`（Hub 上据此决定派发到本机还是就地执行）、`MODE_LABELS`、`formatExecutedBy(executedBy)`、`readExecutedBy(payload)`、`normalizeRemoteUrl(url)`、`sameRemote(a, b)`（SSH / scp 风格 / HTTPS 地址统一为 `host/group/repo`，主机名不区分大小写，忽略 `.git` 后缀）。
- **依赖**：仅依赖 `M-01` (`types.ts`)，可通过 `@relay-space/core/shared` 在浏览器/Renderer 安全运行。
- **状态**：`稳定`（由 `routing-rules.test.ts` 与 `runtime.test.ts` 40+ 用例覆盖）。
- **已知缺口**：无。

---

### M-03 · 需求编排中枢与活文档引擎 (`Core · Relay Orchestrator & Living Spec`)
- **职责**：作为核心应用服务层，协调需求创建（含历史经验主动召回）、人机混编群消息路由（真人被 `@` 触发在/离线检测与通知，多 AI 角色支持并行执棒）、澄清卡片回答与 `[暂定` 待决项自动写入 Living Spec、群消息一键转 AC / 经验账本、Living Spec 双向镜像落盘 `.kite/specs/<REQ>.md`、子任务评审 ≥ 3 轮自动升级人工门控、线上缺陷修复前滚（`父需求/Dn`）、发版说明与每日站会摘要生成、在途运行跟踪及崩溃遗留 `running` 状态自动恢复。
- **入口文件**：`packages/core/src/orchestrator.ts`
- **关键文件**：`packages/core/src/orchestrator.ts`、`packages/core/src/runtime/harness-gate.ts`、`packages/core/src/runtime/run-trace.ts`、`packages/core/src/runtime/run-text-buffer.ts`、`packages/core/src/runtime/tool-result-bound.ts`
- **对外接口**：`RelayOrchestrator` 类（核心方法：`createRequirement`（支持 `kind: 'chat'` 自由对话免 Worktree/免需求仪式）、`promoteChatToRequirement`、`forkRequirement`（支持按任意消息轮次 `upToMessageId` 分叉对话上下文或派生含未提交改动的全新隔离 Git Worktree）、`listInboxItems(input?)`（按 `viewerActorId` 精准聚合待批工具权限、待拍板门控、待答澄清与真人接棒事项，单机与多成员 Hub 严格隔离）、`sendHumanMessage`（支持 `preferredMode` 工作模式直选、免 `@` 自然消息自动回落阶段默认模式、非 `@mention` 运行中实时插话 Streaming Steer 与 `externalMsgId` 外部渠道幂等标记）、`setPlanMode`、`runRequirementVerification`（主动执行 `.kite/verify.json` 门禁 + 本地预览服务 HTTP 探活并自动落库实证）、`attemptVerifiedHandoff`（`.kite/verify.json` 宿主强制验收门禁 + `harnessAttestation`，并在 `kind === 'chat'` 自由对话下硬阻断交棒）、`projectMessageToExternalIm`、`handleFeishuInboundPayload`、`syncFeishuBridge`、`resumeLastRun`（基于 `.kite/traces/<runId>.jsonl` 断点续跑）、`submitClarificationAnswers`、`resolveGate`、`resolveToolApproval`、`saveHumanSpecEdit`、`promoteMessageToAc`、`promoteMessageToMemory`、`transitionSubtaskWithGuard`、`createFixForwardBug`、`createPullRequestForRequirement`、`checkRequirementMergeClean`、`mergeRequirementToMain`、`generateReleaseNotes`、`generateStandupSummary`、`buildDeliveryReportMarkdown`、`interruptRun`、`interruptAllRunsAndWait`、`getLastContextBudget`、`onEvent`、`setExecutionLocation('hub' | 'local')`、`setReadOnlyMirrorsRoot(dir)`、`recordRemoteRunnerResult(requirementId, input)`、`recordRemoteRunEvents(dispatchId, events)`、`applyRemoteTool(dispatchId, toolName, args)`、`recordBranchReport(report)`、`flushQueuedDispatches(ownerActorId)`、`getRemoteDispatch(dispatchId)`）；`RemoteDispatchClosedError`（派发已取消或已结束时抛出）；并支持外部 CLI 在 `verify` 阶段输出打回/推进指令时的自动交棒桥接。
- **执行位置语义**：本机模式下所有角色在本机执行，AI 消息标注「我的 AI · 模式 · 本机」。Hub 模式（服务端调用 `setExecutionLocation('hub')`）下，`executeBatonRun` 遇到 `isCodeWritingActor()` 为真的角色不起运行时，改为发 `task_dispatch` 给消息发起人本机（信封带 `mode`、`remoteUrl`、`baseBranch` / `baseCommit`）；发起人离线或不是员工时在群里提示并转「等人」。其余角色在 Hub 执行，工具集经 `restrictToHubReadOnly()` 收窄为只读，消息标注 `location: 'hub'`；外部 CLI 角色（`mustRunOnOwnerMachine()`）也派发到本机。
- **远程派发生命周期**：每次派发建一条 `RemoteDispatch`（`queued → running → done | cancelled`，PG 表 `remote_dispatches`）。持棒人离线时为 `queued`，上线（SSE 连接）后 `flushQueuedDispatches()` 开始执行；`running` 时在 Hub 建一条 run，信封带 `dispatchId`、`hubRunId` 与 Hub 命名的需求分支 `requirementBranch`（`req/<id>-<slug>`）。本机经 `recordRemoteRunEvents` 回传执行轨迹，经 `applyRemoteTool` 执行 `check_ac_item` / `attach_evidence` / `handoff_baton`（交棒前要求最新分支状态里没有未推送提交和未提交文件），经 `recordBranchReport` 上报分支状态（PG 表 `branch_reports`，广播 `branch_report_updated`）。`interruptRun` 会取消该需求的排队和执行中派发，之后这些调用和迟到的 `recordRemoteRunnerResult` 都抛 `RemoteDispatchClosedError`；`recordRemoteRunnerResult` 成功后派发转 `done`，同一派发不能交两次结果。
- **Hub 读代码**：Hub 在 `setReadOnlyMirrorsRoot(dir)` 下按 `remoteUrl` 维护只读镜像，切到需求分支（远程没有时退回默认分支）供 `read_file` / `grep_search` 读；`git_diff` 读持棒人本机上传的 diff（`readUploadedDiff`），Hub 不保存也不写代码。
- **运行输出落库语义**：`executeBatonRun` 不再用字符串累加整场运行的 `text_delta`，改用 `createBoundedRunText(maxChars = MAX_PERSISTED_RUN_TEXT_CHARS = 20000)`（`runtime/run-text-buffer.ts`）：内存中只保留开头 `ceil(max/2)` 与结尾 `floor(max/2)` 字符，超出部分计入 `elidedChars`，落库时在中间插入一行「共输出 N 字符，已省略中间 M 字符」的说明；SSE `text_delta` 事件仍按原始分片全量广播，不受影响。
- **工具结果落库语义**：`tool_result` 分支对 SSE 事件与 `tool_trace` 落库统一使用 `boundToolResult(result, maxChars = MAX_TOOL_RESULT_CHARS = 200000)`（`runtime/tool-result-bound.ts`）：超限替换为 `{ __truncated, originalChars, note, preview }`（保留序列化文本的开头与结尾），stub 不比原文小时原样返回，不可序列化的结果返回 `__unserializable` stub 而不再抛错；tool-call / tool-result 配对不变。
- **依赖**：`M-01`、`M-02`、`M-04`、`M-05`、`M-07`。
- **状态**：`稳定`（由 `relay.test.ts`、`runtime.test.ts`、`lifecycle.test.ts`、`release-notes.test.ts`、`run-text-buffer.test.ts`、`collab-execution-location.test.ts` 覆盖）。
- **已知缺口**：
  - 「持棒人」暂取消息发起人，不是需求上的人类持棒人（方案 P2-1）；
  - `getActorsPresence()` 在没有 Hub 实时在线记录时，仍以 `Boolean(settings.syncServerUrl)` 粗略判定真人在线（`orchestrator.ts:225-226`）。

---

### M-04 · 上下文编译器、技能记忆与 MCP 连接 (`Core · Context, Memory & MCP Discovery`)
- **职责**：为每次 Agent 运行构建高信噪比、受字符预算保护的上下文：过滤 `tool_trace` 噪音、按预算从新到旧折叠早期群聊、固定注入当前 Living Spec & AC（`kind: 'chat'` 自由对话自动切换零仪式助手提示词）、上一棒交接单、工作区与用户级全局技能目录（`.kite/skills` / `.claude/skills` / `.agents/skills` + `~/.kite/skills` / `~/.claude/skills` / `~/.agents/skills`，支持 `SKILL.md` 目录与扁平 `.md`，日常仅注入索引由 `read_skill` 渐进披露，当用户消息显式输入 `/skill名` 时在 `<turn_context>` 第 0 轮自动挂载全文，并支持本地目录/`.zip`/Git 或 HTTP URL 导入与 `.kite-source.json` 一键同步更新）、自定义专家子智能体目录（`.kite/agents/*.md` / `.claude/agents/*.md`）、项目经验账本（`.kite/memory.md`）以及用户全局与工作区双层 MCP 服务清单（`~/.kite/mcp.json` + `.kite/mcp.json`，同名仓库级覆盖全局级，脱敏不泄露环境变量值）；同时提供真实 stdio / HTTP MCP 热连接池（`sharedMcpConnectionPool`，JSON-RPC 2.0，支持 HTTP SSE 与 `mcp-session-id`），执行期仅信任 `~/.kite/mcp.json` 与 `.kite/mcp.json`（`.mcp.json` 仅发现/展示），先做角色授权预检，已授权 server 并行连接并按白名单生成 `mcp__<server>__<tool>` 工具（或 `> 8` 个工具时走 `tool_search` 延迟解锁）。
- **入口文件**：`packages/core/src/runtime/context-compiler.ts`、`packages/core/src/runtime/skills-memory.ts`、`packages/core/src/runtime/mcp-client.ts`、`packages/core/src/runtime/agent-profiles.ts`
- **关键文件**：`packages/core/src/runtime/context-compiler.ts`、`packages/core/src/runtime/workspace-files.ts`、`packages/core/src/runtime/repo-map.ts`、`packages/core/src/runtime/skills-memory.ts`、`packages/core/src/runtime/starter-templates.ts`、`packages/core/src/runtime/mcp-client.ts`、`packages/core/src/runtime/agent-profiles.ts`
- **对外接口**：`compileRunContext(params)`、`buildSystemPrompt(ctx, options?)`（支持 `prefixCacheSafe` 静态前缀锁定与 `modelTier` 自适应厚度）、`extractInvokedSkillNames(text)`、`buildDynamicTurnContext(ctx)`（将实时 Git 状态、按查询召回的 `<recalled_memory>`、`<invoked_skills>` 当轮激活全文、RepoMap 与 `@file#L` 切片下沉至最终用户消息尾部以保护大模型 Prefix KV Cache）、`measurePinnedContextChars(ctx)`、`buildRepoMap(rootDir, queryText?, options?)`、`extractFileSliceRefs(text)`、`resolveFileSlices(workingDir, messages, options?)`、`listWorkspaceFiles(rootDir, options?)`、`listStarterTemplates()`、`applyStarterTemplate(repoRoot, templateId, options?)`（含 `tencent-memory-pack` 团队记忆与角色装备套件）、`loadWorkspaceSkills(repoRoot, maxChars?, options?)`（支持 `roles:` frontmatter 按角色装配过滤与 `.kite-source.json` `originUrl` 元数据）、`normalizeSkillMarkdown`、`upsertSkillFile`、`importSkillFromDirectory`、`importSkillFromArchive`（含防 Zip-Slip 校验）、`importSkillFromUrl`、`refreshImportedSkill`、`isSkillEquippedForRole(skill, roleKey)`、`findWorkspaceSkill(repoRoot, name)`、`readSkillFile(skill, resource?, maxChars?)`、`parseFrontmatter(raw)`、`loadProjectMemory(repoRoot)`、`recallProjectMemoryEntries(repoRoot, options?)`、`isTransientRuntimeErrorNoise(title, detail)`、`listProjectMemoryHeaders(repoRoot)`、`appendProjectMemory(repoRoot, entry)`、`isTrustedMcpSourceFile`、`upsertMcpServerConfig`、`deleteMcpServerConfig`、`loadWorkspaceMcpServers(repoRoot)`、`loadWorkspaceMcpConfigs(repoRoot)`、`createMcpClient(config, options?)`、`McpStdioClient`、`McpHttpClient`、`McpConnectionPool`、`sharedMcpConnectionPool`（含 `evictServer` 热更新驱逐）、`searchMcpCatalog(catalog, query, server?, limit?)`、`buildMcpRuntimeTools(ctx, options?)`（支持 `deferTools` + `tool_search` + `mcp_call_tool` 渐进式按需解锁）、`hasAnyMcpGrant(allowedTools)`、`isMcpServerAllowed(allowedTools, server)`、`isMcpToolAllowed(allowedTools, server, tool)`、`loadCustomAgents(repoRoot)`、`resolveCustomAgent(repoRoot, roleName)`。
- **依赖**：`M-01`、`M-02`、`M-07`（`resolveSafePath` 用于技能资源与 `@file#L` 切片读取）、Node `node:fs` / `node:path` / `node:child_process`、`ai`（`jsonSchema` / `tool`）。
- **状态**：`稳定`（由 `runtime.test.ts`、`mcp-client.test.ts`、`mcp-pool.test.ts`、`mcp-notice.test.ts`、`skills-progressive.test.ts`、`custom-agents.test.ts`、`memory-ledger.test.ts`、`context-budget.test.ts`、`harness-phase2b.test.ts` 覆盖）。
- **已知缺口**：无。

---

### M-05 · 内置原生与外部 CLI 双模运行时 (`Core · Native & External CLI Runtimes`)
- **职责**：统一实现 `AgentRuntime` 流式执行接口：(1) `NativeRuntime` 基于 Vercel AI SDK 驱动多模型配置（`ModelProfile`）与零配置 Demo 接力演示，默认 40 步工具上限并在 `finishReason === 'tool-calls'` 撞上限或无文字时自动补发无工具收尾总结轮，支持 `runIsolatedSubagent()` 在洁净上下文派生子智能体（严格受父角色 `allowedTools` 权限交集约束，并支持 `.kite/agents` 自定义专家配置进一步收窄工具与系统提示词），真实 Provider 分支会合并工作区 MCP 工具并保证结束/失败/中止时关闭连接；(2) `ExternalCliRuntime` 无头调用本机 `Claude Code`、`Codex` 与 `Qoder CN` CLI，按角色写/Shell 权限自动映射 `--permission-mode`、`--sandbox` 与安全测试命令白名单，并在 `每次询问` 模式下启动前触发交互式权限审批卡。
- **入口文件**：`packages/core/src/runtime/native-runtime.ts`、`packages/core/src/runtime/external-cli-runtime.ts`
- **关键文件**：`packages/core/src/runtime/native-runtime.ts`、`packages/core/src/runtime/acp-runtime.ts`、`packages/core/src/runtime/external-cli-runtime.ts`、`packages/core/src/runtime/external-editors.ts`、`packages/core/src/runtime/model-pricing.ts`
- **对外接口**：`NativeRuntime`（三重预算分批循环 + `[Runtime Meter]` 自省反馈 + `TencentDB-Agent-Memory` Proxy 请求头注入 + 429/5xx 重试降级）、`buildMemoryProxyHeaders(memoryProxy, actorId, sessionId)`、`buildCoreMessagesForContext(ctx)`（含 `<turn_context>` 尾部拼接与出站 PII 脱敏）、`calculateModelCostUsd`、`inferModelTier(modelName, override?)`、`formatRuntimeMeter(params)`、`withRetryAndFallback`、`resolveSubagentTools(parentAllowed, readOnly, profileTools?)`、`buildSubagentActorContext(parentCtx, input)`、`AcpRuntime`、`resolveAcpBinary(flavor)`（标准双向 JSON-RPC `ACP v1` 运行时，原生接入 `WorkBuddy / CodeBuddy / Claude Code / Codex / FreeHand` 实时流式轨迹与权限审批回调）、`ExternalCliRuntime`、`detectInstalledRuntimes()`、`buildExternalCliArgs(type, prompt, options)`、`detectAvailableExternalApps(searchDirs?, platform?)`、`buildOpenInAppArgs(appId, targetDir, searchDirs?, platform?)`、`resolveExternalUrlAction(targetUrl, appRendererOrigin?)`。
- **依赖**：`ai`、`@ai-sdk/anthropic`、`@ai-sdk/openai`、`M-04`（MCP 客户端/自定义 Agent 配置/技能工具）、`M-06`、`M-07`、Node `node:child_process`。
- **状态**：`稳定`（由 `relay.test.ts`、`runtime.test.ts`、`runtime-cli.test.ts`、`custom-agents.test.ts`、`harness-phase2a.test.ts` 覆盖）。
- **已知缺口**：无。

---

### M-06 · 沙箱工具箱、生命周期钩子与后台会话 (`Core · Runtime Tools, Sandbox & Command Policy`)
- **职责**：按当前角色 `allowedTools` 白名单构造 Agent 可调用工具集（含 `submit_plan` Plan-First 写锁、`read_skill` 恒暴露只读、`upsert_skill` / `upsert_mcp_server` 受控安装工具、`kind === 'chat'` 自由对话自动剥离流程流转工具、优先 `rg` 支持正则/glob/上下文行的 `grep_search`、支持多块原子回滚的 `edit_file`、`start_bg_session`/`read_bg_session`/`stop_bg_session` 长驻后台进程工具），通过 `evaluateCommandPolicy()` 拦截高危 Shell，通过 `execInSeatbeltSandbox()` 与 `buildMacOsSeatbeltProfile()` 在 macOS 上对前台命令与后台进程统一实施 `/usr/bin/sandbox-exec` 内核级写边界隔离，并支持 `.kite/hooks.json` 的 `preToolUse`/`postToolUse`/`preHandoff` 确定性钩子。
- **入口文件**：`packages/core/src/runtime/tools.ts`、`packages/core/src/runtime/tool-policy.ts`、`packages/core/src/runtime/seatbelt-sandbox.ts`、`packages/core/src/runtime/hooks-runner.ts`、`packages/core/src/runtime/background-sessions.ts`
- **关键文件**：`packages/core/src/runtime/tools.ts`、`packages/core/src/runtime/pii-redactor.ts`、`packages/core/src/runtime/diagnostics.ts`、`packages/core/src/runtime/tool-policy.ts`、`packages/core/src/runtime/seatbelt-sandbox.ts`、`packages/core/src/runtime/hooks-runner.ts`、`packages/core/src/runtime/background-sessions.ts`
- **对外接口**：`createRuntimeTools(ctx, callbacks, worktreeManager, options?)`、`resolveEffectivePermissionMode(settings?)`（组织级 `orgSecurityPosture === 'strict'` 单调安全收紧守卫）、`computeEffectiveAllowedTools(params)`、`READ_ONLY_GROUP_TOOL_CEILING`（群聊非 Owner 只读工具天花板与多消息交集防越权）、`createPiiRedactionVault()`、`redactPiiText(input, vault?)`、`redactPiiValue(value, vault?)`、`isValidChineseId18(candidate)`（含国标 GB 11643-1999 校验位核验的出站本土 PII 与密钥脱敏 + 本机写盘真实密钥保险箱无损回填）、`checkWrittenFileDiagnostics(filePath, content, options?)`、`evaluateCommandPolicy(command)`、`execInSeatbeltSandbox(command, options)`、`buildMacOsSeatbeltProfile(options)`、`runLifecycleHooks(input)`、`BackgroundSessionManager`、`backgroundSessionManager`、`stripAnsiCodes(input)`、`extractPreviewUrls(output)`、`detectDefaultDevCommand(workingDir)`。
- **工具返回体积契约**：`read_file` 返回 `{ filePath, totalLines, startLine, endLine, content, truncated, nextStartLine, note? }`，受三重上限约束 —— `MAX_READ_FILE_LINES = 2000`、`MAX_READ_FILE_LINE_CHARS = 2000`、`MAX_READ_FILE_CHARS = 100000`。其余工具各自设限（`run_command` stdout 8000 / stderr 4000、`git_diff` 12000、`list_dir` 100 条、`grep_search` 默认 50 条上限 100 条、`read_bg_session` 默认 6000 字符上限 16000 字符）。
- **依赖**：`ai`、`zod`、`M-04`、`M-07`、Node `node:fs` / `node:child_process`。
- **状态**：`稳定`（由 `sandbox-safety.test.ts`、`read-file-bounds.test.ts`、`skills-progressive.test.ts`、`harness-phase1.test.ts`、`harness-phase2b.test.ts` 覆盖）。
- **已知缺口**：`tool_result` 的通用体积兜底已在 `M-03` 侧补齐（`boundToolResult`），但它仅约束落库与广播，超大输出仍可能在运行期瞬时占堆。

---

### M-07 · Git Worktree 隔离、快照回滚与 PR 协同 (`Core · Worktree, Checkpoints & PR Sync`)
- **职责**：为每个进入编码阶段的需求在 `.relay-worktrees/<req>` 下创建独立 Git Worktree 与分支；提供基于 `fs.realpathSync` 最长存在前缀校验的 `resolveSafePath()` 防符号链接沙箱逃逸及 `isProtectedWritePath()` 禁止 Agent 篡改 `.git/`（含大小写变体）；合并输出分支已提交（`merge-base..HEAD`）与未提交 Diff；支持运行前自动 Checkpoint SHA 捕获与一键回退；封装 `gh` / `glab` CLI 一键创建 PR 与拉取 PR Review 评论。
- **入口文件**：`packages/core/src/worktree/worktree-manager.ts`
- **关键文件**：`packages/core/src/worktree/worktree-manager.ts`
- **对外接口**：`WorktreeManager` 类（`isGitRepo`、`getRemoteUrl`（读 `origin`）、`ensureWorktree`、`forkWorktree(repoPath, newRequirementId, slugTitle, sourceWorkDir?)`（基于原分支/工作区 HEAD 新建隔离 Worktree 并无损同步未提交增删改与未跟踪文件）、`prepareDispatchWorktree`（先 fetch，从基线 commit 建 `.relay-worktrees/<id>` 与 `req/<id>-<slug>` 分支，远程已有需求分支时从远程分支继续，否则从基线开始；基线不在远程直接报错）、`commitAndPush(workDir, branch, message)`（交棒前自动提交并推送需求分支，推送失败返回错误）、`collectBranchReport(workDir, branch, defaultBranch)`（本机 / 远程 HEAD、未推送提交数、未提交文件数、相对分叉点的 diffStat 与 diff）、`checkBranchPushed`（校验分支 HEAD 已推送到远程）、`getStatusSummary`、`getDiff`（同时覆盖分支提交、暂存/未暂存改动与未跟踪新建文本文件）、`removeWorktree`、`rollbackWorktree`、`discardFileChanges(workingDir, filePath)`（单文件安全回滚，不影响其他修改）、`captureCheckpoint`、`restoreToCommit`、`createPullRequest`（支持 GitHub `gh` 及 GitLab 零 `glab` `git push -o merge_request.create` 回退）、`checkMergeClean(repoPath, branchName, defaultBranch)`（基于 `git merge-tree --write-tree` 内存三方合并零破坏检测冲突文件列表）、`mergeBranchToDefault`、`fetchPrComments`）、`resolveSafePath(rootDir, candidate)`、`isProtectedWritePath(rootDir, absPath)`。
- **依赖**：Node `node:child_process` (`git` / `gh` / `glab`)、`node:fs`、`node:path`。
- **状态**：`稳定`（由 `sandbox-safety.test.ts`、`worktree-diff.test.ts`、`collab-execution-location.test.ts` 覆盖）。
- **已知缺口**：无。

---

### M-08 · 外部 IM 渠道投影桥接 (`Core · External IM Channel Bridge`)
- **职责**：实现桌面端需求作战群与外部企业 IM（飞书群自定义机器人 Webhook 及飞书企业自建应用 OpenAPI）的双向交互卡片桥接：构建门控审批卡（含「批准放行 / 打回修改」动作回调按钮）、澄清卡与交接单（含宿主实测通过印章），计算官方 HMAC-SHA256 签名，自动换取并缓存 `tenant_access_token`，并通过 `shouldProjectToExternalIm()` 过滤高频 `tool_trace` 噪音与飞书来源消息回声环路。
- **入口文件**：`packages/core/src/channels/channel-adapter.ts`
- **关键文件**：`packages/core/src/channels/channel-adapter.ts`
- **对外接口**：`ChannelAdapter` 接口、`FeishuBridgeConfig`（支持 `connectionMode: 'websocket' | 'webhook'` 免公网 IP 长连接与 HTTP 回调双模）、`FeishuInteractiveCard`、`parseFeishuInboundEvent(body)`、`decodeFeishuWsFrame(buf)`、`encodeFeishuWsFrame(frame)`（零外部依赖飞书 pbbp2 二进制帧编解码）、`shouldProjectToExternalIm(message)`、`computeFeishuWebhookSign(timestampSec, secret)`、`buildFeishuInteractiveCard(requirement, message, actorName?)`、`FeishuChannelBridge` 类。
- **依赖**：`M-01` (`types.ts`)、Node `node:crypto`、原生 `fetch`。
- **状态**：`稳定`（由 `relay.test.ts` 与 `feishu-bridge.test.ts` 真实本地 HTTP 服务签名与收发单测覆盖）。
- **已知缺口**：无（连接真实外部飞书群需用户在设置页填入群机器人 Webhook URL 或飞书企业自建应用 App ID / Secret）。

---

### M-09 · 多端实时同步、零安装网页协同台与 Runner 注册服务端 (`Server · Multi-Client Sync Hub & Web Workbench`)
- **职责**：提供独立可容器化部署的轻量 HTTP REST + SSE 协同中心（`@relay-space/server`，即企业 Hub）与零安装浏览器端协同工作台（`GET /` 与 `GET /app`，产品/架构/评审人员打开浏览器即可完成企业口令注册登录、新建需求、审阅/编辑 Living Spec & AC、拍板门控、回答澄清卡、查看持棒人分支 Diff 与 `@` 同事），支持多客户端实时同步、基于 SSE 连接生命周期维护真人在线状态（`/api/presence`）、带心跳 TTL 自动清理（`runnerTtlMs`）的算力节点注册表（`/api/runners/register` / `GET /api/runners`），可选 PostgreSQL 写穿持久化（`pg-store.ts`），并内置默认 `127.0.0.1` 绑定、同源感知 `Origin/Host` 白名单防跨站与 DNS Rebinding、`application/json` 强校验、`8MB` 请求体上限及可选 `KITE_SERVER_TOKEN` Bearer 鉴权。Hub 启动时调用 `setExecutionLocation('hub')`，只执行不写代码的角色，写代码的角色派发到员工本机（见 `M-03`）。
- **入口文件**：`packages/server/src/index.ts`
- **关键文件**：`packages/server/src/index.ts`、`packages/server/src/web-ui.ts`、`packages/server/src/pg-store.ts`、`packages/server/Dockerfile`
- **对外接口**：
  - 函数导出：`createKiteSyncServer(options)`（含 `adminEmails`、`runnerTtlMs`、`feishuVerificationToken`）、`renderWebWorkbenchHtml(companyName)`；
  - HTTP 路由：`GET /`、`GET /app`（Web 轻量工作台）；`POST /api/webhooks/feishu`（飞书 `url_verification`、门控卡片回调审批与群内消息幂等回流）；`GET /api/health`、`GET /api/events` (SSE)、`GET /api/presence`、`GET /api/runners`、`POST /api/runners/register`；`GET /api/auth/info`、`POST /api/auth/register|login|logout`、`GET /api/auth/me`、`PATCH /api/auth/twin`；`GET /api/inbox`（按当前登录员工聚合待办事项）；`GET|POST /api/actors`、`PATCH|DELETE /api/actors/:id`（团队共享自定义专家模板同步，带 `owner:<actorId>` 创建者与管理员权限守卫）；`GET|PATCH /api/settings`；`GET|POST /api/workspaces`（`POST` 接收 `remoteUrl`）、`GET|POST /api/projects`、`GET|POST /api/milestones`、`GET /api/standup`；`GET|POST /api/requirements`、`GET|PATCH /api/requirements/:id`，以及 `POST /api/requirements/:id/` 下的 `messages`（接收 `baseline: { branch, commit }`、`attachments`）、`spec`、`gate`、`clarification`、`tool-approval`、`interrupt`、`trigger`、`plan-mode`、`resume`、`promote-ac`、`promote-memory`、`promote-chat`、`upgrade-workflow`、`fork`（`POST /api/requirements/:id/fork`）、`runner-result`（接收 `dispatchId`、`failed`）、`remote-tool`、`remote-events`，以及 `PUT /api/requirements/:id/branch-report`；`GET /api/requirements/:id` 返回 `branchReport` 与 `planModeActive`。
- **配置**：`createKiteSyncServer({ mirrorsDir })`，默认读 `KITE_MIRRORS_DIR`，未设置时为数据库目录下的 `mirrors`，传 `null` 不建只读镜像。
- **权限语义**：Hub 的模型设置只由管理员维护（服务令牌、零配置本地，或 `adminEmails` 中的员工）；其他员工 `PATCH /api/settings` 返回 403，`GET` 时 `apiKey` / `feishuAppSecret` / `modelProfiles[].apiKey` 打码为 `********`。`runner-result` 的 `executedBy.ownerActorId / ownerName` 由服务端改写为当前登录员工，`location` 必须以 `host:` 开头，防止冒充。`remote-tool` / `remote-events` 只接受该派发的持棒人（否则 403），`remote-tool` 只允许 `check_ac_item` / `attach_evidence` / `handoff_baton`（否则 400），`remote-events` 丢弃未知事件类型；`branch-report` 只接受最近一次在本机执行该需求的人（否则 403），`ownerName` 由服务端按登录员工填写；派发已在 Hub 上停止或已交结果时，`remote-tool` / `remote-events` / `runner-result` 返回 409。员工 SSE 连接建立时自动开始其排队中的派发。
- **依赖**：`@relay-space/core` (`M-01`, `M-03`)、Node `node:http` / `node:crypto`、可选 `pg`。
- **状态**：`稳定`（由 `server.test.mjs`、`security.test.mjs`、`validation.test.mjs`、`encoding.test.mjs`、`sse-backpressure.test.mjs`、`lifecycle.test.mjs`、`hub-auth.test.mjs`、`pg-store.test.mjs`、`collab-execution.test.mjs`、`web-and-runners.test.mjs`、`feishu-webhook.test.mjs` 共 24 项集成测试覆盖）。
- **已知缺口**：`GAP-14`（内嵌 Web 页面 `web-ui.ts` 尚未跟进展示 Inbox、Markdown 渲染与会话分叉）。
- **SSE 投递语义（对外行为约定）**：`GET /api/events` 按单连接 `writableLength` 施加 4 MB 背压上限——超限时先跳过 `text_delta`（非持久状态，完整文本由 `message_created` 送达），仍跟不上则服务端主动关闭该连接，客户端经 REST 重新同步。

---

### M-10 · macOS 桌面宿主与安全 IPC 桥 (`Desktop · Electron Main & Preload Bridge`)
- **职责**：作为 macOS 桌面应用主进程宿主，配置原生 `vibrancy: 'sidebar'` 浅色毛玻璃窗口与高清 Dock 图标，初始化本地 `~/.relay-space/relay-space.sqlite` 数据库与 `RelayOrchestrator`，在真人被 `@` 时推送 macOS 原生 `Notification`（点击直达对应需求群），提供原生文件夹选择与 Markdown 保存弹窗，处理 `before-quit` 防重入优雅排空关库，并通过 Preload `contextBridge` 向渲染层暴露类型安全的 `window.relayApi`。
- **入口文件**：`packages/desktop/src/main/index.ts`、`packages/desktop/src/preload/index.ts`
- **关键文件**：`packages/desktop/src/main/index.ts`、`packages/desktop/src/preload/index.ts`、`packages/desktop/electron.vite.config.ts`、`packages/desktop/electron-builder.yml`
- **对外接口**：`window.relayApi`（`RelayDesktopApi` 共 **81 个** 1:1 严格对齐的 `relay:*` IPC invoke 方法 + `onEvent` / `onFocusRequirement` / `onHubStatusChanged` / `onUpdateState` 事件订阅），含 `listInboxItems`、`promoteChatToRequirement`、`forkRequirement`、`resolveToolApproval`、`setPlanMode`、`runVerificationGate`、`resumeLastRun`、`checkMergeClean`、`mergeToMain`、`discardWorktreeFile`、`getBgSessionState`、`startBgSession`、`readBgSession`、`stopBgSession`、`openExternalUrl`、`getContextBudget`、`listWorkspaceFiles`、`listStarterTemplates`、`applyStarterTemplate`、`listExternalApps`、`openInExternalApp`、企业 Hub 登录与分身接口（`getHubStatus`、`hubProbe`、`hubRegister`、`hubLogin`、`hubLogout`、`hubUpdateTwin`、`executeDispatchedTask`、`declineDispatchedTask`）、GitHub Releases 自动更新接口（`getUpdateState`、`checkForUpdates`、`downloadAndInstallUpdate`），以及支持仓库级与用户全局级 (`~/.kite/skills` & `~/.kite/mcp.json`) 的 Skill/MCP 管理与导入刷新接口（`listWorkspaceSkills`、`saveWorkspaceSkill`、`deleteWorkspaceSkill`、`pickAndImportSkill`、`importSkillFromUrl`、`refreshWorkspaceSkill`、`listWorkspaceMcpConfigs`、`saveWorkspaceMcpServer`、`deleteWorkspaceMcpServer`、`testMcpServer`）；并在 `kind === 'chat'` 自由对话下自动跳过 `resolveSendBaseline` 与 `prepareDispatchWorktree`。
- **Hub 模式下的本机执行**：收到 `task_dispatch` 后，`executeDispatchedTaskLocally()` 按信封里的 `remoteUrl` 用 `resolveLocalRepoForDispatch()` 匹配本机仓库，找不到弹「克隆到本机 / 选择已有目录 / 拒绝」并记住选择，再用 `prepareDispatchWorktree()` 在 `.relay-worktrees/<id>` 建需求分支 worktree（远程已有则继续），用本机模型配置执行。执行经 `createRemoteDispatchBridge()` 把轨迹合并后发 `remote-events`、把 AC / 证据 / 交棒发 `remote-tool`；交棒前先 `commitAndPush()`，推送失败不交棒；执行结束和之后每 2 分钟 `PUT branch-report`；最终结果经 `runner-result` 回群。Hub 返回 409（已在 Hub 上停止）时本机停止执行、不再上报。信封要求自动开工或本人分身为 `autopilot` 时直接开工，否则先弹确认，拒绝时调 `declineDispatchedTask` 在群里说明。发送含 `@研发` 的消息前，`resolveSendBaseline()` 校验当前分支已推送，未推送则拦截。个人模型配置不再推送到 Hub。Hub 模式下回退快照 / 回滚 / 提 PR / 合并 / 拉评论 / 建工作区 / 取 diff 等本机 git IPC 被 `HUB_LOCAL_ONLY` 拦截。
- **依赖**：`electron`、`@relay-space/core`。
- **状态**：`稳定`
- **已知缺口**：
  - **GAP-05**：缺少 Main/Preload IPC 自动化测试（含本机执行派发、仓库弹窗、交棒推送与分支上报）。

---

### M-11 · 需求作战群与活文档共编工作台 (`Desktop · Requirement Room & Living Spec UI`)
- **职责**：实现贴边原生 macOS 液态玻璃可折叠侧边栏与需求作战室主界面：顶部极简阶段进度条（含进行中微转圈与一键「确认交付」）、群聊消息流（GFM Markdown 表格/代码块渲染、合并式瀑布流 `AgentTraceCard`、实时运行中状态胶囊、交互式权限审批卡 `ToolApprovalCard`、澄清卡、交接单、门控卡、群内一键 PR/合并交付行动卡）、右侧对话刻度尺快速跳转与底部悬浮回到底部按钮、双层动效 AI 输入框（快捷 `@` 成员、自配多模型秒切、三档执行权限弹窗、上下文窗口分段明细弹窗），以及右侧 Qoder 风格三模式 Living Spec 编辑器、AC 证据抽屉、子任务与 Git Checkpoint 面板。AI 消息头用 `ExecutedByBadge` 显示「我的 AI / X 的 AI · 模式 · 本机 / Hub」；Hub 模式下 `SpecRightPanel` 的 `codeIsRemote` 隐藏本机 git 按钮，变更页改为 `BranchStatusBoard` 需求分支状态板（步骤条、分支名、持棒人与机器、本机 / 远程 HEAD、未推送与未提交数、上报时间，以及「提交、推送、回退、rebase 和合并都在持棒人本机进行」的说明），下方显示持棒人本机上传的相对分叉点 diff；收到 `branch_report_updated` 时刷新。
- **入口文件**：`packages/desktop/src/renderer/src/App.tsx`
- **关键文件**：`packages/desktop/src/renderer/src/App.tsx`、`packages/desktop/src/renderer/src/components/WorkspaceSwitcher.tsx`、`packages/desktop/src/renderer/src/components/AgentTraceCard.tsx`、`packages/desktop/src/renderer/src/components/ComposerAutocomplete.tsx`、`packages/desktop/src/renderer/src/components/ComposerControls.tsx`、`packages/desktop/src/renderer/src/components/OnboardingGuideCard.tsx`、`packages/desktop/src/renderer/src/components/StructuredDiffViewer.tsx`、`packages/desktop/src/renderer/src/components/MessageCards.tsx`、`packages/desktop/src/renderer/src/components/SpecRightPanel.tsx`、`packages/desktop/src/renderer/src/components/MarkdownView.tsx`、`packages/desktop/src/renderer/src/components/SFIcons.tsx`
- **对外接口**：React 根组件 `<App />`、`<InboxView />`（个人「待我处理」精准聚合收件箱）、`<WorkspaceSwitcher />`（侧边栏底部代码仓库卡片与上弹切换菜单）、`<AgentTraceCard />`、`formatRunTelemetrySummary(runs)`、`<ComposerAutocomplete />`（输入框 `@文件` / `@角色` 模糊补全与 `/技能` 斜杠唤起菜单）、`<ComposerControls />`（含四档工作模式胶囊与 Plan-First 只读规划锁）、`<OnboardingGuideCard />`、`isDemoModeUnconfigured()`（首次启动 10 秒三步引导与已装 CLI 一键绑定）、`<StructuredDiffViewer />`（按文件折叠、双色增删行号高亮、单文件回滚与点击行号插入 `@file#L` 返修引用）、`rankHandoffCandidates()`、`<MessageItem />`（含真人优先门控移交卡、宿主实测通过印章 `harnessAttestation`、`execution_plan` 计划审批卡与 `<ForkModeMenu />` 任意轮次双模式会话分叉）、`<SpecRightPanel />`、`<MarkdownView />` 及 SF-Symbols 风格自定义矢量图标集。
- **依赖**：`react`、`lucide-react`、`@relay-space/core/shared`（`M-01`, `M-02`）、`window.relayApi`（`M-10`）。
- **上下文健康度胶囊口径**：`pinnedChars` 取自 `window.relayApi.getContextBudget()`（`M-03` 的 `getLastContextBudget`，Node 侧才读得到 `.kite/*`），在切换需求与 `run_started` 时刷新；点击百分比胶囊向上弹出「上下文窗口」分段明细卡，清晰展示技能/记忆/MCP 清单、Living Spec 与群聊历史各自占比及已自动折叠条数。
- **状态**：`稳定`
- **已知缺口**：
  - **GAP-05**：前端核心交互组件已有 20 个 jsdom 测试文件（44 项）覆盖，Electron Main/Preload IPC 集成仍需人工或无头联调验证。

---

### M-12 · 项目管理、全屏设置中心与全局命令面板 (`Desktop · Project Board, Settings & Cmd+K`)
- **职责**：提供轻量但闭环的多项目管理工作台（`聚焦视图` 按 `focusGroupOf` 聚合球在谁手里、`阶段看板` 拖拽流转、`版本里程碑` 进度追踪与一键导出 Release Notes、`概览与站会` 成员负载及主动型每日站会摘要）、全局 `⌘K` 键盘命令面板（支持搜索跳转与输入一句话回车「极速直出」隔离分支开工）、全屏分类设置中心（`SettingsView`：常规权限与快捷键、多模型配置中心、Skill 技能库可视化 CRUD、MCP 服务管理与实时连通性测试、通知、智能体角色、飞书协同与工作区 Git 信息），以及默认「极速直出 (`lite`)」的新建需求弹窗、新建项目、报线上 Bug（Fix-Forward）、自定义人机角色模态弹窗。
- **入口文件**：`packages/desktop/src/renderer/src/components/ProjectBoardView.tsx`、`packages/desktop/src/renderer/src/components/SettingsView.tsx`、`packages/desktop/src/renderer/src/components/CommandPalette.tsx`、`packages/desktop/src/renderer/src/components/Modals.tsx`
- **关键文件**：`packages/desktop/src/renderer/src/components/ProjectBoardView.tsx`、`packages/desktop/src/renderer/src/components/SettingsView.tsx`、`packages/desktop/src/renderer/src/components/CommandPalette.tsx`、`packages/desktop/src/renderer/src/components/Modals.tsx`
- **对外接口**：`<ProjectBoardView />`、`<SettingsView />`、`<CommandPalette />`、`<NewProjectModal />`、`<NewRequirementModal />`、`<FixForwardBugModal />`、`<RolesManagerModal />`。
- **依赖**：`react`、`lucide-react`、`@relay-space/core/shared`、`window.relayApi`（`M-10`）。
- **状态**：`稳定`
- **已知缺口**：
  - **GAP-05**：缺少 UI 自动化测试。

---

### M-13 · Harness 内部回归评测与真实模型基准套件 (`Eval · Benchmark Scorecard & Live Runner`)
- **职责**：提供双层可复现的微仓库基准评测套件（`@relay-space/eval`）：(1) 离线确定性回归套件（默认 5 项核心防线，`--all` 全量 8 项，覆盖 Seatbelt OS 级写边界防逃逸、`.kite/verify.json` 宿主验收门禁、多块原子 `edit_file` 回滚、`@file#L` 精准上下文切片注入、JSONL Trace 断点续跑与成本核算、Repo Map 符号预算排序、写时即时语法诊断与 `git merge-tree` 无损冲突预检）；(2) 在线真实模型微仓库修复跑分器（`--live`，驱动 `NativeRuntime` 修复真实越界/引用污染缺陷并强制经宿主 `.kite/verify.json` 独立核验，汇总步数、Token、成本与耗时），输出 Markdown / JSON 记分卡。
- **入口文件**：`packages/eval/src/index.ts`、`packages/eval/src/cli.ts`
- **关键文件**：`packages/eval/src/tasks.ts`、`packages/eval/src/live-bench.ts`、`packages/eval/src/runner.ts`、`packages/eval/src/types.ts`、`packages/eval/test/eval.test.mjs`
- **对外接口**：`BUILTIN_EVAL_TASKS`、`EXTENDED_EVAL_TASKS`、`ALL_EVAL_TASKS`、`LIVE_BENCH_TASKS`、`runEvalSuite(options?)`、`runLiveModelEval(options?)`、`formatScorecardMarkdown(card)`、`formatLiveScorecardMarkdown(card)`、CLI `pnpm eval [--all] [--live] [--provider <p>] [--model <m>] [--filter <ids>] [--json] [--out <path>]`。
- **依赖**：`@relay-space/core`（`M-03`, `M-04`, `M-05`, `M-06`, `M-07`）、Node `node:fs` / `node:os` / `node:child_process`。
- **状态**：`稳定`（由 `packages/eval/test/eval.test.mjs` 3 组测试纳入根 `pnpm test` 与 CI `verify` 门禁，8/8 扩展任务与 Live Runner 宿主核验 100% 通过）。
- **已知缺口**：无。
