# Kite 自主迭代日志 (LOG)

> 每轮迭代结束后在此追加：轮次、选题 ID、改动文件、验证命令与结果、commit hash。

---

## 初始化记录 (2026-12-16)
- 已创建 `AUTONOMOUS_TASK.md`、`docs/用户路径.md`、`BACKLOG.md`、`BLOCKED.md`。
- 基线验证：`pnpm build`、`pnpm typecheck`、`pnpm test`（8/8）全绿。

## Round 1 · [B-01] `[体验修复]` + 战略调研飞轮 R-04 / R-05 / R-06 (2026-12-16)
- **调研飞轮**：完成 ACP/MCP、Claude Code/OpenHands 上下文压缩、Linear Asks 群消息转资产 3 项调研，沉淀至 `docs/RESEARCH.md` 并提炼 `B-05 / B-06 / B-07`。
- **TDD 实现**：新增 `packages/server/test/server.test.mjs`；暴露并修复 2 个真实缺陷：(1) `createKiteSyncServer({ port: 0 })` 返回 `0` 而非 OS 分配端口；(2) 关闭服务时未中断在途 Agent 运行导致 `sql.js` 异步写入报错（新增 `orchestrator.interruptAllRuns()`）。
- **改动文件**：`docs/RESEARCH.md`, `BACKLOG.md`, `packages/core/src/orchestrator.ts`, `packages/server/src/index.ts`, `packages/server/package.json`, `packages/server/test/server.test.mjs`, `package.json`。
- **验证**：`pnpm build`、`pnpm test`（core 8/8 + server 1/1）、`pnpm typecheck` 全绿。

## Round 2 · [B-06] `[战略演进]` 子任务评审 ≥ 3 轮自动触发人工升级门控 (2026-12-16)
- **调研依据**：R-02（Brigade 评审轮次超限升级）+ R-05（Claude Code/OpenHands 程序化守卫防无限返工）。
- **TDD 实现**：先在 `runtime.test.ts` 写失败测试，实现 `orchestrator.transitionSubtaskWithGuard()` 并在 `updateSubtask` 工具回调中强制经过该守卫：当同一子任务 `reviewRounds >= 3` 且再次进入 `rework` 时，自动中断运行、生成 `gate_card` 升级卡片、置需求为 `waiting_human` 并写 `[升级门控]` 审计日志。顺带消除测试结束时异步后台运行触发的 `SQLITE_MISUSE` 竞态。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/runtime.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm build`、`pnpm test`（core 9/9 + server 1/1）、`pnpm typecheck` 全绿。

## Round 3 · [B-07] `[战略演进]` 群聊消息悬停一键转为 AC 验收项与沉淀经验账本 (2026-12-16)
- **调研依据**：R-06（Linear Asks / Slack Message Action UX：低摩擦悬停动作打通非结构化群聊到结构化资产）。
- **TDD 实现**：先在 `runtime.test.ts` 写失败单测验证 `promoteMessageToAc` 与 `promoteMessageToMemory`，随后在 `orchestrator.ts` 实现落库与 `.kite/specs/<REQ>.md` / `.kite/memory.md` 同步，在 Electron Main/Preload 暴露 IPC，并在 `MessageCards.tsx` + `App.tsx` 为人类与 Agent 文本消息增加极简悬停操作胶囊（`+ 转为 AC`、`+ 存经验`）。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/runtime.test.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/MessageCards.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm build`、`pnpm test`（core 10/10 + server 1/1）、`pnpm typecheck` 全绿。

## Round 4 · [B-05] `[战略演进]` + 战略调研飞轮 R-07 / R-08 (2026-12-16)
- **调研飞轮**：调研 Devin/Cursor/Linear 需求澄清 Ask vs. Defer vs. Default（R-07）与 Claude Code/Cursor 上下文预算可视化（R-08），沉淀至 `docs/RESEARCH.md` 并拆出 `[B-08]`、`[B-09]`。
- **TDD 实现**：先在 `runtime.test.ts` 写失败测试，随后在 `skills-memory.ts` 实现 `loadWorkspaceMcpServers()`（优先读取 `.kite/mcp.json`、兜底 `.mcp.json`，仅提取 `envKeys` 绝不泄露密钥值），并在 `context-compiler.ts` 自动注入 `Workspace MCP` 清单到系统提示词。
- **改动文件**：`docs/RESEARCH.md`, `BACKLOG.md`, `LOG.md`, `packages/core/src/runtime/skills-memory.ts`, `packages/core/src/runtime/context-compiler.ts`, `packages/core/src/__tests__/runtime.test.ts`。
- **验证**：`pnpm build`、`pnpm test`（core 11/11 + server 1/1）、`pnpm typecheck` 全绿。

## Round 5 · [B-08] `[战略演进]` 澄清卡片支持「暂定（留待方案阶段）」与一键推荐默认 (2026-12-16)
- **调研依据**：R-02（Brigade Tentative）+ R-07（Devin/Cursor/Linear Ask vs. Defer vs. Default）。
- **TDD 实现**：先在 `runtime.test.ts` 写失败单测，随后在 `orchestrator.ts` 的 `submitClarificationAnswers` 中识别 `[暂定` 回答并自动调用 `saveHumanSpecEdit` 沉淀至 Living Spec 的 `## 暂定待决事项（留待方案阶段）`（同步落盘 `.kite/specs/<REQ>.md` 并记审计日志）；在 `MessageCards.tsx` 的 `ClarificationCard` 增加单题「暂定（留待方案阶段）」按钮和底部「全部采用推荐默认」快捷提交。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/runtime.test.ts`, `packages/desktop/src/renderer/src/components/MessageCards.tsx`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm build`、`pnpm test`（core 12/12 + server 1/1）、`pnpm typecheck` 全绿。

## Round 6 · [B-09] `[战略演进]` ContextCompiler 上下文预算遥测与群聊健康度胶囊 (2026-12-16)
- **调研依据**：R-08（Claude Code `/context` 与 Cursor 上下文预算可视化）。
- **TDD 实现**：先在 `runtime.test.ts` 写失败单测，随后在 `types.ts` 定义 `ContextBudgetEstimate`，在浏览器安全的 `relay-rules.ts` 实现 `estimateContextBudget()`，在 `context-compiler.ts` 的 `compileRunContext` 统计 `droppedMessages` 与三档健康度（`healthy / caution / compact_recommended`），并在 `App.tsx` 快捷 `@` 工具栏右侧展示极简 Muse 色阶胶囊（`上下文 XX%` + Hover 详情）。
- **改动文件**：`packages/core/src/types.ts`, `packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/runtime/context-compiler.ts`, `packages/core/src/__tests__/runtime.test.ts`, `packages/desktop/src/renderer/src/App.tsx`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm build`、`pnpm test`（core 13/13 + server 1/1）、`pnpm typecheck` 全绿。

## Round 7 · [B-02] `[体验修复]` + 战略调研飞轮 R-09 (2026-12-16)
- **调研飞轮**：调研 Graphite / CodeRabbit / Cursor BugBot AI 代码评审反同质化清单（R-09），沉淀至 `docs/RESEARCH.md` 并拆出 `[B-10]`（程序化 AC 证据完整度校验器 + `@Reviewer` 反盲区规范强化）。
- **TDD 实现**：先在 `runtime.test.ts` 写失败单测，在 `relay-rules.ts` 实现 `cyclePriority()`（`p0 -> p1 -> p2 -> p0`），并在 `App.tsx` 需求作战群顶栏加入可点击内联优先级胶囊（点击即时持久化并刷新）。
- **改动文件**：`docs/RESEARCH.md`, `BACKLOG.md`, `LOG.md`, `packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/__tests__/runtime.test.ts`, `packages/desktop/src/renderer/src/App.tsx`。
- **验证**：`pnpm build`、`pnpm test`（core 14/14 + server 1/1）、`pnpm typecheck` 全绿。

## Round 8 · [B-10] `[战略演进]` 程序化 AC 证据完备度审计器与 `@Reviewer` 反盲区清单 (2026-12-16)
- **调研依据**：R-09（Graphite / CodeRabbit / Cursor BugBot AI 评审反同质化 4 项清单）+「绝不轻信 AI 口头说测过了」。
- **TDD 实现**：先在 `runtime.test.ts` 写失败单测，在 `relay-rules.ts` 实现 `auditAcEvidenceReadiness(spec, evidences)` 程序化检测「口头 passed 但缺失真实 Evidence」的 AC 条目，接入 `orchestrator.ts` 的 `buildDeliveryReportMarkdown` 输出「证据完备度审计」行，并在 `presets/roles.ts` 强化 `@Reviewer` 的 4 项反盲区核对规范（测试有效性、范围蔓延、异常静默吞没、密钥安全）。
- **改动文件**：`packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/orchestrator.ts`, `packages/core/src/presets/roles.ts`, `packages/core/src/__tests__/runtime.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm build`、`pnpm test`（core 15/15 + server 1/1）、`pnpm typecheck` 全绿。

## Round 9 · [B-03] `[体验修复]` 修复角色编辑弹窗表单状态与最新 `actors` 同步 (2026-12-16)
- **问题证据**：`Modals.tsx` 中 `RolesManagerModal` 仅在首次挂载时初始化 `selectedId / name / kind / avatar / runtimeType / systemPrompt / allowedTools`，首次 `actors` 尚未加载或关闭重开时表单停留在旧状态。
- **实现与测试**：在 `useEffect([open, actors])` 中按最新 `actors` 同步当前选中角色表单状态，并在 `runtime.test.ts` 补充自定义角色创建/更新/删除端到端单测。
- **改动文件**：`packages/desktop/src/renderer/src/components/Modals.tsx`, `packages/core/src/__tests__/runtime.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm build`、`pnpm test`（core 16/16 + server 1/1）、`pnpm typecheck` 全绿。

## Q-Round 1 · [Q-01] `[体验修复]` + 调研飞轮 R-Q01（协作分支 `iter/autonomous-qoder`，2026-12-16）
- **说明**：本分支由第二个 agent 基于 `iter/autonomous-v1@c9f3381` 并行迭代，条目用 `Q-` / `R-Q` 编号，避开主迭代分支正在做的 B-05/B-07 及其改动文件（`orchestrator.ts`、`App.tsx`、`MessageCards.tsx`）。
- **调研飞轮**：R-Q01（Claude Code 规则拆段/剥包装器 + Codex Seatbelt `.git` 只读），提炼 `Q-01 / Q-02 / Q-03`。
- **问题证据**：`rm -Rf`、`rm -r -f`、`rm --recursive --force`、`git push origin +main`、`git clean -fdx`、`chmod -R 777 /`、`curl | python3` 被判 `caution` 放行；`find . -delete`、`find -exec rm` 被判 `safe`；`grep -rn "rm -rf" docs` 被误拦。
- **TDD**：先写 `packages/core/src/__tests__/sandbox-safety.test.ts`（16 条必拦 + safe 分级 + 误报回归），首跑 14 条按预期失败；再重写 `tool-policy.ts`：按 `&& || ; | & 换行 $( \`` 拆段、剥包装器与变量赋值、取 basename、`sh -c`/`eval` 递归、rm/git push/git clean/find/chmod 旗标归一化；`safe` 仅授予无管道/重定向的单段只读命令。
- **改动文件**：`packages/core/src/runtime/tool-policy.ts`, `packages/core/src/__tests__/sandbox-safety.test.ts`, `docs/RESEARCH.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 27/27 + server 1/1）、`pnpm typecheck`、`pnpm build` 全绿；用户路径 5.4（`rm -rf`/`sudo`/`git push --force` 拦截）原有断言保持通过。

## Q-Round 2 · [Q-02] `[体验修复]` 文件工具符号链接逃逸 Worktree 沙箱（2026-12-16）
- **问题证据**：`resolveSafePath`（`packages/core/src/worktree/worktree-manager.ts:219`）仅做字符串前缀比较；工作区内 `escape -> /etc` 时 `resolveSafePath(root,'escape/hosts')` 放行，真实路径 `/private/etc/hosts`，`write_file`/`edit_file`/`read_file` 均受影响。调研依据 R-Q01。
- **TDD**：在 `sandbox-safety.test.ts` 追加 2 个用例（根外 symlink 读/写/目录本身均拒绝；根内 symlink、尚不存在的新文件、`../` 逃逸行为不变），首跑按预期失败（`expected [Function] to throw`）；实现：对根与候选路径各取「最长已存在前缀的 realpath + 剩余段」再比较，返回值保持原候选路径不变。
- **改动文件**：`packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/__tests__/sandbox-safety.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 29/29 + server 1/1）、`pnpm typecheck`、`pnpm build` 全绿；用户路径 5（Worktree 隔离）文件工具在 macOS `/var → /private/var` 临时目录下仍正常解析。

## Q-Round 3 · [Q-03] `[战略演进]` 文件写工具禁止写 `.git/`（2026-12-16）
- **调研依据**：R-Q01（Codex `:workspace` 权限集把 `.git` 保持只读，防止 Agent 写 git hooks / config 在人类下次 git 操作时执行任意代码）。
- **问题证据**：`write_file`/`edit_file`（`packages/core/src/runtime/tools.ts:209-240`）对 `.git/hooks/pre-commit`、`.git/config` 无限制；macOS 默认大小写不敏感，`.GIT/hooks/...` 同样落到 `.git`。
- **TDD**：`sandbox-safety.test.ts` 新增 5 个用例，直接经 `createRuntimeTools` 调真实 `write_file`/`edit_file`：写 `.git/hooks/pre-commit`、`sub/.git/config`、`.GIT/hooks/post-checkout` 与改 `.git/config` 首跑 4 条按预期失败；`src/app.ts`、`.gitignore`、`.github/workflows/ci.yml` 仍可写。实现 `isProtectedWritePath()`（任一路径段小写为 `.git` 即拒绝），两个写工具返回与 `run_command` 一致的 `{ ok:false, blockedByPolicy:true }`。
- **改动文件**：`packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/runtime/tools.ts`, `packages/core/src/__tests__/sandbox-safety.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 34/34 + server 1/1）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 4 · [Q-04] `[体验修复]` + 调研飞轮 R-Q02：Sync Server 跨站 / DNS rebinding 守卫（2026-12-16）
- **调研飞轮**（每 3 轮触发）：R-Q02（MCP 传输规范 Origin 必校验、默认绑 loopback；2026 多起 MCP CVE 均因默认配置被网页驱动），提炼 `Q-04 / Q-05 / Q-06`；走查中另发现 `Q-07`（关闭时在途运行崩溃）。
- **问题证据**：复现脚本以 `Origin: https://evil.example` + `Content-Type: text/plain` 调 `POST /api/requirements` → `201 REQ-101`、`POST /api/requirements/REQ-101/messages` → `201`（触发 Agent 运行），响应带 `Access-Control-Allow-Origin: *`；服务绑定 `0.0.0.0`。
- **TDD**：新增 `packages/server/test/security.test.mjs`（默认 loopback、text/plain 415、未知 Origin 403 含 SSE、伪造 Host 403、白名单 Origin 与无 Origin 的 CLI 正常），首跑 5 条按预期失败；实现：`host`/`KITE_HOST` 默认 `127.0.0.1`，`allowedOrigins`/`KITE_ALLOWED_ORIGINS`，`allowedHosts`/`KITE_ALLOWED_HOSTS`，CORS 只回显白名单 Origin，写请求强制 `application/json`；`Dockerfile` 显式 `ENV KITE_HOST=0.0.0.0` 保持容器部署可用。
- **改动文件**：`packages/server/src/index.ts`, `packages/server/test/security.test.mjs`, `packages/server/package.json`（test 脚本加入新文件）, `packages/server/Dockerfile`, `docs/RESEARCH.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 38/38 + server 6/6）、`pnpm typecheck`、`pnpm build` 全绿；复现脚本两步均变为 `403`；原 `server.test.mjs` 未改动仍通过（用户路径 6.3）。

## Q-Round 5 · [Q-06] `[体验修复]` Sync Server 客户端错误返回 4xx（2026-12-16）
- **问题证据**：畸形 JSON → `500 Expected property name…`；`POST /api/requirements {}` → `500 Wrong API use : tried to bind a value of an unknown type (undefined)`（sql.js 内部错误外泄）；`POST /api/runners/register {}` → `200` 登记无 ID 节点；`GET /api/requirements/NOPE` → `500`。
- **TDD**：新增 `packages/server/test/validation.test.mjs`，首跑按预期失败（`actual: 500`）；实现 `HttpError` + `readJsonBody(req, requiredFields)`（畸形/非对象 → 400，缺字段 → 400 并列出字段名），`requireWorkspace` / `requireRequirement`（基于 `db.getRequirement`，不靠匹配错误文案）→ 404；兜底 catch 按 `HttpError.status` 返回。
- **改动文件**：`packages/server/src/index.ts`, `packages/server/test/validation.test.mjs`, `packages/server/package.json`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 38/38 + server 7/7）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 6 · [Q-09] `[体验修复]` Lite / Full 意图分级误判（用户路径 2.1，2026-12-16）
- **发现**：本轮派只读子 agent 审计 `database.ts` / `relay-rules.ts` / `brigade-workflow.ts` / `roles.ts`，复现脚本在 `/tmp/kite-probe/`，登记 `Q-08`～`Q-12`。
- **问题证据**：`调整权限弹窗的间距` 等 4 个 UI 小改被判 `full`；`Add OAuth login and payment integration` 被判 `lite`（理由「轻量改动（log）」）；`Refactor auth`、`实现用户注册与登录` 被短标题规则判 `lite`。
- **TDD**：新增 `packages/core/src/__tests__/routing-rules.test.ts`（6 个应 lite + 6 个应 full + 子串误命中），首跑 9 条按预期失败；实现：全流程关键词拆为强/弱两级（弱关键词遇轻量线索不强制全流程），ASCII 关键词按词边界匹配，补英文强关键词（refactor/migrate/payment/oauth/auth…）、弱关键词（登录/注册/login/sync…）与英文轻量线索（color/copy/spacing…）。自查时修正了本轮新测试中一条过宽断言（`/（log/` 会误伤合理理由「（login）」），未改动任何既有测试。
- **改动文件**：`packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/__tests__/routing-rules.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 54/54 + server 7/7）、`pnpm typecheck`、`pnpm build` 全绿；`runtime.test.ts` 原有分级断言（`修改按钮文案错别字`→lite、`重构支付回调状态机`→full、`微调首页按钮颜色和文案`→lite 直达 build）保持通过；复现脚本 10 例全部判对。

## Q-Round 7 · [Q-11] `[体验修复]` 畸形 JSON 行导致数据库无法打开（2026-12-16）
- **问题证据**：`packages/core/src/db/database.ts` 行映射中 6 处裸 `JSON.parse`；actor `model_config='{oops'` / `allowed_tools='read_file'` 时 `RelayDatabase.open()`（`seedDefaults → listActors`）直接抛 `SyntaxError`，桌面端启动即失败；subtask `ac_ids='AC-1,AC-2'` 时 `listSubtasks` 抛错。
- **TDD**：新增 `packages/core/src/__tests__/database-resilience.test.ts`：破坏 subtask/actor/spec/message 四类 JSON 列后持久化并重新打开，首跑按预期失败（`SyntaxError: Expected property name…`，来自 `open()`）；实现 `safeJsonParse(raw, fallback)`（解析失败或数组字段解析出非数组时回退），替换 6 处调用，与已有 `getSettings` 的容错策略一致。
- **改动文件**：`packages/core/src/db/database.ts`, `packages/core/src/__tests__/database-resilience.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 55/55 + server 7/7）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 8 · [Q-10] `[体验修复]` 运行失败 / 已归档需求在「球在谁手里」分组错误（用户路径 1.2，2026-12-16）
- **问题证据**：`deriveRequirementWorkflow`（`brigade-workflow.ts`）对 `status:'blocked'`（`orchestrator.ts:1579` 运行出错时设置）返回「空闲」，对 `archived` + 遗留 `in_progress` 子任务返回「Agent 推进中」；桌面端聚焦视图（`ProjectBoardView.tsx:122-137`）只认 `waiting_human`，失败需求落入「推进中 / 待继续」而非「等你拍板」，归档需求也混在其中。
- **TDD**：`routing-rules.test.ts` 新增 3 个用例，首跑按预期失败（`expected 'idle' to be 'human'`、`focusGroupOf is not a function`）；实现：`deriveRequirementWorkflow` 增加 `archived → 已归档`、`blocked → 运行失败 · 待人处理`；新增纯函数 `focusGroupOf()` 作为聚焦视图分组唯一规则（经 `@relay-space/core/shared` 导出），`ProjectBoardView` 的 5 个分组与概览卡「球在你手里」计数改用它。
- **改动文件**：`packages/core/src/state-machine/brigade-workflow.ts`, `packages/core/src/__tests__/routing-rules.test.ts`, `packages/desktop/src/renderer/src/components/ProjectBoardView.tsx`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 58/58 + server 7/7）、`pnpm typecheck`（含 desktop）、`pnpm build` 全绿。**未做**：当前 shell 无法启动 Electron 界面，聚焦视图未做肉眼走查，分组逻辑由 core 单测覆盖。

## Q-Round 9 · [Q-05] `[战略演进]` Sync Server 可选 Bearer Token 鉴权（2026-12-16）
- **调研依据**：R-Q02（MCP 传输规范建议本机/内网 HTTP Agent 服务实现鉴权；容器部署必须绑 `0.0.0.0` 时 Origin/Host 守卫不足以防同网段直连）。
- **问题证据**：`packages/server/src/index.ts` 全部 `/api/*` 无鉴权，`Dockerfile` 以 `0.0.0.0:7878` 暴露；`/api/health` 匿名返回 runner 主机名与仓库路径。
- **TDD**：`security.test.mjs` 新增 2 个用例（配置 token 后匿名/错误 token 401 且不落库、正确 token 201、SSE 支持 `?token=`、匿名 health 不泄露 runners；未配置 token 保持零配置可用），首跑按预期失败（`actual: 200, expected: 401`）；实现 `authToken` 选项 / `KITE_SERVER_TOKEN`，SHA-256 摘要 + `timingSafeEqual` 比较，401 带 `WWW-Authenticate: Bearer`，CORS 预检不要求 token。
- **改动文件**：`packages/server/src/index.ts`, `packages/server/test/security.test.mjs`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 58/58 + server 9/9）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 10 · [Q-07] `[体验修复]` Sync Server 关闭时在途运行写已关闭数据库致进程崩溃（2026-12-16）
- **问题证据 / 根因**：`sendHumanMessage` 以 `void this.triggerBatonRun()` 启动运行，运行在注册 `AbortController` 后还要 `await` git 子进程（checkpoint / status）；`close()` 只 `interruptAllRuns()` + 固定 `setTimeout(30)` 就 `db.close()`，运行恢复后写库抛 `Error: out of memory { code: 'SQLITE_MISUSE' }`，成为未处理拒绝。
- **TDD**：新增 `packages/server/test/lifecycle.test.mjs`（连续 3 次：建需求 → `@研发` 触发运行 → 立即 `close()`，收集 `unhandledRejection`/`uncaughtException`），首跑按预期失败（`SQLITE_MISUSE`）；实现：`RelayOrchestrator` 用 `inflightRuns` 跟踪运行 Promise（原方法体改名为私有 `executeBatonRun`，公开 `triggerBatonRun` 签名不变），新增 `interruptAllRunsAndWait()`；`close()` 改为等待在途运行收尾后再关库，移除 30ms 定时猜测。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/server/src/index.ts`, `packages/server/test/lifecycle.test.mjs`, `packages/server/package.json`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 58/58 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。走查中发现桌面端退出有同类问题，登记 `Q-13`。

## Q-Round 11 · [Q-13] `[体验修复]` 桌面端运行中退出后需求永久卡在 running（2026-12-16）
- **问题证据**：`packages/desktop/src/main/index.ts` 的 `before-quit` 直接 `db.close()`，在途运行的收尾写入丢失（Q-07 同机理）；重启后 `status='running'` 却没有任何 `AbortController`，聚焦视图长期显示「Agent 正在推进」。
- **TDD**：新增 `packages/core/src/__tests__/lifecycle.test.ts`（落盘一个 `running` 需求 + `running` 运行记录，重开库并构造 orchestrator），首跑按预期失败（`expected 'running' to be 'blocked'`）；实现：`RelayOrchestrator` 构造时 `recoverInterruptedRuns()` 将遗留运行记为 `interrupted`、需求置 `blocked`（配合 Q-10 进入「等你拍板」）并写 `[运行中断]` 日志；桌面端 `before-quit` 改为 `preventDefault` → `interruptAllRunsAndWait()` → 关库 → 再 `app.quit()`。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/lifecycle.test.ts`, `packages/desktop/src/main/index.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 59/59 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。**未做**：Electron 退出流程无法在当前 shell 启动验证，退出路径仅经类型检查与构建；恢复逻辑由 core 单测覆盖。

## Q-Round 12 · [Q-12] `[体验修复]` 同毫秒写入的时间线排序不稳定（2026-12-16）
- **问题证据**：`listWorkflowLogs`（`database.ts`）`ORDER BY created_at DESC LIMIT 80` 无次序键；审计脚本同毫秒写入 105 条日志，返回的是最旧的 80 条。
- **TDD**：`database-resilience.test.ts` 新增用例（`vi.spyOn(Date,'now')` 冻结时钟写 105 条日志 + 5 条消息），首跑按预期失败（`expected 'n0' to be 'n104'`）；实现：为需求时间线类查询（流转日志、消息、子任务、证据、Git 快照、运行记录）统一追加 `rowid` 次序键，方向与主排序一致。
- **改动文件**：`packages/core/src/db/database.ts`, `packages/core/src/__tests__/database-resilience.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 60/60 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 13 · [Q-08] `[体验修复]` 角色 @ 兜底解析误判邮箱与提及顺序（用户路径 4.3/4.4，2026-12-16）
- **问题证据**：`parseMentionedRole`（`relay-rules.ts`，`orchestrator.ts` 未命中角色名时兜底）实测：`zhou@devops.example.com` → `dev`（会把接力棒改交研发）；`请 @dev 按 @arch 的方案改` → `arch`；`@Dev … 参考 @需求方` → `clarifier`；`@研发`/`@产品经理` → `null`。
- **TDD**：`routing-rules.test.ts` 新增 10 例，首跑 6 例按预期失败；实现别名表（含默认角色显示名 研发/产品/架构/测试 与 pm/qa 等），`@` 前须为行首或非字母数字/点（排除邮箱），ASCII 别名须在词尾结束（`@devops` 不算 `@dev`），按最早出现位置选角色。
- **改动文件**：`packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/__tests__/routing-rules.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 70/70 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 14 · [Q-14] `[战略演进]` + 调研飞轮 R-Q03：外部 CLI Runtime 按角色传权限（2026-12-16）
- **调研飞轮**：R-Q03（Claude Code 无头模式询问即拒绝、`codex exec` 默认只读沙箱且拒绝非 Git 目录；本机 Claude Code 2.1.348 / codex-cli 0.165.0 `--help` 核对参数），提炼 `Q-14`、`Q-15（待人决定）`；并行派只读子 agent 审计用户路径 1.5 / 3.4 / 6.1（发版说明、交付报告、Fix-Forward），结果待下一轮登记。
- **问题证据**：`external-cli-runtime.ts:92-95` 只传 `-p <prompt>` / `exec <prompt>`，绑定外部 CLI 的研发角色无法写文件。
- **TDD**：新增 `packages/core/src/__tests__/runtime-cli.test.ts`（5 例：可写角色 acceptEdits/workspace-write、只读角色 plan/read-only、仅非 Git 目录加 `--skip-git-repo-check`、永不出现 bypass/danger 参数），首跑全部失败（函数不存在）；实现导出 `buildExternalCliArgs()`，运行时按 `actor.allowedTools` 是否含 `write_file/edit_file/run_command` 与工作目录是否为 Git 仓库传参。
- **改动文件**：`packages/core/src/runtime/external-cli-runtime.ts`, `packages/core/src/__tests__/runtime-cli.test.ts`, `docs/RESEARCH.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 75/75 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。**未做**：未用真实模型调用两款 CLI（需凭证且产生费用），参数形态仅按本机 `--help` 核对。

## Q-Round 15 · [Q-16] `[体验修复]` `spawn_subagent` 越权（用户路径 4.1，2026-12-16）
- **问题证据**：`native-runtime.ts:134-136` 在 `readOnly:false` 时无条件给子智能体 `edit_file/write_file/run_command`；角色编辑器可勾选 `spawn_subagent`（`Modals.tsx:24`），只读自定义角色可借子智能体改代码、跑命令。
- **TDD**：`runtime-cli.test.ts` 新增 3 例，首跑失败（函数不存在）；实现导出 `resolveSubagentTools(parentAllowed, readOnly)`：只读工具恒可用，写/命令工具须父角色已授予，子智能体永不获得 `spawn_subagent`。
- **发现**：路径 1.5/3.4/6.1 审计子 agent 返回 5 项可复现缺陷，登记 `Q-17`～`Q-21`（脚本 `/tmp/kite_probe1.mjs`、`/tmp/kite_probe2.mjs`）；D 编号按父需求计数、父需求不被修改、无 `undefined` 泄漏等检查通过。
- **改动文件**：`packages/core/src/runtime/native-runtime.ts`, `packages/core/src/__tests__/runtime-cli.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 78/78 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 16 · [Q-17] `[体验修复]` 非 Git 工作区交付报告混入 git 报错（用户路径 3.4，2026-12-16）
- **问题证据**：`WorktreeManager.getDiff` 不判断 Git 仓库，交付报告 / PR 正文嵌入 `error: unknown option 'cached'` 与约 140 行 git usage。
- **TDD**：新增 `packages/core/src/__tests__/worktree-diff.test.ts`，首跑失败（`expected 'Unable to read git diff: Command fail…' to match /不是 Git 仓库/`）；实现：`getDiff` 先 `isGitRepo`，非 Git 返回一句说明。
- **改动文件**：`packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/__tests__/worktree-diff.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 79/79 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；审计脚本 `/tmp/kite_probe2.mjs` 第 5 节变为单行说明。

## Q-Round 17 · [Q-18] `[体验修复]` 交付报告丢失已提交到需求分支的改动（用户路径 3.4，2026-12-16）
- **问题证据**：`getDiff` 只取 `git diff` 与 `git diff --cached`；需求 worktree 提交 `feature.ts` 后报告显示 `No uncommitted diff in current worktree.`。
- **TDD**：`worktree-diff.test.ts` 新增用例（真实临时仓库 → `ensureWorktree` → 提交 `feature.ts` + 暂存 `wip.ts`），首跑失败（只含 `wip.ts`）；实现私有 `getCommittedBranchDiff()`：取主 worktree 所在分支，若当前分支不同则输出 `merge-base..HEAD` 差异，置于已暂存 / 未暂存差异之前；主仓库自身不受影响。
- **改动文件**：`packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/__tests__/worktree-diff.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 80/80 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 18 · [Q-19] `[体验修复]` 发版说明把已归档条目计为阻断项（用户路径 1.5，2026-12-16）
- **问题证据**：`generateReleaseNotes`（`orchestrator.ts:242-249`）不排除 `archived`：3 个缺陷中 1 个已归档仍显示「当前仍有 3 个未闭环缺陷阻断项」，归档项以 `[ ]` 列出；站会摘要已排除归档，两处口径矛盾。
- **TDD**：新增 `packages/core/src/__tests__/release-notes.test.ts`，首跑失败（阻断数为 3）；实现：里程碑条目过滤 `stage !== 'archived'`。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/release-notes.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 81/81 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 19 · [Q-20] `[体验修复]` 多行标题破坏发版说明 / 站会 / 交付报告 Markdown（用户路径 1.5 / 3.4，2026-12-16）
- **问题证据**：标题 `'A | pipe # hash\nsecond line'` 在发版说明、站会、交付报告中产生孤立行 `second line`（7 处拼接点，`/tmp/kite_probe1.mjs`）。
- **TDD**：`release-notes.test.ts` 新增用例（需求与子任务标题含换行，三类导出均检查），首跑失败（标题原样保存）；实现：在写入层（`createRequirement` / `updateRequirement` / `createSubtask`）用 `singleLine()` 折叠换行——根因处一次修复，覆盖所有导出与界面，而不是在 7 处拼接点逐一转义。
- **改动文件**：`packages/core/src/db/database.ts`, `packages/core/src/__tests__/release-notes.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 82/82 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## Q-Round 20 · [Q-21] `[体验修复]` 缺陷编号重复且无法区分父需求（用户路径 6.1，2026-12-16）
- **问题证据**：发版说明输出 `BUG-106 (D2) D2 bug two`（存储标题已含 `D2 ` 前缀，渲染又加一次）；站会列出多个 `D1` 不显示父需求，而 D 编号按父需求独立计数。
- **TDD**：`release-notes.test.ts` 新增用例（两个父需求、三张热修单），首跑失败；实现 `defectHeadline()`：编号显示为 `父需求/Dn`、去掉标题里的重复前缀，发版说明与站会共用；`StandupSummary.openBugs` 结构不变。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/release-notes.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 83/83 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；审计脚本输出变为 `BUG-108 (BUG-105/D1) regression of fix`。
- **停止**：达到任务书 20 轮上限，停止迭代。

## K-Round 1 · [K-01] `[体验修复]` + 调研飞轮 R-K01 / R-K02（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **说明**：第三条迭代线，基于 `main@31c6856`，条目用 `K-` / `R-K` 编号，改动避开 B/Q 已修范围。
- **现状盘点**：通读 `FEATURE_MAP.md` / `BACKLOG.md` / `LOG.md` / `docs/RESEARCH.md` / `BLOCKED.md` / `docs/用户路径.md` 与 core/server/desktop 主要源码；基线 `pnpm test`（core 84 + server 10）、`pnpm typecheck`、`pnpm build` 全绿。
- **深度探查 + 调研飞轮**：写探针 `/tmp/kite-probe-k/probe1..5e.mjs` 走查真实调用链，登记 `K-01`～`K-09`；外部调研 R-K01（AI SDK `fullStream` error part 静默结束不抛错，官方示例需显式 `throw part.error`）与 R-K02（取消后旧任务迟到写入的 generation/ownership 校验模式）。
- **问题证据**：`NativeRuntime.run`（`native-runtime.ts:57-92`）忽略 `fullStream` 的 `error` 事件；`probe3.mjs` 以本地 mock 401 实测修复前 `run.status='completed'`、需求 `idle`、群聊无报错。
- **TDD**：新增 `packages/core/src/__tests__/native-runtime-errors.test.ts`（本地 `http.createServer` 返回 401 → 断言 run=failed / errorMessage 含服务端错误 / 需求 blocked / 群聊出现「执行出错」），首跑按预期失败（`expected 'completed' to be 'failed'`）；实现 `normalizeStreamError()` 并在流循环中 `part.type === 'error'` 时抛出（abort 时循环已提前 break，不误报）。
- **改动文件**：`packages/core/src/runtime/native-runtime.ts`, `packages/core/src/__tests__/native-runtime-errors.test.ts`, `docs/RESEARCH.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 85/85 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；`probe3.mjs` 输出变为 `status=blocked`、`runs=[failed: Incorrect API key provided]`、群聊出现「执行出错：Incorrect API key provided」。

## K-Round 2 · [K-02] `[体验修复]` 运行收尾 controller 归属校验（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **调研依据**：R-K02（取消后旧任务迟到写入需校验代次/归属）。
- **问题证据**：`executeBatonRun` 的 `finally` 无条件 `activeControllers.delete(lockKey)`、catch 固定写 `status: aborted ? 'idle' : 'blocked'`；探针 `probe4b.mjs` 修复前 ~100ms 时 `keys=[]`、`status=idle` 而第二个 run 仍 `running`，`interruptRun()` 返回 false；升级门控后旧 run 收尾也会把 `waiting_human` 覆盖回 `idle`。
- **TDD**：新增 `packages/core/src/__tests__/run-ownership.test.ts`（2 例：中断后立即重跑时旧 run 迟到退场不得删除新 controller / 不得把状态写回 idle；`transitionSubtaskWithGuard` 升级后旧 run 退场不得覆盖 `waiting_human`），首跑分别失败于 `activeControllers.has(lockKey) === false` 与 `expected 'idle' to be 'waiting_human'`；实现 `ownsController()` / `canWriteRequirementStatus()`：只有当前 controller 持有者或被 `interruptAllRuns` 清空且需求仍 `running` 时才写终态，`finally` 仅在仍持有 controller 时删除条目与触发 `autoWakeNextBaton`。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/run-ownership.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 87/87 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；`probe4b.mjs` 现输出 ~100–200ms 期间 `keys=["REQ-101:actor_dev"]`、`status=running`。

## K-Round 3 · [K-03] `[体验修复]` 子任务流转省略可选 `note` 崩溃（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`update_subtask` 的 `note` 为可选（`tools.ts:127`），真实模型省略该字段时 `transitionSubtaskWithGuard` → `db.updateSubtask(req, id, { status, note: undefined })`，`{...current, ...patch}` 将 `note` 覆盖为 `undefined` 后传给 sql.js，抛 `Wrong API use : tried to bind a value of an unknown type (undefined)`（`probe1.mjs` 复现），整轮运行失败且子任务状态未更新。
- **TDD**：新增 `packages/core/src/__tests__/subtask-transition.test.ts`，先设有效 note 再调用省略 note 的流转与显式 `note: undefined`，首跑按预期抛 sql.js 绑定错误；实现：`database.ts` `updateSubtask` 对 `status / note / ownerActorId` 的 `undefined` 回退到当前值。
- **改动文件**：`packages/core/src/db/database.ts`, `packages/core/src/__tests__/subtask-transition.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 88/88 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；`probe1.mjs` 输出 `in_progress` 不再抛错。

## K-Round 4 · [K-04] `[体验修复]` + 深度探查（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`checkAcItem` 回调（`orchestrator.ts:1360-1378`）调用 `createSpecVersion` 后未 `mirrorSpecToDisk`（同文件 `saveHumanSpecEdit` / `updateSpec` 都有），`probe5.mjs` 实测 DB 已 `passed` 而 `.kite/specs/<REQ>.md` 仍无 `[x]`。
- **TDD**：新增 `packages/core/src/__tests__/spec-mirror.test.ts`（先 `saveHumanSpecEdit` 生成 todo 落盘 → 经 fake runtime 调 `callbacks.checkAcItem` → 断言磁盘出现 `- [x] **AC-1**` 与证据文本），首跑按预期失败（磁盘仍是 `- [ ] **AC-1**`）；实现：`checkAcItem` 内补 `this.mirrorSpecToDisk(workspace, spec)`。
- **深度探查新发现**（探针 `probe6.mjs`）：`K-08` 重复 AC 编号复现（AC 清单仅剩 AC-2 时转 AC 得到 `AC-2,AC-2`）；新登记 `K-10`（跨需求 messageId 调 `resolveGate` / `submitClarificationAnswers` 被接受并改写另一需求阶段/落消息）、`K-11`（`GET /api/requirements/%E0%A4%A` 返回 500 `URI malformed`）。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/spec-mirror.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 89/89 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 5 · [K-05] `[体验修复]` 显式 `@` 角色匹配边界与最长名称优先（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`sendHumanMessage` 用 `content.includes('@'+name)` 匹配；`probe5.mjs` 实测自定义角色「前端」+「前端助手」时 `@前端助手 请检查样式` 同时启动两个 run；`zhou@前端.example.com` 也误触发「前端」运行。
- **TDD**：新增 `packages/core/src/__tests__/mention-matching.test.ts`（3 例：最长名优先并消费区间 / 排除邮箱与 ASCII 词内命中 / `sendHumanMessage` 仅唤醒被提及角色），首跑失败于同时唤醒两个 actor；实现 `relay-rules.ts` 导出 `matchMentionedActors(text, actors)`（`@` 前须为行首或非 `[a-z0-9_.]`，ASCII 名称需词尾边界，长名优先消费区间，保持原角色顺序返回），`sendHumanMessage` 改用它。
- **改动文件**：`packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/mention-matching.test.ts`, `docs/FEATURE_MAP.md`（M-02 接口清单补 `matchMentionedActors`）, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 92/92 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 6 · [K-06] `[体验修复]` 升级全流程中断旧 run + 非法阶段交接忽略（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`upgradeToFullWorkflow`（`orchestrator.ts:709-721`）未中断在途 run；旧 run 走 `handoffBaton` 时 `canTransitionStage('clarify','verify')=false` 被夹成 `targetStage='clarify'`，但仍按请求的 `toRole='reviewer'` 切 baton 并 `autoWakeNextBaton=true`（`:1500-1512`），`probe5.mjs` 观察到 `stage=clarify baton=actor_reviewer status=running` 且链式触发新 run。
- **TDD**：新增 `packages/core/src/__tests__/upgrade-workflow.test.ts`（2 例：lite 运行中升级后旧 run 迟到 handoff 不得改坏阶段/执棒；非法 `clarify→verify` handoff 应被忽略且不唤醒下一棒），首跑均失败于 `expected 'actor_reviewer' to be 'actor_clarifier'`；实现：`upgradeToFullWorkflow` 先 `interruptRun(requirementId)`；`handoffBaton` 在 `canTransitionStage` 不成立时写 `[交接忽略]` 日志并直接返回（不建卡、不切 baton、不唤醒）。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/upgrade-workflow.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 94/94 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 7 · [K-07] `[体验修复]` + 深度探查（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`createRequirement`（`orchestrator.ts:582-631`）对 `kind==='bug'` 强制 lite，却仍用 `autoClassified.reason` 生成提示；`probe5e.mjs` 输出「已识别为『轻量直通』需求（涉及复杂能力（重构 / 状态机），自动走标准全流程）…」自相矛盾。
- **TDD**：新增 `packages/core/src/__tests__/tier-notice.test.ts`（bug auto → 提示含「缺陷默认走轻量直通」且不含「自动走标准全流程」；显式 full → 含「手动指定为标准全流程」），首跑按预期失败；实现：按实际生效 tier（手动指定 / 缺陷默认 / 自动识别）生成 `tierReason`。
- **深度探查新发现**（探针 `probe7.mjs`）：新登记 `K-12`（同一 `gate_card` 可先 approved 再 rejected 且审计结论矛盾；同一澄清卡重复提交产生 2 条回复并覆盖答案）。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/tier-notice.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 95/95 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 8 · [K-08] `[体验修复]` AC 编号按最大数字后缀递增（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`promoteMessageToAc`（`orchestrator.ts:852-855`）与 `SpecRightPanel.addAcItem`（`:145-152`）用 `AC-${length + 1}`；`probe6.mjs` 复现：清单仅剩 `AC-2` 时转 AC 得到 `AC-2,AC-2`。
- **TDD**：新增 `packages/core/src/__tests__/ac-id.test.ts`（纯函数 5 例 + promote 后清单为 `['AC-2','AC-3']` 且无重复），首跑按预期失败（`['AC-2','AC-2']`）；实现 `relay-rules.ts` 导出 `nextAcId(existing)` 并在 `promoteMessageToAc`、`SpecRightPanel.addAcItem` 复用。
- **改动文件**：`packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/orchestrator.ts`, `packages/desktop/src/renderer/src/components/SpecRightPanel.tsx`, `packages/core/src/__tests__/ac-id.test.ts`, `docs/FEATURE_MAP.md`（M-02 接口清单补 `nextAcId`）, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 97/97 + server 10/10）、`pnpm typecheck`（含 desktop）、`pnpm build` 全绿。**未做**：当前 shell 无法拉起 Electron 界面，`SpecRightPanel` 新增 AC 的 UI 交互仅由共享函数单测与类型/构建检查覆盖，未做肉眼走查。

## K-Round 9 · [K-10] `[体验修复]` 卡片/消息归属需求校验（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`resolveGate` / `submitClarificationAnswers` / `promoteMessageToAc` / `promoteMessageToMemory` 仅按 messageId 取消息；`probe6.mjs` 实测用 REQ-101 的 `gate_card` 以 REQ-102 决议可把 REQ-102 推进到 design 并触发运行，澄清卡跨需求提交会在错误需求落消息并改掉原卡状态。
- **TDD**：新增 `packages/core/src/__tests__/message-ownership.test.ts`（跨需求 resolveGate / submitClarificationAnswers 被拒且原需求状态与卡片未变；promoteMessageToAc / Memory 拒绝他需求消息，不生成 spec/memory/消息），首跑按预期失败（resolveGate 未拒绝）；实现：4 个入口统一校验 `msg.requirementId === requirementId`，否则抛明确错误。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/message-ownership.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 98/98 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 10 · [K-11] `[体验修复]` + 深度探查（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`packages/server/src/index.ts:118-122` `requireRequirement` 裸调 `decodeURIComponent`；`GET /api/requirements/%E0%A4%A` 返回 500 `URI malformed`（`probe6.mjs`）。
- **TDD**：`packages/server/test/validation.test.mjs` 追加 `K-11` 用例（非法编码 → 400 且 error 含 encoding），首跑按预期失败（`500 !== 400`）；实现：捕获 `decodeURIComponent` 异常并抛 `HttpError(400, 'Malformed URL encoding in requirement id')`。
- **深度探查记录**：核对 `Modals.tsx` 各弹窗表单状态生命周期，新登记 `K-13`（`SettingsModal` 仅在首次挂载用 `useState(settings)` 初始化、组件常驻，取消后重开/保存后仍显示旧值，与 B-03 同类）。
- **改动文件**：`packages/server/src/index.ts`, `packages/server/test/validation.test.mjs`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 98/98 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 11 · [K-12] `[体验修复]` 已决议卡片不可重复决议/提交（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`resolveGate` / `submitClarificationAnswers` 不校验卡片终态；`probe7.mjs` 实测同一 gate card 先 approved 再 rejected 被接受（阶段 design 而卡片 decision=rejected），同一澄清卡重复提交生成 2 条回复并覆盖答案。
- **TDD**：新增 `packages/core/src/__tests__/card-state.test.ts`（二次决议 / 二次提交均抛 `already` 错误，原决策、答案、回复条数保持不变），首跑按预期失败；实现：`resolveGate` 校验 `payload.decision === 'pending'`，`submitClarificationAnswers` 校验 `!payload.answered`。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/card-state.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 99/99 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿。

## K-Round 12 · [K-14] `[体验修复]` + 深度探查：中止后回调守卫（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`runDemoRelay` 仅在 `emitText` 逐字输出检查 abort，后续 callbacks 继续执行；`executeBatonRun` callbacks 无 abort 校验。`probe8.mjs`：lite 需求 `@研发` 运行 20ms 后 `interruptRun()` 返回 true，400ms 后 `stage=verify`、`baton=actor_reviewer`、`evidences=1`、出现 `handoff_card`，而状态为 `idle`。
- **TDD**：新增 `packages/core/src/__tests__/abort-safety.test.ts`（demo dev 运行中暂停后 stage 仍 build / baton dev / status idle / 0 evidence / 无 handoff_card / run=interrupted），首跑按预期失败（`expected 'verify' to be 'build'`）；实现：`executeBatonRun` 内 `assertRunActive()`，在所有变更型回调（`updateSpec` / `askClarification` / `checkAcItem` / `createSubtask` / `updateSubtask` / `spawnSubagent` / `attachEvidence` / `handoffBaton`）入口校验 `controller.signal.aborted`，已中止则抛出中止错误终止运行。
- **深度探查新发现**（`probe8.mjs`）：登记 `K-15`（`ExternalCliRuntime.run` 在已中止信号下仍 spawn 假 CLI 并完成任务，marker 文件被创建）。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/abort-safety.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 100/100 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿；`probe8.mjs` I 段输出 `stage=build baton=actor_dev status=idle evidences=0` 且无 handoff_card。

## K-Round 13 · [K-15] `[体验修复]` 外部 CLI Runtime 预中止信号不再 spawn（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`ExternalCliRuntime.run` 未在 spawn 前检查 `signal.aborted`，spawn 后才注册 abort 监听；`probe8.mjs` 预中止信号下假 `claude` 仍被执行（marker 创建）并 yield `done`。
- **TDD**：新增 `packages/core/src/__tests__/external-cli-abort.test.ts`（临时 PATH 放置假 `claude` 脚本，预中止信号运行后断言 chunks 为空且 marker 不存在），首跑失败于收到 CLI 输出；实现：`run()` 开头与 spawn 前各检查 `signal.aborted`，注册监听后再补一次 `if (signal.aborted) onAbort()`。
- **改动文件**：`packages/core/src/runtime/external-cli-runtime.ts`, `packages/core/src/__tests__/external-cli-abort.test.ts`, `BACKLOG.md`, `LOG.md`（代码与测试随 K-Round 14 提交 `2f622f2` 一并入库，因当轮误用 `git add -A`；台账在此补齐）。
- **验证**：`pnpm test`（core 101/101 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿；`probe8.mjs` J 段变为 `chunks: []`、`marker exists = false`。

## K-Round 14 · [K-09] `[体验修复]` 归档项不再计入未闭环缺陷/在办负载（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`ProjectBoardView.tsx:115` `openBugsCount`、`:500` 里程碑 `blockers`、`:142` 负载 `stage !== 'done'` 均把 `archived` 算在内，与发版说明/站会（Q-19 已排除 archived）口径不一致。
- **TDD**：新增 `packages/core/src/__tests__/backlog-metrics.test.ts`（含 archived bug / archived feature / done bug / 活跃 bug+feature 的集合，断言未闭环缺陷=1、在办负载=2），首跑按预期失败（函数不存在）；实现 `brigade-workflow.ts` 导出 `isActiveWorkItem()` / `isOpenBug()`，`ProjectBoardView` 3 处改用。
- **改动文件**：`packages/core/src/state-machine/brigade-workflow.ts`, `packages/desktop/src/renderer/src/components/ProjectBoardView.tsx`, `packages/core/src/__tests__/backlog-metrics.test.ts`, `docs/FEATURE_MAP.md`（M-02 接口清单补两个共享纯函数）, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 103/103 + server 11/11）、`pnpm typecheck`（含 desktop）、`pnpm build` 全绿。**未做**：当前 shell 无法拉起 Electron 界面，看板徽标/里程碑阻断/负载 UI 仅由共享函数单测与类型/构建检查覆盖，未做肉眼走查。

## K-Round 15 · [K-13] `[体验修复]` 设置弹窗打开时同步最新 settings（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`SettingsModal`（`Modals.tsx:853-862`）用 `useState<AppSettings>(settings)` 仅首次挂载初始化，组件常驻挂载；取消后重开仍展示未保存输入，保存后父级 settings 更新也不刷新表单（与 B-03 同类）。
- **实现**：新增 `useEffect(() => { if (open) setForm(settings); }, [open, settings])`，每次打开弹窗重置为最新已保存设置。
- **改动文件**：`packages/desktop/src/renderer/src/components/Modals.tsx`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 103/103 + server 11/11）、`pnpm typecheck`（含 desktop）、`pnpm build` 全绿。**未做**：桌面端无自动化测试框架（GAP-05），当前 shell 无法拉起 Electron 界面，弹窗交互未做肉眼走查；改动仅为受控表单状态同步，由类型检查/构建覆盖。

## K-Round 16 · [K-16] `[体验修复]` 手动改阶段/归档先中断在途运行（协作分支 `iter/agent-kite-20261216`，2026-12-16）
- **问题证据**：`updateRequirementMeta` 不调用 `interruptRun`；`probe10.mjs` 实测运行中归档返回 `stage=archived, status=running`，450ms 后旧 run 仍挂载了 1 条证据才被写成 idle。
- **TDD**：新增 `packages/core/src/__tests__/stage-override.test.ts`（运行中归档：返回即 `status=idle`，旧 run 收尾后 `evidences=0` 且无 handoff_card），首跑按预期失败（`expected 'running' to be 'idle'`）；实现：`updateRequirementMeta` 在 `patch.stage` 且与当前阶段不同时先 `interruptRun(requirementId)`（结合 K-14 中止守卫，旧 run 后续回调被拦截）。
- **台账修正**：K-13 的 BACKLOG 状态补记为 `已完成`；K-15 的 LOG 记录补齐（其代码/测试随 `2f622f2` 入库）。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/stage-override.test.ts`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm test`（core 104/104 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿；`probe10.mjs` 输出 `archived idle baton null ... evidences= 0`。

## Harness 升级一期 · MCP 真实接入 + Skills 渐进披露 + Custom Agents（分支 `iter/harness-phase1`，2026-12-16）
- **Spec**：`docs/HARNESS_UPGRADE_SPEC.md`（完成计划清单已全部置为 [x]，附实施结果）。
- **H1-1 MCP**：`skills-memory.ts` 区分 `loadWorkspaceMcpConfigs`（含 env/headers）与脱敏 `loadWorkspaceMcpServers`；新增 `runtime/mcp-client.ts`（JSON-RPC 2.0：stdio 换行报文 + HTTP POST JSON/SSE + `mcp-session-id`，15s 超时，`close()` 清理子进程）；`buildMcpRuntimeTools` 按 `mcp` / `mcp:<server>` / `mcp__server__tool` 白名单生成 `mcp__<server>__<tool>`，单 server 失败隔离；`NativeRuntime.run` 与 `runIsolatedSubagent` 真实 Provider 分支合并且 `finally` 关闭；`resolveSubagentTools` 透传父级 mcp 授权（readOnly 子智能体不获得）；默认角色与角色编辑 UI 增加 `mcp`。
- **H1-2 Skills**：`skills-memory.ts` 支持 `.kite/skills` / `.claude/skills` / `.agents/skills`、`<dir>/SKILL.md` 目录 + 资源清单（深度 ≤2/最多 20）、frontmatter name/description、`parseFrontmatter`、`findWorkspaceSkill`、`readSkillFile`；`context-compiler` 技能段落改为索引；`tools.ts` 增加恒暴露只读 `read_skill`（资源读取走 `resolveSafePath`）。
- **H1-3 Custom Agents**：新增 `runtime/agent-profiles.ts`；`buildSystemPrompt` 注入专家目录；`resolveSubagentTools(parent, readOnly, profileTools?)` 交集收窄；`buildSubagentActorContext` 供 `runIsolatedSubagent` 使用自定义提示词/工具。
- **测试**：新增 `mcp-client.test.ts`(5)、`skills-progressive.test.ts`(3)、`custom-agents.test.ts`(5)；
- **验证**：`pnpm test`（core 117/117 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿。
- **未做**：Electron 界面肉眼走查（仅角色工具选项数组改动）；Demo 模式不连接 MCP（保持零 Key 与现有测试）；Hooks/Plugins/OS 沙箱/细粒度 ask 审批属后续波次。

## Harness 升级一期 · 审查返工（分支 `iter/harness-phase1`，2026-12-16）
- **审查意见逐条整改**：
  1. `buildMcpRuntimeTools` 先 `hasAnyMcpGrant` 预检（无授权直接空返回，不加载/不 spawn）；`isMcpServerAllowed` 按 server 预过滤；已授权 server 用 `Promise.allSettled` 并行连接；过滤后 0 工具立即 `close()` 且不计入 `servers`。
  2. `presets/roles.ts` 只读默认角色（产品/架构/评审）移除 `mcp`，仅 `actor_dev` 保留，其余由用户在角色编辑中显式勾选。
  3. `McpStdioClient` 支持 `cwd`（Worktree 路径）与 `timeoutMs`（`createMcpClient(config, { cwd, timeoutMs })` 透传）；stdout 缓冲上限 1MB；`connect()` 失败自清理子进程；`McpHttpClient` 同样接收 `timeoutMs`。
  4. `buildMcpRuntimeTools` 返回 `errors: Array<{ server, message }>`；`types.ts` 增加 `RuntimeToolCallbacks.reportNotice?`，`orchestrator` 实现为 `[MCP]` 流转日志，`NativeRuntime.run` / `runIsolatedSubagent` 透出全部 errors（`mcp-notice.test.ts` 用本地 mock 模型走通真实 Provider 流程并断言日志）。
  5. 信任边界：执行期仅信任 `.kite/mcp.json`；`.mcp.json` 仅发现/展示，不出现在执行路径，命中时记入 `errors` 并提示需在 `.kite/mcp.json` 显式声明（新增单测 `does not auto-execute stdio servers discovered only in .mcp.json`）。
  6. 记录已知限制：每次 `run()` 冷启动连接/关闭 MCP，未做跨 run 连接池复用。
- **测试**：`mcp-client.test.ts` 扩至 10 例（新增默认角色权限、挂起超时 + 子进程清理、无授权不连接、`.mcp.json` 不执行、0 工具关闭），新增 `mcp-notice.test.ts`（1）；
- **验证**：`pnpm test`（core 123/123 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿。
