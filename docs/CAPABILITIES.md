# Kite 现有能力全景与统一缺口审查清单 (Capabilities & Gap Audit · v0.2.7)

> **基线版本**：`v0.3.3`
> **验证基线**：全仓 **360+ 项自动化测试**（`@relay-space/core` 66 文件 + `@relay-space/server` 12 文件 + `@relay-space/eval` 3 组套件含 8/8 离线基准 + `@relay-space/desktop` 25 文件）全绿，`packages/*/src` 内 `TODO / FIXME` 为 `0`。
> **配套文档**：子系统代码契约见 [FEATURE_MAP.md](./FEATURE_MAP.md) · 演进规划见 [ROADMAP.md](./ROADMAP.md) · 跨机协作规范见 [AI_NATIVE_COLLAB_MODEL_SPEC.md](./AI_NATIVE_COLLAB_MODEL_SPEC.md) · 对标调研见 [RESEARCH_QWEN_CODE_HARNESS.md](./RESEARCH_QWEN_CODE_HARNESS.md)。

---

## 一、现有能力全景（6 大能力域 · 全部已落地可实测）

### 1. 工作入口、对话手感与注意力聚合

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **零仪式自由对话 (`kind: 'chat'`)** | 侧边栏「自由对话」 | 跳过 `git ls-remote` 与 `req/*` 分支/Worktree 创建，物理剥离 `handoff_baton / update_spec / ask_clarification` 等重型流程工具，适合日常查代码、一句话装 Skill/MCP；随时可点顶栏「转为正式需求」。 |
| **极速直出 (`lite`) & 全局 `⌘K`** | 按 `⌘K` 输入一句话回车 / 新建需求默认档 | 跳过澄清与方案评审，秒建 `.relay-worktrees/<REQ>` 独立分支直达编码；复杂场景可一键「升级全流程 (`full`)」。 |
| **待我处理收件箱 (`Inbox`)** | 侧边栏顶部「待我处理」（带实时计数胶囊） / `⌘K` 搜索「待我处理」 | 精准聚合阻塞当前真人的 4 类待办：**① 待批工具权限卡**、**② 待拍板阶段/计划门控卡**、**③ 待回答需求澄清卡**、**④ 真人接棒 `@mention`**；企业中台多成员严格按本人隔离，处理完自动清零，点击直达对应消息行。 |
| **四档工作模式胶囊与免 `@` 路由** | 输入框控制栏模式选择器 / 输入 `/编码` `/方案` `/澄清` `/评审` | 将虚拟角色收敛为人类持棒下的四档工作模式（编码直出 / 架构方案 / 需求澄清 / 严格评审），无需每次手敲 `@研发` 即可按当前阶段直发推进。 |
| **多模态与精准代码引用** | 输入框 `@`、` / `、`⌘V` | `@路径` 毫秒级模糊补全工作区文件（支持 `@src/app.ts#L10-50` 行范围切片安全注入）；`/` 唤起技能菜单；`⌘V` 直接粘贴剪贴板报错/UI 截图多模态送入模型。 |
| **运行中实时插话纠偏 (`Streaming Steer`)** | Agent 运行中直接发送普通消息 | 不中断当前进程与已完成步骤，自动入队 `steerQueues`，在下一拍工具步前热注入上下文实时修正方向（显式 `@其他角色` 则立即中断重派）。 |
| **首次启动 10 秒向导 & 对话刻度尺** | 首屏引导卡 / 聊天右侧刻度条 | 零 Key 状态自动展示三步引导（绑仓库、一键绑定已装 CLI 或配 Key、初始化 `.kite/` 模板）；长会话右侧提供刻度尺快速定位任意轮次与一键回到底部。 |

---

### 2. 规格驱动（Living Spec）、平行分叉与 Git 交付闭环

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **Living Spec 活文档与 AC 验收清单** | 右侧「需求文档」面板（渲染 / 源文件 / 全屏分屏对照） | 版本化管理需求规格与 AC 条目，每次修订自动双向同步落盘至仓库 `.kite/specs/<REQ>.md`；支持下载单篇 Spec 或含流转日志与 Diff 的完整交付报告。 |
| **澄清卡片与一句话沉淀** | 群内 `ClarificationCard` / 消息下方「+ 转为 AC」「+ 存经验」 | 结构化单选/补充回答澄清问题，选「暂定」自动挂入 Spec 待决风险项；群聊关键结论一键提升为 AC 验收项或写入 `.kite/memory.md` 长期经验账本。 |
| **任意轮次双模式分叉 (`Fork`)** | 任意历史消息下方分叉图标 / 需求顶栏分叉按钮 | 支持两种原子分叉模式：① **仅在当前目录分叉上下文**（裁剪后续走偏对话，重新提问）；② **分叉到新建隔离 Worktree**（创建独立分支并完整复制当前已修改、未跟踪新增及已删除文件状态，源目录零污染，方便双模型并行赛马）。 |
| **极简高密度执行轨迹与点击看修改** | 聊天流 `<AgentTraceCard />` | 剥离冗余瀑布条动画，按 `Edited / Created / Read / Ran / Searched / Listed` 高密度呈现每步操作与精确 `+新增 / -删除` 行数；**直接点击轨迹内文件名**即可弹窗查看本次修改双色 Diff、工作区 Diff 或带行号高亮的完整源码。 |
| **结构化 Diff 审阅与单文件回滚** | 右侧「代码变更」面板 `<StructuredDiffViewer />` | 按文件折叠展示 `+x / -y` 统计与双色行号高亮；支持**单文件无损回滚**（含清理未跟踪新文件）以及点击任意代码行一键把 `@file#L` 插入输入框让 AI 返修。 |
| **Git 时间旅行快照 (`Checkpoint`)** | 右侧「代码变更」快照列表 | 每次编码运行前自动记录 Git Checkpoint SHA，支持一键整仓回退至任意历史运行前状态。 |
| **无损冲突预检、本地 IDE 联跳与一键 PR/MR** | 右侧「代码变更」/ 群内交付卡 | 基于 `git merge-tree --write-tree` 内存三方合并实时预检与主分支的冲突文件列表；一键在 `Cursor / Qoder / Trae / VS Code / Warp / iTerm / 终端 / 访达` 打开隔离目录；一键创建 GitHub PR（`gh`）、免装 `glab` 的 GitLab MR（`git push -o merge_request.create`）或本地合并主分支。 |

---

### 3. 多智能体运行时、Skill 技能库与真 MCP 生态

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **内置原生多模型运行时 (`NativeRuntime`)** | 设置 → 模型管理 / 输入框底部模型切换器 | 基于 Vercel AI SDK 支持 Anthropic、OpenAI、DeepSeek、OpenRouter、Ollama 及任意 OpenAI 兼容接口；内置多套 `ModelProfile` 秒切、429/5xx 指数退避重试与 `fallbackModel` 自动降级，以及零 API Key 开箱体验的 Demo 引擎。 |
| **标准双向 `ACP v1` 协议运行时 (`AcpRuntime`)** | 自定义角色 / 引擎探测绑定 `WorkBuddy`、`CodeBuddy`、`ACP` | 自动探测 macOS `/Applications/WorkBuddy.app`（含内置 `codebuddy-lite-wb.mjs` 与 `~/.workbuddy/models.json` 自定义模型自动回退）及 `codebuddy` CLI；通过双向 JSON-RPC 2.0 实时将外部 Agent 内部工具调用渲染为 Kite 瀑布流轨迹卡，并拦截 `session/request_permission` 弹出原生审批卡。 |
| **本机无头编程 CLI 适配器 (`ExternalCliRuntime`)** | 自动探测绑定 `Claude Code`、`Codex`、`Qoder CN`、`Qwen Code` | GUI 启动自动补全 Homebrew / `~/.local/bin` / `~/.npm-global/bin` 路径，按角色读写权限自动映射 `--permission-mode`、`--approval-mode` 与 `--sandbox`，复用本机已有 CLI 订阅登录态。 |
| **零插件无头浏览器与联网检索工具链 (`browser_inspect` / `web_fetch` / `web_search` / `glob_files`)** | 内置 Agent 工具自动调用 | ① `browser_inspect` 零 Playwright 依赖直连本机 Chrome/Edge/Brave 无头 CDP，支持点击/填表交互并同步抓回真实 PNG 截图、Console/未捕获异常与无障碍元素快照；② `web_fetch` 内置私网/云元数据 SSRF 防护、HTML 转干净 Markdown 与 15 分钟缓存；③ `web_search` 零厂商锁定（支持 Tavily / Brave 及免 Key 搜索兜底）；④ `glob_files` 全角色高速文件名模式检索。 |
| **结构化记忆增删改查 (`manage_memory` / `search_memory`)** | 内置 Agent 工具 / `.kite/memory.md`、`~/.kite/memory.md` | 支持跨仓库级与用户全局级经验账本的 `remember`（同名自动就地更新防重复堆积）、`forget`（删除过期规范）与 `search_memory` 主动检索。 |
| **对话内原生受控安装 (`upsert_skill` / `upsert_mcp_server`)** | 在自由对话或需求群直接发安装指令 | 内置受控工具直接写入 `~/.kite/skills`、`.kite/skills`、`~/.kite/mcp.json`、`.kite/mcp.json`（自动展开单行压缩 YAML frontmatter、保留多行原样、校验路径防穿越、热驱逐 MCP 连接池），4 秒 2 步完成安装，无需调 Shell 撞沙箱。 |
| **Skill 四种导入、来源同步更新与 `/` 当轮全文激活** | 设置 → Skill 技能库「导入 Skill」「同步更新」/ 输入框 `/skill名` | 兼容 `.kite / .claude / .agents/skills`（仓库级 + `~/.kite` 全局级）；支持**本地文件夹、`.zip` 压缩包（防 Zip-Slip）、GitHub/GitLab 仓库或 `/tree/` 子目录浅克隆、直链 `SKILL.md`** 四种一键导入，保留 `references/scripts` 附属目录并写入 `.kite-source.json` 支持一键拉取更新；日常仅注索引省 Token，显式输入 `/skill名` 时在第 0 轮 `<turn_context>` 自动挂载全文；支持 `roles:` frontmatter 按角色精准装配。 |
| **全局 + 仓库双作用域真 MCP 热连接池与 `tool_search` 延迟加载** | 设置 → MCP 服务（用户级全局 / 当前仓库） | 支持 JSON-RPC 2.0 `stdio` 与 `HTTP/SSE`（含 `mcp-session-id`），内置 5 分钟空闲 TTL 与崩溃自愈热连接池及一键连通测试；执行期仅信任 `~/.kite/mcp.json` 与 `.kite/mcp.json`（仓库级同名覆盖全局级，陌生仓库 `.mcp.json` 仅展示不静默执行）；当远程 MCP 工具 `> 8` 个（或设 `deferTools: true`）时自动启用 **`tool_search` + `mcp_call_tool` 渐进式按需解锁**，首轮工具 Schema Token 缩减 70%+。 |
| **自定义子智能体 (`.kite/agents/*.md`) 与一键工程模板** | `spawn_subagent` 工具 / 设置 → 工作区与 Git | 支持 `.kite/agents/*.md` 与 `.claude/agents/*.md`，子智能体权限严格取「父角色 ∩ 预设 ∩ 配置文件」交集永不越权；内置 `fullstack-ts`、`python-service`、`go-rust-service`、`tencent-memory-pack` 四套工程规范一键无损初始化。 |

---

### 4. 确定性安全 Harness、隐私脱敏与上下文成本治理

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **macOS Seatbelt 内核级写沙箱** | macOS 默认自动开启（`seatbelt-sandbox.ts`） | 基于 `/usr/bin/sandbox-exec` 同时包裹前台 `run_command` 与后台长驻进程 `BackgroundSessionManager`，仅放行当前需求 `worktreePath` 与隔离临时目录写入，连 `node -e` 写外部目录或篡改 `.git/` 均由内核直接拦截。 |
| **宿主强制验收门禁 (`.kite/verify.json`)、无头浏览器自动截图实证与防伪印章** | 交棒自动触发 / 右侧「运行宿主门禁」按钮 | 研发交棒前由 Kite 宿主亲自跑完 `.kite/verify.json` 全部校验命令 + 对已启动本地预览端口驱动本机无头 Chrome 真实渲染并自动抓存可视化 PNG 截图与 Console 报错审计写入 `VerificationEvidence (kind: 'screenshot')`，在右侧面板直接展示可视化截图预览；全部通过才盖上不可伪造的 `宿主实测通过 (harnessAttestation)` 印章。 |
| **`Prior-Read` 读写防盲改与陈旧快照守卫 (`FileReadTracker`)** | `read_file` / `edit_file` / `write_file` 自动生效 | 强制要求修改或覆写已存在非空文件前已在当前会话读取（或通过 `@file#L` 注入），并校验 `(mtimeMs, size)` 快照未被外部进程篡改，彻底杜绝盲目覆写冲掉已有代码。 |
| **确定性生命周期钩子 (`.kite/hooks.json`)** | 工作区配置 `.kite/hooks.json` | 支持 `preToolUse`（可阻断工具调用）、`postToolUse`（如写文件后自动格式化/Lint）、`preHandoff` 三阶段 Shell 钩子。 |
| **Plan-First 只读规划锁与三档权限 + 组织级 `strict` 锁** | 输入框规划锁开关 / 权限切换器 / 企业中台策略 | 开启规划锁后锁死写工具，直至 Agent 调用 `submit_plan` 获人类批准；提供「每次询问 / 自动审批安全操作 / 完全访问」三档权限与高危命令多段 AST 级策略拦截；企业中台设为 `orgSecurityPosture: 'strict'` 时强制封禁客户端切往「完全访问」。 |
| **出站中国本土 PII 与密钥脱敏 + 本机落盘保险箱无损回填** | 默认开启（可在设置关闭内网私有模型脱敏） | 发往云端大模型与写入 `tool_trace` 前自动掩码 `sk-* / ghp_* / glpat-* / AKIA* / Bearer JWT / URL 账密`、中国大陆 11 位手机号、以及经 **GB 11643-1999 校验位 + 日历合法性核验**的 18 位二代身份证号（18 位雪花订单号 0 误伤）；同时宿主机内存 `PiiRedactionVault` 在本机执行 `upsert_mcp_server / write_file` 时自动将占位符还原为真实密钥落盘，做到「密钥不送云端、本机配置不断裂」。 |
| **Prefix KV-Cache 零抖动编译器 + 仓库符号骨架 (Repo Map)** | `context-compiler.ts` 自动运行 | `System Prompt` 严格只保留静态前缀（角色设定 + 技能目录 + 锁定 Spec），将每轮变化的 Git 状态、相关性排序 Repo Map、`@file#L` 切片、`<invoked_skills>` 与按查询召回的 `<recalled_memory>` 全部下沉至最后一条用户消息尾部的 `<turn_context>`，保障多轮对话 100% 命中大模型前缀缓存；写入 `.kite/memory.md` 时自动拦截 `429 / ECONNRESET` 等瞬态报错污染。 |
| **`TencentDB-Agent-Memory` 代理头互通** | 设置 → 模型配置 `memoryProxy` | 支持在模型请求中自动注入 `X-TencentDB-Memory-*`（User / Team / Agent / Session）代理头，零代码与 WorkBuddy / Claude Code 共享团队记忆层。 |
| **写时毫秒级语法诊断、自适应 `[Runtime Meter]` 与断点续跑** | `write_file / edit_file` 自动触发 / 顶栏续跑横幅 | 文件落盘当步返回 TS/JS/JSON 语法错误供模型自愈；按模型档位（`frontier / standard / flash`）自适应提示词护栏厚度并每批注入 `[Runtime Meter: step | tokens | elapsed]`；支持三重预算上限优雅收尾与 `.kite/traces/<runId>.jsonl` 一键断点续跑 + 真实美元成本核算。 |

---

### 5. 企业轻中台、跨机本机执行、员工 AI 数字分身与飞书网关

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **PostgreSQL 16 企业轻中台与钥匙串鉴权** | `docker compose up -d postgres && pnpm server` / 左下角「企业中台」 | 支持邀请口令（`KITE_INVITE_CODE`）+ 企业邮箱域名白名单 + `scrypt` 盐值密码哈希 + macOS `safeStorage` 系统钥匙串保存登录态；SQLite 内存热库 + PostgreSQL 16 实时写穿持久化，同 Git 远程地址跨员工自动去重识别。 |
| **「写代码严格在持棒人本机，中台只读」跨机派发闭环** | 企业中台模式下触发编码或外部 CLI | 中台自动拦截所有写代码与外部 CLI 运行，生成 `remote_dispatches` 派发信封（含 `remoteUrl`、已推送基线校验 `baseCommit`、需求分支名）投递至持棒员工本机 `.relay-worktrees/<REQ>` 执行；离线自动排队、上线 SSE 即刻续跑；本机实时回传瀑布流轨迹、AC 勾选与 `branch_reports` 分支状态板，交棒前强制 `commitAndPush` 核验远程 HEAD 一致；中台评审仅在 `mirrors/` 只读镜像与上传 Diff 上运行。 |
| **门控真人接棒优先与自定义专家模板跨端同步** | 门控审批卡移交下拉框 / 自定义角色管理 | 多人协同工作区门控卡自动将在线真人同事排在推荐首位；自定义专家模板通过 `POST/PATCH/DELETE /api/actors` 带 `owner:<actorId>` 实时同步至全团队（仅创建者或管理员可改删）。 |
| **员工 AI 数字分身（Employee AI Digital Twin）** | 中台弹窗切换 `关闭 / 副驾待确认 / 自动托管` | 同事在群内 `@某员工` 时，分身先做意图识别：轻咨询直接只读代答起草、明确研发委派自动建本机派发单、触及架构/排期/上线决策立即转交本人并推送系统原生通知。 |
| **零安装浏览器 Web 协同工作台 (`GET /`)** | 浏览器打开 `http://<中台IP>:7878/` | 产品、架构与业务评审免装客户端直接注册登录、实时查看群聊、协同编辑 Living Spec、回答澄清卡、审批门控并审阅持棒人上报的分支状态与代码 Diff。 |
| **飞书群双向交互卡片（Webhook + OpenAPI + 免公网 WebSocket）** | 设置 → 飞书协同（支持 `websocket` 长连接与 `webhook` 回调） | 内置零外部依赖 `pbbp2` 二进制帧编解码器直连飞书官方长连接通道（办公网 Mac 或内网无公网 IP 服务器开箱即收卡片点击回调与群消息）；自动过滤 `tool_trace` 刷屏与回声环路；群聊非 Owner 消息强制施加 `READ_ONLY_GROUP_TOOL_CEILING` 只读工具天花板（多消息合并取权限交集防越权注入）。 |

---

### 6. 多项目管理、后台预览、在线自更新与基准评测

| 能力项 | 使用入口 / 触发方式 | 已实现的核心机制 |
| :--- | :--- | :--- |
| **多维项目管理、分诊池、冲刺周期与站会** | 侧边栏「首页看板 / 项目」 | 提供**「球在谁手里」聚焦视图**、**Triage 分诊收件池**、**Cycles 迭代冲刺周期**、**拖拽阶段看板**、**版本里程碑时间线（一键导出 Release Notes）**与**每日站会摘要生成**；已交付需求支持一键发起带 `D1 / D2` 编号的线上 Bug 修复前滚单（Fix-Forward）。 |
| **长驻后台预览会话 (`BackgroundSessionManager`)** | 右侧「代码变更」后台预览卡片 / `start_bg_session` 工具 | 在 Seatbelt 沙箱与独立进程组内启停 `pnpm dev` 等开发服务，自动剥离 ANSI 控制码提取 `http://localhost:<port>` 一键预览链接，中断或退出应用时干净回收整棵进程树。 |
| **GitHub Releases 一键在线自更新** | 侧边栏左下角「检查更新」 | 自动拉取最新 Release 元数据与版本说明，流式展示下载进度，一键解压替换 `/Applications/Kite.app` 并重启生效。 |
| **双层可复现评测套件 (`@relay-space/eval`)** | `pnpm eval -- --all` / `pnpm eval -- --live` | 内置 **8 项离线确定性防线基准**（沙箱防逃逸、宿主门禁拦截放行、多块原子编辑回滚、`@file#L` 切片越界防御、JSONL 断点续跑、Repo Map 相关性排序、写时语法诊断、`git merge-tree` 冲突预检）与 **`--live` 真模型微仓库修复跑分器**，输出 Markdown / JSON 量化记分卡。 |

---

## 二、统一审查：当前真实剩余缺口清单（按严重度客观分级）

> **审查准则**：不隐瞒任何半成品或边界限制。当前全仓 **P0 核心主流程断路 = 0**，剩余缺口集中在架构模型最后一公里收口、Web 端交互追平、Electron 主进程自动化测试与商业化治理纵深：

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

3. **`[GAP-05]` Electron 主进程（`packages/desktop/src/main/index.ts`）81 个 IPC 与跨机派发链路缺少自动化集成测试**
   - **现状与源码位置**：Core（272）、Server（24）、Eval（3）、Desktop Renderer 组件（44）均已有自动化单测，但 `desktop/src/main/index.ts` 中的本机派发接收、仓库远程地址匹配/克隆弹窗、`@研发` 未推送拦截、交棒自动 `commitAndPush` 及 2 分钟定时 `branch-report` 上报目前仍依赖实机联调验证，缺少无弹窗依赖的主进程服务层单测覆盖。

---

### P2 · 验收纵深、跨平台分发与企业合规缺口（对应 Roadmap Phase C / D）

4. **`@relay-space/eval --live` 真模型评测题库规模尚小（Roadmap `C2`）**
   - 离线确定性防线已有 8 题，但 `packages/eval/src/live-bench.ts` 的真实大模型修复基准目前仅 2 道单文件 JS 题（`live-01` 分页越界、`live-02` 配置污染），尚缺跨文件 TS 重构、异步竞态修复、SQL 演进与 React 组件交互修复等中大型仓库题目（目标 12 题）。

6. **macOS Apple Developer ID 签名公证与更新包哈希强校验尚未接入（Roadmap `D1`）**
   - 社区 Release 目前为免证书构建，新电脑首次拖入 `/Applications/Kite.app` 仍需执行一次 `xattr -cr /Applications/Kite.app`；侧边栏在线自更新器下载 `.zip` 时尚未校验随 Release 发布的 `SHA256SUMS` 签名摘要。

7. **非 macOS 平台的内核级写沙箱对等实现缺失**
   - `seatbelt-sandbox.ts` 仅在 macOS (`/usr/bin/sandbox-exec`) 提供内核级目录写封锁；在 Linux 容器或 Windows 环境下目前仅靠命令策略黑名单与工具路径校验拦截，尚未接入 Linux `bubblewrap (bwrap)` / `Landlock` 对等沙箱。

8. **外部 IM 生态覆盖与企业级 SSO / 项目级 RBAC 权限隔离（Roadmap `D2`）**
   - **IM 渠道**：目前仅支持飞书（Webhook / OpenAPI / WebSocket），尚未接入 **企业微信、钉钉 Stream、Slack**；飞书群消息目前需先在需求上绑定 `feishuChatId` 才能回流（暂不支持飞书内发指令直接新建需求），且尚未将飞书 `senderOpenId` 与中台 `hub_users` 账号绑定映射（当前群聊统一按非 Owner 只读天花板保护）。
   - **企业治理**：中台当前为「公司邀请口令 + 账号密码」鉴权，同一中台内已登录员工默认可见全部工作区与需求，尚无 **飞书扫码 / OIDC / LDAP SSO**、**项目级私有成员 RBAC 隔离**以及**部门级 Token 成本审计导出报表**。

---

### P3 · 边角细节瑕疵

9. **单机配置了 `syncServerUrl` 但未建立实时连接时的真人在线假阳性**：`orchestrator.ts` 的 `getActorsPresence()` 在无 SSE 实时在线表覆盖时，仅凭 `Boolean(settings.syncServerUrl)` 将本地真人角色判定为 `online`。
10. **极端超大外部工具返回值的瞬时堆内存峰值**：`boundToolResult`（上限 200k 字符）已保护 SQLite/PG 落库与 SSE 广播不被撑爆，但若外部自定义 MCP Server 单次吐出数十 MB 原始响应，在流式读取阶段仍会产生瞬时内存峰值。
