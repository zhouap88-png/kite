# Kite 自主迭代 BACKLOG

> 状态枚举：`待处理` | `进行中` | `已完成` | `待人决定`
> 规则：每条必须附具体证据（报错/文件行号/复现路径），单条改动不超过 300 行。

## 待处理

- [x] **[B-01] `[体验修复]` `packages/server` 缺少自动化集成测试** — `已完成`
  - **证据**：`packages/server/src/index.ts` 已实现 `/api/health`、`/api/presence`、`/api/events` (SSE)、`/api/projects`、`/api/requirements`、`/api/runners/register`，但 `packages/server` 下无任何 Vitest 测试，CI 仅测了 `packages/core`。
  - **预期改动**：为 `packages/server` 补充 HTTP + SSE 联机与在线状态检测测试（<150 行）。

- [x] **[B-02] `[体验修复]` 需求作战群顶部缺少直接修改优先级的内联编辑** — `已完成`
  - **证据**：`packages/desktop/src/renderer/src/App.tsx` 作战群顶部只展示了标题和阶段胶囊，用户在群里发现优先级不对时必须退回项目看板修改。
  - **预期改动**：在作战群顶部支持点击优先级胶囊循环切换 `P0/P1/P2`（<80 行）。

- [x] **[B-03] `[体验修复]` 角色编辑弹窗重新打开时表单状态未与最新 `actors` 同步** — `已完成`
  - **证据**：`packages/desktop/src/renderer/src/components/Modals.tsx` 中 `RolesManagerModal` 仅在挂载时初始化 `name / avatar / kind` state，关闭后再重新打开时可能保留上一次编辑的旧表单内容。
  - **预期改动**：在 `useEffect([open])` 中同步表单状态（<60 行）。

- [x] **[B-05] `[战略演进]` 工作区 `.kite/mcp.json` / `.mcp.json` 自动探测与 Runtime 上下文注入** — `已完成`
  - **调研证据**：R-04（ACP/MCP 桌面端零配置架构）表明工作区级 MCP 配置自动透传是桌面 AI 工具的标配。
  - **预期改动**：在 `packages/core` 实现 `loadWorkspaceMcpServers()` + 单测，并在 `ContextCompiler` 注入已配置 MCP 服务清单（<120 行）。

- [x] **[B-06] `[战略演进]` 子任务评审轮次 ≥ 3 自动触发人工升级门控（防 AI 无限返工）** — `已完成`
  - **调研证据**：R-02（Brigade）+ R-05（Claude Code/OpenHands 程序化守卫）指出必须程序化拦截无限返工循环。
  - **预期改动**：在 `orchestrator.ts` 中检测 `subtask.reviewRounds >= 3` 且进入 `rework` 时，自动发出人工升级门控卡片并置需求为 `waiting_human` + TDD 单测（<100 行）。

- [x] **[B-07] `[战略演进]` 群聊消息悬停一键「转为 AC 验收项」与「沉淀至经验账本」** — `已完成`
  - **调研证据**：R-06（Linear Asks / Slack Message Action UX）指出低摩擦悬停操作是打通非结构化群聊到结构化资产的关键。
  - **预期改动**：在 `orchestrator.ts` 增加 `promoteMessageToAc` / `promoteMessageToMemory`，IPC 透出，并在 `MessageCards.tsx` 增加极简悬停操作胶囊 + TDD 单测（<180 行）。

- [x] **[B-08] `[战略演进]` 澄清卡片支持单题「暂定（留待方案阶段）」与「一键采用推荐默认」** — `已完成`
  - **调研证据**：R-02（Brigade Tentative）+ R-07（Devin/Cursor/Linear Ask vs. Defer vs. Default）。
  - **预期改动**：在 `MessageCards.tsx` 的澄清卡片上增加每题「暂定（留待方案阶段）」选项按钮及底部「全部采用首项推荐」快捷提交，附 `core` 层测试验证暂定答案落盘至 Living Spec（<120 行）。

- [x] **[B-09] `[战略演进]` `ContextCompiler` 结构化上下文预算统计与群聊底部健康度胶囊** — `已完成`
  - **调研证据**：R-08（Claude Code `/context` 与 Cursor 上下文预算可视化）。
  - **预期改动**：`ContextCompiler.compile()` 返回按模块拆分的估算 Token 与使用率（`spec / memory / history / mcp`），增加 TDD 单测，并在 `App.tsx` 输入框上方或顶栏展示轻量上下文占用指示（<140 行）。

- [x] **[B-10] `[战略演进]` 程序化 AC 证据完整度校验器 + `@Reviewer` 反盲区评审规范强化** — `已完成`
  - **调研证据**：R-09（Graphite / CodeRabbit / Cursor BugBot AI 评审反盲区清单）+ 用户「绝不轻信 AI 口头说测过了」核心诉求。
  - **预期改动**：在 `relay-rules.ts` 实现 `auditAcEvidenceReadiness(spec, evidences)`，在 `resolveGate` / 验收门控卡片与交付报告中显式标出缺失实证的 AC 条目，并在 `presets/roles.ts` 强化 `@Reviewer` 4 项反盲区核对规范 + TDD 单测（<120 行）。

- [x] **[B-04] 飞书双向桥接（`FeishuChannelBridge`）真实交互卡片推送与 `/api/webhooks/feishu` 回调接入** — `已完成`（已由 `P-07` 基于零额外第三方依赖的原生 `fetch` + `node:crypto` HMAC-SHA256 签名与 OpenAPI / Webhook 双模实现，实连线上飞书群仅需用户在设置页填入真实凭据）

## 协作分支 `iter/autonomous-qoder` 条目（Q 系列，避免与主迭代分支 B 系列编号冲突）

- [x] **[Q-01] `[体验修复]` 命令安全策略可被常见写法绕过（用户路径 5.4）** — `已完成`
  - **证据**：对 `evaluateCommandPolicy`（`packages/core/src/runtime/tool-policy.ts:10-16`）实测：`rm -Rf x`、`rm -fR x`、`rm -r -f x`、`rm --recursive --force x`、`git push origin +main`、`git clean -fdx`、`chmod -R 777 /`、`curl … | python3` 均判为 `caution`（放行）；`find . -delete`、`find . -exec rm {} +` 判为 `safe`。调研依据 R-Q01。
  - **预期改动**：按 `&& || ; | 换行 $( \`` 拆段、剥 `timeout/nice/nohup/env/command/xargs` 包装与变量赋值、取命令 basename、`sh -c` 递归；对 rm/git push/git clean/find/chmod 做旗标归一化判定；`safe` 只授予单段且无重定向的只读命令 + 新增单测（<200 行）。
  - **验收**：上述 10 种写法全部 `dangerous`；原有 4 条拦截与 `pnpm test` 判 safe 不变。

- [x] **[Q-02] `[体验修复]` 文件工具可经符号链接逃逸 Worktree 沙箱** — `已完成`
  - **证据**：`resolveSafePath`（`packages/core/src/worktree/worktree-manager.ts:219-228`）只做字符串前缀比较；实测在临时根目录建 `escape -> /etc` 后 `resolveSafePath(root,'escape/hosts')` 通过，真实路径为 `/private/etc/hosts`。`write_file`/`edit_file`（`tools.ts:216,231`）依赖该函数。调研依据 R-Q01。
  - **预期改动**：对已存在的最长前缀路径做 `fs.realpathSync` 后再比较根目录真实路径 + 单测（<60 行）。
  - **验收**：symlink 指向根外时抛错；根内 symlink 与尚不存在的新文件仍可解析。

- [x] **[Q-03] `[战略演进]` 文件写工具禁止写 `.git/` 受保护路径** — `已完成`
  - **证据**：`write_file`/`edit_file`（`tools.ts:209-240`）对 `.git/hooks/pre-commit` 等路径无限制，非 git 目录回退或主仓库工作目录时 Agent 可写入 git hook，在人类下次提交时执行任意代码。调研依据 R-Q01（Codex `:workspace` 将 `.git` 设为只读）。
  - **预期改动**：新增 `assertWritablePath()`，拒绝任何路径段为 `.git` 的写入，`write_file`/`edit_file` 调用 + 单测（<60 行）。
  - **验收**：写 `.git/hooks/x`、`sub/.git/config` 抛错；普通文件写入不受影响。

- [x] **[Q-04] `[体验修复]` Sync Server 可被任意网页跨站驱动去启动 Agent 运行（用户路径 6.3）** — `已完成`
  - **证据**：`packages/server/src/index.ts:215` 绑定 `0.0.0.0`，`:26/:71` 一律返回 `Access-Control-Allow-Origin: *`，`readJsonBody`（`:14`）不检查 Content-Type。实测以 `Origin: https://evil.example` + `Content-Type: text/plain`（浏览器简单请求，无预检）POST `/api/requirements` → `201 REQ-101`，再 POST `/messages` → `201` 并触发 Agent 运行。调研依据 R-Q02。
  - **预期改动**：默认绑 `127.0.0.1`（`host` 选项 / `KITE_HOST`，Dockerfile 显式 `0.0.0.0`）；未在白名单的 `Origin` 回 403；loopback 绑定时非本机 `Host` 回 403（防 DNS rebinding）；写请求非 `application/json` 回 415；CORS 仅回显白名单 Origin + 新增 `test/security.test.mjs`（<150 行）。
  - **验收**：上述跨站请求被拒且未创建需求；原 `server.test.mjs` 不改仍通过。

- [x] **[Q-05] `[战略演进]` Sync Server 可选 Bearer Token 鉴权（内网多端部署）** — `已完成`
  - **证据**：`packages/server/src/index.ts` 所有 `/api/*` 路由无任何鉴权；容器以 `0.0.0.0:7878` 暴露（`packages/server/Dockerfile`），同网段任何机器可读写需求、驱动 Agent。调研依据 R-Q02。
  - **预期改动**：`authToken` 选项 / `KITE_SERVER_TOKEN`，配置后除 `/api/health` 外均需 `Authorization: Bearer`（SSE 允许 `?token=`），比较用 `timingSafeEqual` + 单测（<80 行）。

- [x] **[Q-06] `[体验修复]` Sync Server 对客户端错误一律返回 500** — `已完成`
  - **证据**：实测 `POST /api/projects` 发 `{bad` → `500 Expected property name…`；`POST /api/requirements` 发 `{}` → `500 Wrong API use : tried to bind a value of an unknown type (undefined)`（sql.js 内部错误外泄）；`POST /api/runners/register` 发 `{}` → `200` 并登记一个无 `runnerId` 的节点；`GET /api/requirements/NOPE` → `500 Requirement not found`。
  - **预期改动**：畸形 JSON → 400；必填字段缺失 → 400（列出字段）；未找到 → 404 + 单测（<80 行）。

- [x] **[Q-07] `[体验修复]` Sync Server 关闭时在途 Agent 运行写已关闭数据库导致进程崩溃** — `已完成`
  - **证据**：经 `/api/requirements/:id/messages` 触发运行后立即 `hub.close()`，进程以未捕获的 `Error: out of memory { code: 'SQLITE_MISUSE' }`（`sql.js` 已关闭句柄）退出（复现脚本见 LOG Q-Round 4）。
  - **预期改动**：待定位：`close()` 需等待在途运行真正结束后再 `db.close()`（可能涉及 `orchestrator.ts`，与主迭代分支改动面重叠，先只做 server 侧等待）。

- [x] **[Q-08] `[体验修复]` `parseMentionedRole` 兜底匹配误判邮箱、且按固定顺序而非出现顺序选角色** — `已完成`
  - **证据**：`packages/core/src/state-machine/relay-rules.ts`（`parseMentionedRole`）实测：`"发给 zhou@devops.example.com 看看"` → `dev`（应为 null，会把接力棒改交研发）；`"请 @dev 按 @arch 的方案改"` → `arch`（应为 dev）；`"@Dev 请直接修复，参考 @需求方 的截图"` → `clarifier`。调用点 `orchestrator.ts:993` 仅在未命中角色名时兜底，影响面小于 Q-09。
  - **预期改动**：要求 `@` 前为行首/空白/标点，按最早出现位置选角色（<30 行）+ 单测。

- [x] **[Q-09] `[体验修复]` Lite / Full 意图分级把常见小改动判成全流程、把支付/鉴权判成轻量（用户路径 2.1）** — `已完成`
  - **证据**：`classifyRequirementIntent`（`relay-rules.ts:63-90`）实测：`调整权限弹窗的间距`、`修改平台首页标题文案`、`改一下系统设置页的错别字`、`把设置页「同步」按钮颜色改成蓝色` → `full`（「权限/平台/系统/同步」只是位置名词）；`Add OAuth login and payment integration` → `lite`（理由「轻量改动（log）」，`log` 子串命中 `login`）；`Build a blog with user accounts and comments` → `lite`；`Refactor auth`、`实现用户注册与登录` → `lite`（≤18 字短标题规则）。
  - **预期改动**：全流程关键词分强/弱两级，弱关键词遇到轻量线索不强制全流程；ASCII 关键词按词边界匹配；补英文强关键词与注册/登录弱关键词（<60 行）+ 单测。
  - **验收**：上述 10 例全部判对；原有 `runtime.test.ts` 分级断言不改仍通过。

- [x] **[Q-10] `[体验修复]` 运行失败（`status=blocked`）的需求在「球在谁手里」显示为「空闲」** — `已完成`
  - **证据**：`deriveRequirementWorkflow`（`packages/core/src/state-machine/brigade-workflow.ts:40-58`）不处理 `blocked`：`{stage:'build', status:'blocked'}` → `ballLabel:'空闲'`；`orchestrator` 运行出错时把需求置为 `blocked`。`archived` 需求带遗留 `in_progress` 子任务仍显示「Agent 推进中」。影响聚焦视图（用户路径 1.2）。
  - **预期改动**：`blocked` → 球在人类（需重试/处理），`archived` → 空闲（<15 行）+ 单测。

- [x] **[Q-11] `[体验修复]` 数据库中一行畸形 JSON 即导致列表崩溃甚至应用无法启动** — `已完成`
  - **证据**：`packages/core/src/db/database.ts` 行映射中的 `JSON.parse`（如 `ac_ids`、`allowed_tools`）无保护：subtask `ac_ids='AC-1,AC-2'` → `listSubtasks` 抛 `Unexpected token 'A', "AC-1,AC-2" is not valid JSON`；actor `allowed_tools='read_file'` → `RelayDatabase.open()`（`seedDefaults → listActors`）直接抛错，桌面端启动失败。同文件 `getSettings` 已有 try/catch，说明是遗漏。
  - **预期改动**：`safeJsonParse(raw, fallback)` 替换行映射中的裸 `JSON.parse`（<30 行）+ 单测。

- [x] **[Q-12] `[体验修复]` 同一毫秒写入的流转日志排序不稳定，`LIMIT` 可能截掉最新日志** — `已完成`
  - **证据**：`listWorkflowLogs`（`database.ts`）仅 `ORDER BY created_at DESC` 无次序键；同毫秒写入的 105 条日志 `LIMIT 80` 返回最旧的 80 条（审计脚本 `/tmp/kite-probe/ties.mjs`）。
  - **预期改动**：追加 `rowid DESC` 次序键（<5 行）+ 单测。

- [x] **[Q-13] `[体验修复]` 桌面端在 Agent 运行中退出后，需求重启仍卡在「running」** — `已完成`
  - **证据**：`packages/desktop/src/main/index.ts:469-470` 的 `before-quit` 直接 `orchestrator?.db.close()`，未中断/等待在途运行；运行收尾写入（`status: idle/blocked`）在关库后丢失或抛 `SQLITE_MISUSE`（同 Q-07 机理）。重启后 `requirements.status` 仍为 `running`，但内存中已无对应 `AbortController`，聚焦视图长期显示「Agent 正在推进」，`triggerBatonRun` 对该需求的锁也不存在，状态与事实不符。
  - **预期改动**：`RelayOrchestrator` 启动时把遗留 `running` 需求复位为 `blocked`（需人工重试）并写流转日志 + 单测；`before-quit` 改为先 `interruptAllRunsAndWait()` 再关库（<60 行）。

- [x] **[Q-14] `[战略演进]` 外部 CLI Runtime（Claude Code / Codex）无头调用不传权限参数，绑定后的研发角色无法改代码** — `已完成`
  - **证据**：`packages/core/src/runtime/external-cli-runtime.ts:92-95` 仅 `['-p', fullPrompt]` / `['exec', fullPrompt]`；Claude Code 无头模式询问即拒绝、`codex exec` 默认只读沙箱且拒绝在非 Git 目录运行（R-Q03，本机 `--help` 已核对）。
  - **预期改动**：导出 `buildExternalCliArgs()`，按角色 `allowedTools` 是否含写工具映射 `--permission-mode acceptEdits|plan` / `--sandbox workspace-write|read-only`，非 Git 目录加 `--skip-git-repo-check` + 单测（<60 行）。

- [x] **[Q-15] 外部 CLI 是否放开 Shell 执行（如只允许 `Bash(pnpm test:*)` 跑测试）** — `已完成`
  - **证据**：Q-14 之后外部 CLI 研发角色能改文件但不能跑测试命令（Claude Code `acceptEdits` 仍拒绝非文件类 Bash；Codex `workspace-write` 允许命令但断网）。Kite 的 `evaluateCommandPolicy` 管不到外部 CLI 内部命令，放开范围是安全取舍，需维护者决定白名单策略。

- [x] **[Q-16] `[体验修复]` `spawn_subagent` 可让只读角色越权获得写文件 / 执行命令能力** — `已完成`
  - **证据**：`packages/core/src/runtime/native-runtime.ts:134-136` 在 `readOnly: false` 时直接给子智能体 `edit_file/write_file/run_command`，不与父角色 `allowedTools` 求交集；角色编辑器把 `spawn_subagent` 作为可勾选工具（`packages/desktop/src/renderer/src/components/Modals.tsx:24`），因此一个只勾了「读文件 + 派生 Subagent」的自定义评审角色可经子智能体改代码、跑命令，绕过角色白名单（用户路径 4.1 自定义 AI 角色）。
  - **预期改动**：导出 `resolveSubagentTools(parentAllowed, readOnly)`：子智能体工具 = 预设集合 ∩ 父角色白名单（只读工具始终可用）+ 单测（<30 行）。

- [x] **[Q-17] `[体验修复]` 非 Git 工作区的交付报告 / PR 正文混入 140 行 git 用法报错（用户路径 3.4）** — `已完成`
  - **证据**：`WorktreeManager.getDiff`（`packages/core/src/worktree/worktree-manager.ts:87-97`）不先判断是否 Git 仓库，`buildDeliveryReportMarkdown`（`orchestrator.ts` 约 730/780 行）与 PR 正文（约 481 行）原样嵌入 `Unable to read git diff: … error: unknown option 'cached'` 加约 140 行 git usage（审计脚本 `/tmp/kite_probe2.mjs`）。
  - **预期改动**：非 Git 目录返回简短说明（<10 行）+ 单测。

- [x] **[Q-18] `[体验修复]` 交付报告的代码变更只含未提交 diff，已提交到需求分支的改动全部丢失（用户路径 3.4）** — `已完成`
  - **证据**：`getDiff` 只跑 `git diff` 与 `git diff --cached`；在需求 worktree 中提交 `feature.ts` 后报告显示 `No uncommitted diff in current worktree.`（`/tmp/kite_probe2.mjs`）。
  - **预期改动**：追加需求分支相对创建基点的 `merge-base...HEAD` 差异（<25 行）+ 单测。

- [x] **[Q-19] `[体验修复]` 发版说明把已归档条目计为未闭环阻断项，与站会口径不一致（用户路径 1.5）** — `已完成`
  - **证据**：`orchestrator.ts` 约 245-249 行：里程碑含 3 个缺陷（1 个已归档）+ 1 个已归档需求 → `⚠️ 当前仍有 3 个未闭环缺陷阻断项`，归档项以 `[ ]` 列出；站会（约 418 行）已排除归档（`/tmp/kite_probe1.mjs`）。
  - **预期改动**：发版说明排除 `archived`（<5 行）+ 单测。

- [x] **[Q-20] `[体验修复]` 标题含换行时发版说明 / 站会 / 交付报告 Markdown 结构断裂（用户路径 1.5）** — `已完成`
  - **证据**：标题 `'A | pipe # hash\nsecond line'` → 列表项后出现孤立行 `second line`（`orchestrator.ts` 约 258/265/271/449/455/460/743 行，`/tmp/kite_probe1.mjs`）。
  - **预期改动**：共享 `inlineMd()` 将换行折叠为空格（<15 行）+ 单测。

- [x] **[Q-21] `[体验修复]` 发版说明缺陷编号重复显示且无法区分父需求（用户路径 6.1）** — `已完成`
  - **证据**：发版说明输出 `BUG-106 (D2) D2 bug two`；站会列出 `BUG-108 D1…`、`BUG-107 D1…`、`BUG-105 D1…` 不显示父需求（D 编号按父需求独立计数）（`orchestrator.ts` 约 265/305/455 行）。
  - **预期改动**：统一显示为 `父需求/Dn` 且只出现一次（<10 行）+ 单测。

## 协作分支 `iter/agent-kite-20261216` 条目（K 系列，使用 `K-` / `R-K` 编号）

- [x] **[K-01] `[体验修复]` 真实模型请求失败（401/限流/网络错误）被静默当作运行成功（用户路径 2/3/5 的全链路）** — `已完成`
  - **证据**：`NativeRuntime.run`（`packages/core/src/runtime/native-runtime.ts:57-92`）遍历 `streamText().fullStream` 只处理 `text-delta` / `tool-call` / `tool-result` / `finish`，忽略 AI SDK 的 `{ type: 'error', error }` 事件（R-K01）。端到端探针 `/tmp/kite-probe-k/probe3.mjs`：本地 mock 服务返回 401 `Incorrect API key provided`，结果 `run.status='completed'`、`errorMessage=undefined`、需求 `status='idle'`、群聊没有任何「执行出错」提示、无 `run_finished` 失败事件。
  - **预期改动**：处理 `part.type === 'error'`，抛出/转成失败 run，走 `executeBatonRun` 既有 catch（failed run + 「执行出错」消息 + 需求 `blocked`），abort 场景不受影响；新增本地 mock HTTP 服务单测（<40 行）。
  - **验收**：401 mock 下 run=`failed`、需求=`blocked`、群聊出现「执行出错：Incorrect API key」；`signal.aborted` 时不误报失败。

- [x] **[K-02] `[体验修复]` 中断后立即重跑：旧 run 收尾删掉新 run 的 controller 并把状态覆盖为 idle（用户路径 4.4）** — `已完成`
  - **证据**：`executeBatonRun` 的 `finally` 无条件 `this.activeControllers.delete(lockKey)`（`orchestrator.ts:1628`），catch 固定写 `status: aborted ? 'idle' : 'blocked'`（`orchestrator.ts:1622-1624`）；`interruptRun`（`orchestrator.ts:1195-1211`）删掉旧 controller 后立即触发新 run 会写入同一 `lockKey`。探针 `/tmp/kite-probe-k/probe4b.mjs`：`@研发 第一轮` → 15ms 后 `@研发 第二轮`，~100ms 时 `activeControllers=[]` 但第二个 run 仍在 `running`，`status=idle`；期间 `interruptRun()` 返回 false（暂停无效），且第二个 run 后来真的完成了 handoff。同类问题也影响 `transitionSubtaskWithGuard` 升级后旧 run 覆盖 `waiting_human`（orchestrator.ts:355-359）。
  - **预期改动**：以 controller 对象身份作为 run 代次（`this.activeControllers.get(lockKey) === controller`），仅当前持有者才写需求状态、删除注册表条目、触发 `autoWakeNextBaton`（R-K02）（<25 行）+ 单测。

- [x] **[K-03] `[体验修复]` 子任务流转省略可选 `note` 时 sql.js 绑定 undefined 抛错，整轮运行失败（用户路径 4/5）** — `已完成`
  - **证据**：`update_subtask` 工具的 `note` 是可选参数（`tools.ts:127`），回调经 `transitionSubtaskWithGuard` → `db.updateSubtask(req, id, { status, note })`（`orchestrator.ts:351`）；`note: undefined` 经 `{...current, ...patch}` 覆盖后传给 sql.js。探针 `/tmp/kite-probe-k/probe1.mjs`：`transitionSubtaskWithGuard(req.id, sub.id, 'in_progress')` 抛 `undefined`，子任务状态未变（真实模型按 schema 省略可选字段即触发，运行被置 `blocked`，消息「执行出错：undefined」）。
  - **预期改动**：`RelayDatabase.updateSubtask`（`database.ts:756-799`）在合并 patch 时对 `undefined` 字段回退到当前值（`note` / `ownerActorId` / `status`）（<15 行）+ 单测。

- [x] **[K-04] `[体验修复]` Agent 勾选 AC 后 Living Spec 落盘文件不更新（用户路径 3.2 / 5.3）** — `已完成`
  - **证据**：`checkAcItem` 回调（`orchestrator.ts:1360-1378`）调用 `createSpecVersion` 后未调用 `mirrorSpecToDisk`（对比 `saveHumanSpecEdit:904` 与 `updateSpec:1322` 都有）。探针 `/tmp/kite-probe-k/probe5.mjs`：DB 中 `AC-1.status='passed'`，但 `.kite/specs/<REQ>.md` 中仍无 `[x]`（磁盘镜像停留在旧 AC 状态）。
  - **预期改动**：`checkAcItem` 后同步落盘（<5 行）+ 单测。

- [x] **[K-05] `[体验修复]` 真人消息 `@` 角色匹配用裸子串，重叠名称/邮箱误触发多个 Agent 运行（用户路径 4.4）** — `已完成`
  - **证据**：`sendHumanMessage`（`orchestrator.ts:972-977`）用 `content.toLowerCase().includes('@' + name.toLowerCase())`。探针 `/tmp/kite-probe-k/probe5.mjs`：自定义角色「前端」+「前端助手」时，消息 `@前端助手 请检查样式` 同时启动了 `actor_custom_tLM4NqUk`（前端）和 `actor_custom_UeV2g5QT`（前端助手）两个 run；文本 `邮件是 zhou@前端.example.com 发来的` 也错误触发「前端」agent 运行。
  - **预期改动**：提取提及匹配函数（`@` 前不能是字母数字/点，ASCII 名称词尾边界，长名优先并消费已匹配区间），供 `sendHumanMessage` 使用 + 单测（<60 行）。

- [x] **[K-06] `[体验修复]` lite 需求运行中点「升级全流程」不中断旧 run，旧 run 收尾把阶段/执棒改坏并可能链式唤醒（用户路径 2.2）** — `已完成`
  - **证据**：`upgradeToFullWorkflow`（`orchestrator.ts:709-721`）只改 `workflowTier/stage/baton`，未 `interruptRun`。探针 `/tmp/kite-probe-k/probe5.mjs`：lite 需求 `@研发` 运行中升级为 full（stage=clarify），旧 run 完成后 `handoffBaton(to reviewer, verify)` 因 `canTransitionStage('clarify','verify')=false` 落到 `targetStage=clarify`，但 `nextActor` 仍按 reviewer 写入并 `autoWakeNextBaton=true`（`orchestrator.ts:1500-1512`），最终 `stage=clarify, baton=actor_reviewer, status=running` 且不断触发新 run（探针观察到 calls 持续增长）。
  - **预期改动**：升级前 `interruptRun(requirementId)`（并保留原状态复位），同时 `handoffBaton` 在 `canTransitionStage` 不成立时不要沿用被拒的目标角色唤醒下一棒（<20 行）+ 单测。

- [x] **[K-07] `[体验修复]` 缺陷（bug）自动分级提示文案矛盾：「轻量直通」却写「自动走标准全流程」（用户路径 2.1）** — `已完成`
  - **证据**：`createRequirement`（`orchestrator.ts:582-631`）对 `kind==='bug'` 强制 `resolvedTier='lite'`，但提示消息仍用 `autoClassified.reason`。探针 `/tmp/kite-probe-k/probe5e.mjs`：创建 bug「重构支付回调状态机」（auto）→ `已识别为「轻量直通」需求（涉及复杂能力（重构 / 状态机），自动走标准全流程）…`。
  - **预期改动**：提示理由按实际生效的 `resolvedTier` 生成（手动指定 / 缺陷默认轻量 / 自动识别），<15 行 + 单测。

- [x] **[K-08] `[体验修复]` 一键转 AC / 手写新增 AC 用 `length + 1` 生成编号，删除中间项后会产生重复 AC 编号** — `已完成`
  - **证据**：`promoteMessageToAc`（`orchestrator.ts:852-855`）与 `SpecRightPanel.addAcItem`（`SpecRightPanel.tsx:145-152`）都用 `AC-${existing.length + 1}`；当 AC 清单为 `[AC-1, AC-3]`（删除过 AC-2 或手改）时新增得到重复 `AC-3`，证据挂载与 `auditAcEvidenceReadiness` 按 acId 聚合会串项。
  - **预期改动**：共享纯函数按最大数字后缀 +1 生成（`relay-rules.ts`，经 `core/shared` 导出供 UI 复用）+ 单测（<30 行）。

- [x] **[K-09] `[体验修复]` 归档缺陷仍被看板计为「未闭环缺陷 / Bug 阻断」与发版/站会口径不一致（用户路径 1.2 / 1.5）** — `已完成`
  - **证据**：`ProjectBoardView.tsx:115` `openBugsCount = scoped.filter(r => r.kind === 'bug' && r.stage !== 'done')`、`:500` `blockers` 同样只排除 `done`，归档缺陷仍计入徽标与里程碑阻断；而 `generateReleaseNotes`（`orchestrator.ts:254-260`）与 `generateStandupSummary`（`:429`）已排除 `archived`（Q-19）。另 `ProjectBoardView.tsx:142` 负载统计 `stage !== 'done'` 同样把归档需求算作在办。
  - **预期改动**：统一排除 `archived`（最好抽共享纯函数按 focusGroup 口径）+ 单测/构建校验（<25 行）。

- [x] **[K-10] `[体验修复]` 门控/澄清卡片不校验消息归属需求，跨需求 messageId 可改写另一需求阶段并触发运行** — `已完成`
  - **证据**：`resolveGate`（`orchestrator.ts:1116-1119`）与 `submitClarificationAnswers`（`orchestrator.ts:1046-1048`）只按 id 取消息、不校验 `msg.requirementId === input.requirementId`；`promoteMessageToAc`（`:848`）/ `promoteMessageToMemory`（`:871`）同样只按 id 取消息。探针 `/tmp/kite-probe-k/probe6.mjs`：用 REQ-101 的 `gate_card` id 以 `requirementId=REQ-102` 调 `resolveGate(approved)` → REQ-102 阶段变为 design 并触发架构师运行，REQ-101 的卡片未动；用 REQ-101 的澄清卡 id 以 REQ-102 提交答案 → REQ-102 多出 3 条消息而 REQ-101 卡片被标 `answered=true`。
  - **预期改动**：4 处入口统一校验消息归属，非法组合抛错（<25 行）+ 单测。

- [x] **[K-11] `[体验修复]` Sync Server 非法百分号编码路径返回 500 而非 4xx** — `已完成`
  - **证据**：`packages/server/src/index.ts:119` `decodeURIComponent(encodedId)` 未保护；探针 `/tmp/kite-probe-k/probe6.mjs`：`GET /api/requirements/%E0%A4%A` → `500 {"error":"URI malformed"}`，违背 Q-06 建立的「客户端错误返回 4xx」约定。
  - **预期改动**：解码失败映射为 400（<10 行）+ `validation.test.mjs` 用例。

- [x] **[K-12] `[体验修复]` 已决议门控卡 / 已提交澄清卡仍可被重复决议与重复提交，产生矛盾审计记录** — `已完成`
  - **证据**：`resolveGate`（`orchestrator.ts:1121-1129`）不校验 `payload.decision === 'pending'`，`submitClarificationAnswers`（`:1046-1064`）不校验 `payload.answered`。探针 `/tmp/kite-probe-k/probe7.mjs`：同一 `gate_card` 先 `approved` 再 `rejected` 被接受，卡片最终 `decision='rejected'` 而需求阶段已是 `design`；同一澄清卡提交两次生成 2 条「已完成需求澄清回答」回复且答案被覆盖为后者。
  - **预期改动**：非 `pending` 门控卡 / 已 `answered` 澄清卡拒绝再次决议（抛明确错误），<20 行 + 单测。

- [x] **[K-13] `[体验修复]` 设置弹窗表单状态只在首次挂载初始化，取消后重开仍显示未保存的旧输入** — `已完成`
  - **证据**：`Modals.tsx:853-862` `SettingsModal` 用 `useState<AppSettings>(settings)` 初始化且无 `useEffect` 随 `open/settings` 同步；组件在 App 中常驻挂载（`App.tsx:942-952`，`open=false` 仅返回 `null`），编辑 API Key/模型后点取消（X）再打开，表单仍是未保存内容；保存后父级 `settings` 更新也不会刷新表单（与已修 B-03 RolesManagerModal 同类问题）。
  - **预期改动**：`useEffect([open, settings])` 中打开时重置 `form` 为最新 `settings`（<10 行）。

- [x] **[K-14] `[体验修复]` 运行被暂停后 demo Runtime 仍继续回调修改状态：挂载证据、生成交接卡并把阶段推进到 verify（用户路径 4.4）** — `已完成`
  - **证据**：`runDemoRelay`（`native-runtime.ts:188-372`）只在 `emitText` 逐字输出时检查 `signal.aborted`，回调（`checkAcItem` / `attachEvidence` / `updateSubtask` / `handoffBaton` 等）无中止检查；`executeBatonRun` 的 callbacks 也没校验 `controller.signal.aborted`。探针 `/tmp/kite-probe-k/probe8.mjs`：lite 需求 `@研发` 运行 20ms 后 `interruptRun()` 返回 true，400ms 后 `stage=verify`、`baton=actor_reviewer`、`evidences=1`、出现 `handoff_card`，而需求状态是 `idle`（暂停后仍在改状态并推进阶段）。
  - **预期改动**：在 `executeBatonRun` 的所有变更型 callbacks 入口加中止守卫（`controller.signal.aborted` 时抛中止错误，阻止 demo/任何未及时响应 abort 的 runtime 继续写状态），<30 行 + 单测。

- [x] **[K-15] `[体验修复]` 外部 CLI Runtime 在信号已中止时仍会 spawn 并跑完整条 CLI 任务（用户路径 4.4 / 5）** — `已完成`
  - **证据**：`ExternalCliRuntime.run`（`external-cli-runtime.ts:114-151`）未在 spawn 前检查 `signal.aborted`，spawn 后才 `signal.addEventListener('abort', onAbort, { once: true })`（已中止信号不会触发）。探针 `/tmp/kite-probe-k/probe8.mjs`：预中止 `AbortSignal` 下仍执行假 `claude` 可执行文件（marker 文件被创建）并正常 yield `done`，没有抛错。暂停若发生在 checkpoint/status 等待期间（controller 已 abort、runtime 尚未进入 for-await），点击暂停无效且 CLI 继续改工作区。
  - **预期改动**：`run()` 开头 `if (signal.aborted) return;`（<5 行）+ 用临时 PATH 假 CLI 的单测。

- [x] **[K-16] `[体验修复]` 看板拖拽改阶段/归档运行中的需求不中断旧 run：归档后仍为 `running` 且旧 run 继续挂证据** — `已完成`
  - **证据**：`updateRequirementMeta`（`orchestrator.ts:798-823`）只更新 stage/baton，不调用 `interruptRun`。探针 `/tmp/kite-probe-k/probe10.mjs`：lite 需求 `@研发` 运行 20ms 后 `updateRequirementMeta({stage:'archived'})` 返回 `stage=archived, status=running, baton=null`；450ms 后旧 run 仍完成了 `attach_evidence`（`evidences=1`），最终才被写成 `idle`。
  - **预期改动**：手动改阶段前中断该需求在途 run（`interruptRun`），使状态复位 idle 且旧 run 回调被中止守卫拦截（<5 行）+ 单测。

## Harness 升级一期条目（分支 `iter/harness-phase1`，详见 `docs/HARNESS_UPGRADE_SPEC.md`）

- [x] **[H1-1] `[战略演进]` 工作区 MCP 真实客户端（stdio + HTTP/SSE + 角色白名单）** — `已完成`（含审查返工）
  - 证据/实现：`runtime/mcp-client.ts`、`runtime/skills-memory.ts`（`loadWorkspaceMcpConfigs` 与脱敏 `loadWorkspaceMcpServers` 分离）；NativeRuntime 真实 Provider 合并工具并在 `finally` 关闭；`resolveSubagentTools` 透传父角色 mcp 授权。
  - 验证：`mcp-client.test.ts` 5 例（假 stdio server、本地 HTTP JSON/SSE + session header、权限过滤、坏 server 隔离、prompt 不泄露 env 值）。
  - 审查返工：无授权预检不加载/spawn；server 粒度预过滤 + `Promise.allSettled` 并行连接；0 可见工具立即 `close()`；仅信任 `.kite/mcp.json` 自动执行（`.mcp.json` 记入 `errors` 跳过）；stdio 注入 Worktree `cwd` 与调用方 `timeoutMs`、stdout 缓冲上限 1MB、`connect()` 失败自清理；返回 `errors` 并经 `reportNotice` 写 `[MCP]` 流转日志；默认仅研发角色持有 `mcp`。验证：`mcp-client.test.ts` 10 例 + `mcp-notice.test.ts` 1 例（真实 Provider 流程断言 `[MCP]` 日志）；已知限制：每次 run 冷启动连接 MCP。

- [x] **[H1-2] `[战略演进]` Skills 规范化（SKILL.md 目录/frontmatter/资源）与渐进披露 `read_skill`** — `已完成`
  - 证据/实现：`skills-memory.ts` 支持 `.kite/skills` / `.claude/skills` / `.agents/skills`、目录/扁平兼容、资源清单、`parseFrontmatter`、`readSkillFile`（`resolveSafePath` 防越界）；`context-compiler` 只注入技能索引；`tools.ts` 恒暴露只读 `read_skill`。
  - 验证：`skills-progressive.test.ts` 3 例（加载/frontmatter/资源、prompt 只含索引、read_skill 正文/资源/越界/缺失）。

- [x] **[H1-3] `[战略演进]` 自定义子智能体（`.kite/agents/*.md` / `.claude/agents/*.md`）** — `已完成`
  - 证据/实现：`runtime/agent-profiles.ts`（name/description/tools/systemPrompt）；`buildSystemPrompt` 注入专家目录；`resolveSubagentTools(parent, readOnly, profileTools?)` 只收窄不放大；`buildSubagentActorContext` 在 `runIsolatedSubagent` 生效。
  - 验证：`custom-agents.test.ts` 5 例（加载、prompt 目录、工具收窄不越权、readOnly 优先、mcp 透传、子上下文构建）。

## 协作分支 `iter/autonomous-workbuddy` 条目（W 系列，避免与 B / Q / K 系列编号冲突）

- [x] **[W-01] `[体验修复]` 命令安全策略漏拦「丢弃未提交工作」类 git 操作，且 `git branch -D` 被误判为 `safe`** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p1.mjs`，基于 `packages/core/dist`）：`git checkout -- .`、`git checkout .`、`git restore .`、`git restore --staged --worktree .`、`git stash drop`、`git stash clear` 均判 `caution` 放行；`git branch -D feature-x` 判 **`safe`**（`tool-policy.ts:20-42` 的 `SAFE_PREFIXES` 含 `git branch`）。仅 `git reset --hard` 被拦。
  - **危害**：`WorktreeManager.rollbackWorktree()`（`worktree-manager.ts:140-141`）正是用 `git checkout -- .` + `git clean -fd` 实现「人类发起回滚」，而策略只拦了后一半，等于把回滚能力放给 Agent；`git branch -D` 实测可在 worktree 内删掉**另一个需求**的分支（`/tmp/wb-git` 复现：`Deleted branch req/other-work`）。调研依据 R-W01。
  - **实现**：`tool-policy.ts` 的 `git` 分支补 `checkout` / `restore` / `switch` / `stash` / `branch` 判定；只拦整树 pathspec（`.` `:` `:/` `*` `./*` `./` `:(top)`），单文件与子目录回滚、`--staged` 只动 index、`branch -d`、`stash list/pop/apply`、`checkout -b` 保持放行。
  - **验证**：`pnpm test`（core 102/102 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；探针 7 条全部转为 `dangerous`。

- [x] **[W-02] `[体验修复]` 上下文预算口径与实际送入模型的上下文不符（多算历史、漏算固定注入段落）** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p1.mjs`、`p5.mjs`）：100 条 × 500 字符的会话，旧口径 `historyChars=50000 / usageRatio=1`（胶囊显示 100%），而 `ContextCompiler` 实际只送 newest 24 条、对话上限 14000 字符 → 真实 12000；反向漏算更严重：8 个技能 × 3000 + 账本 4000 = 28203 字符的**每次必注入**内容在 `totalChars` 中零计入，空会话也报 `healthy`。
  - **实现**：`estimateContextBudget` 改为镜像 `ContextCompiler`（只统计 newest `maxRecentMessages` 条、每条 2000 字符、对话总量封顶 `maxDialogueChars`），新增可选 `pinnedChars` / `maxRecentMessages` 形参；`context-compiler.ts` 抽出 `collectPinnedSections()` 供 `buildSystemPrompt` 与预算统计**共用**（避免两处口径漂移），新增导出 `measurePinnedContextChars(ctx)` 统计技能库/经验账本/MCP 清单/AC 行/交接单；`ContextBudgetEstimate` 增加 `pinnedChars` 字段。
  - **保留**：`droppedMessages > 0 → compact_recommended` 语义不变（B-09 既有断言依赖，属既有设计而非缺陷）。
  - **验证**：`pnpm test`（core 106/106 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；探针复跑 100 条会话由 100% 变为 60%，空会话 + 满技能库由 `healthy` 变为 `compact_recommended`。

- [x] **[W-07] `[体验修复]` 桌面端上下文胶囊看不到固定注入段落，百分比仍偏低** — `已完成`
  - **证据**：W-02 后运行时口径已正确（探针 `p5.mjs`：`pinnedChars=28203`），但渲染层 `App.tsx` 调用 `estimateContextBudget(specs[0], messages)` 时拿不到技能库 / 经验账本 / MCP 清单（这些是 Node 侧 fs 读取，renderer 无权限），`pinnedChars` 恒为 0。此前只能在 tooltip 里如实标注「界面暂不计入」，数值仍偏低。调研依据 R-W05。
  - **实现**：① `orchestrator.ts` 新增 `private lastContextBudgets: Map<requirementId, ContextBudgetEstimate>`，在 `compileRunContext` 之后写入 `ctx.budget`，并暴露 `getLastContextBudget(requirementId): ContextBudgetEstimate | null`（**内存态、不持久化**——一次性遥测，重启后回到「未运行过」的诚实状态）；② `main/index.ts` 新增 `relay:getContextBudget` handler；③ `preload/index.ts` 的 `RelayDesktopApi` 增加 `getContextBudget`（新增 `ContextBudgetEstimate` 类型导入）；④ `App.tsx` 新增 `pinnedChars` / `pinnedKnown` 状态，在切换需求与 `run_started` 时拉取（预算在运行开始时编译），胶囊改为 `estimateContextBudget(specs[0], messages, undefined, undefined, pinnedChars)`。
  - **如实呈现**：tooltip 分两种状态——运行过写「固定注入段落（技能库 / 经验账本 / MCP 清单）N 字符，取自最近一次 Agent 运行」；**未运行过写「该需求尚未运行过……暂按 0 计」**，不显示看似健康的百分比。
  - **刻意不做**：不做 `/context` 式的按类别 / per-item 拆分（需要 per-item 明细与独立入口，超出本轮切口）；不做 deferred tools（Kite 的 MCP 只注入服务清单、不含工具描述，本就没有这块开销）。
  - **验证**：`pnpm test`（core **141/141** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；新测试 `context-budget.test.ts` 首跑 `orch.getLastContextBudget is not a function`。

- [x] **[W-03] `[体验修复]` `.kite/memory.md` 经验账本静默截断，最旧经验对提示词与跨需求召回同时失效** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p2.mjs`）：12 条经验 / 4181 字符时，`loadProjectMemory`（`skills-memory.ts:69` `content.slice(-maxChars)`）只返回末尾 4000 字符 → 11 条可见，`LESSON-01` 对提示词注入与 `recallRelatedHistory`（`orchestrator.ts:692`，同样调用被截断的 `loadProjectMemory`）**同时不可见**；且注入文本首行是行中间的 `xxxx...` 残片。
  - **实现**：`loadProjectMemory` 截断时对齐到条目边界（`\n## `，无条目边界则退到行首），并前置一行说明「共 N 字符，已省略较早的 M 字符」；新增导出 `listProjectMemoryHeaders(repoRoot)` 从**完整文件**读取全部 `## ` 标题，`recallRelatedHistory` 改用它；为避免长账本下旧条目挤占名额，记忆标题改为**最新优先**遍历。
  - **验证**：`pnpm test`（core 112/112 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；探针 `p6.mjs`：header 扫描 12/12（注入窗口仍 11），单测验证最旧经验可被召回。

- [x] **[W-08] `[体验修复]` 经验召回按「是否命中任一 token」筛选，无相关性排序** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p6.mjs`）：12 条标题共享「关键经验标题」等通用词时，查询「排查 LESSON-01 相关问题」返回的是 `LESSON-12 … LESSON-08`，真正精确匹配的 `LESSON-01` 反而被挤出 5 条上限。`recallRelatedHistory`（`orchestrator.ts:699`）用 `tokens.some(...)` 判定命中即入列，命中数不参与排序。
  - **实现**：抽出 `scoreHay(hay)` 统计命中 token 数。经验账本标题改为「命中数降序 → 并列取最新（`idx` 大者新）→ 截到 `5 - hits.length` 条」；历史需求扫描同样改为按命中数排序后取前 3（原先是按 DB 顺序撞到 3 条就 `break`）。两处口径差异刻意保留：账本在**无任何 token** 时仍返回全部（既有行为，已被单测锁定），历史需求在无 token 时仍不返回（原 `tokens.some` 对空数组为 `false`）。
  - **验证**：`pnpm test`（core **139/139** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；新用例首跑 `expected '项目经验账本：[2026-12-16] LESSON-12 经验标题 (by probe)' to contain 'LESSON-01'`，修复后通过；同时新增两条守护用例锁定「并列仍取最新」与「无 token 仍全量返回」未被排序改坏。

- [x] **[W-05] `[体验修复]` 外部 CLI 运行在「开跑前已中断」时无法被暂停，且暂停只杀 CLI 本体、工具子进程继续写 worktree** — `已完成`
  - **证据**：① `external-cli-runtime.ts:148-151` 仅注册 `signal.addEventListener('abort', onAbort)`；实测 `AbortSignal` 在**已 aborted** 状态下新增监听器**不会触发**（`node -e` 复现 `listener added AFTER abort fired -> false`）。`executeBatonRun` 在注册 controller 后还要 `await captureCheckpoint`（git 子进程），此窗口内点「暂停」即落入该状态。② 探针 `/tmp/wb-probe/p8.mjs`：`child.kill('SIGTERM')` 后孙进程仍存活（`= true`），`detached` + `process.kill(-pid)` 后消失（`= false`）。调研依据 R-W02。
  - **实现**：`spawn` 传 `{ signal }`（Node 覆盖「已 aborted」边界）并设 `detached: true`；新增 `killGroup()` 用 `process.kill(-pid, sig)` 杀整棵进程树；SIGTERM 后 3 秒升级 SIGKILL（`unref` 定时器）；`AbortError` 不再被当成运行失败；中断后停止转发输出但**仍等进程树真正退出**（`interruptAllRunsAndWait()` 依赖此保证才能安全关库）。
  - **验证**：`pnpm test`（core 114/114 + server 10/10）、`pnpm typecheck`、`pnpm build` 全绿；新增 2 个用假 `claude` 的集成用例，修复前均「run did not stop within 8000ms」，修复后 832ms 通过且孙进程确认已死。
  - **已知代价**：`detached: true` 下若 Kite 异常崩溃且未走 abort 路径，CLI 进程组会存活到自然结束（已在 R-W02 如实记录）。

- [x] **[W-04] `[体验修复]` Sync Server 对畸形 percent-encoding 的需求 ID 返回 500 并外泄 Node 内部错误** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p3.mjs`）：`GET /api/requirements/%`、`/%E0%A4%A`、`/REQ-1%zz` 均返回 `500 {"error":"URI malformed"}`——`requireRequirement`（`packages/server/src/index.ts:119`）的 `decodeURIComponent` 抛 `URIError`，落到兜底 catch 的 500。
  - **实现**：`requireRequirement` 用 try/catch 包住 `decodeURIComponent`，畸形转义返回 `400 Malformed percent-encoding in requirement id`（不外泄 Node 内部文案）；`POST .../messages` 与 `POST .../spec` 走同一函数，一并覆盖；新增 `packages/server/test/encoding.test.mjs` 并登记进 `test` 脚本。
  - **验证**：`pnpm test`（core 114/114 + server 11/11）、`pnpm typecheck`、`pnpm build` 全绿；首跑 `expected 400 / actual 500`，修复后 4 种畸形转义 × 3 条路由全部 400，合法但未知的 ID 仍为 404。

- [x] **[W-10] `[体验修复]` SSE 扇出无背压，单个不读取的订阅者即可让同步服务端内存无上限增长** — `已完成`
  - **证据**：扇出挂在 `orchestrator.onEvent()` 同步监听器里，**完全忽略 `client.write()` 返回值**（`packages/server/src/index.ts:124-129`）。探针 `p12.mjs`（**服务端跑在独立进程**，避免把客户端缓冲算进服务端）：一次 20k token delta 运行 + 一个从不读取的订阅者 → 服务端 RSS **108.5 → 207.7 MB（+99 MB）**；`p13.mjs` 无订阅者基线为 +58.5 MB，即 SSE 扇出本身贡献约 +40 MB。调研依据 R-W03。
  - **实现**：新增 `MAX_CLIENT_BUFFER_BYTES = 4MB`，按单连接 `writableLength` 判定。超限时先**跳过 `text_delta`**（高频、非持久状态，完整文本仍由 `message_created` 送达）；若连状态事件都跟不上则**关闭该连接**（客户端可经 REST 重新同步，`EventSource` 会自动重连拉取有界快照）。顺带清理已 `writableEnded`/`destroyed` 的连接。
  - **验证**：`pnpm test`（core 114/114 + server **12/12**）、`pnpm typecheck`、`pnpm build` 全绿；新用例首跑 `expected true / actual false`（服务端从不放弃慢客户端），修复后通过，且断言「跟得上的订阅者仍能收到 text_delta」证明能力未被移除。
  - **如实记录**：修复后同场景 SSE 归因增长由约 +40 MB 降至约 +17 MB，残余为内核 socket 缓冲（`writableLength` 观测不到），故不宣称内存完全有界。

- [x] **[W-09] `[体验修复]` `accumulatedText` 无上限累积，一次长运行会落库单条巨型群消息** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p14.mjs`，用假 runtime 注入 20k × 180 字节 delta 跑通真实 `executeBatonRun`）：落库 3 条 `text` 消息，其中 Agent 那条 `chars=3600000 / bytes=3600000 / syncToIm=true` —— 单条群消息 3.6 MB。渲染侧 `MessageCards.tsx:129-133` 把 `message.content` 原样塞进 `whitespace-pre-wrap` 容器，无任何上限；`ContextCompiler` 虽截到 2000 字符，但 DB 行、DOM 与 IM 投影都不设上限。
  - **刻意拒绝的方案**：把长文本**拆成多条消息**。探针 `p15.mjs` 实测：同一份 3.6 MB 文本，单条时 `historyChars=3400 / ratio=0.170`；拆成 20 条后 `historyChars=14000 / ratio=0.700`，且 `ContextCompiler` 的 `.slice(-24)` 窗口只剩 4 个槽位给历史（原有 10 条历史被挤掉 6 条）。拆分会把一次运行的输出吃满整个对话预算并驱逐真实对话，故不采用。
  - **实现**：新增 `packages/core/src/runtime/run-text-buffer.ts`（`createBoundedRunText(maxChars = MAX_PERSISTED_RUN_TEXT_CHARS = 20000)`）：内存中只保留开头 `ceil(max/2)` 与结尾 `floor(max/2)` 字符（运行期间内存同样有界），溢出部分计入 `elidedChars`；`toString()` 在未溢出时原样返回，溢出时插入「本次运行共输出 N 字符，此处已省略中间 M 字符，仅保留开头与结尾」。`executeBatonRun` 改为 `runText.append(chunk.text)` + 落库 `runText.toString().trim()`；SSE `text_delta` 仍按原始分片全量广播，实时流不受影响。`maxChars < 200` 或非有限数抛 `RangeError`。
  - **验证**：`pnpm test`（core **124/124** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；新测试首跑因模块不存在而失败。探针 `p14.mjs` 复跑：单条落库消息由 `3600000` 字符降为 `20053` 字符（20000 + 53 字符说明），进程 `heapUsed` 22.5 → 16.6 MB。

- [x] **[W-11] `[体验修复]` 单次 `read_file` 可把数十 MB 内容写进一条 `tool_trace` 消息的 `payload_json`** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p16.mjs`，直接调用 `createRuntimeTools().read_file`）：27.7 MB / 40 万行文件，默认调用返回 `chars=20889`（受 `endLine ?? Math.min(lines.length, start + 300)` 保护）；但显式传 `startLine: 1, endLine: 400000` 时返回 `chars=29088889`，`JSON.stringify` 后约 **28.1 MB**。该 `chunk.result` 在 `orchestrator.ts` 中被原样写入 `ToolTracePayload.result` 并 `createMessage({ msgType: 'tool_trace' })` 落库，同时作为单个 `tool_result` 事件经 SSE 广播（单事件即远超 W-10 的 4 MB 背压阈值，会直接把订阅连接判为「跟不上」而关闭）。调研依据 R-W04。
  - **修复点选择**：`tool_trace` 本身 `syncToIm: false` 且被 `ContextCompiler` 排除，**不进模型历史**；但 AI SDK 会把工具结果放进本轮对话并在后续每一轮重发（R-W04 记下的 tokenbrake 论点：「A tool result is not paid for once」）。因此把上限放在**工具返回值本身**，一处同时解掉「模型上下文 / DB 行 / 单个 SSE 事件」三层。
  - **实现**：`read_file` 加三重上限并导出常量 —— `MAX_READ_FILE_LINES = 2000`（与 Claude Code Read 对齐）、`MAX_READ_FILE_LINE_CHARS = 2000`（超长单行截断并标注 `…(单行超长已截断)`）、`MAX_READ_FILE_CHARS = 100000`（总预算，刻意放宽到能容纳一次合法的「整读 2000 行源码」，2000 × ~40 字符）。返回体新增 `startLine / endLine / truncated / nextStartLine / note?`，超限时给出可续读行号让模型分页；`endLine` 的历史「不含」切片语义**未改动**（测试中显式锁定为 11 行而非 10 行）。
  - **验证**：`pnpm test`（core **131/131** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；新测试首跑 6/6 失败（`truncated` 为 `undefined`、单行返回 1,000,000 字符）。探针 `p16.mjs` 复跑：显式大区间 `29088889 → 101413` 字符（约 287 倍），**默认 300 行调用保持 `chars=20889` 不变**。

- [x] **[W-12] `[体验修复]` `tool_result` 落库与广播没有通用体积兜底，上限只靠逐个工具自律** — `已完成`
  - **证据**（探针 `/tmp/wb-probe/p17.mjs`，向真实 `executeBatonRun` 注入一个 yield 28 MB `tool_result` 的假 runtime）：落库 `tool_trace msg_... payload_json=28.0 MB`，进程 `heapUsed` 94.3 MB。W-11 修的是 `read_file` 这一个工具；`orchestrator.ts` 对任何 `chunk.result` 都不设防，因此新增工具或第三方 runtime 仍可写入巨型行并广播巨型 SSE 事件。渲染侧 `MessageCards.tsx` 的 `ToolTracePill` 会 `JSON.stringify(payload?.result ?? payload, null, 2)` 整块塞进 `<pre>`。
  - **实现**：新增 `packages/core/src/runtime/tool-result-bound.ts` —— `boundToolResult(result, maxChars = MAX_TOOL_RESULT_CHARS = 200000)`。先 `JSON.stringify` 测长（上限刻意高于最大的合法工具输出 `read_file` 的 10 万字符）；超限则替换为 `{ __truncated, originalChars, note, preview }`，`preview` 保留序列化文本的开头与结尾并注明省略字数；**若 stub 序列化后不比原文小则原样返回**（标记比被标记的东西还大毫无意义）；**不可序列化的结果（循环引用）不再抛出**，改为返回 `__unserializable` stub。`executeBatonRun` 的 `tool_result` 分支对 **SSE 事件与 `tool_trace` 落库**同时使用该有界值，tool-call / tool-result 配对关系不变。
  - **验证**：`pnpm test`（core **136/136** + server 12/12）、`pnpm typecheck`（core/server/desktop 全 Done）、`pnpm build` 全绿；新测试首跑因模块不存在而失败。探针 `p17.mjs` 复跑：`payload_json` 由 **28.0 MB → 0.2 MB**；`p16.mjs` 复跑确认 W-11 行为未回归（默认调用仍 `chars=20889`）。
  - **如实记录**：`heapUsed` 仅由 94.3 MB 降到 69.1 MB —— 兜底只能约束**落库与广播**，运行时自己已经构造出的 28 MB 字符串仍在堆里，因此不宣称「运行期内存有界」。

- [x] **[W-06] `[体验修复]` `git worktree remove --force` 可跨需求删除他人未提交工作** — `已完成`
  - **证据**：`tool-policy.ts` 的 `git` 分支未覆盖 `worktree` 子命令，探针 `p1.mjs` 显示 `git worktree remove --force .relay-worktrees/req-1` 判 `caution` 放行；调研 R-W01 指出该命令 "deletes a worktree with its uncommitted changes"。Kite 的 worktree 是**每需求共享的仓库级资源**，Agent 在 req-1 的工作区里可删掉 req-2 正在进行的工作。
  - **实现**：`git worktree remove` 仅在带 `-f` / `--force` 时判 `dangerous`（普通 `remove` 会拒绝删除脏工作区，保留放行）。
  - **验证**：`pnpm test`（core 116/116 + server 12/12）、`pnpm typecheck`、`pnpm build` 全绿；首跑 `expected 'caution' to be 'dangerous'`。


## 可用性与超越国内 Harness 攻坚条目（分支 `iter/v3-usability-harness`，U 系列）

- [x] **[U-01] `[体验修复]` Worktree 孤儿目录未 `prune` 导致重建崩溃，且 `.kite/traces/` 污染客户仓库 `git status`** — `已完成`
  - **证据**：① `WorktreeManager.ensureWorktree`（`packages/core/src/worktree/worktree-manager.ts:76-93`）未执行 `git worktree prune`，当旧工作树目录被外力删除后重建同分支抛 `fatal: 'req/...' is already used by worktree`；② `.gitignore` 与 `excludeFromStatus` 仅排除了 `.relay-worktrees/`，未排除 `.kite/traces/`，导致 `RunTraceRecorder` 落盘的 `run_*.jsonl` 出现在仓库 `git status` 中甚至被 `commitAndPush`（`git add -A`）提交。调研依据 R-U03。
  - **改动与验收**：`.gitignore` 与 `ensureWorktree` 的 `excludeFromStatus` 同步排除 `.kite/traces/`，并在 `git worktree add` 前执行 `git worktree prune`；新增 `worktree-hygiene.test.ts` 2 项集成测试通过。

- [x] **[U-02] `[可用性跃迁]` 新建需求默认切换为「极速直出 (`lite`)」并提供 `⌘K` 一句话极速建任务入口** — `已完成`
  - **证据**：`packages/desktop/src/renderer/src/components/Modals.tsx:292` 默认 `workflowTier = 'auto'`，常规开发标题经常进入 4 角色全流程（澄清 → G1 → 方案 → G2 → 开发 → 验收 → G3），首分钟无法直接改代码；且留空描述提交时未生成初始人类消息。调研依据 R-U01。
  - **改动与验收**：将 `NewRequirementModal` 默认档位改为 `'lite'`（极速直出，直达 `@研发`），重塑三档卡片（`极速直出 / 规格接力 / 自动分级`）并在描述留空时自动回填标题作为首条人类消息；在 `CommandPalette`（`⌘K`）支持输入任意一句话回车一键创建隔离 Worktree 极速直出任务；新增 `DirectModeCreation.test.tsx` 3 项 jsdom 单测通过。

- [x] **[U-03] `[可用性跃迁]` 输入框 `@文件` 模糊搜索自动补全与 `/技能` 斜杠菜单** — `已完成`
  - **证据**：`context-compiler.ts` 已支持解析 `@path/to/file.ts#L10-50` 代码切片且工作区已加载 `Skill`，但 `App.tsx:1774-1820` 输入框仅能点按钮 `@角色`，无法输入 `@` 搜索仓库文件或输入 `/` 唤起已装技能，用户必须手敲完整相对路径。调研依据 R-U01。
  - **改动与验收**：新增 `packages/core/src/runtime/workspace-files.ts`（`listWorkspaceFiles` 跳过符号链接与构建/依赖/traces 目录）、`relay:listWorkspaceFiles` IPC 与 `ComposerAutocomplete.tsx`（支持键盘 `↑↓ / Tab / Enter / Esc` 选择 `@角色`、`@文件` 与 `/技能`）；新增 `workspace-files.test.ts`（2 项）与 `ComposerAutocomplete.test.tsx`（3 项）通过。

- [x] **[U-04] `[可用性跃迁]` 输入框 `⌘V` 剪贴板截图直粘与多模态图片消息透传** — `已完成`
  - **证据**：前端报错/UI 走查最自然的交互是直接截图 `⌘V` 粘进输入框，但 `App.tsx` 的 `textarea` 未处理剪贴板图片，`Message` 与 `NativeRuntime.buildCoreMessages` 也仅发送纯文本，无法将图片传给多模态模型。调研依据 R-U01。
  - **改动与验收**：定义 `ImageAttachment` 与防 XSS 的 `sanitizeImageAttachments` / `readImageAttachments`（仅允许 `data:image/(png|jpeg|webp|gif);base64,...` 且单张 ≤2MB、最多 4 张），支持 `App.tsx` 输入框 `onPaste` 截图预览与纯图发送、气泡内渲染图片、`ContextCompiler` 按固定视觉成本计入对话预算不驱逐历史文本、以及 `buildCoreMessagesForContext` 生成 AI SDK 多模态 `image` 分片；新增 `multimodal-vision.test.ts`（2 项）与 `MessageImageAttachments.test.tsx`（1 项）通过。

- [x] **[U-05] `[战略演进]` 桌面端透出 Plan-First 只读规划锁开关与异常中断一键 JSONL 断点续跑** — `已完成`
  - **证据**：`orchestrator.ts` 已实现 `setPlanMode(reqId, enabled)`（锁定写工具直至 `submit_plan`）与 `resumeLastRun(reqId)`（从 `.kite/traces/<runId>.jsonl` 恢复断点），但 `main/index.ts`、`preload/index.ts`、`server/src/index.ts` 与渲染层零调用，用户无法在界面开启只读规划锁或一键续跑失败/中断的任务。调研依据 R-U01 / R-U04。
  - **改动与验收**：`getRequirementDetail` 返回 `planModeActive`，补齐 `/plan-mode` 与 `/resume` HTTP 路由及 `relay:setPlanMode` / `relay:resumeLastRun` IPC，在 `ComposerControls` 增加「规划锁 / 规划只读」切换胶囊，并在上次运行 `interrupted / failed` 时在输入框上方展示「从检查点续跑」恢复横幅；新增 `plan-resume-surface.test.ts`（1 项）与 `PlanModeControls.test.tsx`（1 项）通过。

- [x] **[U-06] `[战略演进]` 交接单醒目渲染宿主实测印章（`harnessAttestation`）、计划审批卡专门化与真实美元成本遥测** — `已完成`
  - **证据**：`attemptVerifiedHandoff` 已生成 `HandoffCardPayload.harnessAttestation`（`verifiedByHarness`、`verificationRuns`、`touchedFiles`、`diffStat`），且 `AgentRun` 已计算 `costUsd`，但 `MessageCards.tsx` 的 `HandoffCard` 完全未展示宿主实证，且 `execution_plan` 门控卡沿用了阶段交接选人界面。调研依据 R-U03 / R-U04。
  - **改动与验收**：在 `HandoffCard` 渲染绿底「宿主实测通过」印章、校验命令 `exit 0` 耗时与 `diffStat`；针对 `gateKind === 'execution_plan'` 专门化 `GateCard`（「批准计划并解锁编码」）；导出 `formatRunTelemetrySummary` 并在会话顶栏展示累计 Token 与真实美元成本；新增 `HarnessAttestationAndCost.test.tsx` 3 项 jsdom 单测通过。

- [x] **[U-07] `[战略演进]` `ContextCompiler` 自动注入相关性排序的轻量级仓库符号地图（Repo Map）** — `已完成`
  - **证据**：`packages/core/src/runtime/context-compiler.ts` 未注入任何仓库目录与导出符号骨架，导致 `NativeRuntime` 开局盲跑多次 `list_dir / grep_search`。调研依据 R-U02。
  - **改动与验收**：新增 `packages/core/src/runtime/repo-map.ts`（`buildRepoMap` 提取 TS/JS/Py/Go/Rust 导出函数、类与接口签名，按需求标题与近期消息关键词打分并在字符预算内输出），接入 `collectPinnedSections` 与 `measurePinnedContextChars` 共享统计；新增 `repo-map.test.ts` 2 项集成测试通过。

- [x] **[U-08] `[战略演进]` `write_file` / `edit_file` 落盘后毫秒级内存语法实时诊断（Auto-Diagnostics）** — `已完成`
  - **证据**：`packages/core/src/runtime/tools.ts` 中 `write_file` 与 `edit_file` 写入 TS/JS/JSON 文件后不检查语法错误，Agent 改漏括号或写坏 JSON 需等到后续跑命令才暴露；且 `typescript` 属于 `devDependencies`，静态引用会导致生产 `.dmg` 缺包崩溃。调研依据 R-U02 / R-U05。
  - **改动与验收**：新增 `packages/core/src/runtime/diagnostics.ts`（动态安全加载工作区/宿主 `typescript` 执行 `transpileModule` 语法检查，缺失时降级为零依赖词法括号/字符串平衡检查 + `JSON.parse`），在 `write_file` / `edit_file` 出现语法错误时附带 `diagnostics` 与 `diagnosticNotice`；新增 `write-diagnostics.test.ts` 3 项单测通过。

- [x] **[U-09] `[可用性跃迁]` 右侧面板支持一键在本地 IDE（Qoder / Trae / Cursor / VS Code）或终端打开隔离 Worktree** — `已完成`
  - **证据**：本机 `/Applications` 实测装有 `Qoder CN IDE`、`Trae CN` 等应用但未配置 CLI `PATH`；`SpecRightPanel.tsx:738-785` 仅显示分支名与回滚按钮，用户想在熟悉编辑器或终端查看当前需求独立 `.relay-worktrees/<req>` 目录时无处可点。调研依据 R-U01。
  - **改动与验收**：新增 `packages/core/src/runtime/external-editors.ts`（`detectAvailableExternalApps` 自动识别 macOS `/Applications` 中含国内版名称的 `Qoder / Trae / Cursor / VS Code / iTerm / Warp / 终端 / 访达`，`buildOpenInAppArgs` 构造零 Shell 注入的 `open -a` 参数），新增 `relay:listExternalApps`、`relay:openInExternalApp` IPC 与 `SpecRightPanel`「本地打开」快捷栏；新增 `external-editors.test.ts`（2 项）与 `WorktreeQuickOpen.test.tsx`（1 项）通过。

- [x] **[U-10] `[战略演进]` 多 Worktree 并行调度状态微徽章与 `git merge-tree` 零破坏合并冲突预检** — `已完成`
  - **证据**：① 侧边栏需求列表仅有一个纯色小圆点，并行跑多个需求时看不出哪个需求卡在「待拍板」或「运行中」；② `mergeBranchToDefault` 直接在主工作区执行 `git merge`，用户在点「合并主分支」前无法预知是否存在冲突文件。调研依据 R-U03。
  - **改动与验收**：`WorktreeManager` 新增 `checkMergeClean(repoPath, branchName, defaultBranch)`（基于 `git merge-tree --write-tree --name-only` 内存三方合并零破坏检测冲突文件列表，低版本 Git 自动降级三参数 `merge-tree`），经 `relay:checkMergeClean` IPC 在右侧变更面板展示合并预检徽章；`brigade-workflow.ts` 新增 `deriveParallelMissionBadge` 接入侧边栏需求列表与活跃并行计数胶囊；新增 `merge-preflight.test.ts`（2 项）与 `MergePreflightPanel.test.tsx`（1 项）通过。


- [x] **[U-11] `[审查修复]` 统一代码审查修复：权限审批恢复 `running` 态、未提交改动自动落提交再合并/提 PR、Hub 纯截图粘贴 400 拦截及 PG 派发排序** — `已完成`
  - **证据**：① `orchestrator.ts:2729` 在审批通过后误查 `activeControllers.get(requirementId)`（实际键为 `requirementId:actorId`），导致审批放行后需求状态卡在 `waiting_human`、暂停按钮消失；② `checkMergeClean` 与 `mergeBranchToDefault` / `createPullRequest` 未处理 Agent 在隔离 Worktree 内未 `git commit` 的脏文件，导致点「合并主分支」提示 `Already up to date` 却未合并改动；③ Hub `POST /api/requirements/:id/messages` 拒绝纯图片粘贴（`content === ''` 返回 400）且 2MB 请求体限制无法容纳多张截图；④ `pg-store.ts` 对 `remote_dispatches` 缺少 `ORDER BY created_at ASC` 与联合索引。
  - **改动与验收**：修复为 `ownsController()` 校验；在 `checkMergeClean / mergeBranchToDefault / createPullRequest` 感知并自动提交 `req/*` 隔离分支未提交改动；Hub 支持纯图粘贴并放宽请求体上限至 8MB；补齐 PG 索引与排序；新增 `unified-review-fixes.test.ts`（2 项）与 `validation.test.mjs` 断言通过。


- [x] **[U-12] `[可用性跃迁]` 右侧面板打通后台预览进程一键启停、ANSI 清洗端口探测与实时日志查看** — `已完成`
  - **证据**：`background-sessions.ts` 仅向 Agent 暴露后台进程工具，桌面端用户无法查看 Agent 拉起的开发服务，也无法一键启动 `pnpm dev` 并点击预览链接。调研依据 R-U06。
  - **改动与验收**：实现 `stripAnsiCodes`、`extractPreviewUrls`（自动将 `0.0.0.0` 归一化为 `localhost`）与 `detectDefaultDevCommand`；在 `orchestrator.ts` 增加带 `evaluateCommandPolicy` 安全校验的后台会话管理接口并透出 IPC；在 `SpecRightPanel.tsx` 增加后台预览进程卡片（命令启动、预览 URL 一键打开浏览器、实时日志展开与停止）；新增 `background-preview.test.ts`（3 项）与 `BackgroundSessionPanel.test.tsx`（1 项）通过。

- [x] **[U-13] `[战略演进]` 扩展 `@relay-space/eval` 至 8 项回归基准 + `--live` 真实模型微仓库修复跑分器，并修复 CI `macos-latest` 排队超时饥饿** — `已完成`
  - **证据**：① `@relay-space/eval` 原仅有 5 项离线基准，尚未覆盖 Repo Map 预算排序、写时语法诊断与 `git merge-tree` 冲突预检，且缺乏针对真实 LLM（Claude / DeepSeek / Qwen / GPT）的端到端微仓库修复跑分入口；② GitHub Actions `.github/workflows/ci.yml` 使用 `macos-latest`，触发 15 分钟队列超时被取消（`steps: []`, `runner_name: ""`）。调研依据 R-U06。
  - **改动与验收**：在保持默认 `runEvalSuite()` 5 项兼容原测试不变的前提下，新增 `EXTENDED_EVAL_TASKS`（`eval-06..08`，`--all` 共 8/8 通过）与 `live-bench.ts`（`runLiveModelEval` + `LIVE_BENCH_TASKS`，强制以宿主 `.kite/verify.json` 独立核验防模型虚报完成）；将 `ci.yml` 切换至秒级启动的 `ubuntu-latest` 并纳入 `pnpm eval -- --all`；新增 `eval.test.mjs` 3 组断言通过。

- [x] **[U-14] `[战略演进]` `kite-server` 内置零安装浏览器 Web 协同工作台（`GET /`）并补齐 Runner 心跳超时清理（关闭 `GAP-04`）** — `已完成`
  - **证据**：① 产品经理、架构师、评审人员及 Windows/移动端同事在未装 macOS 桌面端时无法访问 `http://<hub>:7878` 参与规格共编与门控拍板；② `FEATURE_MAP.md` `GAP-04` 指出 `/api/runners/register` 无心跳超时驱逐。调研依据 R-U06。
  - **改动与验收**：新增零外部依赖单页工作台 `packages/server/src/web-ui.ts`（支持口令注册/登录、SSE 实时消息流、Living Spec 编辑、澄清卡作答、门控审批、宿主实测印章与持棒人分支 Diff 查看），在 `enforceHost` 校验后放行同源 `Origin` 请求并严格拦截跨站 `Origin`（403）；新增 `runnerTtlMs` 与 `pruneStaleRunners()` 关闭 `GAP-04`；新增 `web-and-runners.test.mjs` 2 项集成测试通过（server 20/20 全绿）。

- [x] **[U-15] `[战略演进]` 内置 `.kite/` 工程规范一键初始化模板（`verify.json + hooks.json + skills + agents`）并补齐中台部署文档（关闭 `GAP-08`）** — `已完成`
  - **证据**：① 新接入仓库需手动创建 `.kite/verify.json`、`.kite/skills/` 与 `.kite/agents/`，上手门槛偏高；② `FEATURE_MAP.md` `GAP-08` 指出 `README*.md` 缺少 `packages/server` 全部 `KITE_*` 环境变量与部署说明。
  - **改动与验收**：新增 `packages/core/src/runtime/starter-templates.ts`（内置 `fullstack-ts`、`python-service`、`go-rust-service` 三套模板，自动识别仓库包管理器与测试命令，默认无损跳过已存在文件），在 `SettingsView`「工作区与 Git」新增一键写入面板；在 `README.md` 与 `README.zh-CN.md` 完整补齐 13 个 `KITE_*` 环境变量对照表、Web 工作台访问说明与 `--all / --live` 跑分命令（关闭 `GAP-08`）；新增 `starter-templates.test.ts`（2 项）与 `StarterTemplatesSettings.test.tsx`（1 项）通过。

## 产品精细化打磨条目（分支 `iter/v5-product-polish`，P 系列）

- [x] **[P-01] `[工程卫生]` 清理 `packages/desktop/package.json` 未使用的 `zustand` 依赖（关闭 `GAP-07`）** — `已完成`
  - **证据**：`FEATURE_MAP.md` `GAP-07` 指出 `zustand` 声明后全仓零引用。
  - **改动与验收**：移除 `zustand` 并同步 `pnpm-lock.yaml`，桌面构建与测试全绿。

- [x] **[P-02] `[体验精雕]` 结构化交互式 Diff 审阅器 + 单文件无损回滚 + 点击代码行引用 `@file#L`** — `已完成`
  - **证据**：`SpecRightPanel.tsx:1079` 原以纯文本 `<pre>` 输出整份 `git diff`，未跟踪新文件不显示、不支持按文件折叠、无双色行号且无法单文件回滚或点击行号引用到输入框。
  - **改动与验收**：新增同构 `parseUnifiedDiff` / `formatDiffLineRangeRef`、`WorktreeManager.getDiff` 未跟踪新文件合成 Diff、`WorktreeManager.discardFileChanges` / `relay:discardWorktreeFile` 单文件安全回滚，以及 `<StructuredDiffViewer />`（覆盖本地与 Hub 远程分支审阅）；新增 `diff-and-discard.test.ts`（2 项）与 `StructuredDiffViewer.test.tsx`（1 项）通过。

- [x] **[P-03] `[体验精雕]` 新用户首次启动 10 秒三步引导向导卡（First-Run Onboarding）** — `已完成`
  - **证据**：首次打开默认处于零 Key `Demo` 模拟态且空会话区仅有单颗按钮，用户易困惑为何未读写本地代码。
  - **改动与验收**：新增 `<OnboardingGuideCard />` 与 `isDemoModeUnconfigured`，支持一键选择本地仓库、自动探测并一键启用本机已装 `Qoder / Claude Code / Codex` CLI、跳转 API 模型配置或企业中台登录；新增 `OnboardingGuideCard.test.tsx`（2 项）通过。

- [x] **[P-04] `[性能优化]` MCP Server 会话级热连接池复用与子进程崩溃自动自愈** — `已完成`
  - **证据**：`FEATURE_MAP.md` `M-04` 指出每次 `run()` 均冷启动 spawn 并关闭 stdio MCP 子进程，连续对话重复消耗握手时间。
  - **改动与验收**：在 `mcp-client.ts` 新增 `McpConnectionPool` 与 `sharedMcpConnectionPool`（默认 5 分钟空闲 TTL、配置变更自动隔离、子进程异常退出即时剔除并在下轮自动重连，`interruptAllRunsAndWait` 与设置页修改 MCP 配置时确定性回收），接入 `NativeRuntime`；新增 `mcp-pool.test.ts` 通过且原 `mcp-client.test.ts` 10 项全绿。

## 完美开箱 Harness 攻坚条目（分支 `iter/v6-perfect-harness`，P-05 ~ P-08）

- [x] **[P-05] `[核心体验]` 工作模式直选器 + 移除「公共 AI」噪音 + 免 `@` 自然消息自动路由 + 打包版默认沙盒修复** — `已完成`
  - **证据**：`App.tsx:1998-2065` 原展示 `公共 AI (4)` 与虚拟角色按钮；`orchestrator.ts:1415-1428` 在 `batonActorId` 为真人且未敲 `@研发` 时 `triggerBatonRun` 直接返回 `null`；macOS Finder 双击打开 `Kite.app` 时 `process.cwd() === '/'` 导致默认工作区落到系统根目录。
  - **改动与验收**：新增 `WORK_MODE_OPTIONS`、`parseSlashModeCommand`，`sendHumanMessage` 支持 `preferredMode` 并在 `batonActorId` 非 AI 时自动回落阶段默认模式；`ComposerControls` 新增工作模式胶囊，`ComposerAutocomplete` 新增 `/编码 /方案 /澄清 /评审`，`App.tsx` 移除 `公共AI` 冗余按钮，`main/index.ts` 新增 `resolveDefaultPlaygroundDir()`；新增 `work-mode-routing.test.ts`（2 项）与 `WorkModeComposer.test.tsx`（2 项）通过。

- [x] **[P-06] `[确定性验证]` 右侧面板「运行宿主门禁」一键实测 + 本地预览端口 HTTP 探活实证挂载** — `已完成`
  - **证据**：`runHarnessVerificationGate` 原仅在 AI 调 `handoff_baton` 时触发，人类无法主动点按钮跑 `.kite/verify.json`；后台预览进程端口未纳入验证实证。
  - **改动与验收**：新增 `probeLocalPreviewUrl`、`orchestrator.runRequirementVerification(reqId)`（运行 `.kite/verify.json` + 探测活跃预览 URL 的 HTTP 200 与 `<title>` 并落库 `VerificationEvidence`）、`relay:runVerificationGate` IPC 与 `SpecRightPanel`「运行宿主门禁」按钮；新增 `manual-verification.test.ts`（1 项）与 `ManualVerifyButton.test.tsx`（1 项）通过。

- [x] **[P-07] `[P0 缺口清零]` 真实实现 `FeishuChannelBridge`（Webhook + OpenAPI 卡片 + HMAC 签名）与 `/api/webhooks/feishu` 双向回调（关闭 `GAP-01` & `GAP-06`）** — `已完成`
  - **证据**：`packages/core/src/channels/channel-adapter.ts:45` 原为 `// v0.2` 空实现，`RelayOrchestrator` 未挂载，`FEATURE_MAP.md` 列为唯一 P0 缺口。
  - **改动与验收**：实现 `FeishuChannelBridge`、`computeFeishuWebhookSign`、`buildFeishuInteractiveCard`，挂载至 `RelayOrchestrator.emit` 自动投影消息（严格过滤 `tool_trace` 与飞书来源防环路）；在 `kite-server` 新增带 `feishuVerificationToken` 验签的 `POST /api/webhooks/feishu`（支持 `url_verification`、门控卡片按钮回调与群消息 `externalMsgId` 幂等回流），补齐设置页表单；新增 `feishu-bridge.test.ts`（2 项）与 `feishu-webhook.test.mjs`（1 项）全绿。

- [x] **[P-08] `[真机交付]` 同步 `/Users/gavin/Documents/Fosun-AI/kite` 主仓、重启本机 `7878` 中台并重编安装 `/Applications/Kite.app`** — `已完成`
  - **证据**：本机 `/Users/gavin/Documents/Fosun-AI/kite` 停留在旧提交 `0b3bfcb`，`7878` 服务与 `/Applications/Kite.app` 尚未包含新功能。
  - **验收标准**：`main` 合入后同步主仓，重启 `7878` 并用 `curl` 验证 `/` 返回 `200 text/html`，构建并替换安装 `/Applications/Kite.app` 且核验产物完整性。

## 全站交互异常专项排查与修复（分支 `iter/v7-interaction-polish`，I-01 ~ I-05）

- [x] **[I-01] `[外链点击异常]` Electron 主窗口点击 PR/MR 或 Markdown 外链弹出空白内部窗口而非系统浏览器** — `已完成`
  - **证据**：`packages/desktop/src/main/index.ts:595-617` `createWindow()` 未注册 `setWindowOpenHandler` 与 `will-navigate` 拦截，点击 `<a target="_blank">` 默认拉起 Electron 子窗口。
  - **改动与验收**：新增 `resolveExternalUrlAction`（仅允许 `http:/https:` 调 `shell.openExternal`，拦截 `file:/javascript:`），接入 Electron `mainWindow.webContents` 与 `MarkdownView`；新增 `external-url-guard.test.ts` 通过。

- [x] **[I-02] `[遮罩/ESC 失灵]` 模态弹窗点击外部遮罩无反应 + 多处弹窗与全屏视图按 `ESC` 无法关闭** — `已完成`
  - **证据**：`Modals.tsx:32-56` `ModalShell` 漏绑外层 `onClick={onClose}` 与 `Escape` 监听；`SettingsView`、全屏 Spec 画布、`updateModalOpen` 均无法按 `ESC` 退出。
  - **改动与验收**：统一在 `ModalShell` 补齐遮罩点击与输入法安全的 `ESC` 关闭，为 `SettingsView`（优先退二级编辑表单，再退回主界面）、全屏文档画布、更新弹窗补齐 `ESC`；`SettingsModal.esc.test.tsx`（10 项）与 `InteractionPolish.test.tsx` 全绿。

- [x] **[I-03] `[弹层遮挡/穿透]` `⌘K` 命令面板层级被 `z-50` 弹窗遮挡，且 `Tab` 切焦点后按 `ESC` 穿透误关底层弹窗** — `已完成`
  - **证据**：`App.tsx:2532` 中 `CommandPalette` 早于后续 `z-50` 弹窗渲染，同开时被遮挡；`CommandPalette.tsx:163` 仅在 `<input>` 监听 `ESC`，焦点移至结果按钮时按 `ESC` 冒泡关闭底层弹窗。
  - **改动与验收**：`CommandPalette` 移至 `App.tsx` 最顶层并升为 `z-[70]`，采用 `window` 捕获阶段拦截 `ESC`（`preventDefault + stopPropagation`）；由 `InteractionPolish.test.tsx` 验证。

- [x] **[I-04] `[气泡粘滞/未读残留]` 「上下文窗口」气泡点外部/按 `ESC` 不关闭、与模型/模式下拉重叠，且侧边栏未读点不清除** — `已完成`
  - **证据**：`App.tsx:2252` `contextPopoverOpen` 缺少外部 `mousedown` / `Escape` 收起及与 `ComposerControls` 互斥收起；`unreadReqIds` 仅在点 Toast 时清除，从侧边栏/看板进入需求不清除。
  - **改动与验收**：新增 `contextPopoverRef` 外部点击与捕获期 `ESC` 关闭，打开 `ComposerControls` 菜单自动互斥收起；切换 `activeReqId` 自动清除未读并在侧边栏展示未读绿点。

- [x] **[I-05] `[点击异常/防连点]` 看板拖拽误触打开详情、看板优先级点不动、顶栏优先级/升级状态不同步、预览态勾选 AC 强跳源码态及 Git/门禁按钮无防连点锁** — `已完成`
  - **证据**：`ProjectBoardView.tsx:414,423` 拖拽松手偶发紧跟 click 且漏绑 `PriorityPill.onClick`；`App.tsx:1388,1411` 未同步更新 `requirements`；`SpecRightPanel.tsx:399,872` 渲染态点 AC 强切 `source` 未保存，且 4 个耗时按钮无 `disabled` 防重入锁。
  - **改动与验收**：增加拖拽结束 180ms 防幽灵点击与看板优先级直点；修复顶栏 `requirements` 状态同步；渲染态点 AC 直接持久化不跳源码框；右侧 4 个 Git/门禁按钮增加 `gitActionBusy` 防连点锁并支持预览命令回车启动；由 `InteractionPolish.test.tsx` 实测通过。
