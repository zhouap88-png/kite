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

- [ ] **[B-04] 飞书长连接（`FeishuChannelBridge`）真实事件收发与卡片回调接入**
  - **状态**：`待人决定`（需真实飞书应用 App ID / Secret 联调验证，且需决定是否引入 `@larksuiteoapi/node-sdk` 依赖）。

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

