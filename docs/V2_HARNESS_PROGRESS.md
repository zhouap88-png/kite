# Kite v2.0 Harness-First 升级进度存档

- **分支**：`feat/v2-harness-core`（已合并最新 `origin/main`，即将通过 PR 合入 `main`）
- **验证状态**：`pnpm typecheck` 全绿、`pnpm test` 全绿（Core **192/192** + Server **13/13** + Eval **1/1（5 项基准 100% 通过）** = **206/206**）、`pnpm build`（Core + Server + Desktop）全绿。

---

## 已全部完成（Phase 1 + Phase 2A + Phase 2B + Phase 3）

### Phase 1 · 确定性与安全底座
- `packages/core/src/runtime/seatbelt-sandbox.ts`：macOS 原生 `/usr/bin/sandbox-exec`（Seatbelt）默认进程写边界沙箱，按次隔离 `TMPDIR`，仅允许写入当前 `worktreePath` 与包缓存，内核级封堵对外部目录与 `.git/` 的写入。
- `packages/core/src/runtime/hooks-runner.ts`：支持 `.kite/hooks.json` 的 `preToolUse` / `postToolUse` / `preHandoff` 确定性执行级钩子。
- `packages/core/src/runtime/harness-gate.ts` + `orchestrator.ts`：支持 `.kite/verify.json` 宿主强制验收门禁——`@研发` 交棒前由宿主亲自跑校验命令，失败直接拦截打回，通过后自动采集真实 `git status/diff` 与命令退出码写入 `HandoffCardPayload.harnessAttestation` 与 `[宿主实测通过]` Evidence。
- **Plan-First 读写双态锁**：`setPlanMode` / `submit_plan` 工具 / `resolveGate` 批准计划自动解锁写文件。
- 回归单测：`packages/core/src/__tests__/harness-phase1.test.ts`（4 项全绿）。

### Phase 2A · 控制循环、实时插话、Trace 恢复与计费
- `packages/core/src/runtime/model-pricing.ts`：多模型真实单价计费表（`calculateModelCostUsd`）+ 429/5xx 指数退避重试与 `fallbackModel` 自动切换（`withRetryAndFallback`）。
- `packages/core/src/runtime/run-trace.ts`：每次运行自动向 `.kite/traces/<runId>.jsonl` 落盘结构化轨迹，支持 `buildResumeContextFromTrace` 与 `orchestrator.resumeLastRun()` 断点续跑。
- `packages/core/src/runtime/native-runtime.ts` + `orchestrator.ts`：
  - `maxSteps (默认 40) / maxTokens (180k) / maxDurationMs (5min)` 三重预算分批控制循环，触顶时执行无工具优雅降级总结步生成 `[预算触顶 · 续跑断点]`；
  - **群聊中途实时插话（Streaming Steer）**：Agent 运行中人类发送非 `@mention` 追问时不再暴力杀掉重跑，自动入队 `steerQueues` 在下一批工具步前热注入上下文（显式 `@角色` 仍立即中断并重新派发）；
  - 与 `main` 统一交互式工具审批卡（`ToolApprovalCardPayload` + `resolveToolApproval` + 桌面端三档权限 UI）。
- 回归单测：`packages/core/src/__tests__/harness-phase2a.test.ts`（4 项全绿）。

### Phase 2B · 工具内核换代与上下文切片注入
- **真 MCP Client（已与 `main` 合流）**：`packages/core/src/runtime/mcp-client.ts` 支持 stdio / HTTP JSON-RPC 2.0 真连接并按角色白名单注册为 `mcp__<server>__<tool>`。
- **高性能 `grep_search`**：`packages/core/src/runtime/tools.ts` 优先调用 `rg`（ripgrep），支持 `isRegex`、`glob`、`contextLines` 与 `maxMatches` 安全截断，无 `rg` 时无缝降级至支持正则与 glob 的安全目录遍历。
- **多块原子 `edit_file`**：支持 `edits: Array<{ target, replacement }>` 批量编辑，任意一块未命中即原子回滚不写盘。
- **`@path/to/file.ts#L10-50` 精准行范围注入**：`packages/core/src/runtime/context-compiler.ts` 新增 `extractFileSliceRefs()` 与 `resolveFileSlices()`，自动将群聊引用的代码切片安全注入系统提示词（经 `resolveSafePath` 防越界）。
- **持久后台会话管理**：新增 `packages/core/src/runtime/background-sessions.ts`（`BackgroundSessionManager`）与 `start_bg_session` / `read_bg_session` / `stop_bg_session` 工具，支持启动 dev server / watch 测试并在 `interruptRun` / `interruptAllRuns` 时按进程组安全回收。
- 回归单测：`packages/core/src/__tests__/harness-phase2b.test.ts`（4 项全绿）。

### Phase 3 · 内部 Eval Harness (`packages/eval`)
- 新增 `@relay-space/eval` workspace 包（`packages/eval/`），内置 5 个可复现微仓库回归评测任务：
  1. `eval-01-seatbelt-boundary`（Seatbelt OS 级写边界防逃逸）
  2. `eval-02-deterministic-gate`（`.kite/verify.json` 宿主门禁拦截与放行）
  3. `eval-03-atomic-multiedit`（多块原子编辑回滚与提交）
  4. `eval-04-context-slice-injection`（`@file#L` 精准注入与越界防御）
  5. `eval-05-budget-trace-resume`（JSONL Trace、成本核算与断点续跑）
- 支持 `pnpm eval` 输出量化 Markdown / `--json` 记分卡，并纳入 `pnpm test` 回归防线。
