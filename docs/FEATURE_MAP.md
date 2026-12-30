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

本次核对的主流程是 `build` 到 `verify` 的本机交接。用 `pnpm run demo` 复现命令失败与修复后通过，其他模块的回归结果见 [CI](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml)。

> 注：**GAP-01 / GAP-06（飞书外部 IM 双向投影与回调闭环）已在 `P-07` 关闭**——`packages/core/src/channels/channel-adapter.ts` 已移除 `// v0.2` 占位，真实实现 `FeishuChannelBridge`（支持群自定义机器人 Webhook HMAC-SHA256 加签交互卡片推送 + 飞书自建应用 OpenAPI `tenant_access_token` 换取与 `chat_id` 卡片投递，严格过滤 `tool_trace` 与 `sourceChannel === 'feishu'` 防回声环路），由 `RelayOrchestrator.emit` 自动触发投影；`packages/server` 新增 `POST /api/webhooks/feishu`（支持 `KITE_FEISHU_VERIFICATION_TOKEN` 验签、`url_verification` 握手、交互卡片「批准放行/打回修改」回调驱动 `resolveGate`、以及群内回复 `im.message.receive_v1` 按 `externalMsgId` 幂等回流），由 `feishu-bridge.test.ts` 与 `feishu-webhook.test.mjs` 实测覆盖（实连外部飞书租户仅需在设置页填入真实群 Webhook 或企业自建应用凭据）。

> 注：**GAP-11 / GAP-12 / GAP-13（Hub 只读、Hub 评审看不到本机改动、本机执行不回传）已在 P1 关闭**——Hub 上执行的角色一律经 `restrictToHubReadOnly()`（`packages/core/src/execution-owner.ts:37`）收窄到 `HUB_READ_ONLY_TOOLS`，外部 CLI 角色（`mustRunOnOwnerMachine()`）也派发到本机；Hub 评审的 `git_diff` 读持棒人本机上传的需求分支 diff（`readUploadedDiff`，`packages/core/src/orchestrator.ts:3198`）；本机执行经 `createRemoteDispatchBridge()`（`packages/core/src/runtime/remote-dispatch-bridge.ts:45`）回传执行轨迹、`check_ac_item` / `attach_evidence` / `handoff_baton` 和分支状态；持棒人离线时派发排队，上线后由 `flushQueuedDispatches()` 自动开始。
> **GAP-02（桌面端未接入多端 SSE 同步）已关闭**。`DesktopHubClient` 通过 HTTP 与 SSE 同步中台消息、成员和在线状态，桌面端负责原生 `@` 通知。macOS 启动时只检查登录文件是否存在。只有用户点击「企业协同中台 → 恢复上次登录」才尝试解密。新登录无法加密时只留在内存中。
> 注：**GAP-03（MCP 仅探测不接入）已关闭**——`iter/harness-phase1` 新增 stdio / HTTP MCP 客户端（`runtime/mcp-client.ts`）及 `buildMcpRuntimeTools()`，工作区 `.kite/mcp.json` / `.mcp.json` 配置的 MCP Server 会在 NativeRuntime 真实模型运行时连接并按角色白名单注册为 `mcp__<server>__<tool>` 工具；Demo 模式不连接，脱敏边界仍由 `loadWorkspaceMcpServers()` 保持。

> 注：**GAP-04（Runner 注册无心跳超时清理）已关闭**——`packages/server/src/index.ts` 新增 `runnerTtlMs`（默认 `90_000`ms，支持 `KITE_RUNNER_TTL_MS`）与 `pruneStaleRunners()`，在周期巡检、`/api/health` 与 `/api/runners` 读取时自动驱逐失联超时节点，由 `web-and-runners.test.mjs` 验证。

### P1 · 能力半成品或缺少自动化测试防线

| 编号 | 缺口分类 | 所属模块 | 客观现状与源码证据 |
| :--- | :--- | :--- | :--- |
| **GAP-05** | ② 缺少端到端覆盖 | `M-10` / `M-11` / `M-12` 桌面端 | 本地预览已有后台会话和界面测试。[Windows 桌面验证](WINDOWS.md)在 Server 2022 虚拟机完成，Windows 10 和 11 实机、Hub 跨机派发与分支上报仍需联调。 |
| **GAP-14** | ② 双端交互代差 | `M-09` Web 协同工作台 | 服务端 API 已支持 `GET /api/inbox`、`POST /fork`、`tool-approval` 与门控 `nextActorId`，但内嵌零安装页面 `packages/server/src/web-ui.ts` 尚未跟进展示「待我处理 Inbox」、消息 GFM Markdown 渲染、`tool_approval_card` 审批按钮、门控指定下一棒接收人下拉框与一键会话分叉。 |
| **GAP-15** | ② 模型半收口 | `M-01` / `M-03` 持棒归属 | UI 层已完成工作模式胶囊与门控真人接棒置顶（`M-03`），但数据库 `requirements.batonActorId` 在自动流转分支仍会写入内置虚拟 `agent` ID，且 Hub 跨机代码派发暂按 `resolveRunOwner`（最近发言/审批的真人）推断目标机器，尚未拆分为持久化的唯一人类 `ownerActorId` + `activeMode`。 |

### P2 · 文档缺失与反向检查悬空项（地图/文档/声明写了但代码里找不到）

| 编号 | 缺口分类 | 所属模块 | 客观现状与源码证据 |
| :--- | :--- | :--- | :--- |
| **GAP-10** | ① 代码内 `TODO/FIXME` 与版本占位 | 源码 | 0.4.3 核对了后台会话、浏览器、工作树、桌面登录与 IPC 入口，未发现上述标记。其余模块可用 `rg -n "TODO\|FIXME\|XXX\|HACK\|// v0\.2" packages/*/src` 复查。 |
| **GAP-08 / GAP-09** | ③ 文档与实现反向核对 | `M-06` / `M-09` / `M-10` | [中台配置](FAQ.md#team-hub)与桌面登录分别由服务端和 `DesktopHubClient` 处理。`scripts/readme.test.mjs` 核对本地预览的 IPC 名称、[截图保存说明](FAQ.md#截图存在哪里)和登录恢复入口。 |

> 注：**GAP-07（`packages/desktop/package.json` 未使用 `zustand` 依赖）已关闭**——已在 `P-01` 移除 `zustand` 并同步 `pnpm-lock.yaml`。

---

## 二、模块总览索引

| 模块 ID | 模块名称 | 一句话职责 | 状态 |
| :--- | :--- | :--- | :---: |
| **M-01** | [领域模型与持久化存储](#m-01) | 定义全量跨端共享类型契约，并基于内嵌 `sql.js` (SQLite) 提供零原生编译的本地持久化与崩溃容错读取。 | `稳定` |
| **M-02** | [接力状态机与 Brigade 派生工作流](#m-02) | 纯函数实现需求意图分级、阶段流转门控、派生「球在谁手里」状态与 AC 证据完备度程序化审计。 | `稳定` |
| **M-03** | [需求编排中枢与活文档引擎](#m-03) | 串联需求生命周期、人机群聊接力、Living Spec 双向落盘、子任务超限升级、修复前滚、发版说明与站会摘要。 | `稳定` |
| **M-04** | [上下文编译器、技能记忆与 MCP 连接](#m-04) | 按字符预算裁剪群聊噪音，拼装 Living Spec、技能索引、自定义专家目录、`.kite/memory.md` 与工作区 MCP 清单，并连接 stdio/HTTP MCP Server 注册外部工具 | `稳定` |
| **M-05** | [内置原生与外部 CLI 双模运行时](#m-05) | 提供基于 Vercel AI SDK 的内置多模型/零 Key Demo 运行时（含隔离 Subagent 与工具超步自动总结）及 `Claude Code / Codex / Qoder CN` 无头沙箱 CLI 适配器。 | `稳定` |
| **M-06** | [沙箱工具箱与命令安全策略](#m-06) | 向 Agent 暴露角色白名单受控的文件/Git/Spec/证据工具，按三档权限模式（每次询问/自动审批/完全访问）触发交互审批卡，并通过多段拆解策略拦截高危 Shell。 | `稳定` |
| **M-07** | [Git Worktree 隔离、快照回滚与 PR 协同](#m-07) | 管理每需求独立 Git Worktree、防符号链接逃逸与 `.git/` 只读保护、运行前自动 Checkpoint 快照回退、GitHub/零 `glab` GitLab MR 推送与本地合并主分支。 | `稳定` |
| **M-08** | [外部 IM 渠道投影桥接](#m-08) | 实现桌面群聊与飞书群机器人的双向交互卡片投影、HMAC-SHA256 签名与 `tool_trace` 降噪防环路过滤。 | `稳定` |
| **M-09** | [多端实时同步、零安装网页协同台与 Runner 注册服务端](#m-09) | 提供带同源/Origin/Host/Bearer 防护的 HTTP REST + SSE 协同中台、零安装 Web 工作台与带 TTL 清理的 Runner 注册表。 | `稳定` |
| **M-10** | [macOS 与 Windows 桌面宿主及 IPC 桥](#m-10) | 管理 macOS 与 Windows 原生窗口生命周期、系统原生 `@` 通知、文件导出对话框、优雅退出排空及 `window.relayApi` 类型安全桥。 | `稳定` |
| **M-11** | [需求作战群与活文档共编工作台](#m-11) | 渲染贴边液态玻璃可折叠侧边栏、顶部阶段进度条、瀑布流 Agent Trace、GFM Markdown 群聊、交互审批/交付卡、双层模型权限输入框、对话刻度尺与三模式 Living Spec 面板。 | `稳定` |
| **M-12** | [项目管理、全屏设置中心与全局命令面板](#m-12) | 提供六视图 AI 原生工程项目管理工作台（项目集总览、列表台账、阶段看板、分诊池、迭代冲刺、路线图与站会）、全屏分类设置中心与全局 `⌘K` 命令面板。 | `稳定` |
| **M-13** | [Harness 本机演示与评测套件](#m-13) | 基于隔离微仓库提供可复现的 Harness 基准回归评测（沙箱防逃逸、宿主门禁、原子编辑、行切片注入、Trace 断点续跑）与量化记分卡。 | `稳定` |

---

## 三、分模块详细契约

<a name="m-01"></a>

### M-01 · 领域模型与持久化存储 (`Core · Storage & Schema`)
- **职责**：维护全仓统一的数据结构契约（Workspace、Project、Cycle、Milestone、Requirement、Living Spec、Message、Subtask、Evidence、Checkpoint、Actor、AgentRun）及基于 WASM `sql.js` 的嵌入式 SQLite 增删改查、原子落盘、JSON 列损坏容错（`safeJsonParse`）与同毫秒 `rowid` 稳定时间线排序。
- **入口文件**：`packages/core/src/types.ts`、`packages/core/src/db/database.ts`
- **关键文件**：`packages/core/src/types.ts`、`packages/core/src/db/database.ts`、`packages/core/src/presets/roles.ts`、`packages/core/src/shared.ts`
- **对外接口**：
  - 类型导出：`Workspace`（含 `remoteUrl`，按 `origin` 跨机器识别同一仓库）、`Project`（含 `keyPrefix`、`goalMd`、`leadActorId`、`health`、`startDate`、`budgetUsd` 与实时聚合 `spentUsd`/`spentTokens`）、`ProjectHealth`、`Cycle`、`CycleStatus`、`TriageStatus`、`Milestone`、`Requirement`（含 `cycleId`、`estimatePoints`、`triageStatus`、`blockedByIds`、`forkedFromId`、`forkedFromMessageId`）、`RequirementSpec`、`AcItem`、`Message`（含 `tool_approval_card`；AI 消息 payload 可带 `executedBy`，人类消息 payload 可带安全校验后的 `attachments: ImageAttachment[]` 及群聊来源安全元数据）、`ImageAttachment`、`ToolApprovalCardPayload`、`Actor`、`RuntimeType`（`native | workbuddy | codebuddy | claude_code | codex | qoder | acp`）、`AgentRun`、`Subtask`、`VerificationEvidence`、`GitCheckpoint`、`ModelProfile`、`ModelTier`、`OrgSecurityPosture`、`MemoryProxyConfig`、`PermissionMode`、`AppSettings`（含 `piiRedactionEnabled`、`orgSecurityPosture`、`feishuConnectionMode`、`feishuGroupOwnerToolsOnly`、`memoryProxy`）、`RuntimeEvent`（含 `project_updated`/`project_deleted`/`cycle_updated`/`cycle_deleted`/`milestone_updated`）、`ExecutionLocation`（`'hub' | 'host:<机器名>'`）、`ExecutedBy`（`ownerActorId / ownerName / mode / location`）、`TaskDispatchEnvelope`（含 `mode`、`remoteUrl`、`baseBranch`、`baseCommit`）等（通过 `@relay-space/core` 与浏览器安全的 `@relay-space/core/shared` 双入口导出）。
  - 交接凭据增加可选字段 `HarnessAttestation.verificationStatus?: 'unverified' | 'invalid_config' | 'passed' | 'failed'`。旧数据可以没有此字段。展示通过时必须满足 `verifiedByHarness === true`、至少有一条记录、每条命令非空且 `exitCode` 均为数字 `0`。如含状态字段，还须为 `passed`。
  - `packages/core/src/verification-status.ts` 的 `getLatestHandoffCheck` 通过 `shared.ts` 导出。桌面端「变更」和 PR/MR 正文按任务与阶段选取同一条开发交接记录。远端正文仅生成状态与成功命令条数，`buildDeliveryReportMarkdown` 仍供本地导出。
  - 类与预设：`RelayDatabase.open(dbPath)` 及各实体 CRUD 方法（含 `projects`/`cycles`/`requirements` 老库自动无损补列与运行成本聚合）；`PRESET_ACTORS` 默认角色集。
- **依赖**：`sql.js`、`nanoid`、Node `node:fs` / `node:path`（仅 `database.ts`；`types.ts` 与 `shared.ts` 零 Node 依赖以供前端 Renderer 直接引用）。
- **状态**：`稳定`（含 `database-resilience.test.ts` 损坏容错与同毫秒排序单测覆盖）。
- **已知缺口**：无。

---

<a name="m-02"></a>

### M-02 · 接力状态机与 Brigade 派生工作流 (`Core · Relay & Brigade State Machine`)
- **职责**：以纯函数（零 I/O、前后端同构复用）管理需求意图双层关键词自动分级（`lite` vs `full`）、阶段合法转移与人工门控判定（`G1/G2/G3`）、角色 `@` 词边界解析、上下文预算估算、AC 实证完备度审计，以及遵循 Brigade「派生状态不落盘」原则实时计算「球在谁手里」与聚焦视图分组。
- **入口文件**：`packages/core/src/state-machine/relay-rules.ts`、`packages/core/src/state-machine/brigade-workflow.ts`
- **关键文件**：`packages/core/src/state-machine/relay-rules.ts`、`packages/core/src/state-machine/brigade-workflow.ts`、`packages/core/src/state-machine/diff-parser.ts`、`packages/core/src/execution-owner.ts`、`packages/core/src/shared.ts`
- **对外接口**：
  - `classifyRequirementIntent(title, initialPrompt)`、`requiresHumanGate(from, to, tier)`、`canTransitionStage(from, to)`、`parseMentionedRole(text)`、`parseSlashModeCommand(text)`、`WORK_MODE_OPTIONS`、`matchMentionedActors(text, actors)`、`cyclePriority(current)`、`nextAcId(existing)`、`estimateContextBudget(latestSpec, messages, maxDialogueChars?, droppedMessages?, pinnedChars?, maxRecentMessages?)`、`auditAcEvidenceReadiness(spec, evidences)`、`sanitizeImageAttachments(raw)`、`readImageAttachments(payload)`；
  - `parseUnifiedDiff(rawDiff)`、`formatDiffLineRangeRef(filePath, startLine, endLine?)`、`computeTextDiffStats(beforeText, afterText)`、`buildSyntheticUnifiedDiff(input)`（前后端同构统一 Diff 结构化解析、步骤行级增删统计与行号切片引用构造）；
  - `deriveRequirementWorkflow(req, subtasks, actorsById)`、`focusGroupOf(req, derived)`、`isActiveWorkItem(req)`、`isOpenBug(req)`、`deriveParallelMissionBadge(req)`；
  - 执行归属（`execution-owner.ts`）：`isCodeWritingActor(actor)`（Hub 上据此决定派发到本机还是就地执行）、`MODE_LABELS`、`formatExecutedBy(executedBy)`、`readExecutedBy(payload)`、`normalizeRemoteUrl(url)`、`sameRemote(a, b)`（SSH / scp 风格 / HTTPS 地址统一为 `host/group/repo`，主机名不区分大小写，忽略 `.git` 后缀）。
- **依赖**：仅依赖 `M-01` (`types.ts`)，可通过 `@relay-space/core/shared` 在浏览器/Renderer 安全运行。
- **状态**：`稳定`（由 `routing-rules.test.ts` 与 `runtime.test.ts` 覆盖）。
- **已知缺口**：无。

---

<a name="m-03"></a>

### M-03 · 需求编排中枢与活文档引擎 (`Core · Relay Orchestrator & Living Spec`)
- **职责**：作为核心应用服务层，协调需求创建（含历史经验主动召回）、人机混编群消息路由（真人被 `@` 触发在/离线检测与通知，多 AI 角色支持并行执棒）、澄清卡片回答与 `[暂定` 待决项自动写入 Living Spec、群消息一键转 AC / 经验账本、Living Spec 双向镜像落盘 `.kite/specs/<REQ>.md`、子任务评审 ≥ 3 轮自动升级人工门控、线上缺陷修复前滚（`父需求/Dn`）、发版说明与每日站会摘要生成、在途运行跟踪及崩溃遗留 `running` 状态自动恢复。
- **入口文件**：`packages/core/src/orchestrator.ts`
- **关键文件**：`packages/core/src/orchestrator.ts`、`packages/core/src/runtime/harness-gate.ts`、`packages/core/src/runtime/run-trace.ts`、`packages/core/src/runtime/run-text-buffer.ts`、`packages/core/src/runtime/tool-result-bound.ts`
- **对外接口**：`RelayOrchestrator` 类（核心方法：`createProject`、`updateProject`、`deleteProject`、`listCycles`、`createCycle`、`updateCycle`、`deleteCycle`、`createRequirement`（支持 `kind: 'chat'` 自由对话与 `triageStatus: 'triage'` 分诊池收集免启动 AI/免建 Worktree）、`updateRequirementMeta`（支持 `cycleId`/`estimatePoints`/`triageStatus`/`blockedByIds`/`batonActorId`）、`promoteChatToRequirement`、`deriveQuickChatTitle`（自由对话首句自动提取精简语义标题）、`forkRequirement`（支持按任意消息轮次 `upToMessageId` 分叉对话上下文或派生含未提交改动的全新隔离 Git Worktree）、`sendHumanMessage`（支持 `preferredMode` 工作模式直选、免 `@` 自然消息自动回落阶段默认模式、非 `@mention` 运行中实时插话 Streaming Steer 与 `externalMsgId` 外部渠道幂等标记）、`setPlanMode`、`runRequirementVerification`（主动执行 `.kite/verify.json` 门禁 + 本地预览服务 HTTP 探活并自动落库实证）、`attemptVerifiedHandoff`（`.kite/verify.json` 宿主强制验收门禁 + `harnessAttestation`）、`projectMessageToExternalIm`、`resumeLastRun`（基于 `~/.relay-space/run-traces/<项目标识>/<runId>.jsonl` 断点续跑）、`submitClarificationAnswers`、`resolveGate`、`resolveToolApproval`、`saveHumanSpecEdit`、`promoteMessageToAc`、`promoteMessageToMemory`、`transitionSubtaskWithGuard`、`createFixForwardBug`、`createPullRequestForRequirement`、`checkRequirementMergeClean`、`mergeRequirementToMain`、`generateReleaseNotes`、`generateStandupSummary`、`buildDeliveryReportMarkdown`、`interruptRun`、`interruptAllRunsAndWait`、`getLastContextBudget`、`onEvent`、`setExecutionLocation('hub' | 'local')`、`setReadOnlyMirrorsRoot(dir)`、`recordRemoteRunnerResult(requirementId, input)`、`recordRemoteRunEvents(dispatchId, events)`、`applyRemoteTool(dispatchId, toolName, args)`、`recordBranchReport(report)`、`flushQueuedDispatches(ownerActorId)`、`getRemoteDispatch(dispatchId)`）；`RemoteDispatchClosedError`（派发已取消或已结束时抛出）；并支持外部 CLI 在 `verify` 阶段输出打回/推进指令时的自动交棒桥接。
- **交接检查**：本机与持棒人机器从 `build` 交给 `verify` 时，先查工作树中的 `.kite/verify.json`，再回退到仓库根目录。两处都没配置时标为「未验证」，有配置但都不可用时标为「配置错误」。两种情况均允许交接，保留变更信息。实际命令失败或 `preHandoff` 拒绝仍会阻止交接。手动运行检查时，HTTP 预览不能作为命令成功的证据。
- **执行位置语义**：本机模式下所有角色在本机执行，AI 消息标注「我的 AI · 模式 · 本机」。Hub 模式（服务端调用 `setExecutionLocation('hub')`）下，`executeBatonRun` 遇到 `isCodeWritingActor()` 为真的角色不起运行时，改为发 `task_dispatch` 给消息发起人本机（信封带 `mode`、`remoteUrl`、`baseBranch` / `baseCommit`）；发起人离线或不是员工时在群里提示并转「等人」。其余角色在 Hub 执行，工具集经 `restrictToHubReadOnly()` 收窄为只读，消息标注 `location: 'hub'`；外部 CLI 角色（`mustRunOnOwnerMachine()`）也派发到本机。
- **远程派发生命周期**：每次派发建一条 `RemoteDispatch`（`queued → running → done | cancelled`，PG 表 `remote_dispatches`）。持棒人离线时为 `queued`，上线（SSE 连接）后 `flushQueuedDispatches()` 开始执行；`running` 时在 Hub 建一条 run，信封带 `dispatchId`、`hubRunId` 与 Hub 命名的需求分支 `requirementBranch`（`req/<id>-<slug>`）。本机经 `recordRemoteRunEvents` 回传执行轨迹，经 `applyRemoteTool` 执行 `check_ac_item` / `attach_evidence` / `handoff_baton`（交棒前要求最新分支状态里没有未推送提交和未提交文件），经 `recordBranchReport` 上报分支状态（PG 表 `branch_reports`，广播 `branch_report_updated`）。`interruptRun` 会取消该需求的排队和执行中派发，之后这些调用和迟到的 `recordRemoteRunnerResult` 都抛 `RemoteDispatchClosedError`；`recordRemoteRunnerResult` 成功后派发转 `done`，同一派发不能交两次结果。
- **Hub 读代码**：Hub 在 `setReadOnlyMirrorsRoot(dir)` 下按 `remoteUrl` 维护只读镜像，切到需求分支（远程没有时退回默认分支）供 `read_file` / `grep_search` 读；`git_diff` 读持棒人本机上传的 diff（`readUploadedDiff`），Hub 可保存镜像与上传的差异，写代码的任务在持棒人机器执行。
- **运行输出落库语义**：`executeBatonRun` 不再用字符串累加整场运行的 `text_delta`，改用 `createBoundedRunText(maxChars = MAX_PERSISTED_RUN_TEXT_CHARS = 20000)`（`runtime/run-text-buffer.ts`）：内存中只保留开头 `ceil(max/2)` 与结尾 `floor(max/2)` 字符，超出部分计入 `elidedChars`，落库时在中间插入一行「共输出 N 字符，已省略中间 M 字符」的说明；SSE `text_delta` 事件仍按原始分片全量广播，不受影响。
- **工具结果落库语义**：`tool_result` 分支对 SSE 事件与 `tool_trace` 落库统一使用 `boundToolResult(result, maxChars = MAX_TOOL_RESULT_CHARS = 200000)`（`runtime/tool-result-bound.ts`）：超限替换为 `{ __truncated, originalChars, note, preview }`（保留序列化文本的开头与结尾），stub 不比原文小时原样返回，不可序列化的结果返回 `__unserializable` stub 而不再抛错；tool-call / tool-result 配对不变。
- **依赖**：`M-01`、`M-02`、`M-04`、`M-05`、`M-07`。
- **状态**：`稳定`（由 `relay.test.ts`、`runtime.test.ts`、`lifecycle.test.ts`、`release-notes.test.ts`、`run-text-buffer.test.ts`、`collab-execution-location.test.ts` 覆盖）。
- **已知缺口**：
  - 「持棒人」暂取消息发起人，不是需求上的人类持棒人（方案 P2-1）；
  - `getActorsPresence()` 在没有 Hub 实时在线记录时，仍以 `Boolean(settings.syncServerUrl)` 粗略判定真人在线（`orchestrator.ts:225-226`）。

---

<a name="m-04"></a>

### M-04 · 上下文编译器、技能记忆与 MCP 连接 (`Core · Context, Memory & MCP Discovery`)
- **职责**：为每次 Agent 运行构建高信噪比、受字符预算保护的上下文：过滤 `tool_trace` 噪音、按预算从新到旧折叠早期群聊、固定注入当前 Living Spec & AC（`kind: 'chat'` 自由对话自动切换轻量助手提示词）、上一棒交接单、工作区与用户级全局技能目录（`.kite/skills` / `.claude/skills` / `.agents/skills` + `~/.kite/skills` / `~/.claude/skills` / `~/.agents/skills`，支持 `SKILL.md` 目录与扁平 `.md`，只注入索引，正文由 `read_skill` 工具渐进披露）、自定义专家子智能体目录（`.kite/agents/*.md` / `.claude/agents/*.md`）、项目经验账本（`.kite/memory.md`，超预算按条目边界截断）以及工作区 MCP 服务清单（脱敏不泄露环境变量值）；同时提供真实 stdio / HTTP MCP 客户端（JSON-RPC 2.0，支持 HTTP SSE 与 `mcp-session-id`），执行期仅信任 `.kite/mcp.json`（`.mcp.json` 仅发现/展示），先做角色授权预检，已授权 server 并行连接并按白名单生成 `mcp__<server>__<tool>` 工具，失败/跳过记入 `errors` 并通过 `reportNotice` 写入 `[MCP]` 流转日志。
- **入口文件**：`packages/core/src/runtime/context-compiler.ts`、`packages/core/src/runtime/skills-memory.ts`、`packages/core/src/runtime/mcp-client.ts`、`packages/core/src/runtime/agent-profiles.ts`
- **关键文件**：`packages/core/src/runtime/context-compiler.ts`、`packages/core/src/runtime/workspace-files.ts`、`packages/core/src/runtime/repo-map.ts`、`packages/core/src/runtime/skills-memory.ts`、`packages/core/src/runtime/starter-templates.ts`、`packages/core/src/runtime/mcp-client.ts`、`packages/core/src/runtime/agent-profiles.ts`
- **对外接口**：`compileRunContext(params)`、`buildSystemPrompt(ctx, options?)`（支持 `prefixCacheSafe` 静态前缀锁定与 `modelTier` 自适应厚度）、`buildDynamicTurnContext(ctx)`（将实时 Git 状态、按查询召回的 `<recalled_memory>`、RepoMap 与 `@file#L` 切片下沉至最终用户消息尾部以保护大模型 Prefix KV Cache）、`measurePinnedContextChars(ctx)`、`buildRepoMap(rootDir, queryText?, options?)`、`extractFileSliceRefs(text)`、`resolveFileSlices(workingDir, messages, options?)`、`listWorkspaceFiles(rootDir, options?)`、`listStarterTemplates()`、`applyStarterTemplate(repoRoot, templateId, options?)`（含 `tencent-memory-pack` 团队记忆与角色装备套件）、`loadWorkspaceSkills(repoRoot, maxChars?, options?)`（支持 `roles:` frontmatter 按角色装配过滤）、`isSkillEquippedForRole(skill, roleKey)`、`findWorkspaceSkill(repoRoot, name)`、`readSkillFile(skill, resource?, maxChars?)`、`parseFrontmatter(raw)`、`loadProjectMemory(repoRoot)`、`recallProjectMemoryEntries(repoRoot, options?)`、`isTransientRuntimeErrorNoise(title, detail)`（拦截瞬态网络/限流报错污染长期经验账本）、`listProjectMemoryHeaders(repoRoot)`、`appendProjectMemory(repoRoot, entry)`、`loadWorkspaceMcpServers(repoRoot)`、`loadWorkspaceMcpConfigs(repoRoot)`、`createMcpClient(config, options?)`、`McpStdioClient`、`McpHttpClient`、`McpConnectionPool`、`sharedMcpConnectionPool`、`searchMcpCatalog(catalog, query, server?, limit?)`、`buildMcpRuntimeTools(ctx, options?)`（支持 `deferTools` + `tool_search` + `mcp_call_tool` 渐进式按需解锁，大幅缩减多 MCP 首轮 Schema 开销）、`hasAnyMcpGrant(allowedTools)`、`isMcpServerAllowed(allowedTools, server)`、`isMcpToolAllowed(allowedTools, server, tool)`、`loadCustomAgents(repoRoot)`、`resolveCustomAgent(repoRoot, roleName)`。
- **依赖**：`M-01`、`M-02`、`M-07`（`resolveSafePath` 用于技能资源与 `@file#L` 切片读取）、Node `node:fs` / `node:path` / `node:child_process`、`ai`（`jsonSchema` / `tool`）。
- **状态**：`稳定`（由 `runtime.test.ts`、`mcp-client.test.ts`、`mcp-pool.test.ts`、`mcp-notice.test.ts`、`skills-progressive.test.ts`、`custom-agents.test.ts`、`memory-ledger.test.ts`、`context-budget.test.ts`、`harness-phase2b.test.ts` 覆盖）。
- **已知缺口**：无。

---

<a name="m-05"></a>

### M-05 · 内置原生与外部 CLI 双模运行时 (`Core · Native & External CLI Runtimes`)
- **Windows CLI**。`packages/core/src/runtime/windows-cli.ts` 中的 `windowsCliPath` 补充 npm 和用户目录。`findWindowsCli` 与 `windowsInvocation` 解析原生程序和标准 npm 入口。外部 CLI、ACP 与 MCP 使用参数数组传递提示词。程序查找不搜索工作区相对路径。
- **职责**：统一实现 `AgentRuntime` 流式执行接口：(1) `NativeRuntime` 基于 Vercel AI SDK 驱动多模型配置（`ModelProfile`）与零配置 Demo 接力演示，默认 40 步工具上限并在 `finishReason === 'tool-calls'` 撞上限或无文字时自动补发无工具收尾总结轮，支持 `runIsolatedSubagent()` 在洁净上下文派生子智能体（严格受父角色 `allowedTools` 权限交集约束，并支持 `.kite/agents` 自定义专家配置进一步收窄工具与系统提示词），真实 Provider 分支会合并工作区 MCP 工具并保证结束/失败/中止时关闭连接；(2) `ExternalCliRuntime` 无头调用本机 `Claude Code`、`Codex` 与 `Qoder CN` CLI，按角色写/Shell 权限自动映射 `--permission-mode`、`--sandbox` 与安全测试命令白名单，并在 `每次询问` 模式下启动前触发交互式权限审批卡。
- **演示与真实运行**：桌面端的 **Demo 模式** 模拟助手消息和交接。单独为角色绑定的 CLI 或模型仍可能接收项目内容并消耗额度。练习前请确认所有角色都用内置引擎，默认模型选 Demo。脚本本身不修改项目源码，也不生成测试结果。项目配置了有效的 `.kite/verify.json` 时，Kite 仍会在交接时实际运行其中的命令，失败会阻止交接。请只在你信任的项目中试用。外部 CLI 退出时不一定请求交接。若要在验收前复查，打开「右侧面板 → 变更 → 运行宿主门禁」。`M-13` 的免密钥示例会实际执行命令。
- **入口文件**：`packages/core/src/runtime/native-runtime.ts`、`packages/core/src/runtime/external-cli-runtime.ts`
- **关键文件**：`packages/core/src/runtime/native-runtime.ts`、`packages/core/src/runtime/acp-runtime.ts`、`packages/core/src/runtime/external-cli-runtime.ts`、`packages/core/src/runtime/external-editors.ts`、`packages/core/src/runtime/model-pricing.ts`
- **对外接口**：`NativeRuntime`（三重预算分批循环 + `[Runtime Meter]` 自省反馈 + `TencentDB-Agent-Memory` Proxy 请求头注入 + 429/5xx 重试降级）、`buildMemoryProxyHeaders(memoryProxy, actorId, sessionId)`、`buildCoreMessagesForContext(ctx)`（含 `<turn_context>` 尾部拼接与出站 PII 脱敏）、`calculateModelCostUsd`、`inferModelTier(modelName, override?)`、`formatRuntimeMeter(params)`、`withRetryAndFallback`、`resolveSubagentTools(parentAllowed, readOnly, profileTools?)`、`buildSubagentActorContext(parentCtx, input)`、`AcpRuntime`、`resolveAcpBinary(flavor)`（标准双向 JSON-RPC `ACP v1` 运行时，原生接入 `WorkBuddy / CodeBuddy / Claude Code / Codex / FreeHand` 实时流式轨迹与权限审批回调）、`ExternalCliRuntime`、`detectInstalledRuntimes()`、`buildExternalCliArgs(type, prompt, options)`、`detectAvailableExternalApps(searchDirs?, platform?)`、`buildOpenInAppArgs(appId, targetDir, searchDirs?, platform?, fileTarget?)`（支持本地 IDE `--reuse-window -g file:line` 精准定位行号与访达 `-R` 定位文件）、`resolveExternalUrlAction(targetUrl, appRendererOrigin?)`。
- **依赖**：`ai`、`@ai-sdk/anthropic`、`@ai-sdk/openai`、`M-04`（MCP 客户端/自定义 Agent 配置/技能工具）、`M-06`、`M-07`、Node `node:child_process`。
- **状态**：`稳定`（由 `relay.test.ts`、`runtime.test.ts`、`runtime-cli.test.ts`、`custom-agents.test.ts`、`harness-phase2a.test.ts` 覆盖）。
- **已知缺口**：无。

---

<a name="m-06"></a>

### M-06 · 沙箱工具箱、生命周期钩子与后台会话 (`Core · Runtime Tools, Sandbox & Command Policy`)
- **运行记录**。新记录写在用户主目录。恢复旧任务时可以读取原有的项目内记录。自动提交前检查待提交的旧记录，升级后请按[运行记录说明](FAQ.md#运行记录存在哪里)检查已有文件及历史。
- **本机预览**。工具和手动检查通过 `workspaceRoots` 告知 `inspectBrowserPage` 工作树和仓库位置。若系统临时目录位于项目内则跳过浏览器检查。自动截图保存在独立的临时目录中，任务证据可能另存图像。工作树自动提交前检查旧版文件，遇到待提交的 `.kite/screenshots/page-<时间戳>.png` 会暂停。已有历史需单独核对。
- **Windows 命令**。`packages/core/src/runtime/windows-process.ts` 的 `execWindowsCommand` 用系统 `cmd.exe` 运行项目命令。`stopWindowsTree` 在超时或停止时结束该子进程树。没有 macOS Seatbelt 的目录限制。`project-config.ts` 通过 `readProjectConfig` 读取 UTF-8 或带字节序标记的 UTF-16LE 检查与钩子配置。
- **职责**：按当前角色 `allowedTools` 白名单构造 Agent 可调用工具集（含 `submit_plan` Plan-First 写锁、常规对话提供只读 `read_skill`，显式限制工具集时遵守上限，`upsert_skill` 与 `upsert_mcp_server` 分别按角色授权、优先 `rg` 支持正则/glob/上下文行的 `grep_search`、支持多块原子回滚的 `edit_file`、`start_bg_session`/`read_bg_session`/`stop_bg_session` 长驻后台进程工具），通过 `evaluateCommandPolicy()` 拦截高危 Shell，通过 `execInSeatbeltSandbox()` 在 macOS 上实施 `/usr/bin/sandbox-exec` 内核级写边界隔离，并支持 `.kite/hooks.json` 的 `preToolUse`/`postToolUse`/`preHandoff` 确定性钩子。
- **入口文件**：`packages/core/src/runtime/tools.ts`、`packages/core/src/runtime/tool-policy.ts`、`packages/core/src/runtime/seatbelt-sandbox.ts`、`packages/core/src/runtime/hooks-runner.ts`、`packages/core/src/runtime/background-sessions.ts`
- **关键文件**：`packages/core/src/runtime/tools.ts`、`packages/core/src/runtime/pii-redactor.ts`、`packages/core/src/runtime/diagnostics.ts`、`packages/core/src/runtime/tool-policy.ts`、`packages/core/src/runtime/seatbelt-sandbox.ts`、`packages/core/src/runtime/hooks-runner.ts`、`packages/core/src/runtime/background-sessions.ts`
- **对外接口**：`createRuntimeTools(ctx, callbacks, worktreeManager)`、`resolveEffectivePermissionMode(settings?)`（组织级 `orgSecurityPosture === 'strict'` 单调安全收紧守卫）、`computeEffectiveAllowedTools(params)`、`READ_ONLY_GROUP_TOOL_CEILING`（群聊非 Owner 只读工具天花板与多消息交集防越权）、`redactPiiText(input)`、`redactPiiValue(value)`、`isValidChineseId18(candidate)`（含国标 GB 11643-1999 校验位核验的出站本土 PII 与密钥脱敏中间件）、`checkWrittenFileDiagnostics(filePath, content, options?)`、`evaluateCommandPolicy(command)`、`execInSeatbeltSandbox(command, options)`、`runLifecycleHooks(input)`、`BackgroundSessionManager`、`backgroundSessionManager`、`stripAnsiCodes(input)`、`extractPreviewUrls(output)`、`detectDefaultDevCommand(workingDir)`。
- **工具返回体积契约**：`read_file` 返回 `{ filePath, totalLines, startLine, endLine, content, truncated, nextStartLine, note? }`，受三重上限约束 —— `MAX_READ_FILE_LINES = 2000`、`MAX_READ_FILE_LINE_CHARS = 2000`、`MAX_READ_FILE_CHARS = 100000`。其余工具各自设限（`run_command` stdout 8000 / stderr 4000、`git_diff` 12000、`list_dir` 100 条、`grep_search` 默认 50 条上限 100 条、`read_bg_session` 默认 6000 字符上限 16000 字符）。
- **依赖**：`ai`、`zod`、`M-04`、`M-07`、Node `node:fs` / `node:child_process`。
- **状态**：`稳定`（由 `sandbox-safety.test.ts`、`read-file-bounds.test.ts`、`skills-progressive.test.ts`、`harness-phase1.test.ts`、`harness-phase2b.test.ts` 覆盖）。
- **已知缺口**：`tool_result` 的通用体积兜底已在 `M-03` 侧补齐（`boundToolResult`），但它仅约束落库与广播，超大输出仍可能在运行期瞬时占堆。

---

<a name="m-07"></a>

### M-07 · Git Worktree 隔离、快照回滚与 PR 协同 (`Core · Worktree, Checkpoints & PR Sync`)
- **职责**：为每个进入编码阶段的需求在 `.relay-worktrees/<req>` 下创建独立 Git Worktree 与分支；提供基于 `fs.realpathSync` 最长存在前缀校验的 `resolveSafePath()` 防符号链接沙箱逃逸及 `isProtectedWritePath()` 禁止 Agent 篡改 `.git/`（含大小写变体）；合并输出分支已提交（`merge-base..HEAD`）与未提交 Diff；支持运行前自动 Checkpoint SHA 捕获与一键回退；封装 `gh` / `glab` CLI 一键创建 PR 与拉取 PR Review 评论。
- **入口文件**：`packages/core/src/worktree/worktree-manager.ts`
- **关键文件**：`packages/core/src/worktree/worktree-manager.ts`
- **对外接口**：`WorktreeManager` 类（`isGitRepo`、`getRemoteUrl`（读 `origin`）、`ensureWorktree`、`forkWorktree(repoPath, newRequirementId, slugTitle, sourceWorkDir?)`（基于原分支/工作区 HEAD 新建隔离 Worktree 并无损同步未提交增删改与未跟踪文件）、`prepareDispatchWorktree`（先 fetch，从基线 commit 建 `.relay-worktrees/<id>` 与 `req/<id>-<slug>` 分支，远程已有需求分支时从远程分支继续，否则从基线开始；基线不在远程直接报错）、`commitAndPush(workDir, branch, message)`（交棒前自动提交并推送需求分支，推送失败返回错误）、`collectBranchReport(workDir, branch, defaultBranch)`（本机 / 远程 HEAD、未推送提交数、未提交文件数、相对分叉点的 diffStat 与 diff）、`checkBranchPushed`（校验分支 HEAD 已推送到远程）、`getStatusSummary`、`getDiff`（同时覆盖分支提交、暂存/未暂存改动与未跟踪新建文本文件）、`removeWorktree`、`rollbackWorktree`、`discardFileChanges(workingDir, filePath)`（单文件安全回滚，不影响其他修改）、`captureCheckpoint`、`restoreToCommit`、`createPullRequest`（支持 GitHub `gh` 及 GitLab 零 `glab` `git push -o merge_request.create` 回退）、`checkMergeClean(repoPath, branchName, defaultBranch)`（基于 `git merge-tree --write-tree` 内存三方合并零破坏检测冲突文件列表）、`mergeBranchToDefault`、`fetchPrComments`）、`resolveSafePath(rootDir, candidate)`、`isProtectedWritePath(rootDir, absPath)`。
- **依赖**：Node `node:child_process` (`git` / `gh` / `glab`)、`node:fs`、`node:path`。
- **状态**：`稳定`（由 `sandbox-safety.test.ts`、`worktree-diff.test.ts`、`collab-execution-location.test.ts` 覆盖）。
- **已知缺口**：无。

---

<a name="m-08"></a>

### M-08 · 外部 IM 渠道投影桥接 (`Core · External IM Channel Bridge`)
- **职责**：实现桌面端需求作战群与外部企业 IM（飞书群自定义机器人 Webhook 及飞书企业自建应用 OpenAPI）的双向交互卡片桥接：构建门控审批卡（含「批准放行 / 打回修改」动作回调按钮）、澄清卡与交接单（含宿主实测通过印章），计算官方 HMAC-SHA256 签名，自动换取并缓存 `tenant_access_token`，并通过 `shouldProjectToExternalIm()` 过滤高频 `tool_trace` 噪音与飞书来源消息回声环路。
- **入口文件**：`packages/core/src/channels/channel-adapter.ts`
- **关键文件**：`packages/core/src/channels/channel-adapter.ts`
- **对外接口**：`ChannelAdapter` 接口、`FeishuBridgeConfig`（支持 `connectionMode: 'websocket' | 'webhook'` 免公网 IP 长连接与 HTTP 回调双模）、`FeishuInteractiveCard`、`parseFeishuInboundEvent(body)`、`decodeFeishuWsFrame(buf)`、`encodeFeishuWsFrame(frame)`（零外部依赖飞书 pbbp2 二进制帧编解码）、`shouldProjectToExternalIm(message)`、`computeFeishuWebhookSign(timestampSec, secret)`、`buildFeishuInteractiveCard(requirement, message, actorName?)`、`FeishuChannelBridge` 类。
- **依赖**：`M-01` (`types.ts`)、Node `node:crypto`、原生 `fetch`。
- **状态**：`稳定`（由 `relay.test.ts` 与 `feishu-bridge.test.ts` 真实本地 HTTP 服务签名与收发单测覆盖）。
- **已知缺口**：无（连接真实外部飞书群需用户在设置页填入群机器人 Webhook URL 或飞书企业自建应用 App ID / Secret）。

---

<a name="m-09"></a>

### M-09 · 多端实时同步、零安装网页协同台与 Runner 注册服务端 (`Server · Multi-Client Sync Hub & Web Workbench`)
- **职责**：提供独立可容器化部署的轻量 HTTP REST + SSE 协同中心（`@relay-space/server`，即企业 Hub）与零安装浏览器端协同工作台（`GET /` 与 `GET /app`，产品/架构/评审人员打开浏览器即可完成企业口令注册登录、新建需求、审阅/编辑 Living Spec & AC、拍板门控、回答澄清卡、查看持棒人分支 Diff 与 `@` 同事），支持多客户端实时同步、基于 SSE 连接生命周期维护真人在线状态（`/api/presence`）、带心跳 TTL 自动清理（`runnerTtlMs`）的算力节点注册表（`/api/runners/register` / `GET /api/runners`），可选 PostgreSQL 写穿持久化（`pg-store.ts`），并内置默认 `127.0.0.1` 绑定、同源感知 `Origin/Host` 白名单防跨站与 DNS Rebinding、`application/json` 强校验、`8MB` 请求体上限及可选 `KITE_SERVER_TOKEN` Bearer 鉴权。Hub 启动时调用 `setExecutionLocation('hub')`，只执行不写代码的角色，写代码的角色派发到员工本机（见 `M-03`）。
- **入口文件**：`packages/server/src/index.ts`
- **关键文件**：`packages/server/src/index.ts`、`packages/server/src/web-ui.ts`、`packages/server/src/pg-store.ts`、`packages/server/Dockerfile`
- **对外接口**：
  - 函数导出：`createKiteSyncServer(options)`（含 `adminEmails`、`runnerTtlMs`、`feishuVerificationToken`）、`renderWebWorkbenchHtml(companyName)`；
  - HTTP 路由：`GET /`、`GET /app`（Web 轻量工作台）；`POST /api/webhooks/feishu`（飞书 `url_verification`、门控卡片回调审批与群内消息幂等回流）；`GET /api/health`、`GET /api/events` (SSE)、`GET /api/presence`、`GET /api/runners`、`POST /api/runners/register`；`GET /api/auth/info`、`POST /api/auth/register|login|logout`、`GET /api/auth/me`、`PATCH /api/auth/twin`；`GET /api/actors`；`GET|PATCH /api/settings`；`GET|POST /api/workspaces`（`POST` 接收 `remoteUrl`）、`GET|POST /api/projects`、`PATCH|DELETE /api/projects/:id`、`GET|POST /api/cycles`、`PATCH|DELETE /api/cycles/:id`、`GET|POST /api/milestones`、`GET /api/milestones/:id/release-notes`、`GET /api/standup`；`GET|POST /api/requirements`、`GET|PATCH /api/requirements/:id`，以及 `POST /api/requirements/:id/` 下的 `messages`（接收 `baseline: { branch, commit }`、`attachments`）、`spec`、`gate`、`clarification`、`tool-approval`、`interrupt`、`trigger`、`plan-mode`、`resume`、`promote-ac`、`promote-memory`、`promote-chat`、`upgrade-workflow`、`fork`（`POST /api/requirements/:id/fork`）、`runner-result`（接收 `dispatchId`、`failed`）、`remote-tool`、`remote-events`，以及 `PUT /api/requirements/:id/branch-report`；`GET /api/requirements/:id` 返回 `branchReport` 与 `planModeActive`。
- **配置**：`createKiteSyncServer({ mirrorsDir })`，默认读 `KITE_MIRRORS_DIR`，未设置时为数据库目录下的 `mirrors`，传 `null` 不建只读镜像。
- **交接卡**：内嵌网页按 `M-01` 的证据规则显示本机实测通过、未验证或配置错误，兼容无状态字段的历史数据。
- **权限语义**：Hub 的模型设置只由管理员维护（服务令牌、零配置本地，或 `adminEmails` 中的员工）；其他员工 `PATCH /api/settings` 返回 403，`GET` 时 `apiKey` / `feishuAppSecret` / `modelProfiles[].apiKey` 打码为 `********`。`runner-result` 的 `executedBy.ownerActorId / ownerName` 由服务端改写为当前登录员工，`location` 必须以 `host:` 开头，防止冒充。`remote-tool` / `remote-events` 只接受该派发的持棒人（否则 403），`remote-tool` 只允许 `check_ac_item` / `attach_evidence` / `handoff_baton`（否则 400），`remote-events` 丢弃未知事件类型；`branch-report` 只接受最近一次在本机执行该需求的人（否则 403），`ownerName` 由服务端按登录员工填写；派发已在 Hub 上停止或已交结果时，`remote-tool` / `remote-events` / `runner-result` 返回 409。员工 SSE 连接建立时自动开始其排队中的派发。
- **依赖**：`@relay-space/core` (`M-01`, `M-03`)、Node `node:http` / `node:crypto`、可选 `pg`。
- **状态**：`稳定`（由 `server.test.mjs`、`security.test.mjs`、`validation.test.mjs`、`encoding.test.mjs`、`sse-backpressure.test.mjs`、`lifecycle.test.mjs`、`hub-auth.test.mjs`、`pg-store.test.mjs`、`collab-execution.test.mjs`、`web-and-runners.test.mjs`、`feishu-webhook.test.mjs`、`pm-routes.test.mjs` 等集成测试覆盖）。
- **已知缺口**：无。
- **SSE 投递语义（对外行为约定）**：`GET /api/events` 按单连接 `writableLength` 施加 4 MB 背压上限——超限时先跳过 `text_delta`（非持久状态，完整文本由 `message_created` 送达），仍跟不上则服务端主动关闭该连接，客户端经 REST 重新同步。

---

<a name="m-10"></a>

### M-10 · macOS 与 Windows 桌面宿主及 IPC 桥 (`Desktop · Electron Main & Preload Bridge`)
- **本地预览事件**。`backgroundSessionManager.onChange` 在进程启停或链接集合变化时触发。主进程只在本地模式下通过 `relay:bgSessionChanged` 发送需求 ID。渲染层用 `onBgSessionChanged` 订阅，经 `relay:getBgSessionState` 读取当前任务的最新状态，忽略切换前或过期的响应。停止后隐藏链接。
- **平台和分发**。`packages/desktop/src/main/desktop-platform.ts` 的 `desktopWindowOptions` 与 `playgroundPath` 区分系统窗口和打包后的示例目录。`main/updater.ts` 的 `chooseReleaseAsset` 匹配系统、架构、版本和 GitHub 下载地址。Windows 打开对应安装包链接。`pnpm dist:win` 生成 x64 EXE 和 ZIP。
- **企业登录**。`main/hub-client.ts` 的 `restoreAtStartup` 在 macOS 上保留本地模式。`HubConnectionStatus` 通过 `canRestoreSession` 和 `sessionSaved` 提示登录状态。`relay:restoreHubSession` 只在用户操作后发起解密。系统加密不可用时，新令牌仅在内存中保留。
- **职责**：管理 Windows 标准标题栏以及 macOS 原生 `vibrancy: 'sidebar'` 浅色毛玻璃窗口与高清 Dock 图标，初始化本地 `~/.relay-space/relay-space.sqlite` 数据库与 `RelayOrchestrator`，在真人被 `@` 时推送系统原生 `Notification`（点击直达对应需求群），提供原生文件夹选择与 Markdown 保存弹窗，处理 `before-quit` 防重入优雅排空关库，并通过 Preload `contextBridge` 向渲染层暴露类型安全的 `window.relayApi`。
- **入口文件**：`packages/desktop/src/main/index.ts`、`packages/desktop/src/preload/index.ts`
- **关键文件**：`packages/desktop/src/main/index.ts`、`packages/desktop/src/preload/index.ts`、`packages/desktop/electron.vite.config.ts`、`packages/desktop/electron-builder.yml`
- **对外接口**：`window.relayApi`（`RelayDesktopApi` 的只读 `platform` 字段与 `relay:*` IPC 方法 + `onEvent` / `onBgSessionChanged` / `onFocusRequirement` / `onHubStatusChanged` / `onUpdateStateChanged` 事件订阅），含项目治理与迭代冲刺接口（`updateProject`、`deleteProject`、`listCycles`、`createCycle`、`updateCycle`、`deleteCycle`，以及 Hub 模式下自动对齐本地与中台工作区的 `ensureHubWorkspaceId`）、`listInboxItems`、`promoteChatToRequirement`、`deriveQuickChatTitle`（自由对话首句自动提取精简语义标题）、`forkRequirement`、`resolveToolApproval`、`setPlanMode`、`runVerificationGate`、`resumeLastRun`、`checkMergeClean`、`mergeToMain`、`discardWorktreeFile`、`getBgSessionState`、`startBgSession`、`readBgSession`、`stopBgSession`、`openExternalUrl`、`getContextBudget`、`listWorkspaceFiles`、`inspectTraceFile`、`listStarterTemplates`、`applyStarterTemplate`、`listExternalApps`、`openInExternalApp`、企业 Hub 登录与分身接口（`getHubStatus`、`restoreHubSession`、`hubProbe`、`hubRegister`、`hubLogin`、`hubLogout`、`hubUpdateTwin`、`executeDispatchedTask`、`declineDispatchedTask`）、以及支持仓库级/全局级 (`~/.kite/skills`) 与目录/URL 导入更新的 Skill/MCP 管理接口（`listWorkspaceSkills`、`saveWorkspaceSkill`、`importSkillFromDirectory`、`importSkillFromUrl`、`deleteWorkspaceSkill`、`listWorkspaceMcpConfigs`、`saveWorkspaceMcpServer`、`deleteWorkspaceMcpServer`、`testMcpServer`）。打包应用首次启动使用主目录里的 `.relay-space/playground` 作为示例目录。
- **Hub 模式下的本机执行**：收到 `task_dispatch` 后，`executeDispatchedTaskLocally()` 按信封里的 `remoteUrl` 用 `resolveLocalRepoForDispatch()` 匹配本机仓库，找不到弹「克隆到本机 / 选择已有目录 / 拒绝」并记住选择，再用 `prepareDispatchWorktree()` 在 `.relay-worktrees/<id>` 建需求分支 worktree（远程已有则继续），用本机模型配置执行。执行经 `createRemoteDispatchBridge()` 把轨迹合并后发 `remote-events`、把 AC / 证据 / 交棒发 `remote-tool`；交棒前先 `commitAndPush()`，推送失败不交棒；执行结束和之后每 2 分钟 `PUT branch-report`；最终结果经 `runner-result` 回群。Hub 返回 409（已在 Hub 上停止）时本机停止执行、不再上报。信封要求自动开工或本人分身为 `autopilot` 时直接开工，否则先弹确认，拒绝时调 `declineDispatchedTask` 在群里说明。发送含 `@研发` 的消息前，`resolveSendBaseline()` 校验当前分支已推送，未推送则拦截。个人模型配置不再推送到 Hub。Hub 模式下回退快照 / 回滚 / 提 PR / 合并 / 拉评论 / 建工作区 / 取 diff 等本机 git IPC 被 `HUB_LOCAL_ONLY` 拦截。
- **依赖**：`electron`、`@relay-space/core`。
- **状态**：`稳定`
- **已知缺口**：
  - **GAP-05**：缺少 Main/Preload IPC 自动化测试（含本机执行派发、仓库弹窗、交棒推送与分支上报）。

---

<a name="m-11"></a>

### M-11 · 需求作战群与活文档共编工作台 (`Desktop · Requirement Room & Living Spec UI`)
- **职责**：实现贴边原生 macOS 液态玻璃可折叠侧边栏与需求作战室主界面：顶部极简阶段进度条（含进行中微转圈与一键「确认交付」）、群聊消息流（GFM Markdown 表格/代码块渲染、合并式瀑布流 `AgentTraceCard`、实时运行中状态胶囊、交互式权限审批卡 `ToolApprovalCard`、澄清卡、交接单、门控卡、群内一键 PR/合并交付行动卡）、右侧对话刻度尺快速跳转与底部悬浮回到底部按钮、双层动效 AI 输入框（快捷 `@` 成员、自配多模型秒切、三档执行权限弹窗、上下文窗口分段明细弹窗），以及右侧 Qoder 风格三模式 Living Spec 编辑器、AC 证据抽屉、子任务与 Git Checkpoint 面板。AI 消息头用 `ExecutedByBadge` 显示「我的 AI / X 的 AI · 模式 · 本机 / Hub」；Hub 模式下 `SpecRightPanel` 的 `codeIsRemote` 隐藏本机 git 按钮，变更页改为 `BranchStatusBoard` 需求分支状态板（步骤条、分支名、持棒人与机器、本机 / 远程 HEAD、未推送与未提交数、上报时间，以及「提交、推送、回退、rebase 和合并都在持棒人本机进行」的说明），下方显示持棒人本机上传的相对分叉点 diff；收到 `branch_report_updated` 时刷新。
- **入口文件**：`packages/desktop/src/renderer/src/App.tsx`
- **关键文件**：`packages/desktop/src/renderer/src/App.tsx`、`packages/desktop/src/renderer/src/components/WorkspaceSwitcher.tsx`、`packages/desktop/src/renderer/src/components/AgentTraceCard.tsx`、`packages/desktop/src/renderer/src/components/ComposerAutocomplete.tsx`、`packages/desktop/src/renderer/src/components/ComposerControls.tsx`、`packages/desktop/src/renderer/src/components/OnboardingGuideCard.tsx`、`packages/desktop/src/renderer/src/components/StructuredDiffViewer.tsx`、`packages/desktop/src/renderer/src/components/MessageCards.tsx`、`packages/desktop/src/renderer/src/components/SpecRightPanel.tsx`、`packages/desktop/src/renderer/src/components/MarkdownView.tsx`、`packages/desktop/src/renderer/src/components/SFIcons.tsx`
- **对外接口**：React 根组件 `<App />`、`<WorkspaceSwitcher />`（侧边栏底部代码仓库卡片与上弹切换菜单）、`<AgentTraceCard />`、`formatRunTelemetrySummary(runs)`、`<ComposerAutocomplete />`（输入框 `@文件` / `@角色` 模糊补全与 `/技能` 斜杠唤起菜单）、`<ComposerControls />`（含 Plan-First 只读规划锁）、`<OnboardingGuideCard />`、`isDemoModeUnconfigured()`（首次启动 10 秒三步引导与已装 CLI 一键绑定）、`<StructuredDiffViewer />`（按文件折叠、双色增删行号高亮、单文件回滚与点击行号插入 `@file#L` 返修引用）、`<MessageItem />`（按 `M-01` 规则显示 `harnessAttestation` 的验证状态，含`execution_plan` 计划审批卡与 `<ForkModeMenu />` 任意轮次双模式会话分叉）、`<SpecRightPanel />`、`<MarkdownView />` 及 SF-Symbols 风格自定义矢量图标集。
- **依赖**：`react`、`lucide-react`、`@relay-space/core/shared`（`M-01`, `M-02`）、`window.relayApi`（`M-10`）。
- **上下文健康度胶囊口径**：`pinnedChars` 取自 `window.relayApi.getContextBudget()`（`M-03` 的 `getLastContextBudget`，Node 侧才读得到 `.kite/*`），在切换需求与 `run_started` 时刷新；点击百分比胶囊向上弹出「上下文窗口」分段明细卡，清晰展示技能/记忆/MCP 清单、Living Spec 与群聊历史各自占比及已自动折叠条数。
- **状态**：`稳定`
- **已知缺口**：
  - **GAP-05**：前端交互已有 jsdom 组件测试，Electron Main/Preload IPC 集成仍需联调验证。

---

<a name="m-12"></a>

### M-12 · 项目管理、全屏设置中心与全局命令面板 (`Desktop · Project Board, Settings & Cmd+K`)
- **职责**：融合 Plane / Linear / Paperclip 工程经验，提供六视图 AI 原生工程项目管理工作台（`聚焦视图` 项目集 Portfolio 健康度与预算卡片 + 球在谁手里动态流、`列表台账` 支持分组与优先级/阶段/持棒人/迭代/故事点/依赖阻塞行内编辑、`阶段看板` 拖拽流转、`分诊池` 快速捕获想法且不提前消耗 AI Token 并支持一键排入当前冲刺、`迭代冲刺` 时间盒燃起进度与 Backlog 拉取、`路线图与站会` 版本里程碑发版说明导出 + AI 成本预算水位 + 人机混合负载 + 主动型每日站会巡检）、全局 `⌘K` 键盘命令面板、全屏分类设置中心（`SettingsView`），以及带错误横幅反馈的项目治理弹窗（支持北极星目标 `goalMd` 自动注入所属需求 Agent 上下文）、新建工作项、线上缺陷 Fix-Forward 与角色管理弹窗。
- **入口文件**：`packages/desktop/src/renderer/src/components/ProjectBoardView.tsx`、`packages/desktop/src/renderer/src/components/SettingsView.tsx`、`packages/desktop/src/renderer/src/components/CommandPalette.tsx`、`packages/desktop/src/renderer/src/components/Modals.tsx`
- **关键文件**：`packages/desktop/src/renderer/src/components/ProjectBoardView.tsx`、`packages/desktop/src/renderer/src/components/SettingsView.tsx`、`packages/desktop/src/renderer/src/components/CommandPalette.tsx`、`packages/desktop/src/renderer/src/components/Modals.tsx`
- **对外接口**：`<ProjectBoardView />`、`<SettingsView />`、`<CommandPalette />`、`<NewProjectModal />`、`<NewRequirementModal />`、`<FixForwardBugModal />`、`<RolesManagerModal />`。
- **依赖**：`react`、`lucide-react`、`@relay-space/core/shared`、`window.relayApi`（`M-10`）。
- **状态**：`稳定`
- **已知缺口**：
  - **GAP-05**：桌面组件测试还不能覆盖跨机器的端到端操作。

---

<a name="m-13"></a>

### M-13 · Harness 内部回归评测与真实模型基准套件 (`Eval · Benchmark Scorecard & Live Runner`)
- **职责**：`@relay-space/eval` 用临时仓库复现本机交接，提供离线回归套件与可选的真实模型评测。`--all` 扩展离线检查，覆盖编辑回滚、上下文切片、Trace、Repo Map 与冲突预检等场景。`--live` 会调用模型并可能产生费用，可输出 Markdown 或 JSON 形式的成本与耗时记录。
- **入口文件**：`packages/eval/src/index.ts`、`packages/eval/src/cli.ts`
- **关键文件**：`packages/eval/src/tasks.ts`、`packages/eval/src/live-bench.ts`、`packages/eval/src/runner.ts`、`packages/eval/src/types.ts`、`packages/eval/test/eval.test.mjs`
- **对外接口**：`BUILTIN_EVAL_TASKS`、`EXTENDED_EVAL_TASKS`、`ALL_EVAL_TASKS`、`LIVE_BENCH_TASKS`、`runEvalSuite(options?)`、`runLiveModelEval(options?)`、`formatScorecardMarkdown(card)`、`formatLiveScorecardMarkdown(card)`。
- **本机演示**：根目录运行 `pnpm run demo`，只执行 `eval-02-deterministic-gate`。脚本将 `val.txt` 从 `0` 改成 `42`，Kite 在修改前后各执行一次 `node check.mjs`。第一次交接被拦，修复后成功。`site/` 提供这两次检查的静态回放。
- **评测 CLI**：`pnpm run eval -- [--all] [--live] [--provider <p>] [--model <m>] [--filter <ids>] [--json] [--out <path>]`。筛选结果为空时以非零状态退出。
- **依赖**：`@relay-space/core`（`M-03`, `M-04`, `M-05`, `M-06`, `M-07`）、Node `node:fs` / `node:os` / `node:child_process`。
- **状态**：`稳定`（`packages/eval/test/eval.test.mjs` 由根目录 `pnpm test` 执行）。
- **已知缺口**：无。
