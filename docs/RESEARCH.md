# Kite 产品与技术调研档案 (RESEARCH)

> 本文件由自主迭代的「调研飞轮」持续维护。每条调研必须回答：**别人怎么做的 → 解决了什么真痛点 → Kite 该借鉴什么、该刻意拒绝什么 → 拆出的可执行 Backlog 项**。

---

## R-01 · HiFox (`help.hifox.com`) — 多人与多 Agent 协作空间
- **核心架构**：云端编排控制面 + 本地 Local Daemon + 四层解耦（`Task / Agent / Runtime / Computer`）+ Git Worktree 隔离；支持 20+ 外部 Coding CLI 作为 Runtime；飞书/钉钉/企微双向集成；经验账本与自动化触发器（Cron / 状态变更 / 评论关键词 / Webhook）。
- **对 Kite 的借鉴**：
  - 经验账本（已落盘 `.kite/memory.md`）、Worktree 隔离、支持插拔外部 CLI（已实现 `Claude Code / Codex` 适配器）。
- **Kite 的差异化取舍**：
  - HiFox 重心仍是 Linear/Jira 式工单看板、群聊只是外部通知通道；**Kite 坚持「需求是一等公民 = 专属人机作战群 + 活文档共编」**，自带原生 Runtime 零配置开箱即用。

## R-02 · Brigade (`brigade-cloud`) — 多 Agent 制衡式研发工作流
- **核心架构**：角色与流程分离；**派生状态绝不落盘**（单一真相来源）；`Clarify → Frame → Plan → Build(任务包/子任务) → Deliver`；`G1/G2/G3` 人类门控 + 事实核对闸；**修复前滚（Fix-Forward）** 处理线上缺陷；扁平追加审计日志；轻量 Slice 跳过重设计阶段。
- **对 Kite 的借鉴**：
  - 已吸收：派生「球在谁手里」、子任务拆分（`BE/FE/QA`）、扁平日志、意图分级（Lite vs Full）、线上 Bug 修复前滚（`D1/D2`）、一等公民验证证据（Evidence）。
- **待深挖演进方向**：
  - 评审轮次超限升级机制（如同一子任务连续返工 ≥ 3 轮自动触发人类介入卡点）；
  - 看板/群聊中的澄清问题支持「留到技术方案阶段再定（Tentative）」选项。

## R-03 · Meta Muse & Qoder — 极简 macOS 体验与人机文档共编
- **核心亮点**：
  - Muse：极简浅色 macOS 原生质感、毛玻璃侧边栏、大留白、去工具化、细腻点击反馈；
  - Qoder：文档同时支持「Markdown 渲染视图 + 源文件格式 + 实时编辑」无缝切换。
- **待深挖演进方向**：
  - 探索 **ACP（Agent Client Protocol）** 与 **MCP Server 动态配置面板**，让 Kite 既能作为独立 Runtime 又能无缝连接外部工具生态；
  - 探索 **需求群内消息引用回复 & 从任意群消息一键转为 AC 项 / 子任务 / 经验账本条目**（真正打通“群聊 → 结构化需求资产”的最后一厘米）。

---

## R-04 · ACP (Agent Client Protocol) & MCP 桌面端零配置架构 (2026-12-16)
- **对象与事实**：Zed 与 JetBrains 推动的 **ACP**（类比 AI Agent 界的 LSP，通过 `stdio` JSON-RPC 2.0 连接桌面客户端与外部 Coding Agent）与 **MCP**（连接 Agent 与外部工具/数据源）形成清晰分层；桌面端负责原生 UI 渲染（Diff/Checklist/Session）并向下透传工作区级 MCP 配置。
- **核心亮点**：无需启复杂本地端口或代理，客户端直接透传工作区 MCP 列表，避免用户重复鉴权。
- **对 Kite 的差异化取舍**：Kite 一期已内置原生 Runtime 与 `Claude Code / Codex` CLI 适配器，无需重写全套 ACP；但**应当支持自动读取工作区 `.kite/mcp.json` / `.mcp.json` 并在界面可视化已挂载的 MCP 工具服务**，为后续完整 MCP 调用打好零配置地基。
- **拆解提案**：`[B-05]` 工作区 `.kite/mcp.json` 自动探测与 UI 展示。

## R-05 · Claude Code & OpenHands 长会话上下文压缩与防失控实践 (2026-12-16)
- **对象与事实**：Claude Code 与 OpenHands 的长会话最佳实践强调 4 点：(1) **外部化状态**（不靠聊天历史记住进度，状态存在外部结构化文件/表）；(2) **微压缩**（优先裁剪冗长旧 `tool_result`）；(3) **出错及时 Rewind 回退**而非在错误上下文上叠加返工；(4) **程序化守卫**（不靠口头提醒记住约束）。
- **对 Kite 的差异化取舍**：Kite 已有 Living Spec 外部真相源 + Git Checkpoint 回退 + `tool_trace` 过滤；结合 Brigade 的经验，还缺**程序化防无限返工守卫**：同一子任务返工/评审轮次达到 **3 轮** 时，系统必须程序化拦截并升级为人工门控（Escalation Gate），防止 AI 陷入死循环。
- **拆解提案**：`[B-06]` 子任务评审轮次 ≥ 3 自动触发人工升级门控。

## R-06 · Linear Asks / Slack 群消息一键转结构化资产 UX (2026-12-16)
- **对象与事实**：Linear Asks / Slack 的高转化交互模式是给任意聊天消息提供低摩擦悬停快捷操作（Message Action Menu），把非结构化讨论一键沉淀为结构化需求/任务，并保留来源上下文链接。
- **对 Kite 的差异化取舍**：Kite 的核心就是「群聊 + 需求一等公民」，绝不该让用户手动复制群聊里的结论再去右侧贴进 AC 或 `.kite/memory.md`！应在每条群聊消息悬停时提供极简 Muse 快捷按钮：**`+ 转为 AC`** 与 **`+ 存为经验`**，一键把群聊共识沉淀为结构化资产。
- **拆解提案**：`[B-07]` 群消息悬停一键「转为 AC 验收项」与「沉淀至经验账本」。

## R-07 · Devin / Cursor / Linear 需求澄清交互：Ask vs. Defer vs. Default (2026-12-16)
- **对象与事实**：AI 编程产品的澄清交互普遍存在「太啰嗦（每事必问成保姆）」与「瞎假设（写废代码）」的两难。主流方案已收敛为：低风险模糊走可逆默认（Reversible Default），高风险模糊（架构/安全/迁移）强制卡片多选；同时支持「暂定，留到技术方案阶段再定（Defer to Plan）」，避免在澄清阶段卡死推进节奏。
- **对 Kite 的差异化取舍**：Kite 的澄清卡片（`ClarifyCard`）已经支持逐题点选选项，但用户面对 3~5 个澄清问题时，往往只想对次要问题一键选「暂定/交由技术方案阶段定夺」或「一键全部采用推荐默认」快速放行。
- **拆解提案**：`[B-08]` 澄清卡片支持单题「暂定（留待方案阶段）」与底部「一键采用推荐默认」快捷放行。

## R-08 · Claude Code & Cursor 长会话上下文预算可视与压缩透明度 (2026-12-16)
- **对象与事实**：Claude Code (`/statusline`, `/context`) 与 Cursor 的长会话 UX 经验指出，隐形上下文膨胀会导致突然失忆或卡顿；最佳实践是在底部常驻轻量色阶指示器（绿 → 黄 → 红），并允许用户按类别审视上下文占用（Living Spec / 历史经验 / 近期消息 / MCP 工具清单）。
- **对 Kite 的差异化取舍**：Kite 采用「Living Spec 外置真相源 + ContextCompiler 裁剪」架构，比纯聊天工具更抗膨胀；但在 `ContextCompiler` 中直接输出结构化 Token 估算与各模块占比，能让开发者一眼看清当前需求群上下文健康度，保持极简又透明。
- **拆解提案**：`[B-09]` `ContextCompiler` 输出结构化上下文预算估算（Spec / Memory / History / MCP），并在桌面端群聊底部展示极简上下文健康度胶囊。

## R-09 · Graphite / CodeRabbit / Cursor BugBot — AI 代码评审清单与反同质化 (2026-12-16)
- **对象与事实**：2025-2026 AI 代码评审工具（Graphite / CodeRabbit / Cursor BugBot）的实战总结指出，AI 生成的 PR 最常见 4 类隐患：(1) 形式主义空洞测试（"Can it Fail?" 失效）；(2) 超出需求范围的幽灵修改（Scope Creep）；(3) 静默吞掉异常；(4) 密钥或本地配置误提交。同时单一模型自写自审存在「同质化盲区」。
- **对 Kite 的差异化取舍**：Kite 天生具备「多角色接力（`@Dev` 与 `@Reviewer` 角色隔离且可绑不同模型）+ 一等公民 Evidence」架构优势；只需将上述 4 项反盲区核对清单直接内化进 `@Reviewer` 预设角色规范，并提供程序化的 **AC 证据完整度校验器（`auditAcEvidenceReadiness`）**，在最终人工 Gate 验收前明确标出「哪些 AC 仍缺真实证据」，就能以极小代码量获得一线 AI Review 产品的核心保障。
- **拆解提案**：`[B-10]` 程序化 AC 证据完整度校验器（`auditAcEvidenceReadiness`）+ 最终验收门控自动附带缺失证据告警与 `@Reviewer` 反盲区评审规范强化。

## R-W05 · 上下文占用的「固定开销」怎么测、怎么给界面（2026-12-16 · 协作分支 `iter/autonomous-workbuddy`）

- **对象与事实**：
  - Claude Code 的 `/context` 按**类别**拆解当前会话占用：system prompt、system tools（含 deferred）、MCP tools、custom agents、skills、memory files、messages、free space、autocompact buffer（[code.claude.com · debug-your-config](http://code.claude.com/docs/en/debug-your-config)）。官方文档强调「Run it first to confirm whether your CLAUDE.md, rules, or skill descriptions are present at all」——即这个视图的首要用途是**确认固定注入到底有没有加载**，而不是看百分比。
  - 一份真实输出（[mlq.ai · Context, compaction and cost](https://mlq.ai/academy/claude-code/claude-code-context-and-cost)，Claude Code 2.1.322）：空目录新会话 `13.9k / 1M`，其中 `Skills 9.7k (1.0%)`、`System tools (deferred) 16.9k`、`Custom agents 320`、`Messages 10`；作者结论是「installed skills and plugins add about 10,000 tokens to every session **before a single message**. Removing the ones you don't use is free context.」
  - 同一来源给出**结构性观察**：固定开销（system prompt / system tools / skills / memory）在会话开始时就已就位且基本不变，**只有 Messages 一行随工作推进持续变大**——「盯着它就够了」。
  - 同一来源还提到「the file-read tool stops at **25,000 tokens per read** by default」——按 4 字符/token 估算约 10 万字符，与 W-11 独立选定的 `MAX_READ_FILE_CHARS = 100000` 恰好同量级（**事后印证**：定这个数时并未参考该文档）。
  - 中文资料同样指出「还没等您打出第一个字，窗口就已经被占了……Memory files 是加载进来的 CLAUDE.md 和项目规则，Skills 是可用 skill 的清单」（[codegym.cc](https://codegym.cc/zh/groups/posts/26646-claude-code-)）。
- **核心亮点 / 解决的真实痛点**：Kite 的上下文胶囊（W-02 修正口径后）只算了 Living Spec + 群聊历史，**每次必注入的技能库 / 经验账本 / MCP 清单完全不计入**——探针 `p5.mjs` 实测 8 个技能 × 3000 + 账本 4000 = 28203 字符零计入，空会话也报 `healthy`。这正是 `/context` 文档说的那类「隐形开销」：界面显示健康，实际第一轮就已经吃掉一大块预算。根因是**渲染进程没有 fs 权限**，读不到 `.kite/*`，所以只能在 Node 侧编译时测量。
- **对 Kite 的差异化取舍**：
  - **吸收**：在 orchestrator 侧按需求缓存最近一次 `compileRunContext` 的 `budget`（`getLastContextBudget`），经 IPC 暴露给渲染层，胶囊把它作为 `pinnedChars` 传入 `estimateContextBudget`。依据正是上面的结构性观察——**固定开销基本静态、只有历史在长**，因此「上次运行测得的 pinned + 实时估算的 history」这个混合口径是可接受的，而不是伪造一个实时值。
  - **如实标注而非掩盖**：tooltip 明确区分两种状态——运行过则写「固定注入段落 N 字符，取自最近一次 Agent 运行」；**没运行过则写「该需求尚未运行过……暂按 0 计」**，而不是继续显示一个看似健康的百分比。
  - **刻意不做按类别拆分**：`/context` 的价值在于「确认某个文件到底有没有加载」，那需要 per-item 明细与独立的 `/memory`、`/skills`、`/mcp` 入口；Kite 的胶囊是单色点 + 百分比，本轮只补齐缺失的 pinned **总量**，不扩 UI 契约。
  - **刻意不做 deferred tools**：Claude Code 把 MCP 工具默认设为「只列名、不加载」以省窗口，Kite 的 MCP 目前只注入服务清单（不含工具描述），本来就没有这块开销，无需引入该机制。
  - **刻意不持久化**：预算是一次性遥测而非记录，进程重启后回到「未运行过」的诚实状态，比留一个过期值更准确。
- **可落地的拆解提案**：`[W-07]` 桌面端胶囊计入固定注入段落（本轮落地）。

---

## R-W04 · 工具输出体积：为什么「截断 + 标出省略」是行业默认，而不是「摘要」或「存文件」(2026-12-16 · 协作分支 `iter/autonomous-workbuddy`)

- **对象与事实**：
  - **Claude Code 官方 tools-reference 的输出上限**（[Claude Code Changelog · tools-reference](https://changelogs.core-directive.com/docs/change/5279)）：命令输出先流式写入工作文件，命令结束后回读。**成功结果 inline 上限约 30,000 字符**；超出则改为「会话目录中的文件路径 + 一段开头预览」，文件本身截断在 64 MiB。**失败结果 inline 约 10,000 字符**，且是「从回读窗口里切出的 head-and-tail 摘录，不给文件路径」。输出超过 5 GB 的命令会被直接 kill。
  - 同一文档明确区分两个旋钮：`BASH_MAX_OUTPUT_LENGTH`（默认 30000，上限 150000）只调**回读窗口**，**不改变 inline 上限**；`bashOutputMaxChars` 设置（clamp 到 4000–128000）才同时决定 inline 上限与回读窗口。`taskOutputMaxChars`（4000–128000，默认 32000）用于后台任务输出，超出时保留**最近**的字符。
  - **第三方插件 tokenbrake 的做法**（[npm · tokenbrake](https://yarnpkg.com/package?name=tokenbrake&version=0.2.1)）：Shell 输出 > 6,000 字符时替换为「前 40 行 + 后 40 行 + 中间最多 20 行含 error/warning 的行（带行号）」，完整输出另存并给出路径；对 > 60 KB 的文件，无 offset/limit 的 Read 被改写为 `limit: 300` 并告知真实大小。**它给出的核心理由值得单独记下**：「A tool result is not paid for once. It is re-sent as context on every later request until the session compacts」——一个 30k token 的测试输出在第 3 轮进来，会被读 57 次。
  - **LangGraph 生态的 agent-blueprint 明确把「存储」和「给模型看」分成两层**（[agent-blueprint · memory.md](https://github.com/ahmetatar/agent-blueprint/raw/refs/heads/main/docs/memory.md)）：`agents.*.memory` 是 *context-view policy*——"limits what the LLM is shown, not what is stored"；checkpoint 始终保留完整历史。工具结果压缩用 `max_tool_result_chars: 4000`（"longer results keep head + tail with an 'omitted' marker"）与 `keep_recent_tool_results: 3`（更早的结果变成 stub：size + sha256 前缀）。三条实现约束值得照抄：**① tool-call / tool-result 配对必须保留，只改内容**；**② "a stub or marker is never used when it would be larger than the original"**；③ 明确声明 "LLM-based summarization of tool output is not implemented"。
  - **LangGraph 官方**把手段分成 trim（只影响发给模型的，state 保留全量）/ delete（永久删，checkpoint 变小）/ summarize（多一次模型调用，且可能丢事实），并强调裁剪不能留下孤立的 tool result（托管 API 会直接拒绝）（[langgraph.dev/memory](https://langgraph.dev/memory)、[LangChain Docs · add-memory](https://docs.langchain.com/oss/javascript/langgraph/add-memory)）。
  - 中文社区对同一问题的观察（[腾讯云开发者社区](https://cloud.tencent.com/developer/article/2703767)）：checkpoint 里存大体积工具返回会「数据库膨胀、反序列化变慢、前端渲染卡死」；推荐「引用 ID 解耦」——全量存独立表，只把摘要/引用返回给 LLM。
- **核心亮点 / 解决的真实痛点**：Kite 的工具箱里 `run_command`（stdout 8000 / stderr 4000）、`git_diff`（12000）、`list_dir`（100 条）、`grep_search`（40 条 × 160 字符）都各自设了上限，**唯独 `read_file` 的显式行区间没有任何上限**：`endLine ?? Math.min(lines.length, start + 300)` 只保护默认调用，模型显式传 `startLine: 1, endLine: 400000` 时探针 `p16.mjs` 实测单次返回 **29,088,889 字符（28.1 MB JSON）**。这条路径同时打穿三层：① 模型上下文（AI SDK 会把它作为 tool result 放进对话，后续每一轮重发，正是 tokenbrake 说的「不是只付一次」）；② 落库（`orchestrator.ts` 把 `chunk.result` 原样写进一条 `tool_trace` 的 `payload_json`）；③ 传输（作为单个 `tool_result` SSE 事件广播，单事件即远超 W-10 的 4 MB 背压阈值，会把订阅连接直接判为「跟不上」而关闭）。而 `tool_trace` 本身 `syncToIm: false` 且被 `ContextCompiler` 排除，所以它**不会**进模型历史——Kite 的痛点不是「上下文税」而是「存储 + 传输 + 渲染」，这决定了修复点应该放在**工具返回值本身**，一处修复同时解三层。
- **对 Kite 的差异化取舍**：
  - **吸收**：给 `read_file` 的返回体设「行数上限 + 单行字符上限 + 总字符上限」三重边界，并**返回可继续读取的 `nextStartLine`**，让模型能分页而不是被硬切。与 W-09 一致地采用「保留开头 + 明确标出省略」而不是静默截断。
  - **刻意不做 LLM 摘要**：agent-blueprint 明确 "not implemented"，LangGraph 官方也把 summarize 列为「多一次模型调用且可能丢事实」。Kite 的工具结果是给人和审计看的证据，摘要会引入不可核查的二次加工。
  - **刻意不引入「存文件 + 返回路径」**（Claude Code 的 Bash 方案）：Kite 已有 worktree 与文件系统，技术上可行，但它会把「工具结果」从 DB 行变成磁盘文件，改变 `tool_trace` 的取证语义与清理责任，属于跨模块改动，不适合塞进单轮 ≤300 行的切口。留作后续演进候选。
  - **刻意不采用 agent-blueprint 的 `keep_recent_tool_results` stub（size + sha256）**：Kite 的 `tool_trace` 根本不进模型上下文，做「给模型看的压缩」没有收益；sha256 stub 只有在有独立存储可寻址时才有意义，而 Kite 没有。
  - **刻意不在本轮加 orchestrator 层的通用兜底**：`read_file` 是当前**唯一**无上限的工具（其余工具已逐个设限），通用兜底属于防御性设计而非修复既有缺陷；已登记为 `W-12` 并附可复现探针，留待后续轮次。
- **可落地的拆解提案**：`[W-11]` `read_file` 显式行区间与返回体积上限（本轮落地）；`[W-12]` `tool_result` 落库/广播缺通用体积兜底（已登记）。

---

## R-W03 · SSE 扇出的背压：为什么「关掉慢客户端」优于「等 drain」(2026-12-16 · 协作分支 `iter/autonomous-workbuddy`)

- **对象与事实**：
  - `res.write()` 返回 `false` 表示内核 TCP 发送缓冲已满、客户端读得比服务端写得慢；**"Ignoring this will grow Node's internal write buffer until OOM."**（[server-sent-events.com 背压章节](https://server-sent-events.com/backend-stream-generation-connection-management/nodejs-streaming-architecture-basics)）。
  - LLM 流式场景尤其危险：**"如果没有背压机制，内存和 GC 压力都会被放大"**——模型每几十毫秒吐一个 delta，而客户端可能处于弱网、后台标签页、移动网络或低性能 WebView；生产建议包含"为单连接设置最大 pending bytes"。（[oh-bug.com LLM Streaming SSE 生产实战](https://oh-bug.com/zh/posts/llm-streaming-sse-backpressure-production)）
  - 真实同类缺陷报告：openclaw `#127368`「Session-history SSE ignores backpressure and queues unbounded live output」——其合成复现数据 `{"eventsProcessed":4096,"falseReturnsIgnored":8163,"acceptedBytes":8969133,"writableLength":8953809,"drainEvents":0}`，即 4096 个事件在 8163 次背压信号后仍继续写入，堆了约 8.95 MiB。（[openclaw#127368](https://github.com/openclaw/openclaw/issues/127368)）
  - **该报告给出的修复建议正是「关连接」**："release route resources and close/destroy the response on the first false write, allowing EventSource reconnect to obtain a fresh bounded snapshot"，并强调 **"Merely moving bytes from Node's buffer into an unbounded application queue is not sufficient."**（同上）
  - 另一条路线是 `await drain` 让生产者暂停（[ash-ai backpressure 方案](https://github.com/ash-ai-org/ash-ai/blob/main/docs/jeff-dean-plan/05-backpressure.md)），但它要求上游是可暂停的 async generator。
  - 扇出效率的既有共识是"序列化一次、循环外复用"——Kite 已经这样做（`payload` 在循环外构造），无需改动。
- **核心亮点 / 解决的真实痛点**：Kite 的 SSE 扇出挂在 `orchestrator.onEvent()` 这个**同步 EventEmitter 监听器**里，而事件源是 Agent 运行主循环——无法在监听器里 `await drain`，否则要么阻塞运行、要么把字节搬进一个无上限的应用层队列（研究明确指出这不算修复）。实测（**服务端独立进程**，避免把客户端缓冲算进服务端）：一次 20k token delta 的运行 + 一个从不读取的订阅者，服务端 RSS **108.5 → 207.7 MB（+99 MB）**；无订阅者基线为 +58.5 MB，即 SSE 扇出本身贡献约 +40 MB 且随运行增长无上限。
- **对 Kite 的差异化取舍**：
  - **吸收**：按单连接 `writableLength` 设 4 MB 上限。超限时**先跳过 `text_delta`**（高频且非持久状态，完整文本仍会通过 `message_created` 送达）；若连状态事件都跟不上，则**关闭该连接**——它可通过 REST 重新同步，且浏览器 `EventSource` 会自动重连并重新拉取有界快照。
  - **刻意不照搬 `await drain`**：Kite 的扇出是同步监听器，等待 drain 会把背压反向传导到 Agent 运行主循环（让「一个卡住的订阅者」拖慢或挂起真实运行），这比丢弃一个落后客户端更糟。
  - **刻意不改**：不把 `text_delta` 从 SSE 整体移除——健康的远端客户端确实需要实时 token 流，能力应当保留。
  - **如实记录残余**：修复后同一场景 SSE 归因增长由约 +40 MB 降到约 +17 MB，剩余部分是内核 socket 缓冲（不在 Node 堆内，`writableLength` 观测不到），因此不宣称「内存完全有界」。
- **可落地的拆解提案**：`[W-06]` SSE 扇出背压与慢客户端丢弃（已落地）；`[W-09]` `accumulatedText` 无上限累积成单条巨型消息（基线 +58 MB 的主要来源）。

---

## R-W02 · 可靠中断无头 CLI 子进程：单发 SIGTERM 为什么不够 (2026-12-16 · 协作分支 `iter/autonomous-workbuddy`)

- **对象与事实**：
  - Node 官方文档明确两点：**(1) `child.kill()` 只作用于直接子进程**——"On Linux, child processes of child processes will not be terminated when attempting to kill their parent"；**(2) 信号不保证终止**——"the signal delivered to the child process may not actually terminate the process"，且 `subprocess.killed` "does not indicate that the child process has been terminated"。来源：[Node.js child_process 文档](https://nodejs.org/dist/v23.9.0/docs/api/child_process.html)。
  - `spawn()` 的 **`signal` 选项**会在对应 `AbortController` 上 `.abort()` 时终止子进程，并抛出 `AbortError`；**且实测在信号已处于 aborted 状态时依然生效**（探针 `p7.mjs`：已 aborted 的 signal 传入 spawn → 子进程启动后立即被杀、抛 `AbortError`、pid 随后不存在）。来源同上 + 本机实测。
  - 孤儿进程的根治方式是**进程组**：`detached: true` 让子进程成为新进程组/session 的组长，随后 `process.kill(-pid, sig)` 即可覆盖整棵进程树。来源：[StackOverflow 33135663](https://stackoverflow.com/q/33135663)。
  - **本机实测（探针 `p8.mjs`）**：`child.kill('SIGTERM')` 后孙进程存活（`grandchild still alive = true`）；`detached: true` + `process.kill(-pid, 'SIGTERM')` 后孙进程消失（`= false`）。
- **核心亮点 / 解决的真实痛点**：Kite 的产品承诺是「点暂停立即中断」（用户路径 4.4）。但绑定外部 CLI 的角色实际会派生 shell 工具 / 子智能体——**`child.kill()` 只杀掉 CLI 本体，它启动的工具进程继续在 worktree 里写文件**，"暂停"在事实层面失效，且用户无法从界面察觉。更隐蔽的是**中断窗口**：`executeBatonRun` 注册 controller 后还要 `await captureCheckpoint`（git 子进程），此窗口内点暂停会让信号先于 `runtime.run()` 变为 aborted，而 `AbortSignal` 对**已 aborted 状态新增的监听器不会触发**（探针复现 `listener added AFTER abort fired -> false`），于是整个运行完全不可中断。
- **对 Kite 的差异化取舍**：
  - **吸收**：① `spawn` 传 `{ signal }`，把「已 aborted」的正确处理交给 Node（它已覆盖该边界，无需自造）；② `detached: true` + `process.kill(-pid, sig)` 杀整棵进程树；③ SIGTERM 后 **3 秒升级 SIGKILL**（信号是建议性的，不能让忽略 SIGTERM 的 CLI 活过暂停）；④ 中断后不再转发输出，但**仍然等进程树真正退出**才 resolve——因为 `interruptAllRunsAndWait()` 依赖「运行已收尾」才能安全关库。
  - **刻意不照搬**：不引入 `tree-kill` 之类第三方依赖（任务书禁止擅自新增依赖，且进程组信号已足够）；不在 POSIX 之外做 Windows 分支处理（Kite 定位 macOS 桌面端，Node 在 Windows 上对 SIGTERM 的处理本就是强杀）。
  - **已知代价（如实记录）**：`detached: true` 使 CLI 脱离 Kite 的进程组，若 Kite 异常崩溃而未走 abort 路径，CLI 进程组会存活到自然结束。取舍理由：正常退出/暂停路径已显式杀组，而"暂停真的停"是面向用户的硬承诺；崩溃场景本就没有清理机会（旧实现同样会留下孤儿）。
- **可落地的拆解提案**：`[W-05]` 外部 CLI 暂停真正停止进程树（已落地）。

---

## R-W01 · 「丢弃未提交工作」类 git 命令：为什么工作区沙箱挡不住 (2026-12-16 · 协作分支 `iter/autonomous-workbuddy`)

- **对象与事实**：
  - Claude Code 官方权限模式文档明确把 **`git reset --hard`、`git checkout -- .`、`git restore .`、`git clean -fd`、`git stash drop`、`git stash clear`** 归为同一类——"分类器会假定这些命令会丢弃未提交的更改"并予以阻止。来源：[code.claude.com 权限模式](https://code.claude.com/docs/zh-CN/permission-modes)。
  - CC Safety Net 指出关键结构性事实：**"没有一款主流编码 CLI 会在你交给它的工作区内确定性地阻止破坏性 git 命令……这些命令操作的都是智能体本来就能写入的文件，因此把写入限制在项目内的沙箱看不出任何问题"**；OpenAI Codex 安全文档同样承认 `workspace-write` 下的命令 "can still mutate state and perform destructive operations"。来源：[ccsafetynet.com](https://ccsafetynet.com/docs/zh-Hans/introduction)。
  - Anthropic 公布 auto-mode 分类器在真实过激操作上**漏报率 17%**，并自述 "not a drop-in replacement for careful human review"——即概率式判断不能替代确定性规则。来源同上。
  - `git branch -D` 与 `-d` 的差别是硬性的：`-d` 拒绝删除未合并分支，`-D` 强删并**同时删除该分支的 reflog**（`logs/refs/heads/<name>`），此后 `git reflog show <branch>` 失效，只能靠其他 worktree 的 HEAD reflog 或 `git fsck --lost-found` 找悬空提交，而不可达对象默认 30 天后被 GC 回收（`gc.reflogExpireUnreachable`）。来源：[gitrc.com 误删分支恢复](https://gitrc.com/zh-hant/troubleshooting/recover-deleted-branch)、[Pro Git 10.7](https://git-scm.com/book/en/v2/Git-Internals-Maintenance-and-Data-Recovery)、[joxo.ai](https://joxo.ai/blog/recover-branch-coding-agent-deleted)。
  - **stash 是全仓库共享的**："Stashes are shared between worktrees, so `git stash clear` in one still empties the list for all of them."（[excellent.so](https://www.excellent.so/guides/stop-ai-agent-git-reset-hard)）。
  - 粒度取舍的行业共识：整树丢弃必须拦，但**单文件回滚是 Agent 的日常操作，应当放行**——"Undoing one file with `git restore src/app.ts` or `git checkout -- src/app.ts`. Agents do this constantly, so the rule lets it through."（同上）。Claude Code 自带的 ask 规则也只列 `Bash(git reset --hard *)`、`Bash(git clean *)`、`Bash(git stash clear *)`、`Bash(git stash drop *)`。
  - 文本前缀规则的已知漏洞："Claude Code's built-in check matches the text, so `git -C . reset --hard` gets past it."（同上）。
- **核心亮点 / 解决的真实痛点**：Kite 给每个需求配独立 worktree，看似隔离，但被丢弃的**正是 worktree 里那点未提交改动**——这恰好落在沙箱允许写的范围内，因此 worktree 隔离对这一类破坏完全无效。Kite 自己的 `WorktreeManager.rollbackWorktree()` 用的就是 `git checkout -- .` + `git clean -fd`，即产品把这两个命令定位为「人类发起的回滚」；但 `evaluateCommandPolicy` 只拦了 `clean -f` 与 `reset --hard`，把回滚的另一半 `git checkout -- .` 放行给了 Agent。更糟的是 `git branch` 是 `SAFE_PREFIXES` 成员，导致 `git branch -D <别的需求分支>` 被判为 **`safe`**。
- **对 Kite 的差异化取舍**：
  - **吸收**：把「整树丢弃未提交改动」与「强删/强移分支」「丢弃 stash 条目」统一纳入 `dangerous`；粒度严格按行业共识——只拦整树 pathspec（`.` / `:` / `:/` / `*` / `:(top)`），单文件与子目录回滚、`git restore --staged .`（只动 index）、`git branch -d`（安全删除）、`git stash list/pop/apply`、`git checkout -b`、普通 `git checkout <branch>` 全部保持放行。
  - **刻意不照搬**：不引入 Claude Code 那种"逐条 Bash 前缀规则"，因为 Kite 已有更严格的 `evaluateSegment`（`git -C`/`-c` 前缀跳过、包装器剥离、`sh -c` 递归、旗标归一化），已覆盖前缀规则的已知漏洞；照搬只会增加重复实现。
  - **刻意不做**：不拦 `git worktree remove --force`（会删掉别的需求的未提交工作）——属于同一危害类但改动面与回归面更大，单列为后续条目；不在本轮扩大。
- **可落地的拆解提案**：`[W-01]` 命令策略补齐「丢弃未提交工作」类 git 操作（已落地）；`[W-05]` `git worktree remove --force` 跨需求破坏。

---

## R-Q01 · Claude Code / Codex 本地命令安全边界：文本规则 vs 沙箱 (2026-12-16 · 协作分支 `iter/autonomous-qoder`)
- **对象与事实**：
  - Claude Code 的 Bash deny/ask 规则会先把复合命令按 `&&`、`||`、`;`、`|`、换行拆段逐段匹配，`$(...)` 子 shell 也算；匹配前剥掉 `timeout`/`nice`/`nohup`/`command`/`xargs` 等包装器和行首 `FOO=bar` 变量赋值。官方同时声明「规则不是安全边界」，`/bin/rm`、`bash -c 'rm ...'`、`find -delete` 需配合 OS 沙箱或 PreToolUse hook。来源：[blog.csdn.net/forest_09/170805003](https://blog.csdn.net/forest_09/article/details/170805003)、[docs.qcode.cc 权限配置](https://docs.qcode.cc/docs/usage/permissions)、[xiexianbin.cn Claude Code 权限模式](https://xiexianbin.cn/ai/claude-code/permission-system/)。
  - Codex 在 macOS 用 Seatbelt（`sandbox-exec`）强制：`:workspace` 配置允许写工作区，但 **`.git`、`.codex` 保持只读**（防止改 git hooks / 自身配置），默认断网。来源：[openai.com/index/inside-the-codex-sandbox](https://openai.com/index/inside-the-codex-sandbox/)。
- **核心亮点 / 解决的真实痛点**：Agent 生成的命令写法千变万化（`rm -Rf`、`rm -r -f`、`git push origin +main`、`find . -delete`），只按单条正则匹配整串文本必然漏拦；文件工具按字符串前缀判断路径会被工作区内的符号链接绕出沙箱；能写 `.git/hooks` 等于能在下次人类 `git commit` 时执行任意代码。
- **对 Kite 的差异化取舍**：Kite 内置原生 Runtime 直接 `exec` Agent 生成的命令（`packages/core/src/runtime/tools.ts:258`），没有 OS 沙箱兜底，因此「文本层守卫」是唯一防线，必须做到 Claude Code 级别的拆段 + 剥包装器 + 旗标归一化。完整 Seatbelt 沙箱改动大且涉及跨平台，暂不照搬（记为后续可选方向）；但「`.git` 只读」与「真实路径校验」改动小、收益高，直接借鉴。
- **可落地的拆解提案**：`[Q-01]` 命令安全策略拆段与旗标归一化；`[Q-02]` 文件工具真实路径（symlink）沙箱校验；`[Q-03]` 文件工具禁止写入 `.git/` 受保护路径。

## R-Q02 · 本机 Agent HTTP 服务的跨站 / DNS rebinding 攻击面（MCP 传输规范与 2026 CVE 复盘）(2026-12-16 · 协作分支)
- **对象与事实**：MCP Streamable HTTP 规范要求本地服务**必须校验 `Origin`**（不合法回 403）、建议只绑 `127.0.0.1` 而非 `0.0.0.0`、并实现鉴权；2026 年多起 MCP 服务漏洞（Jupyter MCP Server CVE-2026-77359/77318、pgEdge Postgres MCP 等）都出在「默认配置」：缺 Origin/Host 白名单，受害者只需打开一个网页，页面即可借浏览器（跨站简单请求或 DNS rebinding）调用本机 Agent 工具执行命令/读文件。来源：[freebuf 一个月 23 条 MCP 漏洞](https://m.freebuf.com/articles/ai-security/501022.html)、[dev.to DNS rebinding 本地 MCP](https://dev.to/ginigenai_hp_0ae441ead91f/the-server-only-listened-on-127001-how-dns-rebinding-turned-local-mcp-servers-into-4emk)、[i10x Jupyter MCP CVE](https://i10x.ai/news/cve-2026-77359-cve-2026-77318-jupyter-mcp-server-management-routes-hijack)、[CSDN Streamable HTTP 迁移踩坑](https://m.blog.csdn.net/xixiaoyunya/article/details/170185912)。
- **核心亮点 / 解决的真实痛点**：「只在本机跑」不等于安全；浏览器 `text/plain` 简单请求无需预检即可送达，`Access-Control-Allow-Origin: *` 还让响应可读。Agent 服务一旦能被网页驱动，就等于把 `run_command` 暴露给任意网站。
- **对 Kite 的差异化取舍**：`@relay-space/server` 是企业私有化的多端同步中枢，必须能部署在内网（不能只绑 loopback），但**默认值**应安全：默认绑 `127.0.0.1`、拒绝未知 Origin、写操作强制 `application/json`（迫使跨站请求走预检）、可选 Bearer Token；容器部署通过 `KITE_HOST=0.0.0.0` 显式放开。完整 OAuth/SSO 属企业版范围，不在开源核心实现。
- **可落地的拆解提案**：`[Q-04]` 跨站/rebinding 守卫与默认 loopback 绑定；`[Q-05]` 可选 Bearer Token 鉴权；`[Q-06]` 请求体校验返回 400/404 而非 500。

## R-Q03 · Claude Code / Codex CLI 无头（headless）调用的权限默认值 (2026-12-16 · 协作分支)
- **对象与事实**：Claude Code `-p/--print` 无头模式没有交互确认，需要询问的操作一律转为拒绝，须用 `--permission-mode acceptEdits|plan|dontAsk` 或 `--allowedTools` 预先声明（本机 Claude Code 2.1.348 `--help` 可选值：acceptEdits/auto/bypassPermissions/manual/dontAsk/plan）；`codex exec` **默认只读沙箱**，改文件须显式 `--sandbox workspace-write`，且默认拒绝在 Git 仓库外运行（`--skip-git-repo-check` 放开；本机 codex-cli 0.165.0 `exec --help` 已核对）。来源：[docs.qoder.cn 在脚本中运行（同类 CLI 无头权限说明）](https://docs.qoder.cn/cli/run-in-scripts)、[code.claude.com 权限模式](https://code.claude.com/docs/zh-CN/permission-modes)、[docs.qcode.cc 权限配置](https://docs.qcode.cc/docs/usage/permissions)、[runoob Codex 自动化与 CI/CD](https://www.runoob.com/codex/codex-automation.html)、[CSDN Codex exec 默认值](https://blog.csdn.net/2611_97416078/article/details/170846684)。
- **核心亮点 / 解决的真实痛点**：两家都把「无人值守」默认关在最保守的笼子里；调用方必须按角色意图显式放权，否则 Agent 只会「说」不会「改」。
- **对 Kite 的差异化取舍**：README 宣称「可插拔 Claude Code / Codex CLI per role」，但 `external-cli-runtime.ts:92-95` 只传 `-p <prompt>` / `exec <prompt>`，绑定外部 CLI 的 `@研发` 实际无法写文件。按角色工具白名单映射：可写角色 → `acceptEdits` / `workspace-write`；只读角色 → `plan` / `read-only`；非 Git 目录才加 `--skip-git-repo-check`。不照搬 `bypassPermissions` / `--dangerously-bypass-approvals-and-sandbox`：Kite 的命令安全策略管不到外部 CLI 内部，放开 Shell 须人决定。
- **可落地的拆解提案**：`[Q-14]` 外部 CLI 按角色权限传参；`[Q-15]` 外部 CLI 是否允许执行 Shell（如 `Bash(pnpm test:*)`）——`待人决定`。

## R-K01 · Vercel AI SDK `streamText().fullStream` 的错误事件语义 (2026-12-16 · 分支 `iter/agent-kite-20261216`)
- **对象与事实**：AI SDK 4.x 的 `fullStream` 除 `text-delta` / `tool-call` / `tool-result` / `finish` 外，还会产出 `{ type: 'error', error }` 事件。消费方若不显式检查该事件，流会正常结束且**不抛异常**，调用方看到的是"成功但无输出"。官方 changelog 的示例在 `for await (const part of result.fullStream)` 中显式写 `else if (part.type === 'error') { throw part.error; }`；provider 文档也提示 `streamText` 的错误在消费循环中异步到达（另有 `onError` 回调）。本地探针 `/tmp/kite-probe-k/probe2.mjs` 用本地 mock 服务返回 401 实测：`fullStream` 正常结束，仅产出 `[{ type: 'error', info: 'Incorrect API key provided' }]`。来源：[Vercel AI SDK changelog（fullStream error part）](https://vercel.com/changelog/gemini-omni-1-2-flash-now-available-on-ai-gateway)、[Minimax AI SDK 文档（onError + fullStream）](https://platform.minimax.cn/docs/api-reference/text-ai-sdk)、[腾讯云 Vercel AI SDK 技术百科（streamText 错误异步处理）](https://cloud.tencent.com/developer/techpedia/2693/)。
- **独立取舍判断**：Kite 的运行状态（`AgentRun.status` / `requirement.status=blocked` / 群聊「执行出错」提示）是整个「球在谁手里」与阻断机制的事实源。静默把 error 当成功，会让「API Key 错误、限流、网络失败、模型名写错」在实际使用中表现成"Agent 一句话没说就结束了"，用户没有任何线索。应当把 error part 升级为失败 run，走已有的 catch 分支（记录 failed、发「执行出错」消息、需求置 `blocked`）。不需要引入 `onError` 回调或自建重试框架：AI SDK 已带默认重试，Kite 只需保证错误不被吞掉。
- **小切口落地项**：`[K-01]` `NativeRuntime.run` 识别 `fullStream` 的 `error` 事件并抛出，让真实模型错误进入失败链路。

## R-K02 · 异步任务取消后的「写入资格」(generation / ownership) 模式 (2026-12-16 · 分支 `iter/agent-kite-20261216`)
- **对象与事实**：前后端与 Agent 工程实践普遍指出：`AbortController.abort()` 只负责发出取消信号，不等于旧任务不再写状态；旧任务的 `catch` / `finally` 迟到执行时，可能覆盖新任务的状态或清掉新任务在注册表中的条目。通用做法是给每次运行一个唯一标识/代次（requestId / version / generation / token），所有状态写入和注册表清理前先校验「我是否仍是当前持有者」；否则丢弃。来源：[JavaScript 异步竞态治理：先定义谁能写，再谈取消请求](https://juejin.cn/post/7674430607125397555)、[Codex 写异步请求为什么容易出现状态覆盖](https://blog.csdn.net/weixin_42578963/article/details/167359751)、[LangChain 异步子任务实战与迟到回报排障（generation 条件更新）](https://www.langchain.cn/t/topic/1073)。
- **独立取舍判断**：Kite 的 `activeControllers` Map 就是「当前运行注册表」，但 `interruptRun()` 删除注册表条目后，旧 run 的 `finally` 会无条件 `this.activeControllers.delete(lockKey)`，把新 run 的 controller 一并删掉；旧 run 的 `catch` 还会无条件把需求写成 `status='idle'`。这会让新 run 运行期间「暂停」按钮失效、状态显示为空闲。值得借鉴「先校验归属再写入/清理」：Kite 是单机单进程内存态，直接用 controller 对象身份作为代次即可，不需要照搬分布式 generation + 数据库 CAS 或租约机制。
- **小切口落地项**：`[K-02]` 运行收尾（状态写入、`finally` 清理、自动唤醒）增加 controller 归属校验。


---

## R-U01 · 国内主流 Harness（Qoder / Trae / WorkBuddy）首分钟速度与编码人体工学对标 (2026-12-17 · 分支 `iter/v3-usability-harness`)
- **对象与事实**：
  - 本机环境实测（`/Applications`）：开发者机器已同时安装 `Qoder CN IDE.app`、`Qoder CN.app`、`Trae CN.app`、`WorkBuddy.app` 及 `/opt/homebrew/bin/claude`、`/opt/homebrew/bin/codex`（注意本机未向 `PATH` 注入 `cursor` / `code` / `qodercli` 符号链接，桌面端跳转编辑器必须优先通过 macOS `open -a "<AppName>" <dir>` 驱动而非假设 CLI 在 `PATH` 中）。
  - Qoder（Quest Mode vs Agent Mode）、Trae（Builder Mode）与 Claude Code 的共同设计规律是：**默认入口永远是「单主 Agent 极速直出」**（输入一句话立即探索代码、修改文件、跑命令），而多阶段规格模式（Qoder Quest / Kiro Spec）均为**复杂需求可选切入（Opt-in）**；此外输入框标配三大肌肉记忆原语：`@文件` 模糊补全、`/技能` 斜杠唤起、`⌘V` 剪贴板截图直粘多模态理解。
  - 源码走查证据：Kite 当前 `Modals.tsx:292` 的 `NewRequirementModal` 默认选中 `'auto'`，导致普通功能标题被路由进 4 角色全流程（`Clarify -> G1 -> Design -> G2 -> Build -> Verify -> G3`），首分钟仪式感过重；`App.tsx:1774-1820` 输入框虽在底层 `context-compiler.ts` 支持 `@path#L10-50` 切片与 `loadWorkspaceSkills`，但缺少前端 `@文件` / `/技能` 弹出补全与 `⌘V` 粘贴截图；且 `orchestrator.ts` 已实现的 `setPlanMode`（只读规划锁）与 `resumeLastRun`（JSONL 断点续跑）尚未暴露到桌面 IPC 与界面。
- **核心亮点 / 解决的真实痛点**：80% 的日常编码需求是「修一个 Bug、补一个接口、改一处交互」，用户在第 1 分钟内看到真实 Diff 和测试通过，可用性体感提升 10 倍；而把内核已有但界面隐藏的 Plan 锁与断点续跑透出，能直接消除误改代码与中断重跑痛点。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：① 新建需求默认改为 `'lite'`（极速直出，直达 `@研发` 编码跑门禁），将 `'full'`（规格接力）作为大型跨角色需求的显式选项，并在侧边栏提供一键极速任务入口；② 输入框补齐 `@文件` 模糊检索、`/技能` 斜杠补全与 `⌘V` 截图多模态直传；③ 透出 Plan 只读锁开关与异常中断一键断点续跑；④ 右侧面板提供基于 `open -a` 自动探测本机已装 IDE（Qoder / Trae / Cursor / VS Code / 终端）的一键打开 Worktree 按钮。
  - **刻意拒绝**：绝不把重造代码编辑器 Tab、LSP 补全树或内嵌终端搬进 Kite（避免沦为阉割版 VS Code Fork）。
- **可落地的拆解提案**：`[U-02]` 默认极速直出模式与一键快建任务、`[U-03]` `@文件` 与 `/技能` 输入框智能补全、`[U-04]` `⌘V` 剪贴板截图粘贴与多模态直传、`[U-05]` 暴露 Plan 只读锁与 JSONL 断点续跑、`[U-09]` 一键在本地 IDE（Qoder/Trae/Cursor/VS Code）或终端打开 Worktree。

## R-U02 · 代码感知质量差距：Aider / Qoder Repo Map 与写时实时语法诊断 vs 盲搜试错 (2026-12-17 · 分支 `iter/v3-usability-harness`)
- **对象与事实**：
  - Aider 经典的 Repo Map 设计与 Qoder / Cursor 的 Context Engine 实践证明：在进入工具循环前向系统提示词注入一份受字符预算严格约束的**仓库导出符号骨架地图（Repo Map：文件路径 + `export class/function/interface/type` 签名，按与当前任务标题/近期消息的词频相关性排序）**，能消除 Agent 开局连续 3~5 步盲目 `list_dir` / `grep_search` 的延迟与 Token 浪费。
  - Claude Code IDE 集成与 OpenHands SWE-bench 实践表明：Agent 调用 `write_file` / `edit_file` 落盘源码后，若立即在同一 `tool_result` 内附带毫秒级静态语法诊断（如括号未闭合、TS/JS 语法错误、JSON 畸形），Agent 能在下一步当场自愈，无需等到最后跑全量 `pnpm build` 才报错返工。
  - 源码走查证据：`packages/core/src/runtime/context-compiler.ts` 目前固定注入 Spec / Skill / Memory / MCP，但对代码仓库结构零注入；`packages/core/src/runtime/tools.ts` 的 `write_file` 与 `edit_file` 仅返回写入成功与字节数，无任何写时语法反馈，且 `packages/core` 已安装 `typescript` 可零子进程开销调用 `ts.transpileModule(..., { reportDiagnostics: true })`（单文件 <10ms）。
- **核心亮点 / 解决的真实痛点**：让内置 `NativeRuntime` 从「瞎子摸象式读文件」升级为「带着全仓地图精准定位 + 改坏语法当场自愈」。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：① 实现零外部依赖、严格受字符预算（如 ≤ 3200 chars）保护且计入 `measurePinnedContextChars` 的轻量级 `buildRepoMap()`，按当前需求关键词相关性排序注入；② 在 `write_file` / `edit_file` 写入 `.ts/.tsx/.js/.jsx/.mjs/.cjs/.json` 后执行内存级 `ts.transpileModule` 语法诊断与 `JSON.parse` 校验，发现语法错误时在返回体附带 `diagnostics` 数组。
  - **刻意拒绝**：不在 `packages/core` 引入原生 `tree-sitter` C++ 编译依赖（破坏零原生编译便携性），也不在每次单文件 `edit_file` 时跑全仓 `tsc --noEmit`（耗时数秒会拖慢每一步编辑，全仓类型检查留给 `.kite/verify.json` 宿主门禁）。
- **可落地的拆解提案**：`[U-07]` 轻量级仓库符号地图（Repo Map）相关性排序自动注入、`[U-08]` `write_file` / `edit_file` 毫秒级内存语法实时诊断反馈。

## R-U03 · 多 Worktree 并行调度台（Conductor / Superset 范式）与非破坏性合并预检 (2026-12-17 · 分支 `iter/v3-usability-harness`)
- **对象与事实**：
  - 2026 年海外高口碑并行 Agent 指挥台（Conductor.build、Superset.sh）之所以令重度开发者从单窗口 IDE 迁移，核心在于：**同时并行推进 3~5 个独立 Git Worktree 任务时，侧边栏一眼看清每个任务的阻塞态（待批命令 / 待人工门控 / 运行中 / 已通过宿主门禁），且合并前零破坏预检冲突**，并用宿主实测印章与真实美元成本取代口头汇报。
  - 本机 Git 版本实测：`git version 2.54.0` 原生支持 `git merge-tree --write-tree <base> <branch>`，可在**完全不触碰主工作区索引与文件**的前提下完成内存三方合并检测并输出冲突文件列表。
  - 源码走查证据：① `.gitignore` 与 `WorktreeManager.excludeFromStatus` 漏掉了 `.kite/traces/`，导致 `RunTraceRecorder` 产生的 `.jsonl` 污染用户仓库 `git status` 甚至被 `commitAndPush` 的 `git add -A` 误提交；且当孤儿 Worktree 目录被手动删除后，`ensureWorktree` 未先执行 `git worktree prune` 会直接抛 `already used by worktree` 致命错误；② `HandoffCardPayload.harnessAttestation` 已在后端生成但前端 `MessageCards.tsx` 未渲染宿主实测印章，`AgentRun.costUsd` 未在群聊直观展示；③ 合并回主分支前缺少冲突预检提示，侧边栏并行需求缺少清晰阻塞态微徽章。
- **核心亮点 / 解决的真实痛点**：守住「多需求并行不串味、痕迹不脏仓、交棒有铁证、合并前知冲突」的确定性 Harness 护城河。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：① `U-01` 根治 `.kite/traces/` 污染与孤儿 Worktree `prune` 自愈；② `U-06` 在交接卡醒目渲染宿主实测印章（Exit 0 + 校验命令 + 变更统计）及运行真实美元成本遥测；③ `U-10` 基于 `git merge-tree --write-tree`（低版本 Git 优雅降级）实现合并前零破坏冲突预检，并在侧边栏需求列表补齐并行调度状态微胶囊（`待审批` / `待验收` / `运行中`）。
  - **刻意拒绝**：不做自动 AI 强解合并冲突后静默合入主分支（主分支合并冲突必须向人类显式列出冲突文件清单）。
- **可落地的拆解提案**：`[U-01]` Worktree `prune` 自愈与 `.kite/traces/` 零污染防线、`[U-06]` 交接卡宿主实测印章与真实美元成本遥测、`[U-10]` 多 Worktree 并行状态微徽章与 `git merge-tree` 合并冲突预检。


## R-U04 · Plan-First 只读规划锁（Claude Code Shift+Tab 范式）与 JSONL 检查点续跑交互 (2026-12-17 · 分支 `iter/v3-usability-harness`)
- **对象与事实**：
  - 本机 `claude --help`（Claude Code 2.1.348）将 `--permission-mode plan` 作为一等公民模式：开启后禁止所有文件修改与危险执行，强制模型只读探索代码并输出结构化改动方案，待人类批准后自动解锁进入编辑态；OpenHands / LangGraph 则在长任务网络抖动、额度触顶或用户主动点暂停后，在输入框上方直接给出“从上次检查点恢复”单键入口，避免用户手敲“请继续刚才的工作”导致重复全仓扫描。
  - 源码走查证据：Kite v2.0 已在 `orchestrator.ts:2097-2140` 实现了 `setPlanMode` / `submitExecutionPlan`（并在 `resolveGate` 批准 `execution_plan` 时自动解锁写权限并续跑），也在 `:2381` 实现了基于 `.kite/traces/<runId>.jsonl` 的 `resumeLastRun`，但未暴露任何 HTTP 路由、Electron IPC 或界面按钮。
- **核心亮点 / 解决的真实痛点**：在「极速直出 (`lite`)」默认模式下，遇到涉及多模块改动的任务无需切回重型 4 角色全流程，只需在输入框底部点亮「规划锁」即可获得轻量级“先看计划再放行写文件”的安全阀；中断后一键续跑则彻底解决长任务半途而废的挫败感。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：在 `ComposerControls` 权限胶囊旁放置一键「规划锁 / 规划只读」开关（需求级状态，审批通过后自动解锁），并在最近一次运行为 `interrupted / failed` 时在输入框上方浮现「从检查点续跑」黄底提示条。
  - **刻意拒绝**：不把 `planModeActive` 做成全局永久配置（防止用户在 A 需求开了规划锁后忘记关，导致 B 需求的所有简单修改都被锁死），坚持按需求隔离。
- **可落地的拆解提案**：`[U-05]` 桌面端与 Hub 全链路透出 Plan-First 只读规划锁与 JSONL 检查点一键续跑（本轮落地）。


## R-U05 · 打包态零依赖安全的文件写时语法诊断（SWE-agent Linter-in-the-Loop 实践）(2026-12-17 · 分支 `iter/v3-usability-harness`)
- **对象与事实**：
  - Princeton SWE-agent 论文最关键的 ACI（Agent-Computer Interface）结论之一是：**在每次编辑落盘瞬间同步返回语法错误诊断，可将由于括号错位/缩进拼写错误导致的连锁返工降低约 30%**；但若每次编辑启动外部 `tsc` 进程，单次耗时 2~5 秒会严重拖慢交互。
  - 源码与打包取证：`packages/core/package.json:33` 中 `typescript` 属于 `devDependencies` 而非 `dependencies`。若在核心模块静态 `import ts from 'typescript'`，开发态单测能过，但 `electron-builder` 打包出的生产 `.dmg` 因剔除 `devDependencies` 会在启动时抛 `ERR_MODULE_NOT_FOUND` 致命崩溃！
- **核心亮点 / 解决的真实痛点**：实现双层分级写时诊断——优先经 `createRequire` 动态探测目标客户仓库自身的 `node_modules/typescript`（或宿主已装 `typescript`）执行内存级 `transpileModule`（<15ms）；若生产环境与目标仓库均未安装 `typescript`，无缝退化为内置零依赖词法括号/字符串/模板字面量闭合校验器 + 原生 `JSON.parse`，兼顾精确度与打包态 100% 零崩溃。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：写时落盘仍返回 `ok: true`（让文件保留在磁盘以便下一步局部 `edit_file` 修复），仅在存在语法错误时追加 `diagnostics` 与 `diagnosticNotice`，无错误时不污染返回体。
  - **刻意拒绝**：不在 `write_file / edit_file` 内做跨文件类型检查（留给交棒时的 `.kite/verify.json` 全仓门禁）。
- **可落地的拆解提案**：`[U-08]` `write_file` / `edit_file` 打包安全的毫秒级写时语法实时诊断（本轮落地）。


## R-U06 · 后台预览服务 ANSI 清洗端口探测、真实模型跑分器与零安装 Web 瘦客户端 (2026-12-17 · 分支 `iter/v4-next-wave`)
- **对象与事实**：
  - 前端开发服务（Vite / Next.js）默认向终端输出含 ANSI 颜色控制码的地址（如 `\x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/`），直接正则匹配会因控制字符截断端口号失败，必须先剥离 ANSI 序列并将 `0.0.0.0` 归一化为 `localhost`。
  - SWE-bench Lite / Aider Polyglot 榜单的核心公信力在于：**区分无需 API Key 的确定性底座自检（CI 必跑）与 `--live` 真实大模型端到端微仓库盲测（量化对比一次通过率、步数与美元成本）**。
  - 在多角色研发团队中，产品经理、QA 与技术负责人往往不想安装桌面客户端或拉取代码库，直接在 `kite-server` 上挂载零安装的响应式 Web 协同工作台（共享同一套 REST + SSE 鉴权与门控接口），能让非编码角色浏览器点开链接即可共编 Spec、查看分支进度与点击 Gate 放行。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：① `U-12` 后台预览面板自动探测包管理器与 ANSI 清洗后的预览链接；② `U-13` `@relay-space/eval` 保持默认 5 项兼容既有 CI，扩展 `--all`（8 项全内核覆盖）与 `--live` 真实模型微仓库跑分器；③ `U-14` 在 `kite-server` 内置零外部打包依赖的单页响应式 Web 协同工作台（`/` 与 `/app`），并补齐 Runner 心跳超时自动清理关闭 `GAP-04`；④ `U-15` 内置一键初始化 `.kite/` 工程最佳实践模板库并补齐 `README` 部署文档关闭 `GAP-08`。
  - **刻意拒绝**：Web 瘦客户端严格保持只读代码 + Spec 共编 + Gate 审批边界，绝不在浏览器端开放本地路径或 Shell 执行。
- **可落地的拆解提案**：`[U-12]`、`[U-13]`、`[U-14]`、`[U-15]`。


---

## R-O01 · 腾讯云 Octop 开源矩阵（`Octop` / `octop-harness` / `octop-memory` / `octop-gateway` / `TencentDB-Agent-Memory`）与 Kite 的互补边界 (2026-12-18 · 分支 `feat/v3-octop-complementarity`)
- **对象与事实**：
  - `TencentCloud/Octop`（13.6k ★）是基于 Python 3.12 + FastAPI + LangGraph/`deepagents` 的个人/通用自托管 AI 助手；其路线图中 `Project (project-scoped workspaces)` 尚未实现，社区企业版 `colorAi/Octop-Enterprise` 亦在 README 中明确说明「本机工具使用员工的系统权限，项目目录不是操作系统沙箱；跨设备查看历史不会自动同步项目文件」。
  - 腾讯拆出的独立底座极具工程参考与协议级互补价值：
    1. **`octop-harness`**：默认开启 `defer_mcp_tools=True, tool_search_mode="client"`，将冗余 MCP 工具 JSON Schema 隐藏在轻量引用后，通过内置 `tool_search` 按需动态加载；内置出站本土 PII 脱敏中间件（API Key、大陆 11 位手机号、18 位身份证号校验位）。
    2. **`octop-memory` & `TencentDB-Agent-Memory`（31.5k ★）**：`octop-memory` 将动态召回记忆追加在 User Message 尾部而非拼入 System Prompt，保证大模型 Prefix KV Cache 100% 稳定，且过滤运行时报错不入长期记忆；`TencentDB-Agent-Memory` 提供透明 OpenAI/Anthropic 兼容 `MemoryProxy` 与按角色装配（Loadout）的 `ChatMemory + Skill + Wiki + CodeGraph`。
    3. **`octop-gateway`**：支持飞书/钉钉 WebSocket 长连接（零公网 IP、免内网穿透回调），并提供 `owner_tools_only` 群聊非 Owner 工具权限熔断（合并消息取权限交集，防止越权注入）。
    4. **双向 `ACP (Agent Client Protocol)`**：通过 JSON-RPC over stdio 驱动 `WorkBuddy / CodeBuddy / Claude Code / Codex / OpenCode`，获取结构化工具轨迹与交互式权限审批回调。
- **对 Kite 的差异化取舍**：
  - **坚守护城河**：绝不退化为大杂烩个人助手，不在安装包内塞入 Python 双运行时；继续强化 Git Worktree 隔离、Seatbelt 沙箱、Living Spec/AC 契约与写时诊断。
  - **坚决吸收与插拔互补**：① `[M1]` MCP 工具延迟按需搜索激活（`deferTools` + `tool_search`）；② `[M2]` 出站本土 PII 脱敏网关（含 GB 11643-1999 身份证校验位零误伤核验）；③ `[M3]` 飞书 WebSocket 免公网长连接 + 群聊非 Owner 工具权限天花板；④ `[M4]` Prefix-Stable 上下文编译（动态块移至 User 尾部）+ 角色专属 Skill/Memory Loadout + `TencentDB-Agent-Memory` Proxy Header / `octop-memory` 模板对接；⑤ `[M5]` 标准 `ACP v1` 运行时适配器原生接入 `WorkBuddy / CodeBuddy / Claude Code / Codex`。

## R-O02 · Microsoft Research `FreeHand`（The Bitter Lesson）与 YC `qm` 组织级单调安全基线 (2026-12-18 · 分支 `feat/v3-octop-complementarity`)
- **对象与事实**：
  - `microsoft/FreeHand`（13.1k ★，`arXiv:2612.02442`）实证显示：面对顶级旗舰模型（Claude Opus 5.5 / GPT-6 级），薄循环 + 每轮向模型回显自身预算仪表盘（`Runtime Meter`：步数、Token 占比、已耗时间）比繁琐预设规则得分高 5.1 分、成本低 45%；但面对轻量高速模型（论文点名实测 `DeepSeek V4.1 Flash`），强结构化工具护栏与写时诊断反超裸跑 5.1 分（`28.9%` vs `23.8%`）。
  - `yc-software/qm`（16.7k ★）采用组织级安全基线单调收紧（`Monotonic Security Posture`）：企业管理员设置 `strict` 底线后，下级作用域只能收紧、不可私自切至免审批裸跑。
- **对 Kite 的差异化取舍**：
  - **坚决吸收**：`[M6]` 实现模型能力档位推断（`frontier | standard | flash`）与每批次 `[Runtime Meter]` 自省反馈，并在企业中台与桌面端实现 `orgSecurityPosture` 单调收紧守卫（结合 v0.2.3 已落地的对话 + Git Worktree 双分叉形成完整实验与管控闭环）。

---

## R-10 · Multica (`multica-ai/multica`) 深度拆解与防「四不像」边界收敛 (2026-12-18 · 分支 `iter/v14-inbox-skill-import-p2`)
- **对象与事实**：
  - `multica-ai/multica`（Go + PostgreSQL 17 控制面 + 本地守护进程 Daemon + Electron/Web/Expo）定位为「AI 原生的 Linear / 编程 CLI 团队共享任务看板」：不内置原生模型运行时，纯调度本机已安装的 31 种第三方 CLI；提供 **Inbox（仅在需拍板时提醒）**、**Skills 四通道导入（手动/本地目录或压缩包/URL/运行时复制）与来源一键刷新 (`refresh`)**、**小队（Squads 队长 AI 分活）**、**团队公开共享运行时池**与 **Autopilots 定时任务**。
  - 与 Kite 的同构与分野：两者在「中台只管协调与状态、写代码严格留在连接机器本机、运行中插话纠偏、强制人类验收兜底」上高度同构；但 Multica 偏工程工单分发（官方明确提示“若规划是核心则可能不适合”），而 Kite 的壁垒在于 **「零依赖内置 Native Runtime + 真人持棒（Baton）+ Living Spec 活文档共编 + `.kite/verify.json` 确定性宿主门禁」**。
- **反「四不像」边界取舍**：
  - **坚决拒绝（防止概念打架与表单膨胀）**：① 不做 Squads 队长 AI 自动派单（与 Kite「真人持棒，AI 是人的四种工作模式」直接冲突）；② 不做甘特图/表格/泳道/自定义字段重型工单视图；③ 不盲目堆砌 31 种冷门 CLI 适配壳；④ 不另造 `$` 技能唤起符号（直接复用并增强 Kite 已有的 `/` 斜杠菜单）；⑤ 现阶段不做共享开发机运行时池与独立手机 App。
  - **精准吸收与自家收口（仅做解决真实高频痛点的 3 项）**：
    1. **「待我处理（Inbox）」精准聚合**：在侧边栏顶部提供极简收件箱入口，仅聚合当前阻塞在「我」手里的 4 类事项（待批工具权限、待放行阶段门控、待回答需求澄清、移交/`@` 给我的待办），处理完自动清零；
    2. **Skill 目录 / 压缩包 / URL 一键导入与来源同步刷新 + `/` 斜杠当轮全文激活**：彻底告别手动粘贴大段文本装 Skill，并在消息显式包含 `/skill名` 时当轮优先注入技能全文；
    3. **人持棒 P2 收口**：修复门控卡真人接棒优先级，并打通自定义角色/模式模板在企业中台的跨端同步。
- **可落地的拆解提案**：`[M-01]` 待我处理（Inbox）前后端与侧边栏聚合视图、`[M-02]` Skill 本地文件夹/压缩包/URL 导入刷新与 `/` 显式全文激活、`[M-03]` 门控卡真人接棒收口与企业中台自定义角色同步。
