# Kite Harness 能力升级 Spec（一期）

- 日期：2026-12-16
- 分支：`iter/harness-phase1`（基于 `main@c3e11b9`，已包含 PR #4 合入的 K-01～K-16 修复）
- 背景：Harness 对标调研（Qoder / WorkBuddy / Claude Code / Codex / OpenCode）结论表明，Kite 的差异化优势在「需求一等公民 + 人机接力 + Living Spec/AC 证据审计 + 人审门控」，但运行时底座存在三个 P0 级缺口：MCP 只探测不连接、Skills 只是全文拼 Prompt、子智能体只有演示级隔离。
- 本期目标：补齐运行时扩展底座的三件套——**真实 MCP 工具接入**、**SKILL.md 渐进披露**、**自定义子智能体配置**，并保持零新增依赖、本地优先、角色权限不越权。

---

## 一、范围与不做什么

### 本期范围（In Scope）

| 任务 | 能力 | 对标依据 |
| :--- | :--- | :--- |
| **H1-1** | **MCP 真实客户端**：stdio + HTTP 两种传输；执行期仅信任 `.kite/mcp.json` 声明的 MCP Server（`.mcp.json` 仅用于发现/提示词展示，不自动执行）；按角色白名单预检、并行连接、发现并注册工具到 Agent 运行期；连接失败记入 `errors` 并写入 `[MCP]` 流转日志；运行结束关闭连接 | Qoder Connectors / Claude Code MCP / Codex MCP / OpenCode MCP（含 v2 Code Mode）；GAP-03 |
| **H1-2** | **Skills 规范化与渐进披露**：兼容 `<dir>/SKILL.md` 目录与扁平 `.md`；解析 frontmatter（name/description）；支持 `.kite/skills` / `.claude/skills` / `.agents/skills` 三个目录；系统提示词只注入技能索引，新增只读工具 `read_skill` 按需读取正文与资源文件 | Claude Code / Codex / Qoder / OpenCode 的 Skills 机制 |
| **H1-3** | **自定义子智能体（Custom Agents）**：`.kite/agents/*.md`（兼容 `.claude/agents/*.md`）定义名称/描述/允许工具/系统提示词；`spawn_subagent` 按名称解析配置；工具 = 父角色工具 ∩ 预设子智能体工具 ∩ 配置文件工具，永不越权；系统提示词注入可用专家目录 | Qoder Subagent / Claude Code Subagents / Codex `/agents` / OpenCode 自定义 Agent |

### 本期不做（Out of Scope，后续波次）

- Hooks 生命周期脚本、Plugins 打包分发、Agent/Skill 市场。
- allow / ask / deny 细粒度权限引擎与人工审批卡、OS 级沙箱（Seatbelt/Landlock/容器）、密钥迁移 Keychain。
- 桌面端接入 Sync Server / Runner 派发 / 飞书桥接、CLI/headless、后台任务队列、定时/事件触发、浏览器自动化、Repo Wiki、成本计价看板、企业 SSO/审计。
- 不新增第三方依赖（MCP 客户端与 frontmatter 解析均用 Node 标准库实现）。

---

## 二、接口与行为契约

### H1-1 MCP 客户端

**配置读取（`packages/core/src/runtime/skills-memory.ts`）**

- 保留既有 `loadWorkspaceMcpServers(repoRoot)` 返回脱敏信息（仅 `envKeys`，绝不含 env 值）。
- 新增 `loadWorkspaceMcpConfigs(repoRoot): McpServerConfig[]`：在脱敏信息之外附带 `env?: Record<string, string>`（值强制字符串）与 `headers?: Record<string, string>` 供运行期连接使用；**该函数返回值不得进入 System Prompt**。
- 读取优先级：`.kite/mcp.json` > `.mcp.json`，同名 server 以先读为准；最多 16 个；畸形 JSON 忽略。

**传输（新增 `packages/core/src/runtime/mcp-client.ts`）**

- JSON-RPC 2.0；`initialize`（`protocolVersion: '2024-11-05'`、`clientInfo: { name: 'kite', version: '0.1.0' }`）→ `notifications/initialized` → `tools/list` / `tools/call`。
- `stdio`：`child_process.spawn(command, args, { cwd, env: { ...process.env, ...config.env } })`，`cwd` 为当前需求 Worktree 路径（`requirement.worktreePath ?? workspace.repoPath`）；stdout 按行解析 JSON-RPC 消息（忽略非 JSON 行），缓冲上限 1MB（超出保留尾部防内存膨胀）；支持 `timeoutMs`（默认 15s，可由调用方注入）；`connect()` 握手失败会自清理已拉起子进程；`close()` 清理子进程并 reject 所有 pending；进程退出时 reject pending。
- `http`：向 `url` POST JSON-RPC（`Content-Type: application/json`、`Accept: application/json, text/event-stream`、自定义 `headers`）；记录响应头 `mcp-session-id` 并在后续请求携带；响应为 `text/event-stream` 时按 SSE `data:` 行解析匹配 id 的 JSON-RPC 响应；通知请求不等待结果（202/204 可接受）。
- 导出 `McpClient` 接口、`McpStdioClient`、`McpHttpClient`、`McpClientOptions`、`createMcpClient(config, { timeoutMs?, cwd? })`、`buildMcpRuntimeTools(ctx, { timeoutMs? })`、`hasAnyMcpGrant(allowedTools)`、`isMcpServerAllowed(allowedTools, server)`、`isMcpToolAllowed(...)`：
  - **权限预检**：`hasAnyMcpGrant(actor.allowedTools)` 为 false 时直接返回空 bundle，不加载配置、不 spawn 任何子进程；有授权时先按 server 粒度（`isMcpServerAllowed`）预过滤，未授权 server 不连接。
  - **信任边界**：只有 `.kite/mcp.json` 来源的 server 会被连接执行；仅出现在 `.mcp.json`（通用生态文件）的 server 记入 `errors` 并跳过，不静默执行陌生仓库自带的本地命令。
  - **并行连接**：全部满足授权与信任条件的 server 通过 `Promise.allSettled` 并行握手/列工具；单个 server 失败只记录 `errors` 不阻塞本轮运行。
  - **零工具清理**：某 server 过滤后 0 个可用工具时立刻 `close()`，不计入 `servers`。
  - 工具命名：`mcp__<server>__<tool>`（非 `[A-Za-z0-9_-]` 字符替换为 `_`）。
  - 工具描述 = `[MCP:server] ` + 远端 description；参数 schema 使用 AI SDK `jsonSchema(inputSchema)`，缺省为空对象 schema。
  - 调用结果序列化：提取 `content[].text` 拼接（无 text 则 JSON 序列化整体结果），截断至 8000 字符；`isError: true` 时在返回值中透出 `ok:false` 与错误文本。
  - 角色白名单：`actor.allowedTools` 含 `mcp`（全部）、`mcp:*`、`mcp:<server>`、`mcp:<server>:*`、`mcp__<server>`、`mcp__<server>__*` 或精确 `mcp__<server>__<tool>` 才暴露该工具；未授权工具不注册。
  - 返回结构：`{ tools, servers, errors: Array<{ server: string; message: string }>, close }`；连接/握手/列工具失败与 `.mcp.json` 跳过原因均进入 `errors`。
- **运行期接入（`native-runtime.ts` / `orchestrator.ts`）**：
  - `NativeRuntime.run` 在真实 Provider 分支构建工具后合并 `mcp.tools`，并把 `mcp.errors` 通过 `callbacks.reportNotice` 写入需求流转日志（`[MCP]` 标签，最多 300 字）；流结束/出错/中止均在 `finally` 调用 `mcp.close()`；Demo 模式不连接 MCP（保持零 Key 演示与现有测试不拉起子进程）。（`runIsolatedSubagent` 同样按子智能体白名单接入、透出错误并在结束时关闭。）
  - `resolveSubagentTools(parentAllowed, readOnly, profileTools?)` 保留既有行为，并透传父角色以 `mcp` 开头的授权条目（只读子智能体不获得 MCP 授权；父未授权的能力子智能体不会获得）。
- **角色与 UI**：
  - `DEFAULT_AGENT_ACTORS` 中**仅 `actor_dev`（研发，可写角色）默认获得 `'mcp'`**；产品经理/架构师/评审等只读默认角色不默认授予，需要时由用户在「自定义角色」中显式勾选。
  - `Modals.tsx` 角色能力选项增加 `{ key: 'mcp', label: '外部 MCP 工具' }`。
  - 不做旧数据库批量迁移（避免覆盖自定义角色）；老库可在「自定义角色」中勾选启用。
- **已知限制（本版记录，不做隐藏）**：每次 `run()` 都重新连接并关闭 MCP Server（冷启动；后续波次可引入跨 run 连接池/缓存以降低延迟）。

### H1-2 Skills 规范化与渐进披露

**加载器（`skills-memory.ts`）**

- 扫描目录：`.kite/skills` → `.claude/skills` → `.agents/skills`（同名先到先得，最多 8 个）。
- 支持两种布局：扁平 `foo.md`；目录 `foo/SKILL.md`（`foo/` 为资源目录）。
- `LoadedSkill` 扩展字段（保持向后兼容：`name` / `filePath` / `content` 不变）：
  - `description: string`（frontmatter `description`，否则取正文首个非标题非空行截断 120 字）
  - `baseDir: string`（资源根目录：目录型为技能目录，扁平型为所在目录）
  - `sourceDir: string`（`.kite/skills` / `.claude/skills` / `.agents/skills`）
  - `resources: string[]`（目录型技能下除 `SKILL.md` 外的相对路径，深度 ≤2，最多 20 条）
  - frontmatter 解析：文件以 `---` 开头，解析 `key: value`（去首尾引号）；`name` 覆盖默认名称。
- 新增 `findWorkspaceSkill(repoRoot, name)`（大小写不敏感精确匹配）与 `readSkillFile(skill, resource?)`：
  - 无 resource：返回正文（上限 8000 字符）；
  - 有 resource：`resolveSafePath(skill.baseDir, resource)` 后读取（上限 8000 字符，拒绝目录与越界路径）。
- 保持 `content` 上限 3000 字符不变（旧行为）。

**提示词与工具**

- `context-compiler.buildSystemPrompt` 的 Skills 段落改为「技能索引」（名称、描述、来源、资源列表、提示用 `read_skill` 按需读取），不再把全部技能正文拼进每次上下文；正文只在 `read_skill` 调用时返回。
- `createRuntimeTools` 新增 `read_skill` 工具（**始终对 Agent 暴露的只读元工具**，不受 `allowedTools` 白名单过滤；参数 `{ name: string, resource?: string }`；返回 `{ ok, name, description, content, resources }` 或 `{ ok:false, error }`）。
- 不做技能脚本自动执行（仅列出并可按需读取 `scripts/*` 等资源）。

### H1-3 自定义子智能体（Custom Agents）

**加载器（新增 `packages/core/src/runtime/agent-profiles.ts`）**

- 扫描 `.kite/agents/*.md` 与 `.claude/agents/*.md`（同名先到先得，最多 20 个）。
- frontmatter 字段：`name`（默认文件名）、`description`、`tools`（逗号或空格分隔的允许工具名，可选）。正文为系统提示词。
- 导出 `loadCustomAgents(repoRoot): CustomAgentProfile[]`、`resolveCustomAgent(repoRoot, roleName)`（不区分大小写、trim 后精确匹配）。
- `CustomAgentProfile`：`{ name, description, tools: string[] | null, systemPrompt, filePath, sourceDir }`。

**运行时**

- `context-compiler.buildSystemPrompt` 增加「可派生专家子智能体 (Custom Agents)」目录段落（名称 + 描述 + 工具），仅列存在自定义配置时展示。
- `resolveSubagentTools(parentAllowed, readOnly, profileTools?)`：
  - 先按既有规则得到 `base = 只读工具 + 父已授权的写/命令工具 + 父授权的 mcp 条目`；
  - 若 `profileTools` 非空，再与 `profileTools` 求交集（永不超过父权限），并追加始终可用的 `read_skill`（由 createRuntimeTools 恒暴露）。
- `NativeRuntime.runIsolatedSubagent`：
  - `roleName` 命中自定义专家时使用该专家的 `systemPrompt` 作为系统提示词主体、`tools` 作为进一步收窄集合；未命中保持原有通用子智能体行为。
  - Demo 模式仍直接返回摘要（不调用模型），行为不变。

---

## 三、完成计划（可核对清单）

| 任务 | 步骤 | 验收 | 状态 |
| :--- | :--- | :--- | :---: |
| H1-1 | ① `skills-memory.ts` 增加 `loadWorkspaceMcpConfigs`（带 env/headers 原始值，prompt 仍只用脱敏数据） | 单测：env 值可读到且 `buildSystemPrompt` 不泄露 env 值 | [x] |
| H1-1 | ② 新增 `mcp-client.ts`：JSON-RPC + stdio/http 客户端 + `buildMcpRuntimeTools` + 白名单过滤 | 单测：本地假 stdio MCP server（node 脚本）initialize/list/call；本地 HTTP（含 SSE 响应/`mcp-session-id`）list/call；未授权工具不注册；连接失败被隔离 | [x] |
| H1-1 | ③ 接入 `NativeRuntime.run` / `runIsolatedSubagent`，`finally` 关闭连接；`resolveSubagentTools` 透传 mcp 授权 | 单测：resolveSubagentTools 不放大权限；现有 Provider 测试不回归 | [x] |
| H1-1 | ④ 预设角色与 UI 选项增加 `mcp` | typecheck / build 通过；仅研发默认获得，只读角色不默认授予 | [x] |
| H1-1 | ⑤ 审查返工：无授权预检不加载/spawn、server 粒度预过滤、并行连接、0 工具立即 `close()`、执行期仅信任 `.kite/mcp.json` | 单测：无授权时坏 server 不连接且 errors 为空；server-scoped 授权不尝试其它 server；0 工具 server 进程退出；仅 `.mcp.json` 的 server 不自动执行并记录跳过原因 | [x] |
| H1-1 | ⑥ 审查返工：stdio 透传 `cwd`/超时、stdout 缓冲上限 1MB、`connect()` 失败自清理子进程、返回 `errors` 并写入 `[MCP]` 流转日志 | 单测：env_probe 校验子进程 cwd 为 Worktree；挂起 server 超时且子进程被杀；`mcp-notice.test.ts` 经真实 Provider 流程断言 `[MCP]` 日志 | [x] |
| H1-2 | ① `skills-memory.ts` 支持 SKILL.md 目录/frontmatter/资源清单/三目录/`readSkillFile` | 单测：目录技能解析、frontmatter 覆盖、资源列出与越界拒绝、`.agents/skills` 兼容、扁平 `.md` 旧行为保持 | [x] |
| H1-2 | ② `buildSystemPrompt` 技能段落改为索引（含 description/path/resources） | 单测：prompt 含索引与 `read_skill` 指引、不含技能正文 | [x] |
| H1-2 | ③ 新增恒暴露只读工具 `read_skill`（正文/资源读取） | 单测：读取正文与资源、拒绝越界资源、缺名报错；现有工具白名单测试不回归 | [x] |
| H1-3 | ① 新增 `agent-profiles.ts` 加载器 | 单测：`.kite/agents/*.md` 与 `.claude/agents` 解析、tools 两种分隔符、frontmatter 覆盖 | [x] |
| H1-3 | ② `resolveSubagentTools` 第三参 profileTools 交集 + `runIsolatedSubagent` 使用专家提示词/工具 | 单测：专家工具不超父角色；父只读不可借专家写文件；`buildSystemPrompt` 含专家目录 | [x] |
| 文档 | 更新 `docs/FEATURE_MAP.md`（M-04/M-05 接口与状态）、`BACKLOG.md`（H1 条目）、`LOG.md`（实施记录） | 三文件同步 | [x] |
| 验证 | `pnpm test`、`pnpm typecheck`、`pnpm build` 全绿 | 记录命令与数量 | [x] |

---

## 四、验证计划

- 新增 core 单测（vitest）：
  - `mcp-client.test.ts`：stdio / http / 权限过滤 / 错误隔离
  - `skills-progressive.test.ts`：SKILL.md、frontmatter、资源、read_skill、prompt 索引
  - `custom-agents.test.ts`：加载、prompt 目录、子智能体工具交集与系统提示词
- 回归：全部既有 core/server 测试不修改断言（除非被明确的接口扩展影响，优先保持向后兼容）。
- 命令：`pnpm test`（core + server）、`pnpm typecheck`、`pnpm build`。
- 环境限制：不涉及 Electron 界面渲染改动（仅角色工具选项数组），不做肉眼走查；MCP 测试使用本地假 server，不访问外网。

---

## 五、风险与边界

1. **安全**：MCP 配置来自工作区文件，`buildMcpRuntimeTools` 只把 `env` 传给子进程，不写日志/提示词；执行期仅信任 `.kite/mcp.json`，`.mcp.json` 仅作发现/展示；`read_skill` 资源读取走 `resolveSafePath`，禁止越出技能目录；自定义专家工具只能收窄父角色权限；默认仅研发角色具备 `mcp` 授权。
2. **稳定性**：MCP 服务不可用/超时不能让整轮运行失败；单 server 失败只进 `errors` 并写 `[MCP]` 日志；已授权 server 并行连接避免串行超时放大；`close()` 与 `connect()` 失败分支都清理子进程；stdout 缓冲上限 1MB。
3. **兼容性**：`loadWorkspaceSkills` 旧字段与扁平 `.md` 行为保持；`loadWorkspaceMcpServers` 返回形状保持（不含密钥值）；`resolveSubagentTools` 双参调用行为不回归。
4. **零新依赖**：不修改 `package.json` 依赖版本，不引入 MCP SDK 或 YAML 解析库。

## 六、实施结果（2026-12-16；含审查返工）

- 分支：`iter/harness-phase1`（基于 `main@c3e11b9`，已包含 PR #4 合入的 K-01～K-16 修复）
- 新增/改动源码：
  - 新增 `packages/core/src/runtime/mcp-client.ts`（MCP stdio/HTTP 客户端、`buildMcpRuntimeTools`、`hasAnyMcpGrant`/`isMcpServerAllowed`/`isMcpToolAllowed`、`formatMcpToolResult`；权限预检、并行连接、信任边界、cwd/timeout/缓冲上限/失败清理、`errors` 返回）
  - 新增 `packages/core/src/runtime/agent-profiles.ts`（`.kite/agents` / `.claude/agents` 加载与解析）
  - 扩展 `packages/core/src/runtime/skills-memory.ts`（`parseFrontmatter`、`SKILL.md` 目录/资源、三目录、`findWorkspaceSkill`、`readSkillFile`、`loadWorkspaceMcpConfigs`）
  - 扩展 `packages/core/src/runtime/context-compiler.ts`（技能索引 + 自定义专家目录）
  - 扩展 `packages/core/src/runtime/tools.ts`（恒暴露只读 `read_skill`）
  - 扩展 `packages/core/src/runtime/native-runtime.ts`（真实 Provider 合并 MCP 工具、错误经 `reportNotice` 写日志、`finally` 关闭、`buildSubagentActorContext`、`resolveSubagentTools` 第三参与 mcp 透传）
  - 扩展 `packages/core/src/types.ts`（`RuntimeToolCallbacks.reportNotice?`）与 `packages/core/src/orchestrator.ts`（`[MCP]` 流转日志）
  - 扩展 `packages/core/src/presets/roles.ts`（**仅研发角色默认允许 `mcp`**）与 `packages/desktop/src/renderer/src/components/Modals.tsx`（角色工具选项增加「外部 MCP 工具」）
- 新增测试：`mcp-client.test.ts`（10）、`mcp-notice.test.ts`（1）、`skills-progressive.test.ts`（3）、`custom-agents.test.ts`（5）
- 验证：`pnpm test`（core 123/123 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿
- 审查返工要点（2026-12-16 第二轮，针对外部审查意见）：
  1. 无 MCP 授权直接跳过（不加载/spawn）；server 粒度预过滤；`Promise.allSettled` 并行连接；过滤后 0 工具立即 `close()`；
  2. 只读默认角色（产品/架构/评审）移除 `mcp`，仅研发默认持有，其余由用户显式勾选；
  3. stdio 传入 Worktree `cwd` 与调用方 `timeoutMs`；stdout 缓冲上限 1MB；`connect()` 失败自清理子进程；
  4. `errors: Array<{ server, message }>` 返回并在真实运行中经 `callbacks.reportNotice` 写 `[MCP]` 流转日志（`mcp-notice.test.ts` 覆盖）；
  5. 执行期仅信任 `.kite/mcp.json`，`.mcp.json` 仅发现/展示不自动执行；
  6. 记录已知限制：每次 `run()` 冷启动连接/关闭 MCP，未做跨 run 连接池复用。
- 已知限制：Demo 模式不连接 MCP；未做 Electron 界面肉眼走查（仅工具选项数组改动 + typecheck/build 覆盖）；Hooks/Plugins/OS 沙箱/细粒度 ask 审批不在本期。
