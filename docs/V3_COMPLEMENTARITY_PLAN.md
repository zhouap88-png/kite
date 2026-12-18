# Kite 下一代进化技术方案：融合腾讯 Octop 生态与前沿开源 Harness 架构

> **文档状态**：待评审（Draft v1.0）
> **关联调研报告**：[opensource_harness_octop_research.md](file:///Users/gavin/.gemini/antigravity/brain/f794a2bf-b32c-4dcf-97da-5dedf9c0bd95/opensource_harness_octop_research.md)
> **代码基线**：`main` @ `fcdc821` (`v0.2.1`)

---

## 1. 总体架构原则与边界红线

在吸收腾讯 `Octop` 矩阵（`octop-harness`、`octop-memory`、`octop-gateway`、`TencentDB-Agent-Memory`）及 `microsoft/FreeHand`、`yc-software/qm` 优势时，严格遵守以下 **4 条架构铁律**：

1. **坚守「软件工程交付指挥舱」主航道**：绝不引入个人娱乐功能（桌面宠物、MBTI 人设），绝不削弱 Kite 现有的 **Git Worktree 隔离 + Living Spec/AC 契约 + macOS Seatbelt 沙箱 + 宿主实测门禁**。
2. **纯 TypeScript / Node 单体轻量化分发**：不在桌面安装包内捆绑 Python 运行时或重型向量库；腾讯生态的重型组件（如 `TencentDB-Agent-Memory`、`octop-memory`、`WorkBuddy`）一律通过 **标准网络/进程协议（HTTP Proxy / Streamable HTTP MCP / ACP stdio）** 松耦合插拔。
3. **100% 向后兼容现有工作区配置**：现有的 `.kite/mcp.json`、`.kite/memory.md`、`.kite/skills/` 零迁移成本继续可用，所有增强特性均支持渐进开启与优雅降级。
4. **可量化、可实证验收**：每个模块必须附带确定性单元测试与端到端门禁指标（如 Token 缩减率、KV Cache 前缀稳定性、越权拦截率），拒绝只写概念不验效果。

```mermaid
flowchart LR
  subgraph IM["外部协同与 IM 入口"]
    FS_WS["飞书/钉钉 WebSocket 长连接<br/>(免公网 IP 回调 · M3)"]
    GROUP_ACL["群聊非 Owner 权限熔断<br/>(effectiveAllowedTools · M3)"]
    FS_WS --> GROUP_ACL
  end

  subgraph CORE["@relay-space/core 核心演进"]
    CTX["Prefix-Stable 上下文编译器<br/>(System 零抖动 + 角色 Loadout · M4)"]
    MCP_LAZY["MCP 渐进式工具搜索引擎<br/>(defer_mcp_tools + tool_search · M1)"]
    PII["本土 PII 出站脱敏网关<br/>(手机/身份证校验位/Key · M2)"]
    ADAPT["模型档位自适应 + Turn Meter<br/>(Flash 厚护栏 / 旗舰薄循环 · M6)"]
    FORK["对话 + Git Worktree 原子双分叉<br/>(并行方案实验舱 · M6)"]
  end

  subgraph ECO["外部生态标准协议层"]
    ACP["ACP v1 双向协议适配器<br/>(WorkBuddy / CodeBuddy / Claude / Codex · M5)"]
    TDB["TencentDB-Agent-Memory / octop-memory<br/>(透明 Proxy 头注入 + HTTP MCP · M4)"]
  end

  GROUP_ACL --> CTX
  CTX --> ADAPT
  ADAPT --> MCP_LAZY
  MCP_LAZY --> PII
  ADAPT --> ACP
  CTX <--> TDB
  FORK --> CTX
```

---

## 2. 分期模块详细技术设计（共 3 期 6 模块）

---

### Phase 1（P0）：上下文降本提速与企业内网安全底座

#### 模块 M1：MCP 渐进式工具延迟加载（`defer_mcp_tools` + `tool_search`）
- **解决痛点**：
  当前 [mcp-client.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/mcp-client.ts#L691-L714) 在 `buildMcpRuntimeTools` 中会将所有已连接 MCP Server 的全部工具完整 JSON Schema 一次性注入 `streamText({ tools })`。一旦工作区挂载了飞书、GitLab、数据库等 5+ 个 MCP Server（动辄 60~100 个工具），单轮工具定义即消耗 15k~30k Input Tokens，且导致 `deepseek-v4.1-flash` 等轻量模型选错工具。
- **技术设计**：
  1. **配置与自动触发阈值**：
     - `.kite/mcp.json` 支持服务器级 `"deferTools": true | false`（可选）；
     - 全局自适应策略：当当前角色获授的远程 MCP 工具总数 **`<= 8` 个**时保持直接挂载（零额外步数开销）；当 **`> 8` 个**（或显式声明 `deferTools: true`）时自动切换为 **Deferred 模式**。
  2. **轻量目录 + 动态激活池（Session Active Tool Pool）**：
     - 在连接池 `McpConnectionPool` 中缓存完整 `McpToolInfo[]`（含 `name`、`description`、`inputSchema`）；
     - Deferred 模式下，首轮不把未激活的 `mcp__<server>__<tool>` 塞进 `tools` 字典，仅注入 1 个内置只读工具 **`tool_search`**（参数：`{ query: string, server?: string, limit?: number }`）以及简短的服务器能力概览；
     - 在 [native-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/native-runtime.ts#L138-L174) 的 `while (!signal.aborted)` 多批次循环中维护 `activatedMcpToolNames: Set<string>`：一旦模型调用 `tool_search("merge request")`，不仅返回匹配度最高的前 `K`（默认 5）个工具签名摘要，**同时将这 `K` 个工具的真实 `CoreTool` 实例动态挂载进下一拍 `tools` 对象**，模型紧接着即可直接原样调用！
- **涉及文件**：
  - 修改 [mcp-client.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/mcp-client.ts)（新增 `searchMcpTools` BM25/关键词打分器与按需构造 `CoreTool` 能力）
  - 修改 [native-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/native-runtime.ts)（在 step batch 间动态合并 `activatedMcpTools`）
  - 新增测试 `packages/core/src/__tests__/mcp-tool-search.test.ts`

---

#### 模块 M2：出站中国本土 PII 敏感信息脱敏中间件（`pii-redactor`）
- **解决痛点**：
  研发调试时，`read_file`（读 `.env` / 配置样例）、`run_command`（打印线上日志或数据库查询结果）或用户随手粘贴的报错中极易包含真实密钥、员工/客户手机号与身份证号。一旦发往外部大模型 API，存在合规审计风险。
- **技术设计**：
  1. **高精度低误伤识别规则（`packages/core/src/runtime/pii-redactor.ts`）**：
     - **凭证与密钥类**：`sk-[A-Za-z0-9_-]{20,}`、`ghp_[A-Za-z0-9]{36}`、`glpat-[A-Za-z0-9_-]{20,}`、`AKIA[0-9A-Z]{16}`、URL 内嵌账密 `https://user:pass@host`、`Authorization: Bearer <jwt>` → 替换为 `[REDACTED_SECRET:sk-****a1b2]`（保留末 4 位方便研发核对是哪个 Key，中间全掩码）；
     - **中国大陆 11 位手机号**：`(?<!\d)1[3-9]\d{9}(?!\d)`，并排除紧邻毫秒时间戳、Git SHA 或小数点的伪匹配 → 替换为 `138****5678`；
     - **中国大陆 18 位二代身份证号**：匹配地区码前缀 + 出生年月日合法日历范围 + **严格执行国家标准 GB 11643-1999（ISO 7064 Mod 11-2）第 18 位校验码计算**！只有校验位 100% 吻合才判定为身份证并替换为 `310104********123X`，彻底杜绝误伤 18 位雪花 ID（Snowflake ID）或订单流水号！
  2. **拦截挂载点（双保险且不破坏本地代码写入）**：
     - **仅脱敏「发往云端模型的数据」与「落库广播的 `tool_trace` 摘要」**，绝不修改 `edit_file` 写回本地磁盘的源码本身；
     - 串联进 [tool-result-bound.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/tool-result-bound.ts) 与 [native-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/native-runtime.ts) 的消息组装层；
     - `AppSettings` 增加 `piiRedactionEnabled?: boolean`（**默认 `true` 开启**；若企业使用的是纯内网私有化大模型，可在设置页关闭）。
- **涉及文件**：
  - 新增 `packages/core/src/runtime/pii-redactor.ts`
  - 修改 [native-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/native-runtime.ts)、[types.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/types.ts)
  - 新增测试 `packages/core/src/__tests__/pii-redactor.test.ts`（含真实校验位正反例与 18 位订单号零误伤测试）

---

#### 模块 M3：飞书 WebSocket 免公网长连接 + 群聊非 Owner 工具权限熔断
- **解决痛点**：
  1. 现有 [channel-adapter.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/channels/channel-adapter.ts) + `POST /api/webhooks/feishu` 依赖外部可访问的 HTTP 回调地址，员工办公网 MacBook 或无公网 IP 的内网中台无法接收飞书事件；
  2. 多人共享群或跨员工 `@分身` 时，尚缺少调用级的硬性工具权限收口。
- **技术设计**：
  1. **飞书原生长连接模式（Zero-Public-IP WebSocket Mode）**：
     - `FeishuBridgeConfig` 新增 `connectionMode?: 'webhook' | 'websocket'`（配置了 `appId + appSecret` 时默认推荐 `'websocket'`）；
     - 通过飞书开放平台官方长连接端点握手（`POST /callback/ws/endpoint` 获取动态 WSS Ticket URL + 心跳重连与 Frame 解析，零重型外部依赖或轻量封装），支持在本机单机模式或内网 PG 中台模式下直接收消息、收门控按钮点击回调（`card.action.trigger`）！
  2. **调用级权限天花板（`effectiveAllowedTools` & `owner_tools_only`）**：
     - 在 `CompiledRunContext` 中引入单次运行有效的工具上限计算器 `resolveEffectiveAllowedTools(actor, triggerSource)`：
       - **Owner 本机操作 / 企业管理员明确授权交接单（Handoff Baton）**：继承角色完整 `actor.allowedTools`；
       - **外部 IM 大群非绑定成员发言 / 自由对话中其他同事轻量咨询 `@员工分身`**：自动施加 **只读安全天花板** `READ_ONLY_CEILING = ['list_dir', 'read_file', 'grep_search', 'git_diff', 'read_skill', 'tool_search']`（或在严格群聊策略下降为 `[]` 纯上下文问答），**物理剥离 `write_file / edit_file / run_command` 与写类 MCP 工具**；
       - **合并消息交集原则（借鉴 `octop-gateway`）**：若防抖窗口内合并了多条群消息，只要其中包含任意一条非受信任发送者的消息，整轮调用取权限**交集**（降级为只读），彻底封死「顺风车越权提示词注入（Prompt Injection Piggybacking）」。
- **涉及文件**：
  - 修改 [channel-adapter.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/channels/channel-adapter.ts)（增加飞书 WS 客户端状态机与重连退避）
  - 修改 [orchestrator.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/orchestrator.ts) 与 [native-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/native-runtime.ts)（注入 `triggerPermissionCeiling` 计算交集）
  - 修改 [index.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/server/src/index.ts) 与桌面端飞书配置弹窗 UI
  - 新增测试 `packages/core/src/__tests__/group-tool-ceiling.test.ts`、`feishu-ws.test.ts`

---

### Phase 2（P1）：缓存友好记忆治理、角色装备单与腾讯生态互通

#### 模块 M4：KV-Cache 友好的记忆注入 + 角色专属装备单（Loadout）+ 对接 `TencentDB-Agent-Memory`
- **解决痛点**：
  1. 当前 [context-compiler.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/context-compiler.ts#L219-L246) 把随最近 3 条消息动态变化的 `RepoMap(queryHint)`、全量 `.kite/memory.md` 和 `@file#L` 代码片段全部拼进了 **`System Prompt`**！这导致每发一条新消息，`System Prompt` 字节发生变化，大模型的 **Prefix KV Cache（前缀缓存）每轮失效重算**，既慢又贵；
  2. 所有角色（产品、架构、研发、评审）看到一模一样的技能与记忆，缺乏针对性；且偶发的网络报错若被写入记忆会污染后续判断。
- **技术设计**：
  1. **静态前缀与动态上下文物理分离（100% 保住 Prefix Cache）**：
     - **`System Prompt` 严格只保留会话期内稳定的静态前缀**：角色基础设定 + 工作区固定技能目录索引 + 角色固定规则 + 已锁定版 Living Spec；
     - **动态变化块下沉为 `<turn_context>` 追加在最后一轮 User Message 尾部**（对人类 UI 隐藏，仅在 `buildCoreMessages` 组装模型消息时附加）：包含按当前 Query 检索召回的 `<recalled_memory>`、最新 `worktreeStatusSummary`、动态 `RepoMap(queryHint)` 以及 `@file#L` 引用切片！这样前 `N-1` 轮历史与整个 `System Prompt` 100% 命中模型缓存！
  2. **角色专属装备单（Role Loadout）与记忆卫生（Memory Hygiene）**：
     - `SKILL.md` frontmatter 支持可选字段 `roles: pm, arch`（未声明则全局可见；声明后仅对匹配角色暴露，减少无关技能噪音）；
     - `.kite/memory.md` 写入守卫（`save_lesson` / 存经验按钮）：新增**瞬态错误过滤器**（自动拒绝把单纯的 `ECONNRESET`、`429 Rate Limit`、`tsc command not found` 原始堆栈当成项目架构事实写入，提示提炼为可复用约束），并支持 `[role:dev]` 标签按需召回。
  3. **一键接入腾讯 `TencentDB-Agent-Memory` Proxy 与 `octop-memory` MCP**：
     - 在模型配置（`ModelProfile`）新增可选 **「团队共享记忆中台（TencentDB Agent Memory）」** 开关与字段（`memoryProxyHeaders: { userKey, teamId, agentId }`），请求时自动附带对应 Header，**零代码让 Kite 与员工本机的 WorkBuddy / Claude Code 共享同一套 `ChatMemory + Wiki + CodeGraph`**；
     - 在 `.kite/starter-templates.ts` 的 MCP 一键模板库中内置 `octop-memory (本地分层记忆服务)` 与 `TencentDB Knowledge MCP` 预设卡片。
- **涉及文件**：
  - 修改 [context-compiler.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/context-compiler.ts)、[skills-memory.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/skills-memory.ts)、[native-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/native-runtime.ts)
  - 修改 [starter-templates.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/starter-templates.ts) 与桌面端模型设置页
  - 新增测试 `packages/core/src/__tests__/prefix-cache-stability.test.ts`、`role-loadout.test.ts`

---

#### 模块 M5：通用 `ACP (Agent Client Protocol)` 标准适配器（原生接入 WorkBuddy / CodeBuddy / Claude Code / Codex）
- **解决痛点**：
  当前 [external-cli-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/external-cli-runtime.ts) 通过 `-p prompt` 无头一次性子进程调用 `claude / codex / qoder`，存在三大局限：① 尚未支持腾讯 **WorkBuddy / CodeBuddy**；② 只能抓纯文本 stdout，看不到外部 Agent 内部正在读哪个文件、改哪行代码；③ 外部 CLI 遇到需要人工确认的敏感命令只能直接报错退出或盲目全放行，无法回调 Kite 的权限弹窗。
- **技术设计**：
  1. **实现标准 JSON-RPC 2.0 `AcpRuntime`（`packages/core/src/runtime/acp-runtime.ts`）**：
     - 复用 [mcp-client.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/mcp-client.ts) 成熟的 NDJSON `RpcQueue` 模型，支持双向 JSON-RPC（不仅是 Client 发请求，还能处理 Agent 发回来的 Server-to-Client 请求！）；
     - 完整对接 ACP v1 核心生命周期：
       - `initialize`（协商 `protocolVersion: 1` 与文件/终端能力）
       - `session/new`（传入需求专属 `cwd: worktreePath` 与 `.kite/mcp.json` 服务列表）
       - `session/prompt`（发送编译后的上下文与多模态图片）
       - 监听通知 `session/update`：将 `agent_message_chunk` 映射为 Kite 流式文本；将 `tool_call` / `tool_call_update` **实时映射为 Kite 聊天气泡上方的折叠「执行轨迹」卡片**！
       - 拦截请求 `session/request_permission`：当角色权限设为「每次询问 (`ask`)」时，在 Kite 界面弹出原生工具审批卡片，用户点允许后再把 `{ outcome: { outcome: 'selected', optionId: 'allow-once' } }` 回传给 WorkBuddy / Claude Code 继续往下跑！
  2. **扩展本机引擎自动探测矩阵（`detectInstalledRuntimes`）**：
     - 新增识别腾讯 **`workbuddy` / `codebuddy`**（检查 PATH 及 `~/.workbuddy/bin`、`~/.codebuddy/bin`、`/Applications/WorkBuddy.app/Contents/Resources/bin` 等常见安装路径）以及 `freehand`；
     - 支持在「自定义角色」或输入框引擎切换器中直接选用 `WorkBuddy (ACP)`、`CodeBuddy (ACP)`、`Claude Code`、`Codex`、`Qoder`。
- **涉及文件**：
  - 新增 `packages/core/src/runtime/acp-runtime.ts`
  - 修改 [external-cli-runtime.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/runtime/external-cli-runtime.ts)、[orchestrator.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/orchestrator.ts)、[types.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/types.ts)
  - 新增测试 `packages/core/src/__tests__/acp-runtime.test.ts`（使用 Mock ACP Agent 子进程全链路测试流式轨迹、权限审批回调与 `AbortSignal` 中断）

---

### Phase 3（P2）：自适应 Harness 厚度与「对话 + Worktree」原子双分叉

#### 模块 M6：模型档位自适应 + Turn Meter（借鉴 `FreeHand`）与「对话 + Git Worktree」双分叉实验舱
- **解决痛点**：
  1. 微软 `FreeHand` 实证表明：`deepseek-v4.1-flash` 等轻量模型需要强结构化护栏，而 Opus / GPT 旗舰模型在过多预设规则下反而束手束脚，且模型自身不知道当前已经烧了多少 Token 和时间；
  2. 探索复杂技术方案时，用户想在某一步「换个思路试试」，现有需求流只能一条路走到黑或手动新建需求重头再来。
- **技术设计**：
  1. **模型档位自适应 + 单行自省仪表盘（Runtime Self-Meter）**：
     - 在 `model-pricing.ts` 增加轻量能力分层推断（`tier: 'frontier' | 'standard' | 'flash'`，支持用户覆盖）；
     - 每批次工具执行后，向模型上下文注入极简一行的实时仪表盘反馈：
       `[Runtime Meter: step 6/40 | tokens 24.1k/180k (13%) | elapsed 14.2s]`，让模型在接近预算阈值时主动收敛总结、不盲目死循环；
     - 企业中台增加组织级安全策略底线 `orgSecurityPosture?: 'strict' | 'auto'`（借鉴 `yc-software/qm`）：当企业中台锁定为 `strict` 时，客户端本地无法切到「完全访问（跳过所有高危拦截）」。
  2. **原子级「对话 + Git Worktree」双分叉（Fork Requirement / Chat at Message）**：
     - 在消息气泡操作栏新增 **「从此处分叉 (Fork)」** 按钮；
     - 后端新增 `POST /api/requirements/:id/fork`（入参：`upToMessageId: string, newTitle?: string, forkWorktree?: boolean`）：
       1) 在数据库中克隆原需求截至 `upToMessageId` 的消息记录、当时最新版本的 `Living Spec` 与 `AC Checklist`；
       2) 若原需求绑定了 Git Worktree，调用 `WorktreeManager.forkWorktree(sourceWorktreePath, newBranchName)`，基于源 Worktree 当前 `HEAD`（含未提交改动的临时 stash/apply 镜像或干净提交点）在 1 秒内切出全新隔离目录 `.kite/worktrees/req-xxx-fork-1`；
       3) 在顶部面包屑展示「分叉自 `REQ-108`」，方便架构师同时让两个模型（例如一边跑 `DeepSeek`，一边跑 `Claude / WorkBuddy`）在两套隔离代码树上并行实现同一份 Spec，直接对比两边的 `Diff` 与门禁通过率！
- **涉及文件**：
  - 修改 [worktree-manager.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/worktree/worktree-manager.ts)（新增 `forkWorktree`）
  - 修改 [orchestrator.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/orchestrator.ts)、[database.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/core/src/db/database.ts)、[pg-store.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/server/src/pg-store.ts)、[index.ts](file:///Users/gavin/Documents/Fosun-AI/kite/packages/server/src/index.ts)
  - 修改桌面端消息气泡工具栏与顶部面包屑组件
  - 新增测试 `packages/core/src/__tests__/requirement-fork.test.ts`

---

## 3. 验收标准总表（Definition of Done）

所有入选模块在合入 `main` 前，必须同时通过静态门禁（`pnpm typecheck && pnpm test && pnpm build`）及以下专项实证验收：

| 模块 | 验收项编号 | 可客观检验的验收标准（AC） |
| :---: | :---: | :--- |
| **M1** | `AC-M1` | 模拟挂载 3 个 MCP Server 共 45 个工具时，首轮传入模型的 `tools` 定义字符数下降 **>= 70%**；模型调用 `tool_search` 后无需重启会话即可在同一轮成功调用命中的远程 MCP 工具。 |
| **M2** | `AC-M2` | 工具返回结果中包含 `sk-...`、合法 11 位手机号、合法 18 位二代身份证号时，发往 LLM 的消息与 `tool_trace` 落库内容 **100% 掩码**；而包含 18 位普通数字订单号（校验位不符）时 **0 误伤**；`edit_file` 本地写入磁盘内容不被篡改。 |
| **M3** | `AC-M3` | 不配置任何公网 Webhook URL、仅填 `AppID + AppSecret` 选择长连接模式即可连通飞书收发卡片；非 Owner 成员在群聊中发送带写文件诱导的 `@消息` 时，运行时 `allowedTools` 严格不含 `write_file / edit_file / run_command`。 |
| **M4** | `AC-M4` | 同一需求连续发送 3 条普通对话消息（Living Spec 未变），编译出的 `system` 字符串实现 **100% 字节级一致**（保障 Prefix Cache 零失效）；瞬态网络错误文本调用存经验时被拦截提示；声明 `roles: [arch]` 的 Skill 不会出现在 `@产品经理` 的提示词中。 |
| **M5** | `AC-M5` | 通过标准 ACP 协议驱动本地 Agent 子进程，Kite 界面实时渲染外部 Agent 内部触发的 `tool_call` 轨迹卡片；当权限模式设为 `ask` 时，外部 Agent 发起的 `session/request_permission` 能挂起等待并在人类点击允许后恢复完成。 |
| **M6** | `AC-M6` | 在需求第 `K` 条消息点击「从此处分叉」，新需求准确仅包含前 `K` 条消息与对应 Spec，且自动生成独立 Git 分支与 Worktree 目录，在新分叉中修改文件对原需求 Worktree `git status` **零污染**。 |

---

## 4. 待评审拍板的 4 个关键决策点

等下一起评审时，我们重点对齐以下 4 个问题即可定稿开工：

1. **分期范围确认**：是否按 **Phase 1（M1 工具延迟加载 + M2 本土 PII 脱敏 + M3 飞书免公网长连接与群权限熔断）→ Phase 2（M4 缓存友好记忆/腾讯 Memory 对接 + M5 WorkBuddy/ACP 协议接入）→ Phase 3（M6 自适应仪表盘 + 对话/Worktree 双分叉）** 的顺序推进？还是你想把 **M5（WorkBuddy / ACP 接入）** 提级到第一批先做？
2. **国内 IM 渠道优先级**：M3 长连接免公网模式第一批只做 **飞书（Feishu WS）**，还是需要顺带把 **企业微信 / 钉钉 Stream** 一起纳入接口预留？
3. **PII 脱敏默认开关**：M2 出站手机号/身份证/密钥脱敏默认设为 **开启（`true`）**，并在设置页提供「内网私有大模型免脱敏」开关，是否符合你们团队的使用习惯？
4. **文档归档**：评审通过后，是否同步将前序调研结论写入仓库的 `docs/RESEARCH.md` 并将本方案落盘为 `docs/V3_COMPLEMENTARITY_PLAN.md` 作为迭代验收基准？
