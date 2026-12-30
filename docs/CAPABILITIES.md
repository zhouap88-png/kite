# Kite 的功能与已知限制

[本机演示](../README.zh-CN.md#免密钥跑一次) · [浏览器回放](https://zhouap88-png.github.io/kite/?lang=zh) · [当前 CI](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml)

运行 `pnpm run demo` 可以在临时 Git 仓库中复现一次失败和修复后的交接。示例由脚本修改文件，Kite 真实执行 `node check.mjs`。

桌面端的 **Demo 模式** 模拟助手消息和交接。单独为角色绑定的 CLI 或模型仍可能接收项目内容并消耗额度。练习前请确认所有角色都用内置引擎，默认模型选 Demo。脚本本身不修改项目源码，也不生成测试结果。项目配置了有效的 `.kite/verify.json` 时，Kite 仍会在交接时实际运行其中的命令，失败会阻止交接。请只在你信任的项目中试用。

[模块地图](./FEATURE_MAP.md) · [路线图](./ROADMAP.md) · [协作模型](./AI_NATIVE_COLLAB_MODEL_SPEC.md) · [运行时调研](./RESEARCH_QWEN_CODE_HARNESS.md)

---

## 一、功能与使用条件

### 1. 工作入口、对话手感与注意力聚合

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **自由对话** | 侧边栏「自由对话」 | 适合讨论代码，不会为每条消息新建分支或工作树。可通过顶栏「转为正式需求」进入开发流程。 |
| **极速直出 (`lite`)** | `⌘K` 输入任务 / 新建需求 | 可跳过澄清和方案评审。在有提交历史的 Git 仓库里，开发任务会使用 `.relay-worktrees/` 下的独立工作树。普通目录使用原路径。 |
| **待我处理收件箱 (`Inbox`)** | 侧边栏顶部「待我处理」（带实时计数胶囊） / `⌘K` 搜索「待我处理」 | 精准聚合阻塞当前真人的 4 类待办：**① 待批工具权限卡**、**② 待拍板阶段/计划门控卡**、**③ 待回答需求澄清卡**、**④ 真人接棒 `@mention`**；企业中台多成员严格按本人隔离，处理完自动清零，点击直达对应消息行。 |
| **四档工作模式胶囊与免 `@` 路由** | 输入框控制栏模式选择器 / 输入 `/编码` `/方案` `/澄清` `/评审` | 将虚拟角色收敛为人类持棒下的四档工作模式（编码直出 / 架构方案 / 需求澄清 / 严格评审），无需每次手敲 `@研发` 即可按当前阶段直发推进。 |
| **多模态与精准代码引用** | 输入框 `@`、` / `、`⌘V` | `@路径` 毫秒级模糊补全工作区文件（支持 `@src/app.ts#L10-50` 行范围切片安全注入）；`/` 唤起技能菜单；`⌘V` 直接粘贴剪贴板报错/UI 截图多模态送入模型。 |
| **运行中实时插话纠偏 (`Streaming Steer`)** | Agent 运行中直接发送普通消息 | 不中断当前进程与已完成步骤，自动入队 `steerQueues`，在下一拍工具步前热注入上下文实时修正方向（显式 `@其他角色` 则立即中断重派）。 |
| **首次启动引导与对话导航** | 首屏引导卡 / 聊天右侧刻度条 | 选择仓库、绑定已安装的 CLI 或配置模型。设置中的「工作区与 Git」提供工程模板。长会话可以定位到之前的消息。 |

---

### 2. 规格驱动（Living Spec）、平行分叉与 Git 交付闭环

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **Living Spec 活文档与 AC 验收清单** | 右侧「需求文档」面板（渲染 / 源文件 / 全屏分屏对照） | 版本化管理需求规格与 AC 条目，每次修订自动双向同步落盘至仓库 `.kite/specs/<REQ>.md`；支持下载单篇 Spec 或含流转日志与 Diff 的完整交付报告。 |
| **澄清卡片与一句话沉淀** | 群内 `ClarificationCard` / 消息下方「+ 转为 AC」「+ 存经验」 | 结构化单选/补充回答澄清问题，选「暂定」自动挂入 Spec 待决风险项；群聊关键结论一键提升为 AC 验收项或写入 `.kite/memory.md` 长期经验账本。 |
| **从消息分叉** | 历史消息下的分叉图标 / 需求顶栏 | 可仅截取对话上下文，继续使用同一目录。也可创建新的 Git 工作树，带入当前未提交的变动。查看分叉后的文件状态再开始下一次实验。 |
| **极简高密度执行轨迹与点击看修改** | 聊天流 `<AgentTraceCard />` | 剥离冗余瀑布条动画，按 `Edited / Created / Read / Ran / Searched / Listed` 高密度呈现每步操作与精确 `+新增 / -删除` 行数；**直接点击轨迹内文件名**即可弹窗查看本次修改双色 Diff、工作区 Diff 或带行号高亮的完整源码。 |
| **查看差异与回滚文件** | 右侧面板「变更」 | 按文件查看增删内容，点击行号把 `@file#L` 引用放到输入框。回滚会丢弃对应本地改动，也可能删除未跟踪文件，请先保存需要保留的内容。 |
| **Git 时间旅行快照 (`Checkpoint`)** | 右侧面板「变更」快照列表 | 每次编码运行前自动记录 Git Checkpoint SHA，支持一键整仓回退至任意历史运行前状态。 |
| **无损冲突预检、本地 IDE 联跳与一键 PR/MR** | 右侧面板「变更」/ 群内交付卡 | 基于 `git merge-tree --write-tree` 内存三方合并实时预检与主分支的冲突文件列表；一键在 `Cursor / Qoder / Trae / VS Code / Warp / iTerm / 终端 / 访达` 打开隔离目录；一键创建 GitHub PR（`gh`）、免装 `glab` 的 GitLab MR（`git push -o merge_request.create`）或本地合并主分支。 |

---

### 3. 多智能体运行时、Skill 技能库与真 MCP 生态

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **内置原生多模型运行时 (`NativeRuntime`)** | 设置 → 模型管理 / 输入框底部模型切换器 | 基于 Vercel AI SDK 支持 Anthropic、OpenAI、DeepSeek、OpenRouter、Ollama 及任意 OpenAI 兼容接口；内置多套 `ModelProfile` 秒切、429/5xx 指数退避重试与 `fallbackModel` 自动降级，以及零 API Key 开箱体验的 Demo 引擎。 |
| **标准双向 `ACP v1` 协议运行时 (`AcpRuntime`)** | 自定义角色 / 引擎探测绑定 `WorkBuddy`、`CodeBuddy`、`ACP` | 自动探测 macOS `/Applications/WorkBuddy.app`（含内置 `codebuddy-lite-wb.mjs` 与 `~/.workbuddy/models.json` 自定义模型自动回退）及 `codebuddy` CLI；通过双向 JSON-RPC 2.0 实时将外部 Agent 内部工具调用渲染为 Kite 瀑布流轨迹卡，并拦截 `session/request_permission` 弹出原生审批卡。 |
| **本机无头编程 CLI 适配器 (`ExternalCliRuntime`)** | 自动探测绑定 `Claude Code`、`Codex`、`Qoder CN`、`Qwen Code` | GUI 启动自动补全 Homebrew / `~/.local/bin` / `~/.npm-global/bin` 路径，按角色读写权限自动映射 `--permission-mode`、`--approval-mode` 与 `--sandbox`，复用本机已有 CLI 订阅登录态。 |
| **零插件无头浏览器与联网检索工具链 (`browser_inspect` / `web_fetch` / `web_search` / `glob_files`)** | 内置 Agent 工具自动调用 | ① `browser_inspect` 零 Playwright 依赖直连本机 Chrome/Edge/Brave 无头 CDP，支持点击/填表交互并同步抓回真实 PNG 截图、Console/未捕获异常与无障碍元素快照；② `web_fetch` 内置私网/云元数据 SSRF 防护、HTML 转干净 Markdown 与 15 分钟缓存；③ `web_search` 零厂商锁定（支持 Tavily / Brave 及免 Key 搜索兜底）；④ `glob_files` 全角色高速文件名模式检索。 |
| **结构化记忆增删改查 (`manage_memory` / `search_memory`)** | 内置 Agent 工具 / `.kite/memory.md`、`~/.kite/memory.md` | 支持跨仓库级与用户全局级经验账本的 `remember`（同名自动就地更新防重复堆积）、`forget`（删除过期规范）与 `search_memory` 主动检索。 |
| **在对话中配置工具** | `upsert_skill` / `upsert_mcp_server` | 自定义角色中分别选择「配置 Skill」「配置 MCP 服务」。自由对话同样按角色授权。调用已有服务的「外部 MCP 工具」单独设置。可将技能和 MCP 配置写入用户或项目目录。启用前应核查来源、启动命令和权限。 |
| **Skill 四种导入、来源同步更新与 `/` 当轮全文激活** | 设置 → Skill 技能库「导入 Skill」「同步更新」/ 输入框 `/skill名` | 兼容 `.kite / .claude / .agents/skills`（仓库级 + `~/.kite` 全局级）；支持**本地文件夹、`.zip` 压缩包（防 Zip-Slip）、GitHub/GitLab 仓库或 `/tree/` 子目录浅克隆、直链 `SKILL.md`** 四种一键导入，保留 `references/scripts` 附属目录并写入 `.kite-source.json` 支持一键拉取更新；日常仅注索引省 Token，显式输入 `/skill名` 时在第 0 轮 `<turn_context>` 自动挂载全文；支持 `roles:` frontmatter 按角色精准装配。 |
| **MCP 连接与工具发现** | 设置 → MCP 服务 | 支持 stdio 和 HTTP/SSE。读取 `~/.kite/mcp.json` 与 `.kite/mcp.json`，同名配置优先使用仓库版本。可通过 `tool_search` 按需查找工具。 |
| **自定义子智能体和工程模板** | `spawn_subagent` / 设置 → 工作区与 Git | 支持 `.kite/agents/*.md` 和 `.claude/agents/*.md`。子智能体可用工具取决于父角色、预设和配置。选择工程模板时先核对将写入的文件。 |

---

### 4. 交接验证、权限、隐私与用量

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **Windows x64 技术预览** | [安装与构建](WINDOWS.md) | Ctrl+K 打开搜索。可以打开文件资源管理器、命令提示符或已识别的编辑器。项目检查和钩子在当前 Windows 用户权限下由 cmd.exe 执行，请先检查仓库是否可信。 |
| **macOS Seatbelt 写入限制** | `seatbelt-sandbox.ts` | 部分内置命令和后台会话在 macOS 上通过 `/usr/bin/sandbox-exec` 限制写入。工作树、临时目录和部分缓存目录可写。没有该工具时会直接运行命令。外部 CLI 使用各自的权限机制。 |
| **交接验证** | `build` → `verify` | 本机先查工作树，再查仓库根目录的 `.kite/verify.json`。命令失败会阻止交接。没有可用配置时允许交接，显示「未验证」或「配置错误」。只有实际运行的命令均成功，才显示「宿主实测通过」。其他审批及钩子仍然有效。 |
| **手动检查和预览** | 右侧面板 → 变更 → 运行宿主门禁 | 外部 CLI 结束未必触发交接，评审中有改动时可手动重跑。可查看本机 HTTP 状态、页面截图和控制台信息。网页可访问不能代替命令成功。临时无头浏览器在 macOS 上使用模拟钥匙串。[截图保存和旧版迁移](FAQ.md#截图存在哪里) |
| **读写检查 (`FileReadTracker`)** | `read_file` / `edit_file` / `write_file` | 修改已有非空文件前，检查当前会话的读取记录并比对修改时间和文件大小，降低覆盖外部变更的风险。 |
| **确定性生命周期钩子 (`.kite/hooks.json`)** | 工作区配置 `.kite/hooks.json` | 支持 `preToolUse`（可阻断工具调用）、`postToolUse`（如写文件后自动格式化/Lint）、`preHandoff` 三阶段 Shell 钩子。 |
| **Plan-First 只读规划锁与三档权限 + 组织级 `strict` 锁** | 输入框规划锁开关 / 权限切换器 / 企业中台策略 | 开启规划锁后锁死写工具，直至 Agent 调用 `submit_plan` 获人类批准；提供「每次询问 / 自动审批安全操作 / 完全访问」三档权限与高危命令多段 AST 级策略拦截；企业中台设为 `orgSecurityPosture: 'strict'` 时强制封禁客户端切往「完全访问」。 |
| **敏感信息处理** | 模型配置与 `PiiRedactionVault` | 部分运行路径可掩码常见密钥、手机号和身份证号等匹配值。识别规则可能遗漏内容。外部 CLI、远程模型和工具的上传行为取决于具体配置，应避免在提示或证据里暴露秘密。 |
| **模型上下文与代码索引** | `context-compiler.ts` | 将相对固定的提示和每轮变化的 Git 状态、代码索引、文件切片及记忆分开组织。实际缓存命中率由上下文、模型和提供商决定。 |
| **`TencentDB-Agent-Memory` 代理头互通** | 设置 → 模型配置 `memoryProxy` | 支持在模型请求中自动注入 `X-TencentDB-Memory-*`（User / Team / Agent / Session）代理头，零代码与 WorkBuddy / Claude Code 共享团队记忆层。 |
| **写入诊断、用量与续跑** | `write_file` / `edit_file` / 顶栏续跑入口 | 检查 TS、JS、JSON 的常见语法错误。`Runtime Meter` 显示运行步数、令牌和耗时。费用按已知价格估算。可从 `~/.relay-space/run-traces/<项目标识>/<runId>.jsonl` 恢复记录。 |

---

### 5. 团队协作、开发派发和飞书接入

团队私有化部署需要[商业授权](../COMMERCIAL_LICENSE.md)。服务器前提、数据库地址、邀请码和端口见 [Team Hub 配置](FAQ.md#team-hub)。

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **协作服务与登录** | 桌面「企业协同中台」 / 网页登录 | macOS 启动后先进入本地模式，点击「恢复上次登录」才尝试解密。桌面用 Electron `safeStorage` 加密登录信息。无法加密时新登录只保留在内存中。Compose 仅启动 PostgreSQL，需给服务端配置 `KITE_DATABASE_URL` 并另行启动 `pnpm server`。 |
| **跨机派发** | 中台模式下的编码任务 | 中台向持棒人的电脑派发任务，接收运行轨迹、验收记录和分支报告。远端流程还会检查提交和推送状态。中台可以持有只读 Git 镜像和上传的差异。 |
| **门控真人接棒优先与自定义专家模板跨端同步** | 门控审批卡移交下拉框 / 自定义角色管理 | 多人协同工作区门控卡自动将在线真人同事排在推荐首位；自定义专家模板通过 `POST/PATCH/DELETE /api/actors` 带 `owner:<actorId>` 实时同步至全团队（仅创建者或管理员可改删）。 |
| **员工 AI 数字分身（Employee AI Digital Twin）** | 中台弹窗切换 `关闭 / 副驾待确认 / 自动托管` | 同事在群内 `@某员工` 时，分身先做意图识别：轻咨询直接只读代答起草、明确研发委派自动建本机派发单、触及架构/排期/上线决策立即转交本人并推送系统原生通知。 |
| **零安装浏览器 Web 协同工作台 (`GET /`)** | 浏览器打开 `http://<中台IP>:7878/` | 产品、架构与业务评审免装客户端直接注册登录、实时查看群聊、协同编辑 Living Spec、回答澄清卡、审批门控并审阅持棒人上报的分支状态与代码 Diff。 |
| **飞书群双向交互卡片（Webhook + OpenAPI + 免公网 WebSocket）** | 设置 → 飞书协同（支持 `websocket` 长连接与 `webhook` 回调） | 内置零外部依赖 `pbbp2` 二进制帧编解码器直连飞书官方长连接通道（办公网 Mac 或内网无公网 IP 服务器开箱即收卡片点击回调与群消息）；自动过滤 `tool_trace` 刷屏与回声环路；群聊非 Owner 消息强制施加 `READ_ONLY_GROUP_TOOL_CEILING` 只读工具天花板（多消息合并取权限交集防越权注入）。 |

---

### 6. 多项目管理、后台预览、在线自更新与基准评测

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **多维项目管理、分诊池、冲刺周期与站会** | 侧边栏「首页看板 / 项目」 | 提供**「球在谁手里」聚焦视图**、**Triage 分诊收件池**、**Cycles 迭代冲刺周期**、**拖拽阶段看板**、**版本里程碑时间线（一键导出 Release Notes）**与**每日站会摘要生成**；已交付需求支持一键发起带 `D1 / D2` 编号的线上 Bug 修复前滚单（Fix-Forward）。 |
| **长驻后台预览会话 (`BackgroundSessionManager`)** | 右侧面板「变更」后台预览卡片 / `start_bg_session` 工具 | 在本机运行项目开发服务，识别输出中的本地网址后显示预览链接，进程停止后隐藏。macOS 可用 Seatbelt 限制进程。Windows 使用当前账户权限运行 `cmd.exe`。 |
| **检查更新** | 侧边栏「检查更新」 | 可查询 GitHub Releases 并下载更新。安装前核对目标架构、来源和版本。签名与校验的限制见下文。 |
| **本地演示和评测** | `pnpm run demo` / `pnpm run eval -- --all` | 演示专注于单次交接。完整套件还涵盖编辑回滚、上下文、跟踪、代码索引等场景。可选的 `--live` 会调用已配置的模型，可能产生费用。部分平台相关断言只在 macOS 上执行。 |

---

## 二、已知限制

以下记录便于评估当前版本是否适合你的工作流。功能路线见 [ROADMAP.md](ROADMAP.md)。

### P1 · 架构收口与双端体验对齐缺口（建议下一轮优先攻坚）

1. **`[GAP-15]` 需求持棒字段 `batonActorId` 尚未彻底拆分为「唯一人类负责人 + 当前工作模式」（对应 `AI_NATIVE_COLLAB_MODEL_SPEC.md` P2-1 / P2-2）**
   - **现状与源码位置**：界面层已完成工作模式胶囊、移除「公共 AI」噪音与门控真人接棒优先排序，但数据库与 `packages/core/src/orchestrator.ts`（如 `promoteChatToRequirement`、`upgradeToFullWorkflow`、`sendHumanMessage`、`attemptVerifiedHandoff`）中，`requirement.batonActorId` 仍会被写入 `actor_clarifier / actor_arch / actor_dev / actor_reviewer` 等内置 `agent` ID；Hub 派发写代码任务时仍按「最近一条消息/审批的真人发起者」（`resolveRunOwner`）推断目标机器。
   - **实际影响**：单人与双人接力已闭环；但在多人共处同一需求群时，若同事 A 顺手帮负责人 B 发了一句 `@研发`，任务会派往刚发言的 A 而非需求原定负责人 B。
   - **收敛方案**：为 `requirements` 增加显式人类责任人字段 `ownerActorId`（始终指向真人），将 `batonActorId` 收敛为责任人或拆出 `activeMode: RoleKey`，并提供老库自动迁移。

2. **`[GAP-14]` 零安装 Web 协同工作台（`packages/server/src/web-ui.ts`）落后于桌面端近期新增能力**
   - **现状与源码位置**：服务端 REST API 已完整支持 `/api/inbox`、`/fork`、`tool-approval`、`gate (nextActorId)`，但内嵌网页 `web-ui.ts` 尚未跟进以下 4 项桌面端能力：
     1) 未展示「待我处理（Inbox）」聚合列表；
     2) 消息气泡仍以纯文本 `pre-wrap` 渲染（未渲染 Markdown 代码块/表格），且未渲染 `tool_approval_card` 批准/拒绝按钮；
     3) 网页门控卡点击「批准放行」时未提供指定下一棒真人接收人（`nextActorId`）选择器；
     4) 缺少网页端一键「从此处分叉」与新建「自由对话」入口。

3. **`[GAP-05]` Electron 主进程与跨机派发缺少端到端自动化覆盖**
   - Core、Server、Eval 和桌面组件均有自动化测试。`packages/desktop/src/main/index.ts` 中的本机派发、仓库选择或克隆弹窗、交接前推送和分支上报仍需要实机联调。

---

### P2 · 验收纵深、跨平台分发与企业合规缺口（对应 Roadmap Phase C / D）

4. **`@relay-space/eval --live` 真模型评测题库规模尚小（Roadmap `C2`）**
   - `packages/eval/src/live-bench.ts` 中的示例集中于单文件 JavaScript 修复，如分页越界和配置污染。跨文件 TypeScript 重构、SQL 迁移和 React 交互修复仍缺少覆盖。

5. **签名、公证与更新包校验**
   - 预编译安装包面向 Apple Silicon 和 Windows x64。签名、公证和校验信息以发布说明为准。Mac 更新器在自动替换前核对 GitHub 提供的 SHA-256。没有摘要时只打开下载地址。Windows 更新需要手动安装。仅凭版本号不能确认文件来源，遇到 macOS 来源警告请先核对发布信息，见[构建指南](BUILD_AND_PACKAGE.md)。

6. **非 macOS 平台的写入限制与桌面版不同**
   - `seatbelt-sandbox.ts` 仅在 macOS (`/usr/bin/sandbox-exec`) 提供内核级目录写封锁；在 Linux 容器或 Windows 环境下目前仅靠命令策略黑名单与工具路径校验拦截，尚未接入 Linux `bubblewrap (bwrap)` / `Landlock` 对等沙箱。

7. **其他 IM 集成及统一登录与项目级权限**
   - **IM 渠道**：目前仅支持飞书（Webhook / OpenAPI / WebSocket），尚未接入 **企业微信、钉钉 Stream、Slack**；飞书群消息目前需先在需求上绑定 `feishuChatId` 才能回流（暂不支持飞书内发指令直接新建需求），且尚未将飞书 `senderOpenId` 与中台 `hub_users` 账号绑定映射（当前群聊统一按非 Owner 只读天花板保护）。
   - **企业治理**：中台当前为「公司邀请口令 + 账号密码」鉴权，同一中台内已登录员工默认可见全部工作区与需求，尚无 **飞书扫码 / OIDC / LDAP SSO**、**项目级私有成员 RBAC 隔离**以及**部门级 Token 成本审计导出报表**。

---

### P3 · 边角细节瑕疵

8. **在线状态**。当 `syncServerUrl` 已设置但 SSE 连接未建立时，`getActorsPresence()` 可能把本地用户标为在线。
9. **工具输出峰值**。`boundToolResult` 限制了落库和广播的大小，超大原始响应仍可能短时占用大量内存。
