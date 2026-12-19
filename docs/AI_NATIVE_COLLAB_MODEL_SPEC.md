# Kite AI 原生研发协作模式 Spec

- 日期：2026-12-17
- 基线：`main@e2c6a4b`
- 已拍板：① Hub 保留只读执行（澄清 / 方案 / 评审）；② 保留单机模式，统一为「一个人的团队」。

---

## 一、为什么要改：现状的三个混乱

### 1. 同一个「@研发」，执行位置随模式变化，界面上看不出来

| | 单机模式 | Hub 模式 |
| :--- | :--- | :--- |
| 在哪执行 | 本机 orchestrator | Hub 服务进程（`desktop/src/main/index.ts:776` 只转发；`server/src/index.ts:751` 在 Hub 上执行） |
| 用谁的模型 Key | 本机设置 | Hub 全局一份；任何人保存设置都会推送覆盖（`desktop/src/main/index.ts:337`、`:380`） |
| 改哪份代码 | 本机仓库 / worktree | Hub 机器上的 `workspace.repoPath`（`core/src/orchestrator.ts:2098`） |
| 角色列表 | 本机库 | Hub 库；本机新建的自定义角色不会上传（`desktop/src/main/index.ts:589-629` 没有 Hub 分支） |

### 2. 三种「AI」混在一起

| 概念 | 现在的实现 | 问题 |
| :--- | :--- | :--- |
| 产品经理 / 架构师 / 研发 / 评审 | `actors` 表里的四个 `kind='agent'` 记录，没有 owner 字段（`core/src/types.ts:193`） | 被做成了「公共员工」，它改的代码算谁的说不清 |
| 员工分身（@小六子） | `hub_users.twin_mode`；只有「委派任务 + 在线 + autopilot」才派到本人机器，其他情况在 Hub 执行（`core/src/orchestrator.ts:1167-1232`） | 执行位置的规则藏在意图分类里 |
| 自定义 agent | 只写本机库 | Hub 模式下同事 @ 不到 |

### 3. 流程里没有「责任人」

交棒按角色找下一棒：`getActorByRole(toRole)`（`core/src/orchestrator.ts:1953`），棒交到的是一个不属于任何人的 AI。

### 附：员工分身派到本机执行的已有缺陷（`desktop/src/main/index.ts:35-227`）

- 用的是本机第一个工作区（`:43`），没有和 Hub 上的工作区对应起来。
- `worktreePath` 直接等于仓库根目录（`:114`），研发模式会直接改主工作区。
- 澄清、勾验收项、交棒、挂证据这几个回调都是空的（`:177-189`），只回传一段最终文字，看不到执行过程。

---

## 二、目标模式：人持棒，AI 是人的手

### 原则

1. **每个阶段的持棒人只能是人。** `requirement.batonActorId` 只能指向人。
2. **四个角色从「员工」改为「工作模式」。** 持棒人的 AI 按当前阶段加载对应模式，模式定义了提示词和工具集。
3. **写代码只在持棒人本机执行**，用他自己的仓库（独立 worktree）、模型 Key 和权限。
4. **Hub 只负责存状态和协调**：需求、Spec、验收清单、消息、交接记录、证据、diff。另外可以跑只读模式（澄清、方案、评审），用公司统一的 Key 和一份只读代码镜像。
5. **每条 AI 消息都标明「谁的 AI · 什么模式 · 在哪台机器」。**

### 名词

| 名词 | 含义 |
| :--- | :--- |
| 持棒人 | 当前阶段的负责人（人） |
| 工作模式 | 产品经理（澄清）/ 架构师（方案）/ 研发（编码）/ 评审（审查），都是模板，不是 actor |
| 执行位置 | `hub`（只读）或 `host:<机器名>`（某个人的本机） |
| 只读镜像 | Hub 上每个工作区一份代码镜像，跟随默认分支和需求分支 |

### @ 的含义（Hub 模式）

| 输入 | 含义 | 执行位置 |
| :--- | :--- | :--- |
| `@产品经理` / `@架构师` / `@评审` | 让**发起人自己的** AI 用该模式做只读工作 | Hub 只读镜像；工作区没配镜像时回落到发起人本机 |
| `@研发` | 让持棒人的 AI 写代码 | 持棒人本机。发起人不是持棒人时，提示「当前开发负责人是 X，是否接棒」，不静默执行 |
| `@小六子` | 把问题或这一棒交给小六子 | 小六子本人处理；他开了分身时，快速回复在 Hub 只读执行，委派任务派到他本机 |

### 单机模式

概念和 Hub 模式一致，只是只有一个人：持棒人永远是「我」，所有执行都在本机，消息标注为「我的 AI · 研发模式 · 本机」。代码走同一套 orchestrator，不维护另一套语义。

### 一条需求的标准路径

我用产品经理模式在 Hub 澄清 → 交棒给小王，他用架构师模式在 Hub 出方案 → 交棒给小六子，研发模式在小六子本机的 worktree 里写代码，完成后上传 diff 和验证证据到 Hub → 交棒给评审人，评审模式在 Hub 读 diff → 人工验收。

---

## 三、改动拆分

### P0 止血：先让执行位置和归属对

| 编号 | 改动 | 位置 |
| :--- | :--- | :--- |
| P0-1 | 停止把个人模型配置推送到 Hub；Hub 的模型配置只用于 Hub 只读执行，由管理员维护 | 删除 `desktop/src/main/index.ts:337-372`、`:383-395` 的推送；`server/src/index.ts:633` 的 PATCH 限管理员 |
| P0-2 | Hub 上不再执行研发模式：`executeBatonRun` 判断当前在 Hub 且模式会写代码时，改为向持棒人发 `task_dispatch` | `core/src/orchestrator.ts:2039` 起；复用 `TaskDispatchEnvelope`（`core/src/types.ts:397`），新增 `mode` 字段 |
| P0-3 | 仓库按远程地址识别：工作区新增 `remoteUrl`（建工作区时读取 `origin`），本地路径只作为每个人自己的绑定。派发到本机后按 `origin` 匹配已有仓库；匹配不到弹卡「克隆到本机 / 选择已有目录 / 拒绝并退回」，首次确认后记住选择。克隆用本人的 Git 权限，没有权限就如实回到群里，不经 Hub 绕过。不再默认用第一个工作区 | `core/src/db/database.ts:57` workspaces 表；`desktop/src/main/index.ts:43` |
| P0-3b | 派发带基线：信封新增 `baseBranch` / `baseCommit`。派发前在发起方校验基线 commit 已推送到远程，没推送就拦截，提示「请先推送 req/xxx」；接收方先 fetch，再从基线 commit 建 worktree | `core/src/types.ts:397` TaskDispatchEnvelope；orchestrator 派发处 |
| P0-4 | 本机研发模式用独立 worktree（按需求 ID 建分支），不再直接改仓库根目录 | `desktop/src/main/index.ts:114`，复用 `WorktreeManager` |
| P0-5 | 消息标注执行者：payload 新增 `executedBy: { ownerActorId, ownerName, mode, location }`，前端在 AI 消息头展示 | `core/src/types.ts`、消息渲染组件 |
| P0-6 | 变更面板的按钮接到正确的执行位置：Hub 模式下快照列表来自 Hub，但创建工作区 / 变更预览 / 回滚 / 回退快照 / 提 PR / 拉评论都调本机编排器，同一面板混着两台机器的数据。先按 P1-7 的表格分流，做不到的按钮在 Hub 模式下禁用 | `desktop/src/main/index.ts:511`、`:527-540`、`:677`、`:873-881` |

### P1 闭环：本机执行要和在 Hub 执行一样完整

| 编号 | 改动 | 位置 |
| :--- | :--- | :--- |
| P1-1 | 本机执行的工具回调转发到 Hub（update_spec / check_ac_item / ask_clarification / handoff_baton / attach_evidence），新增对应的 Hub 接口 | `desktop/src/main/index.ts:161-189`；`server/src/index.ts` |
| P1-2 | 本机执行过程实时推到 Hub（文字片段、工具调用、工具结果），群里能看到执行轨迹 | 同上；Hub 广播复用现有 SSE |
| P1-3 | 研发模式交棒时，上传 diff（相对基线）和验证证据，存成需求附件 | `attemptVerifiedHandoff`（`core/src/orchestrator.ts:1822`）+ 本机转发 |
| P1-4 | Hub 只读镜像：工作区新增 `mirrorPath` 和远程地址，执行前先 `git fetch`，检出到对应分支（detached） | `core/src/worktree/`、工作区表 |
| P1-5 | 只读模式在 Hub 执行时强制只读工具集（list_dir / read_file / grep_search / git_diff / update_spec / ask_clarification / check_ac_item / handoff_baton），评审读的是 P1-3 上传的 diff | `core/src/orchestrator.ts:2039`、`core/src/presets/roles.ts` |
| P1-6 | 执行位置离线时排队，提示「等待 X 上线」；写代码任务不回落到 Hub | orchestrator 派发逻辑 + presence |
| P1-7 | 变更面板改成「需求分支状态板」：真相源是远程分支 `req/<id>`；持棒人桌面端定期上报摘要（机器名、本地 HEAD、领先远程的提交数、未提交文件数，不报内容）；状态依次为 未建分支 → X 本机开发中 → 已推送 → MR 已开 → 已合并。按钮分流：创建工作区 / 回滚 / 回退快照 / 推送只给持棒人、在他本机执行，其他人显示「在 X 本机」；提 MR / 拉评论由 Hub 基于远程分支执行；变更预览默认看「远程分支 vs 基线」，持棒人可切到本机未推送的改动；快照标明来自哪台机器 | `desktop/src/renderer` 变更面板；`server/src/index.ts` 新增状态上报接口 |
| P1-8 | 交棒时强制推送：build → verify 交棒前，未提交改动自动提交并推送 `req/<id>`，推送失败则交棒失败 | `attemptVerifiedHandoff`（`core/src/orchestrator.ts:1822`） |

### P2 模型统一：界面和数据都改成「人持棒 + 模式」

| 编号 | 改动 | 位置 |
| :--- | :--- | :--- |
| P2-1 | 交棒目标从角色改成人：`handoff_baton` 只提出下一阶段，由人在门控卡上选接收人（复用「选择接收人并移交」） | `core/src/orchestrator.ts:1953`、`runtime/tools.ts` 里 handoff_baton 的参数 |
| P2-2 | 四个默认 agent 从 actors 表迁出，改成模式定义；迁移脚本把老数据里 `batonActorId` 指向 agent 的需求改指创建人 | `core/src/presets/roles.ts`、`core/src/db/database.ts:327` |
| P2-3 | 输入框快捷栏拆成两组：「同事」（@人）和「模式」（/产品经理 /架构师 /研发 /评审），去掉「公共AI」标签 | `desktop/src/renderer/src/App.tsx:1686-1750` |
| P2-4 | 自定义 agent 改为模式模板存到 Hub，带 `ownerActorId`（为 null 表示团队模板） | `desktop/src/main/index.ts:589-629`、actors 表 |

---

## 四、验收清单

- [x] P0：Hub 模式下 @研发，Hub 进程没有起 NativeRuntime，持棒人本机收到派发，并在 `<repo>/.relay-worktrees/<REQ>` 下改代码，主工作区 `git status` 干净。（core：`collab-execution-location.test.ts` 派发 / worktree 两条；server：`collab-execution.test.mjs`）
- [x] P0：A 在 Hub 模式下保存模型设置后，Hub 的 `GET /api/settings` 不变。（桌面端不再推送；server 非管理员 PATCH 返回 403、GET 打码）
- [~] P0：派发时本机没有工作区绑定，弹出选择框，不会用第一个工作区。（已实现，Electron 弹窗未自动化，需人工验证）
- [~] P0：接收方本机没有该仓库时，弹出「克隆 / 选择目录 / 拒绝」；选克隆后从基线 commit 建 worktree，`git rev-parse HEAD` 等于信封里的 `baseCommit`。（建 worktree 与 HEAD 相等已自动化；弹窗与克隆需人工验证）
- [~] P0：发起方基线 commit 没推送到远程时，派发被拦截，接收方收不到任务。（`checkBranchPushed` 三种状态已自动化；桌面发送入口的拦截需人工验证）
- [~] P0：接收方没有仓库权限时，克隆失败的原因如实回到群里，Hub 上没有代为执行的记录。（已实现：失败经 runner-result 回群；需人工验证）
- [x] P0：群里每条 AI 消息都显示归属、模式和执行位置；单机模式显示「我的 AI · 本机」。（core 单机 / Hub 标注测试；server 校验回传的执行者被强制为登录员工）
- [x] P1：本机研发模式里调用 check_ac_item 和 handoff_baton，Hub 上的验收清单和交接卡实时更新。（core：`check_ac_item from the owner machine…`、bridge 转发两条；server：`remote-tool` 只认派发持有人）
- [x] P1：评审模式在 Hub 执行时，工具集里没有 write_file / edit_file / run_command，读取的 diff 和本机上传的一致。（core：`restrictToHubReadOnly`、`readUploadedDiff` 两条；只读镜像跟随远程需求分支一条）
- [x] P1：持棒人离线时 @研发，消息提示排队，Hub 上没有执行记录；上线后自动开始执行。（core：离线排队 + `flushQueuedDispatches`；server 在持棒人 SSE 连上时触发）
- [~] P1：小六子本机有 3 个未推送提交时，其他人的变更面板显示「小六子本机开发中 · 3 个提交未推送」，回滚 / 回退按钮不可点；推送后变成「已推送」，变更预览和远程分支一致。（状态板文案与状态切换有 jsdom 渲染测试；Hub 模式下不显示本机 git 按钮，改为「在 X 本机进行」；Electron 实机界面需人工验证。变更预览是本机上传的「分叉点 vs 本机工作区」，含未推送部分）
- [x] P1：build → verify 交棒后，远程 `req/<id>` 的 HEAD 等于交棒时本机的 HEAD；推送失败时交棒不发生。（core：`commitAndPush` 推送后远程 HEAD 校验、bridge 推送失败不转发交棒、Hub 门禁看上报状态三条）
- [~] P2：工作模式胶囊（P2-3）、门控卡真人接棒优先排序与自定义专家模板同步 Hub（P2-4）已落地；数据库 `requirements.batonActorId` 仍保留对内置 `agent` ID 的兼容赋值，尚未彻底拆分为纯人类 `ownerActorId` + `activeMode`（见下节 P2 实施进度与 `GAP-15`）。
- [x] P0 / P1 / P2 已落地项均有对应的自动化测试，全仓 **343 项自动化测试**全部通过。

## 四之一、P0 实施结果（2026-12-17，分支 `feat/collab-model-p0`）

| 项 | 落点 | 说明 |
| :--- | :--- | :--- |
| P0-1 | `desktop/src/main/index.ts` 删除个人配置推送；`server/src/index.ts` `isHubAdmin` / `settingsForCaller` | 管理员 = 服务令牌、零配置本地，或 `adminEmails` / `KITE_ADMIN_EMAILS` 里的员工；其他人 PATCH 403，GET 时密钥打码 |
| P0-2 | `core/src/orchestrator.ts` `executeBatonRun` → `dispatchCodeModeToOwner` | Hub（`setExecutionLocation('hub')`）上遇到写代码模式不起运行时，派发给发起人本机；发起人离线或不是员工就提示并转「等人」 |
| P0-3 | `core/src/execution-owner.ts` `normalizeRemoteUrl` / `sameRemote`；workspaces 表加 `remote_url`（SQLite + PG）；`desktop` `resolveLocalRepoForDispatch` | 建工作区读 `origin`；本机按远程匹配，找不到弹「克隆 / 选择目录 / 拒绝」，选择后记住 |
| P0-3b | 桌面 `resolveSendBaseline` + `WorktreeManager.checkBranchPushed`；消息接口收 `baseline` | 有本机仓库时带上已推送的 `{branch, commit}`；@研发 且未推送则拦截并提示推送 |
| P0-4 | `WorktreeManager.prepareDispatchWorktree` | 先 fetch，从基线 commit 建 `.relay-worktrees/<id>`、分支 `req/<id>-<slug>`；基线不在远程直接报错 |
| P0-5 | 消息 payload `executedBy`；`MessageCards.tsx` `ExecutedByBadge` | 「我的 AI / X 的 AI · 模式 · 本机 / Hub」；runner-result 的执行者由服务端按登录员工改写，防冒充 |
| P0-6 | 桌面 IPC 在 Hub 模式下拦截回退 / 回滚 / 提 PR / 合并 / 拉评论 / 建工作区 / diff；`SpecRightPanel` `codeIsRemote` | 面板改为「需求分支」说明，隐藏本机 git 按钮；完整状态板见 P1-7 |

已知限制：
- 「持棒人」暂取消息或审批的发起人，不是需求上的人类持棒人（P2-1 解决）。
- ~~离线不排队（P1-6）~~、~~Hub 只读模式工具集未收紧（P1-5）~~、~~本机 AC / 交棒不回传（P1-1）~~：已在 P1 解决，见下节。

测试：core 36 文件 / 204 条、server 17 条、eval 1 条、desktop 10 条，全部通过；typecheck 与桌面构建通过。

## 四之二、P1 实施结果（2026-12-17，分支 `feat/collab-model-p1`）

| 项 | 落点 | 说明 |
| :--- | :--- | :--- |
| P1-1 | `core/src/runtime/remote-dispatch-bridge.ts`；Hub `POST /api/requirements/:id/remote-tool` → `orchestrator.applyRemoteTool` | 本机运行的 update_spec / check_ac_item / attach_evidence / ask_clarification / handoff_baton 原样交给 Hub 执行；只有派发持有人能调，派发已停止返回 409，本机随即停下 |
| P1-2 | bridge `forward` 合并文字片段、400ms 一批；Hub `POST /remote-events` → `recordRemoteRunEvents` | 本机执行轨迹进 Hub 上的同一个 run，群里看到的工具轨迹和在 Hub 执行一致 |
| P1-3 | 本机 `PUT /branch-report`（交棒推送后、执行结束、之后每 2 分钟）；`readUploadedDiff` | Hub 不存代码，只存持棒人上报的分支摘要与「分叉点 vs 本机工作区」diff（上限 400k 字符）；评审模式的 git_diff 读这份 |
| P1-4 | `WorktreeManager.ensureReadOnlyMirror`；Hub 启动参数 `mirrorsDir` / `KITE_MIRRORS_DIR` | 每次在 Hub 执行只读模式前 fetch，按「需求分支 → 默认分支 → main」detached 检出；拉取失败退回工作区目录或无代码 |
| P1-5 | `restrictToHubReadOnly` + `HUB_READ_ONLY_TOOLS` | Hub 上执行的模式去掉 write_file / edit_file / run_command 等；本机转发运行去掉 mcp / 子任务 / 子 agent |
| P1-6 | `remote_dispatches` 表（SQLite + PG）；`flushQueuedDispatches` | 写代码任务先落库为 queued；持棒人离线时提示排队，SSE 连上自动开始；同一需求同时只有一个研发派发 |
| P1-7 | `branch_reports` 表；`SpecRightPanel` `BranchStatusBoard` | 状态：未建分支 → X 本机开发中 → 已推送 → MR 已开 → 已合并；显示持棒人、机器、本机 / 远程 HEAD、未推送提交数、未提交文件数和上报时间；只有最近一次执行该需求的人能上报 |
| P1-8 | bridge `handoffBaton`：本机门禁 → `commitAndPush` → 上报 → 转发；Hub `attemptVerifiedHandoff` 再查上报状态 | 推送失败或推送后远程 HEAD ≠ 本机 HEAD，交棒不发生；Hub 侧要求上报里远程 HEAD = 本机 HEAD、无未推送、无未提交 |

分支管理（与上文 P1-7 的差异）：
- 一个需求一条远程分支 `req/<id>-<slug>`，由 Hub 命名，派发信封带 `requirementBranch`；远程已有就从 `origin/req/...` 接着写，没有就从发起方基线建。
- 本机在 `.relay-worktrees/<id>` 里写，交棒时自动提交并推送。
- **偏离**：提 MR、合并、rebase、处理冲突都由持棒人在本机人工完成，Hub 不建 MR、不拉评论（Hub 上没有代码仓库的写权限，也不该有）。状态板里的「MR 已开」来自需求上记录的 `prUrl`，「已合并」来自本机上报的「远程分支已并入默认分支」。
- **偏离**：Hub 模式下不显示快照列表、回滚、回退按钮，统一提示「在 X 本机进行」；没有做「持棒人切换远程 / 本机视图」，变更预览始终是本机上传的那份（含未推送部分）。
- @同事（分身 autopilot）派发的写代码任务也走同一条派发记录；copilot 模式要本人在本机确认，可「拒绝」，拒绝后需求转 blocked。

测试（截至 `v0.2.7` 统一审查后）：core 62 文件 / 272 条、server 11 文件 / 24 条、eval 3 组（8/8 离线基准 + Live Runner）、desktop 20 文件 / 44 条，共 **343 条自动化测试**全部通过；四个包 `typecheck` 与 `build` 全绿。

## 四之三、P2 实施进度与剩余收口项（2026-12-18，`v0.2.6 ~ v0.2.7`）

| 项 | 状态 | 落点与说明 |
| :--- | :---: | :--- |
| P2-1（门控交棒选真人） | **已落地 UI 优先排序 / 待收口底层字段** | `MessageCards.tsx` 的 `rankHandoffCandidates` 与 `GateCard` 已在多成员工作区将在线真人同事置顶为默认第一推荐接棒人；但 AI 调用 `handoff_baton(toRole)` 在未触发人工门控的直通阶段仍暂设 `batonActorId` 为对应内置模式角色。 |
| P2-2（移除内置虚拟员工记录、迁移老库 `batonActorId`） | **待收口（`GAP-15`）** | 为兼容单机与既有历史库，4 个内置角色仍保留在 `actors` 表中，Hub 跨机派发暂通过 `resolveRunOwner` 取最近发言/审批的真人；后续需拆分为持久化的 `ownerActorId`（恒为人类）+ `activeMode: RoleKey`。 |
| P2-3（输入框移除公共 AI、改工作模式胶囊 + 免 `@` 路由） | **已完成** | `ComposerControls.tsx` 已提供「编码直出 / 架构方案 / 需求澄清 / 严格评审」四档工作模式胶囊与 `/编码 /方案 /澄清 /评审` 斜杠指令，支持免敲 `@研发` 直发推进（`WorkModeComposer.test.tsx`）。 |
| P2-4（自定义专家模板同步至 Hub 并绑定创建者） | **已完成** | `server/src/index.ts` 已新增 `POST / PATCH / DELETE /api/actors`（写入 `externalId: owner:<actorId>` 归属校验并广播 `actor_joined`），桌面端 `DesktopHubClient` 已全链路打通（`InboxAndHandoffPriority.test.tsx` + `server.test.mjs`）。 |

## 五、风险

| 风险 | 应对 |
| :--- | :--- |
| 只读镜像落后，评审看的是旧代码 | 执行前强制 fetch；评审以本机上传的 diff 为准，镜像只用来补上下文 |
| 持棒人长期离线导致卡住 | 排队超时后提醒负责人改派，不自动回落到 Hub 执行 |
| 同一需求多人同时让 AI 写代码 | 写代码只允许持棒人触发；worktree 按需求和人隔离 |
| 移除 Hub 全局 Key 后 Hub 上的只读执行没有模型可用 | 管理员在 Hub 上单独配置公司 Key；没配置时只读模式回落到发起人本机 |
| 接收方本机没有仓库或没有权限 | 仓库按远程地址识别，找不到就让本人选择克隆或退回；权限不足如实报告，不代为执行 |
| 接收方基于旧代码写 | 派发带基线 commit，发起方没推送就拦截 |

## 六、不做

- 不做 Hub 托管写代码（云端开发机）。
- 不改需求阶段的状态机（clarify → design → build → verify → done）。
- 不改员工分身的意图分类，只把执行位置规则统一到本文的规则表。
