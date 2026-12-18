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

---

## W-Round 1 · [W-01] `[体验修复]` + 调研飞轮 R-W01：命令策略补齐「丢弃未提交工作」类 git 操作（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **分支隔离**：开工时发现主工作树已被另一 Agent 占用（`iter/agent-kite-20261216`，22:53 创建并 checkout），按任务书改用 `git worktree add /Users/gavin/Documents/Fosun-AI/kite-iter-wb -b iter/autonomous-workbuddy main` 独立目录作业；条目编号用 `W-` / `R-W`，避开 `B-` / `Q-` / `K-`。
- **基线**：worktree 内 `pnpm build` → `pnpm test`（core 84/84 + server 10/10）、`pnpm typecheck` 全绿。
- **调研飞轮**：R-W01（Claude Code 官方把 `reset --hard` / `checkout -- .` / `restore .` / `clean -fd` / `stash drop` / `stash clear` 归为同一「丢弃未提交改动」类；工作区沙箱对这一类结构性无效；auto-mode 分类器漏报率 17%；`branch -D` 会连带删除分支 reflog；stash 全仓库共享）。沉淀至 `docs/RESEARCH.md`，拆出 `W-01` 与 `W-06`。
- **问题证据**：探针 `/tmp/wb-probe/p1.mjs` 实测 6 条丢弃类命令判 `caution` 放行，`git branch -D feature-x` 判 **`safe`**；`/tmp/wb-git` 实测可在 worktree 内 `Deleted branch req/other-work`（删掉另一个需求的分支）。产品自身 `rollbackWorktree()` 用的就是 `git checkout -- .` + `git clean -fd`，策略只拦了后一半。
- **TDD**：先在 `sandbox-safety.test.ts` 新增 3 组用例（16 条必拦 + 8 条必须保持放行 + safe 分级），首跑 **16 条按预期失败**、2 条「保持放行」用例已通过（证明不会误伤）；再改 `tool-policy.ts`。
- **实现**：`git` 分支新增 `checkout` / `restore` / `switch` / `stash` / `branch` 判定，新增 `hasLongFlag()` 与 `WHOLE_TREE_PATHSPECS`（`.` `:` `:/` `*` `./*` `./` `:(top)`）。粒度按行业共识：只拦整树丢弃；单文件/子目录回滚、`git restore --staged .`（只动 index）、`git branch -d`（git 拒绝删未合并分支）、`git stash list/pop/apply`、`git checkout -b`、普通 `git checkout <branch>` 全部保持放行。刻意不照搬 Claude Code 的逐条 Bash 前缀规则——Kite 的 `evaluateSegment` 已覆盖 `git -C` 前缀、包装器剥离与 `sh -c` 递归。
- **改动文件**：`packages/core/src/runtime/tool-policy.ts`（+38）、`packages/core/src/__tests__/sandbox-safety.test.ts`（+49）、`docs/RESEARCH.md`、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **102/102** + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；探针复跑 7 条全部转为 `dangerous`。未改动任何既有测试。
- **未做**：`git worktree remove --force` 跨需求破坏（`W-06`）与外部 CLI 暂停失效（`W-05`）已附证据登记，留作后续轮次以控制单轮改动面。

## W-Round 2 · [W-02] `[体验修复]` 上下文预算口径与实际送入模型的上下文不符（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **问题证据**：探针 `/tmp/wb-probe/p5.mjs` 双向复现。**多算**：100 条 × 500 字符会话，旧口径 `historyChars=50000 / usageRatio=1`（界面胶囊显示 100%），而 `ContextCompiler` 实际只送 newest 24 条、对话封顶 14000 字符（真实 12000）。**漏算**：8 技能 × 3000 + 账本 4000 = 28203 字符的每次必注入内容在 `totalChars` 中零计入，空会话也报 `healthy`。
- **先核实再动手**：`droppedMessages > 0 → compact_recommended` 虽会让 25 条极短消息的会话报红，但 `runtime.test.ts` 的 B-09 既有断言依赖该语义，属既有设计而非缺陷，**未改动**；本轮只修测量口径。
- **TDD**：先在 `routing-rules.test.ts` 新增 4 个用例（不统计永不发送的历史 / 单条超长消息封顶 / 固定注入段落计入 / 保留折叠信号），首跑 2 条按预期失败（`expected 50000 to be <= 14000`、`expected undefined to be 28000`）。
- **实现**：`estimateContextBudget` 镜像 `ContextCompiler`（newest `maxRecentMessages` 条、每条 2000 字符、对话总量封顶 `maxDialogueChars`），新增可选 `pinnedChars` / `maxRecentMessages` 形参；`context-compiler.ts` 抽出 `collectPinnedSections()` 供 `buildSystemPrompt` 与预算统计**共用**（消除口径漂移风险），新增导出 `measurePinnedContextChars(ctx)`；`ContextBudgetEstimate` 增加 `pinnedChars` 字段。
- **改动文件**：`packages/core/src/state-machine/relay-rules.ts`、`packages/core/src/runtime/context-compiler.ts`、`packages/core/src/types.ts`、`packages/core/src/__tests__/routing-rules.test.ts`、`packages/desktop/src/renderer/src/App.tsx`（胶囊 tooltip 如实标注未计入项）、`docs/FEATURE_MAP.md`（对外接口变更，M-02 / M-04）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **106/106** + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；探针复跑 100 条会话由 100% → 60%，空会话 + 满技能库由 `healthy` → `compact_recommended`。
- **未做**：渲染层拿不到技能库/账本/MCP 体积（Node 侧 fs），`pinnedChars` 在界面恒为 0，已在 tooltip 如实标注并登记为 `W-07`（需扩 IPC 契约，单独一轮）。

## W-Round 3 · [W-03] `[体验修复]` 经验账本静默截断与跨需求召回失效（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **问题证据**：探针 `/tmp/wb-probe/p2.mjs` 复现 12 条经验 / 4181 字符时，`loadProjectMemory` 的 `slice(-4000)` 只留 11 条，`LESSON-01` 对提示词注入与 `recallRelatedHistory` **同时不可见**（后者复用同一个被截断的返回值扫描 `## ` 标题），且注入文本首行是行中间残片 `xxxx...`。
- **TDD**：新建 `packages/core/src/__tests__/memory-ledger.test.ts`（小账本不变 / 不注入行中残片 / 明确告知省略 / 全量 header 扫描 / 最旧经验可召回 / 通用词下最新优先），首跑 4 条按预期失败（`expected 'xxxx…' not to match /^x+$/`、`listProjectMemoryHeaders is not a function`、`expected false to be true`）。
- **实现**：`loadProjectMemory` 截断对齐到条目边界（`\n## `，无边界则退到行首）并前置「共 N 字符，已省略较早的 M 字符」说明；新增导出 `listProjectMemoryHeaders(repoRoot)` 从完整文件读全部标题，`recallRelatedHistory` 改用它。
- **自查发现并修掉的自身回归**：改为全量扫描后，若仍按文件顺序取前 5，长账本会被**旧条目挤占**，最新的相关经验反而召不回来（探针 `p6.mjs` 暴露）。已改为最新优先遍历并补单测锁定。
- **改动文件**：`packages/core/src/runtime/skills-memory.ts`、`packages/core/src/orchestrator.ts`、`packages/core/src/__tests__/memory-ledger.test.ts`（新增）、`docs/FEATURE_MAP.md`（M-04 新增导出）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **112/112** + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；探针复跑 header 扫描 12/12（注入窗口仍 11 条），单测验证最旧经验可被召回、通用词场景最新条目优先。
- **未做**：召回仍无相关性排序（命中 token 数不参与排序），精确匹配可能被通用词条目挤出，已登记为 `W-08`。

## W-Round 4 · [W-05] `[体验修复]` + 调研飞轮 R-W02：暂停外部 CLI 运行真正停止进程树（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **调研飞轮**（每 3 轮触发）：R-W02（Node 官方：`child.kill()` 只作用于直接子进程、信号不保证终止、`spawn` 的 `signal` 选项；进程组方案 `detached` + `process.kill(-pid)`）。本机探针 `p7.mjs` 额外确认 `spawn({signal})` 对**已 aborted** 的信号依然生效，`p8.mjs` 确认 `child.kill()` 会留下存活的孙进程而进程组信号不会。
- **问题证据**：① `AbortSignal` 对已 aborted 状态新增的监听器不会触发，而 `executeBatonRun` 在注册 controller 后还要 `await captureCheckpoint`，此窗口内点暂停即落入不可中断状态；② 绑定外部 CLI 的角色会派生 shell 工具 / 子智能体，`child.kill('SIGTERM')` 只杀 CLI 本体，**工具子进程继续在 worktree 里写文件**，「暂停」在事实层面失效。
- **TDD**：新建 `packages/core/src/__tests__/external-cli-abort.test.ts`，用假 `claude`（`PATH` 注入）跑两个真实进程场景；首跑两条均失败于 `run did not stop within 8000ms`（不是超时噪声，是「运行压根没停」）。
- **实现**：`spawn` 传 `{ signal }` + `detached: true`；新增 `killGroup()` 用 `process.kill(-pid, sig)` 杀整棵进程树；SIGTERM 后 3 秒升级 SIGKILL（`unref` 定时器，不占事件循环）；`AbortError` 不再被当成运行失败；中断后停止转发输出但**仍等进程树真正退出**——`interruptAllRunsAndWait()` 依赖该保证才能安全关库。
- **改动文件**：`packages/core/src/runtime/external-cli-runtime.ts`（+32/-4）、`packages/core/src/__tests__/external-cli-abort.test.ts`（新增）、`docs/RESEARCH.md`、`BACKLOG.md`、`LOG.md`。对外接口未变，`docs/FEATURE_MAP.md` 按规则无需更新。
- **验证**：`pnpm test`（core **114/114** + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；两条新用例修复后 832ms 通过，并断言孙进程已死。
- **已知代价（如实记录）**：`detached: true` 下若 Kite 异常崩溃且未走 abort 路径，CLI 进程组会存活到自然结束。取舍理由与影响已写入 R-W02。

## W-Round 5 · [W-04] `[体验修复]` Sync Server 畸形 percent-encoding 返回 500（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **问题证据**：探针 `/tmp/wb-probe/p3.mjs` 实测 `GET /api/requirements/%`、`/%E0%A4%A`、`/REQ-1%zz` 全部 `500 {"error":"URI malformed"}`——`requireRequirement` 的 `decodeURIComponent` 抛 `URIError`，被兜底 catch 当成服务端故障，并把 Node 内部错误文案直接回给客户端。
- **TDD**：新增 `packages/server/test/encoding.test.mjs`（4 种畸形转义 × detail/messages/spec 三条路由，外加「合法但未知仍为 404」的反向断言），登记进 `packages/server/package.json` 的 `test` 脚本；首跑 `expected 400 / actual 500`。
- **实现**：`requireRequirement` 用 try/catch 包住 `decodeURIComponent`，返回 `400 Malformed percent-encoding in requirement id`，不外泄内部文案。三条路由共用该函数，一处修复全覆盖。
- **改动文件**：`packages/server/src/index.ts`（+8/-1）、`packages/server/package.json`（test 脚本登记新文件）、`packages/server/test/encoding.test.mjs`（新增）、`BACKLOG.md`、`LOG.md`。HTTP 路由契约未变，`docs/FEATURE_MAP.md` 按规则无需更新。
- **验证**：`pnpm test`（core 114/114 + server **11/11**）、`pnpm typecheck`、`pnpm build` 全绿。

## W-Round 6 · [W-10] `[体验修复]` + 调研飞轮 R-W03：SSE 扇出背压与慢客户端丢弃（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **调研飞轮**：R-W03（`res.write()` 返回 false 即背压信号、忽略会 OOM；openclaw `#127368` 同类真实缺陷报告及其「关闭落后连接 + EventSource 重连拉有界快照」的修复建议；`await drain` 路线要求上游可暂停）。
- **先证伪再动手**：原本怀疑「SSE 客户端断开后继续运行会崩溃」与「close() 时写已结束的响应会抛错」，两个假设经探针 `p9.mjs` / `p10.mjs` 实测**均不成立**（`req.on('close')` 已清理断连客户端），因此没有据此改动。真正的缺陷是背压。
- **问题证据**：扇出在 `orchestrator.onEvent()` 同步监听器里完全忽略 `client.write()` 返回值。探针 `p12.mjs` 把**服务端放进独立进程**（第一版把客户端缓冲算进了服务端，已修正）实测：20k token delta + 一个从不读取的订阅者 → 服务端 RSS **108.5 → 207.7 MB（+99 MB）**；`p13.mjs` 无订阅者基线 +58.5 MB，即 SSE 扇出贡献约 +40 MB。
- **TDD**：新增 `packages/server/test/sse-backpressure.test.mjs`（注入 20k delta 的假 runtime；一个从不读取的订阅者 + 一个正常读取的订阅者），登记进 `test` 脚本；首跑 `expected true / actual false`（服务端从不放弃慢客户端）。
- **实现**：新增 `MAX_CLIENT_BUFFER_BYTES = 4MB`，按单连接 `writableLength` 判定——超限先跳过 `text_delta`（高频非持久状态，完整文本仍由 `message_created` 送达），仍跟不上则关闭连接（可经 REST 重新同步）；顺带清理 `writableEnded`/`destroyed` 连接。**刻意不采用 `await drain`**：扇出是同步监听器，等 drain 会把背压反向传导到 Agent 运行主循环，让一个卡住的订阅者拖慢真实运行。
- **改动文件**：`packages/server/src/index.ts`（+17）、`packages/server/package.json`（登记新测试）、`packages/server/test/sse-backpressure.test.mjs`（新增）、`docs/RESEARCH.md`、`docs/FEATURE_MAP.md`（M-09 记录 SSE 投递语义变更）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core 114/114 + server **12/12**）、`pnpm typecheck`、`pnpm build` 全绿；断言「跟得上的订阅者仍能收到 text_delta」，证明能力未被移除。
- **如实记录**：修复后同场景 SSE 归因增长由约 +40 MB 降至约 +17 MB，残余为内核 socket 缓冲（`writableLength` 观测不到），不宣称内存完全有界；基线 +58.5 MB 的主要来源（`accumulatedText` 无上限累积）已登记为 `W-09`。

## W-Round 7 · [W-06] `[体验修复]` 拦截 `git worktree remove --force` 跨需求破坏（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **选题依据**：W-01 轮刻意留下的同危害类条目（worktree 是每需求共享的仓库级资源，Agent 可删掉别的需求正在进行的工作）。
- **问题证据**：探针 `p1.mjs` 实测 `git worktree remove --force .relay-worktrees/req-1` 判 `caution` 放行——`tool-policy.ts` 的 `git` 分支只覆盖 push / clean / reset / checkout / restore / switch / stash / branch，没有 `worktree`。
- **TDD**：先加 2 个用例（3 条必拦 + 4 条必须保持放行），首跑 `expected 'caution' to be 'dangerous'`。**自查修正**：初版断言 `git worktree list` 应为 `safe`，这是本轮不该做的「扩大 safe 白名单」，已改为只断言 `allowed`，把口径收回到「拦截破坏性操作」这一件事。
- **实现**：`git worktree remove` 仅在带 `-f` / `--force` 时判 `dangerous`；普通 `remove`（git 会拒绝删除脏工作区）、`prune`、`add` 保持放行。
- **改动文件**：`packages/core/src/runtime/tool-policy.ts`（+5）、`packages/core/src/__tests__/sandbox-safety.test.ts`（+24）、`BACKLOG.md`、`LOG.md`。对外接口未变，`docs/FEATURE_MAP.md` 按规则无需更新。
- **验证**：`pnpm test`（core **116/116** + server 12/12）、`pnpm typecheck`、`pnpm build` 全绿。

## W-Round 8 · [W-09] `[体验修复]` 单次运行落库的群消息体积设上限（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **选题依据**：W-Round 6 的「无订阅者基线仍 +58.5 MB」把根因指向 `executeBatonRun` 的无上限字符串累加，已登记为 `W-09`。
- **问题证据**：探针 `p14.mjs`（向真实 `executeBatonRun` 注入假 runtime，20k × 180 字节 delta）实测落库 `text` 消息 `chars=3600000 / syncToIm=true`，单条群消息 3.6 MB；渲染侧 `MessageCards.tsx` 把 `content` 原样放进 `whitespace-pre-wrap` 容器，无上限。
- **刻意拒绝的方案（附实测）**：BACKLOG 原写「或按段落拆成多条消息」。探针 `p15.mjs` 证明拆分更糟：同一份文本单条时 `historyChars=3400 / ratio=0.170`，拆成 20 条后 `historyChars=14000 / ratio=0.700`，且 `ContextCompiler` 的 `.slice(-24)` 窗口只剩 4 个槽位给历史（10 条历史被挤掉 6 条）。拆分会把一次运行的输出吃满整个对话预算并驱逐真实对话，故只保留「单条 + 截断注明」方案。
- **TDD**：新增 `packages/core/src/__tests__/run-text-buffer.test.ts`（7 个纯函数用例 + 1 个走真实 `executeBatonRun` 的集成用例），首跑因 `../runtime/run-text-buffer.js` 不存在而失败。
- **实现**：新增 `packages/core/src/runtime/run-text-buffer.ts` —— `createBoundedRunText(maxChars = MAX_PERSISTED_RUN_TEXT_CHARS = 20000)`，内存中只保留开头 `ceil(max/2)` 与结尾 `floor(max/2)` 字符（运行期内存同样有界），溢出计入 `elidedChars`；`toString()` 未溢出时原样返回，溢出时插入一行「共输出 N 字符，已省略中间 M 字符，仅保留开头与结尾」。`orchestrator.ts` 由 `accumulatedText += chunk.text` 改为 `runText.append(chunk.text)`，落库用 `runText.toString().trim()`。**SSE `text_delta` 仍按原始分片全量广播**，实时流与落库体积解耦。`maxChars < 200` 或非有限数抛 `RangeError`。
- **改动文件**：`packages/core/src/runtime/run-text-buffer.ts`（新增 79 行）、`packages/core/src/orchestrator.ts`（+5/-4）、`packages/core/src/__tests__/run-text-buffer.test.ts`（新增）、`docs/FEATURE_MAP.md`（M-03 记录运行输出落库语义）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **124/124** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；探针 `p14.mjs` 复跑：单条落库消息 `3600000 → 20053` 字符，进程 `heapUsed` 22.5 → 16.6 MB。
- **本轮新登记**：`W-11` —— 探针 `p16.mjs` 实测 `read_file` 显式传 `startLine/endLine` 时单次返回 29 MB，该 `chunk.result` 被原样写进一条 `tool_trace` 的 `payload_json` 并作为单个 SSE 事件广播。留待后续轮次。
- **调研飞轮排期说明**：外部调研已在 W-Round 1 / 4 / 6 完成（R-W01 / R-W02 / R-W03），本轮不触发；下一次排在 W-Round 9，把 6 → 9 → 12 的三节奏接回来。

## W-Round 9 · [W-11] `[体验修复]` + 调研飞轮 R-W04：`read_file` 返回体积设三重上限（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **调研飞轮 R-W04**（`docs/RESEARCH.md`）：Claude Code 官方 tools-reference 的输出上限（成功 inline ~30,000 字符 / 失败 ~10,000 且为 head-and-tail 摘录 / 超 5 GB 直接 kill；`BASH_MAX_OUTPUT_LENGTH` 只调回读窗口、`bashOutputMaxChars` 才调 inline）、第三方插件 tokenbrake 的「前 40 行 + 后 40 行 + 中间 20 行含 error/warning」与「Read 无 offset/limit 且 > 60 KB 时改写为 `limit: 300`」、agent-blueprint 把「存储」与「给模型看」分成两层并用 `max_tool_result_chars` 做 head+tail+omitted marker、LangGraph 官方的 trim / delete / summarize 三分法。
- **选题依据**：W-Round 8 顺带发现的 `read_file` 显式行区间无上限（探针 `p16.mjs` 单次 28.1 MB）。R-W04 确认这同时打穿「模型上下文（每轮重发）/ DB 行 / 单个 SSE 事件」三层，且 Kite 的 `tool_trace` 不进模型历史——因此修复点选在**工具返回值本身**而不是落库侧。
- **TDD**：新增 `packages/core/src/__tests__/read-file-bounds.test.ts`（7 用例），首跑 6/6 失败（`truncated` 为 `undefined`、单行返回 1,000,000 字符）。
- **实现**：`read_file` 三重上限并导出常量 —— `MAX_READ_FILE_LINES = 2000`（对齐 Claude Code Read）、`MAX_READ_FILE_LINE_CHARS = 2000`（超长单行截断并标注）、`MAX_READ_FILE_CHARS = 100000`（总预算）。返回体新增 `startLine / endLine / truncated / nextStartLine / note?`，超限给出可续读行号让模型分页。
- **自查修正（两处）**：① 首版把总预算设成 20,000，探针复跑发现**默认 300 行调用被字符预算咬掉**（`20889 → 20259`），等于悄悄改变了默认路径；放宽到 100,000 后默认调用恢复 `chars=20889` 不变，并补了一条「整读 2000 行源码不被截断」的回归用例。② 测试初版断言 `endLine: 20` 返回 10 行，实测 11 行——`endLine` 历史上就是「不含」的切片语义，本轮只限制可达范围、不重新定义参数，已把断言改为 11 并在测试里写明原因。
- **刻意不做**：不做 LLM 摘要（agent-blueprint 明确 not implemented；LangGraph 官方也指出摘要会多一次模型调用且可能丢事实，而 Kite 的工具结果是给人看的证据）；不引入「存文件 + 返回路径」（会改变 `tool_trace` 的取证语义与清理责任，属跨模块改动）；不采用 `keep_recent_tool_results` 的 sha256 stub（Kite 的 `tool_trace` 不进模型上下文，做「给模型看的压缩」无收益）。
- **改动文件**：`packages/core/src/runtime/tools.ts`（+40/-6）、`packages/core/src/__tests__/read-file-bounds.test.ts`（新增）、`docs/RESEARCH.md`（R-W04）、`docs/FEATURE_MAP.md`（M-06 记录工具返回体积契约与已知缺口）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **131/131** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；探针 `p16.mjs` 复跑：显式大区间 `29088889 → 101413` 字符（约 287 倍）。
- **本轮新登记**：`W-12` —— 探针 `p17.mjs`（假 runtime yield 28 MB `tool_result`）实测仍可落库 `payload_json=28.0 MB`、`heapUsed` 94.3 MB，即 orchestrator 侧没有通用兜底、体积上限只靠逐个工具自律。

## W-Round 10 · [W-12] `[体验修复]` `tool_result` 落库与广播的通用体积兜底（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **选题依据**：W-Round 9 修的是 `read_file` 一个工具，但 `p17.mjs` 证明 orchestrator 侧对任何 `chunk.result` 都不设防——上限只靠逐个工具自律，新增工具或第三方 runtime 即可绕过。
- **TDD**：新增 `packages/core/src/__tests__/tool-result-bound.test.ts`（4 个纯函数用例 + 1 个走真实 `executeBatonRun` 的集成用例），首跑因 `../runtime/tool-result-bound.js` 不存在而失败。
- **实现**：新增 `packages/core/src/runtime/tool-result-bound.ts` —— `boundToolResult(result, maxChars = MAX_TOOL_RESULT_CHARS = 200000)`。先 `JSON.stringify` 测长（上限刻意高于最大的合法工具输出 `read_file` 的 10 万字符）；超限替换为 `{ __truncated, originalChars, note, preview }`，`preview` 保留序列化文本的开头与结尾并注明省略字数。三条刻意约束：① **stub 序列化后不比原文小则原样返回**（标记比被标记的东西还大毫无意义）；② **不可序列化的结果（循环引用）不再抛出**，改为 `__unserializable` stub——旧实现里这类结果会让 `createMessage` 抛错并把整场运行判为失败；③ tool-call / tool-result 配对不变，只改内容。`executeBatonRun` 对 **SSE 事件与 `tool_trace` 落库**同时使用该有界值。
- **改动文件**：`packages/core/src/runtime/tool-result-bound.ts`（新增 45 行）、`packages/core/src/orchestrator.ts`（+5/-2）、`packages/core/src/__tests__/tool-result-bound.test.ts`（新增）、`docs/FEATURE_MAP.md`（M-03 记录工具结果落库语义、M-06 已知缺口改写）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **136/136** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；探针 `p17.mjs` 复跑：`payload_json` **28.0 MB → 0.2 MB**；`p16.mjs` 复跑确认 W-11 未回归（默认调用仍 `chars=20889`、显式大区间仍 `101413`）。
- **如实记录**：`heapUsed` 仅由 94.3 MB 降到 69.1 MB —— 兜底只能约束落库与广播，运行时自己已构造出的 28 MB 字符串仍在堆里，**不宣称运行期内存有界**。

## W-Round 11 · [W-08] `[体验修复]` 经验召回按命中数排序（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **选题依据**：W-Round 3 修好「旧经验被静默截断」后留下的同源缺陷——召回窗口里看到的都是经验，但**看到哪几条**仍由「是否命中任一 token」决定，命中数不参与排序。
- **TDD**：在 `memory-ledger.test.ts` 新增 `W-08 experience recall ranks by relevance` 三条用例，首跑 `expected '项目经验账本：[2026-12-16] LESSON-12 经验标题 (by probe)' to contain 'LESSON-01'`（精确匹配的最旧条目被 5 条上限挤出）。另两条守护用例首跑即通过，用于锁定「并列仍取最新」与「无 token 仍全量返回」不被排序改坏。
- **实现**：抽出 `scoreHay(hay)` 统计命中 token 数。经验账本标题改为「命中数降序 → 并列取最新 → 截到 `5 - hits.length` 条」；历史需求扫描同样改为按命中数排序后取前 3（原先按 DB 顺序撞满 3 条就 `break`，属同一缺陷）。**两处口径差异刻意保留**：账本在无任何 token 时仍返回全部，历史需求在无 token 时仍不返回（原 `tokens.some` 对空数组为 `false`）——本轮只加排序，不改既有筛选语义。
- **改动文件**：`packages/core/src/orchestrator.ts`（+17/-14）、`packages/core/src/__tests__/memory-ledger.test.ts`（+68）、`BACKLOG.md`、`LOG.md`。对外接口与返回格式未变，`docs/FEATURE_MAP.md` 按规则无需更新。
- **验证**：`pnpm test`（core **139/139** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿。

## W-Round 12 · [W-07] `[体验修复]` + 调研飞轮 R-W05：桌面端胶囊计入固定注入段落（协作分支 `iter/autonomous-workbuddy`，2026-12-16）

- **调研飞轮 R-W05**（`docs/RESEARCH.md`）：Claude Code `/context` 按类别拆解（system prompt / system tools 含 deferred / MCP tools / custom agents / skills / memory files / messages / free space / autocompact buffer），官方定位是「先确认固定注入到底有没有加载」；真实输出显示空会话就有 `Skills 9.7k (1.0%)`，即「装了的技能在第一条消息之前就占掉约 1 万 token」；结构性观察是**固定开销静态、只有 Messages 在长**。同一来源还提到「the file-read tool stops at 25,000 tokens per read」——按 4 字符/token 约 10 万字符，与 W-11 独立选定的 `MAX_READ_FILE_CHARS = 100000` 同量级（**事后印证**，定值时未参考该文档）。
- **选题依据**：BACKLOG 中最后一条可执行项。根因是渲染进程没有 fs 权限、读不到 `.kite/*`，所以只能在 Node 侧编译时测量。
- **TDD**：新增 `packages/core/src/__tests__/context-budget.test.ts`（2 用例），首跑 `orch.getLastContextBudget is not a function`。
- **实现**：① `orchestrator.ts` 新增 `lastContextBudgets` Map，在 `compileRunContext` 后写入 `ctx.budget`，暴露 `getLastContextBudget(requirementId)`——**内存态、不持久化**，重启后回到「未运行过」的诚实状态；② `main/index.ts` 新增 `relay:getContextBudget`；③ `preload/index.ts` 的 `RelayDesktopApi` 增加 `getContextBudget` 并导入 `ContextBudgetEstimate`；④ `App.tsx` 新增 `pinnedChars` / `pinnedKnown`，在切换需求与 `run_started` 时拉取（预算在运行开始时编译），胶囊改为 `estimateContextBudget(specs[0], messages, undefined, undefined, pinnedChars)`。
- **如实呈现**：tooltip 分两种状态——运行过写「固定注入段落（技能库 / 经验账本 / MCP 清单）N 字符，取自最近一次 Agent 运行」；未运行过写「该需求尚未运行过……暂按 0 计」，不显示看似健康的百分比。
- **刻意不做**：不做 `/context` 式的按类别 / per-item 拆分（需 per-item 明细与独立入口，超出本轮切口）；不做 deferred tools（Kite 的 MCP 只注入服务清单、不含工具描述，本就没有这块开销）。
- **改动文件**：`packages/core/src/orchestrator.ts`（+12）、`packages/core/src/__tests__/context-budget.test.ts`（新增）、`packages/desktop/src/main/index.ts`（+5）、`packages/desktop/src/preload/index.ts`（+3）、`packages/desktop/src/renderer/src/App.tsx`（+30/-6）、`docs/RESEARCH.md`（R-W05）、`docs/FEATURE_MAP.md`（M-03 / M-10 / M-11）、`BACKLOG.md`、`LOG.md`。
- **验证**：`pnpm test`（core **141/141** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿。


---

## U-Round 1 · [U-01] `[体验修复]` + 战略调研飞轮 R-U01 / R-U02 / R-U03（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研飞轮**：结合本机真实环境（`/Applications/Qoder*.app`、`Trae CN.app`、`WorkBuddy.app`、`claude`、`codex`、`git 2.54.0`）与源码取证，完成 `R-U01`（国内主流 Harness 首分钟直出与输入人体工学）、`R-U02`（Repo Map 与写时内存语法诊断）、`R-U03`（多 Worktree 并行调度台与非破坏性合并预检）三项调研并写入 `docs/RESEARCH.md`，拆解 `U-01 ~ U-10` 登记至 `BACKLOG.md`。
- **问题证据**：① `WorktreeManager.ensureWorktree` 未先执行 `git worktree prune`，旧工作树目录被外力删除后重建同分支直接抛 `already used by worktree`；② `.gitignore` 与 `excludeFromStatus` 漏排除 `.kite/traces/`，导致 `RunTraceRecorder` 产生的 `.jsonl` 污染仓库 `git status`。
- **TDD 实现**：先写 `packages/core/src/__tests__/worktree-hygiene.test.ts`（2 用例），首跑 2/2 按预期失败；在 `.gitignore` 追加 `.kite/traces/`，在 `ensureWorktree` 增加 `excludeFromStatus(repoPath, '.kite/traces/')` 与 `git worktree prune`。
- **改动文件**：`.gitignore`, `packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/__tests__/worktree-hygiene.test.ts`, `docs/RESEARCH.md`, `BACKLOG.md`, `BLOCKED.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 217/217 + server 18/18 + eval 1/1 + desktop 13/13）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 2 · [U-02] `[可用性跃迁]` 默认极速直出（Direct Mode）与 `⌘K` 一句话极速开工（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U01（国内主流 Harness 默认入口均为单主 Agent 极速直出，规格流为复杂需求 Opt-in）。
- **问题证据**：`Modals.tsx:292` 默认 `workflowTier = 'auto'` 把普通研发需求推入 4 角色全流程，且 `prompt` 留空提交时未落库人类首条消息；缺少免填表的一句话极速开工入口。
- **TDD 实现**：先写 `packages/desktop/src/renderer/src/components/__tests__/DirectModeCreation.test.tsx`（3 用例），首跑 3/3 按预期失败；修改 `NewRequirementModal` 默认选中 `'lite'`（极速直出）、留空描述自动以标题作为 `initialPrompt`，并在 `CommandPalette`（`⌘K`）加入 `onQuickCreateRequirement` 输入一句话回车即建隔离 Worktree 编码任务。
- **改动文件**：`packages/desktop/src/renderer/src/components/Modals.tsx`, `packages/desktop/src/renderer/src/components/CommandPalette.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `packages/desktop/src/renderer/src/components/__tests__/DirectModeCreation.test.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 217/217 + server 18/18 + eval 1/1 + desktop 16/16）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 3 · [U-03] `[可用性跃迁]` 输入框 `@文件` 模糊搜索补全与 `/技能` 斜杠菜单（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U01（编码输入原语标配 `@文件` 模糊补全与 `/技能` 斜杠唤起，直接对接底层 `resolveFileSlices` 与 `read_skill`）。
- **问题证据**：底层 `context-compiler.ts` 虽已支持 `@path#L` 切片注入与技能目录，但前端输入框无任何文件索引与斜杠菜单，用户只能手敲完整相对路径。
- **TDD 实现**：先写 `packages/core/src/__tests__/workspace-files.test.ts`（2 用例）与 `packages/desktop/src/renderer/src/components/__tests__/ComposerAutocomplete.test.tsx`（3 用例），首跑均按预期失败；实现 `listWorkspaceFiles`（过滤符号链接、`node_modules/.git/dist/.relay-worktrees/.kite/traces` 且限制数量）、`relay:listWorkspaceFiles` IPC 及 `<ComposerAutocomplete />` 弹出补全组件并接入 `App.tsx`。
- **改动文件**：`packages/core/src/runtime/workspace-files.ts`, `packages/core/src/index.ts`, `packages/core/src/__tests__/workspace-files.test.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/ComposerAutocomplete.tsx`, `packages/desktop/src/renderer/src/components/__tests__/ComposerAutocomplete.test.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 219/219 + server 18/18 + eval 1/1 + desktop 19/19）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 4 · [U-04] `[可用性跃迁]` 输入框 `⌘V` 剪贴板截图直粘与多模态视觉透传（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U01（`⌘V` 截图直粘是前端 UI/报错排查最高频的输入原语，必须全链路打通多模态 `image` 消息且不挤爆文本上下文预算）。
- **问题证据**：`App.tsx` 输入框无法粘贴图片，`Message` 与 `NativeRuntime` 仅传输纯文本，且若直接把 base64 计入 `JSON.stringify(payload).length` 会瞬间耗尽 `maxDialogueChars` 预算驱逐全部历史消息。
- **TDD 实现**：先写 `packages/core/src/__tests__/multimodal-vision.test.ts`（2 用例）与 `packages/desktop/src/renderer/src/components/__tests__/MessageImageAttachments.test.tsx`（1 用例），首跑 3/3 失败；实现 `sanitizeImageAttachments` / `readImageAttachments`（拦截非 `data:image/*;base64` 的危险 URL）、`sendHumanMessage` 附件落库、`ContextCompiler` 固定图像开销折算、`buildCoreMessagesForContext` 多模态 `image` 分片构造、以及 `App.tsx` `onPaste` 预览条与 `MessageCards.tsx` 气泡渲染。
- **改动文件**：`packages/core/src/types.ts`, `packages/core/src/state-machine/relay-rules.ts`, `packages/core/src/runtime/context-compiler.ts`, `packages/core/src/runtime/native-runtime.ts`, `packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/multimodal-vision.test.ts`, `packages/server/src/index.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/MessageCards.tsx`, `packages/desktop/src/renderer/src/components/__tests__/MessageImageAttachments.test.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 221/221 + server 18/18 + eval 1/1 + desktop 20/20）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 5 · [U-05] `[战略演进]` + 调研飞轮 R-U04：全链路透出 Plan-First 只读规划锁与 JSONL 断点续跑（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研飞轮 R-U04**：梳理 Claude Code `plan` 模式按需求隔离的只读安全阀与 OpenHands/LangGraph 检查点一键续跑交互，沉淀至 `docs/RESEARCH.md`。
- **问题证据**：内核已具备 `setPlanMode` / `submitExecutionPlan` 与 `resumeLastRun`，但未暴露 HTTP / IPC / UI，导致高价值确定性控制在界面隐身。
- **TDD 实现**：先写 `packages/core/src/__tests__/plan-resume-surface.test.ts` 与 `packages/desktop/src/renderer/src/components/__tests__/PlanModeControls.test.tsx`，首跑 2/2 失败；在 `getRequirementDetail` 返回 `planModeActive`，补齐服务端 `/plan-mode`、`/resume` 路由与桌面 `relay:setPlanMode`、`relay:resumeLastRun` IPC，在 `ComposerControls` 增加「规划锁 / 规划只读」胶囊，并在 `App.tsx` 为中断/失败运行渲染「从检查点续跑」横幅。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/plan-resume-surface.test.ts`, `packages/server/src/index.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/ComposerControls.tsx`, `packages/desktop/src/renderer/src/components/__tests__/PlanModeControls.test.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `docs/RESEARCH.md`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 222/222 + server 18/18 + eval 1/1 + desktop 21/21）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 6 · [U-06] `[战略演进]` 交接卡宿主实测印章、计划审批卡专门化与真实美元成本遥测（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U03（宿主验证铁证可视与真实成本透明）+ R-U04（Plan-First 计划审批专属交互）。
- **问题证据**：`HandoffCardPayload.harnessAttestation` 虽已在内核落库，但前端 `HandoffCard` 完全未渲染；`GateCard` 对 `execution_plan` 误显示阶段移交选人器；会话顶栏缺少累计 Token 与美元成本展示。
- **TDD 实现**：先写 `packages/desktop/src/renderer/src/components/__tests__/HarnessAttestationAndCost.test.tsx`（3 用例），首跑 3/3 失败；在 `HandoffCard` 渲染「宿主实测通过」徽章、命令 `exit 0` 耗时及 `diffStat`，优化 `GateCard` 的 `execution_plan` 分支，并在 `AgentTraceCard.tsx` 实现 `formatRunTelemetrySummary` 接入 `App.tsx` 顶栏。
- **改动文件**：`packages/desktop/src/renderer/src/components/MessageCards.tsx`, `packages/desktop/src/renderer/src/components/AgentTraceCard.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `packages/desktop/src/renderer/src/components/__tests__/HarnessAttestationAndCost.test.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 222/222 + server 18/18 + eval 1/1 + desktop 24/24）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 7 · [U-07] `[战略演进]` 相关性排序的轻量级仓库符号地图（Repo Map）自动注入（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U02（Aider / Qoder 仓库符号骨架地图消除开局盲搜步骤）。
- **问题证据**：`ContextCompiler` 对仓库代码结构零注入，Agent 首轮必须盲调 `list_dir / grep_search` 摸索目录结构。
- **TDD 实现**：先写 `packages/core/src/__tests__/repo-map.test.ts`（2 用例），首跑失败；实现 `packages/core/src/runtime/repo-map.ts`（`buildRepoMap` 复用安全文件索引，读取头部 24KB 提取 TS/JS/Python/Go/Rust 顶层导出符号，按与需求标题及最近 3 条消息的词频相关性排序并严格控制在 2200 字符预算内），接入 `collectPinnedSections` 与 `measurePinnedContextChars` 同源统计。
- **改动文件**：`packages/core/src/runtime/repo-map.ts`, `packages/core/src/runtime/context-compiler.ts`, `packages/core/src/index.ts`, `packages/core/src/__tests__/repo-map.test.ts`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 224/224 + server 18/18 + eval 1/1 + desktop 24/24）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 8 · [U-08] `[战略演进]` + 调研飞轮 R-U05：打包安全的 `write_file / edit_file` 毫秒级语法诊断（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研飞轮 R-U05**：总结 SWE-agent 写时诊断回路价值，并识别出 `packages/core` 中 `typescript` 位于 `devDependencies` 若静态导入会导致生产 `.dmg` 崩溃的关键打包隐患，记录至 `docs/RESEARCH.md`。
- **TDD 实现**：先写 `packages/core/src/__tests__/write-diagnostics.test.ts`（3 用例），首跑失败；实现 `packages/core/src/runtime/diagnostics.ts`（`checkWrittenFileDiagnostics` 支持 JSON 精确行号报错、动态探测 `typescript` `transpileModule` AST 语法报错、以及无 TS 时的零依赖词法括号/引号闭合兜底），接入 `tools.ts` 的 `write_file` 与 `edit_file`。
- **改动文件**：`packages/core/src/runtime/diagnostics.ts`, `packages/core/src/runtime/tools.ts`, `packages/core/src/index.ts`, `packages/core/src/__tests__/write-diagnostics.test.ts`, `docs/RESEARCH.md`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 227/227 + server 18/18 + eval 1/1 + desktop 24/24）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 9 · [U-09] `[可用性跃迁]` 一键在本地已装 IDE（Qoder / Trae / Cursor / VS Code）或终端打开隔离 Worktree（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U01（本机 `/Applications` 实测安装了 `Qoder CN IDE.app`、`Trae CN.app` 但无 CLI `PATH`，必须用 `open -a` 应用包探测驱动跳转）。
- **TDD 实现**：先写 `packages/core/src/__tests__/external-editors.test.ts`（2 用例）与 `packages/desktop/src/renderer/src/components/__tests__/WorktreeQuickOpen.test.tsx`（1 用例），首跑失败；实现 `detectAvailableExternalApps` 与防命令注入的 `buildOpenInAppArgs`，新增 `relay:listExternalApps` / `relay:openInExternalApp` IPC，并在 `SpecRightPanel.tsx` 独立工作区卡片中加入「本地打开」快捷栏。
- **改动文件**：`packages/core/src/types.ts`, `packages/core/src/runtime/external-editors.ts`, `packages/core/src/index.ts`, `packages/core/src/__tests__/external-editors.test.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/SpecRightPanel.tsx`, `packages/desktop/src/renderer/src/components/__tests__/WorktreeQuickOpen.test.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 229/229 + server 18/18 + eval 1/1 + desktop 25/25）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 10 · [U-10] `[战略演进]` 多 Worktree 并行调度状态徽章与 `git merge-tree` 零破坏合并冲突预检（分支 `iter/v3-usability-harness`，2026-12-17）
- **调研依据**：R-U03（Conductor / Superset 多 Worktree 并行阻塞态感知与非破坏性合并预检）。
- **TDD 实现**：先写 `packages/core/src/__tests__/merge-preflight.test.ts`（2 用例）与 `packages/desktop/src/renderer/src/components/__tests__/MergePreflightPanel.test.tsx`（1 用例），首跑失败；实现 `WorktreeManager.checkMergeClean`（基于 `git merge-tree --write-tree --name-only` 内存三方合并输出冲突文件列表且不污染主工作区索引）、`orchestrator.checkRequirementMergeClean`、`relay:checkMergeClean` IPC、`SpecRightPanel` 冲突预检提示条，以及 `deriveParallelMissionBadge` 侧边栏并行状态胶囊（`运行中 / 待拍板 / 需处理 / 已就绪` + 活跃任务计数）。
- **改动文件**：`packages/core/src/types.ts`, `packages/core/src/state-machine/brigade-workflow.ts`, `packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/merge-preflight.test.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/SpecRightPanel.tsx`, `packages/desktop/src/renderer/src/components/__tests__/MergePreflightPanel.test.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 231/231 + server 18/18 + eval 1/1 + desktop 26/26）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 11 · [U-11] `[审查修复]` 统一代码审查与 4 项关键边界隐患修复（分支 `iter/v3-usability-harness`，2026-12-17）
- **审查发现**：① `orchestrator.ts` 权限审批恢复时 `activeControllers` 键名不匹配（`requirementId` vs `lockKey`）导致放行后状态卡在 `waiting_human` 且无暂停按钮；② 隔离 Worktree 内未手动 `git commit` 的 Agent 代码修改在合并主分支或提 PR 时被跳过；③ Hub 模式下纯截图粘贴因 `content` 空字符串触发 400；④ `pg-store.ts` 恢复 `remote_dispatches` 缺少时间升序与索引。
- **TDD 实现**：先写 `packages/core/src/__tests__/unified-review-fixes.test.ts`（2 用例），首跑 2/2 复现失败；修复上述 4 处缺陷并在 `packages/server/test/validation.test.mjs` 补充 Hub 纯图粘贴 `201` 测试。
- **改动文件**：`packages/core/src/orchestrator.ts`, `packages/core/src/worktree/worktree-manager.ts`, `packages/core/src/__tests__/unified-review-fixes.test.ts`, `packages/server/src/index.ts`, `packages/server/src/pg-store.ts`, `packages/server/test/validation.test.mjs`, `packages/desktop/src/renderer/src/App.tsx`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm typecheck`、`pnpm test`（core 233/233 + server 18/18 + eval 1/1 + desktop 26/26）、`pnpm eval`（5/5）、`pnpm build` 全绿。

## U-Round 12 · [U-12] `[可用性跃迁]` + 调研飞轮 R-U06：后台预览服务一键启停与端口探测面板（分支 `iter/v4-next-wave`，2026-12-17）
- **调研飞轮 R-U06**：沉淀前端 CLI ANSI 转义序列清洗端口提取、双层离线/在线真实模型跑分器及零安装 Web 协同端架构取舍至 `docs/RESEARCH.md`。
- **TDD 实现**：先写 `packages/core/src/__tests__/background-preview.test.ts`（3 用例）与 `packages/desktop/src/renderer/src/components/__tests__/BackgroundSessionPanel.test.tsx`（1 用例），首跑 4/4 失败；实现 `extractPreviewUrls`、`detectDefaultDevCommand`、`orchestrator` 后台会话管理、桌面 IPC（含严格校验 `http/https` 协议的 `openExternalUrl`）及 `SpecRightPanel` 后台预览卡片。
- **改动文件**：`packages/core/src/types.ts`, `packages/core/src/runtime/background-sessions.ts`, `packages/core/src/orchestrator.ts`, `packages/core/src/__tests__/background-preview.test.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/SpecRightPanel.tsx`, `packages/desktop/src/renderer/src/components/__tests__/BackgroundSessionPanel.test.tsx`, `packages/desktop/src/renderer/src/App.tsx`, `docs/RESEARCH.md`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`core`（236 项）与 `desktop`（27 项）新增测试全绿。

## U-Round 13 · [U-13] `[战略演进]` 扩展 `@relay-space/eval` 8 项回归套件 + `--live` 真实模型基准跑分器与 CI 提速（分支 `iter/v4-next-wave`，2026-12-17）
- **调研依据**：R-U06（双层离线确定性回归 + 在线真实模型宿主 `.kite/verify.json` 独立验证跑分器）及 GitHub Actions `macos-latest` 队列 15 分钟饥饿取消排障。
- **TDD 实现**：先在 `packages/eval/test/eval.test.mjs` 新增 `--all` 8 任务与 `runLiveModelEval` 测试（保留原 5 任务测试不改），首跑失败；在 `tasks.ts` 新增 `eval-06-repo-map-ranking`、`eval-07-write-time-diagnostics`、`eval-08-merge-conflict-preflight`，新增 `live-bench.ts` 实现 `LIVE_BENCH_TASKS` 与 `runLiveModelEval`，升级 `cli.ts` 支持 `--all / --live / --provider / --model / --filter`，并将 `.github/workflows/ci.yml` 切换为 `ubuntu-latest` + `pnpm eval -- --all`。
- **改动文件**：`packages/eval/src/types.ts`, `packages/eval/src/tasks.ts`, `packages/eval/src/runner.ts`, `packages/eval/src/live-bench.ts`, `packages/eval/src/cli.ts`, `packages/eval/src/index.ts`, `packages/eval/test/eval.test.mjs`, `.github/workflows/ci.yml`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm --filter @relay-space/eval typecheck && pnpm --filter @relay-space/eval test`（3/3 全绿）、`node dist/cli.js --all`（8/8 100% PASS）。

## U-Round 14 · [U-14] `[战略演进]` 零安装浏览器 Web 协同工作台与 Runner 超时驱逐（关闭 GAP-04，分支 `iter/v4-next-wave`，2026-12-17）
- **调研依据**：R-U06（内网离线友好的零外部 CDN 单页 Web 轻量端 + 同源 CSRF 防护 + Runner TTL 清理）。
- **TDD 实现**：先写 `packages/server/test/web-and-runners.test.mjs`（2 用例）并接入 `packages/server/package.json`，首跑 2/2 失败；新增 `packages/server/src/web-ui.ts`（`renderWebWorkbenchHtml`，内置 CSP 头与全量 HTML 转义），在 `packages/server/src/index.ts` 支持 `GET /`、`GET /app`、`GET /api/runners`、同源 `isSameOriginAsHost` 校验与 `runnerTtlMs` 自动过期清理（关闭 `GAP-04`）。
- **改动文件**：`packages/server/src/web-ui.ts`, `packages/server/src/index.ts`, `packages/server/package.json`, `packages/server/test/web-and-runners.test.mjs`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：`pnpm --filter @relay-space/server typecheck && pnpm --filter @relay-space/server test`（20/20 全绿）。

## U-Round 15 · [U-15] `[战略演进]` 内置 `.kite/` 工程规范套件一键初始化与企业中台环境变量文档（关闭 GAP-08，分支 `iter/v4-next-wave`，2026-12-17）
- **问题证据**：新仓库初始化 `.kite/verify.json`、`skills`、`agents` 缺少开箱模板；`README*.md` 未完整列出 `KITE_*` 服务端环境变量（`GAP-08`）。
- **TDD 实现**：先写 `packages/core/src/__tests__/starter-templates.test.ts`（2 用例）与 `packages/desktop/src/renderer/src/components/__tests__/StarterTemplatesSettings.test.tsx`（1 用例），首跑失败；实现 `listStarterTemplates` 与无损写入的 `applyStarterTemplate`，透出 `relay:listStarterTemplates` / `relay:applyStarterTemplate` IPC 并在 `SettingsView`「工作区与 Git」页渲染一键初始化卡片；同步在 `README.md`、`README.zh-CN.md` 补齐 13 项 `KITE_*` 环境变量文档关闭 `GAP-08`，更新 `docs/ROADMAP.md` 与 `docs/FEATURE_MAP.md`。
- **改动文件**：`packages/core/src/types.ts`, `packages/core/src/runtime/starter-templates.ts`, `packages/core/src/index.ts`, `packages/core/src/__tests__/starter-templates.test.ts`, `packages/desktop/src/main/index.ts`, `packages/desktop/src/preload/index.ts`, `packages/desktop/src/renderer/src/components/SettingsView.tsx`, `packages/desktop/src/renderer/src/components/__tests__/StarterTemplatesSettings.test.tsx`, `README.md`, `README.zh-CN.md`, `docs/ROADMAP.md`, `docs/FEATURE_MAP.md`, `BACKLOG.md`, `LOG.md`。
- **验证**：全仓 `pnpm build && pnpm typecheck && pnpm test && pnpm eval -- --all` 全绿。

## P-Round 1~4 · [P-01 ~ P-04] 产品精细化打磨：结构化 Diff 审阅与单文件回滚、首次启动 10 秒引导卡、MCP 热连接池与冗余依赖清理（分支 `iter/v5-product-polish`，2026-12-18）
- **问题证据**：① `packages/desktop/package.json` 含零引用 `zustand`（`GAP-07`）；② `SpecRightPanel.tsx:1079` 用裸 `<pre>` 渲染 Diff，新建未跟踪文件不可见且无法单文件回滚或点行号引用；③ 首次启动停留在零 Key 演示态缺少快速绑定本机 CLI / API Key 向导；④ `mcp-client.ts` 每次 `run()` 冷启动 stdio 子进程。
- **TDD 实现**：
  - `P-01`：移除 `zustand` 并同步 `pnpm-lock.yaml`（关闭 `GAP-07`）；
  - `P-02`：先写 `diff-and-discard.test.ts` 与 `StructuredDiffViewer.test.tsx` 确认首跑失败，实现 `parseUnifiedDiff`、`formatDiffLineRangeRef`、未跟踪新文件合成 Diff、`discardFileChanges` / `relay:discardWorktreeFile` 与 `<StructuredDiffViewer />`；
  - `P-03`：先写 `OnboardingGuideCard.test.tsx` 确认首跑失败，实现 `<OnboardingGuideCard />` 与 `isDemoModeUnconfigured` 接入 `App.tsx`；
  - `P-04`：先写 `mcp-pool.test.ts` 确认首跑失败，实现 `McpConnectionPool` / `sharedMcpConnectionPool`（含空闲 TTL、崩溃即时自愈与退出/改配置确定性回收）接入 `NativeRuntime`。
- **验证**：全仓 `pnpm build && pnpm typecheck && pnpm test`（Core 49 文件 / 241 项 + Server 20 项 + Eval 3 组 + Desktop 13 文件 / 31 项 = **295/295 全绿**）`&& pnpm eval -- --all`（8/8 100% PASS）。

## P-Round 5~7 · [P-05 ~ P-07] 开箱完美 Harness 攻坚：工作模式直选免艾特路由、一键宿主门禁与预览 HTTP 探活、飞书双向交互卡片网关（关闭唯一 P0 缺口 GAP-01 & GAP-06，分支 `iter/v6-perfect-harness`，2026-12-18）
- **锁定目标与可证伪验收标准**：
  - `P-05`：消除输入框上方「公共 AI」虚拟员工噪音，在控制栏提供四档工作模式直选（`编码直出 / 架构方案 / 需求澄清 / 严格评审`）与 `/编码 /方案 /澄清 /评审` 斜杠切换，支持 `batonActorId` 为真人时免 `@` 直发自动路由，并修复 macOS Finder 启动 `process.cwd() === '/'` 默认工作区根目录缺陷；
  - `P-06`：右侧「代码变更」面板新增一键「运行宿主门禁」按钮，真实在 Seatbelt 沙箱跑 `.kite/verify.json` 并探测活跃本地预览服务（校验 HTTP 200 与提取 `<title>`），自动落库 `VerificationEvidence`；
  - `P-07`：移除全仓最后一处 `// v0.2` 占位，实现 `FeishuChannelBridge`（Webhook HMAC-SHA256 加签交互卡片 + OpenAPI `tenant_access_token` 投递）与 `POST /api/webhooks/feishu`（验签、`url_verification`、门控按钮审批回调、群回复 `externalMsgId` 幂等回流），将 `FEATURE_MAP.md` 中 13/13 模块全部推进至 `稳定`、P0 缺口归零。
- **TDD 实测验证**：新增 `work-mode-routing.test.ts`（2 项）、`WorkModeComposer.test.tsx`（2 项）、`manual-verification.test.ts`（1 项）、`ManualVerifyButton.test.tsx`（1 项）、`feishu-bridge.test.ts`（2 项）、`feishu-webhook.test.mjs`（1 项），全仓 `pnpm build && pnpm typecheck && pnpm test && pnpm eval -- --all` 全绿。

## I-Round 1~5 · [I-01 ~ I-05] 全站点击与交互异常专项排查修复（分支 `iter/v7-interaction-polish`，2026-12-18）
- **排查范围与问题证据**：逐文件审查 `main/index.ts`、`App.tsx`、`Modals.tsx`、`CommandPalette.tsx`、`ComposerControls.tsx`、`SettingsView.tsx`、`SpecRightPanel.tsx`、`ProjectBoardView.tsx`、`MarkdownView.tsx`、`web-ui.ts`，定位并先写 5 项失败复现单测（RED 5/5 失败）：
  - `I-01`：Electron 主窗口缺 `setWindowOpenHandler` / `will-navigate`，点 PR 链接或 Markdown 外链弹出空白 Electron 子窗口；
  - `I-02`：`ModalShell` 外层遮罩漏绑 `onClick={onClose}` 与 `Escape`，`SettingsView` / 全屏文档画布 / 更新弹窗按 `ESC` 无反应；
  - `I-03`：`CommandPalette` 渲染顺序早于 `z-50` 弹窗导致同开被遮挡，且 `Tab` 聚焦结果按钮按 `ESC` 穿透误关底层弹窗；
  - `I-04`：「上下文窗口」气泡点外部/按 `ESC` 不收起、与模型/模式下拉重叠，且侧边栏未读提示点切入会话后不清除；
  - `I-05`：阶段看板拖拽结束偶发误触 click、看板卡片优先级不可点、顶栏切换优先级/升级全流程未同步 `requirements`、渲染态点 AC 强跳源码态未自动保存、右侧 4 个耗时 Git/门禁按钮无防连点锁、Web 工作台 `/` 不支持 `HEAD` 探活。
- **TDD 修复与验证**：新增 `external-url-guard.test.ts`（1 项）与 `InteractionPolish.test.tsx`（4 项），连同原 `SettingsModal.esc.test.tsx`（10 项）与全仓门禁全绿通过。
