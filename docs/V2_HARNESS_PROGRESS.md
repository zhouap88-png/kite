# Kite v2.0 Harness-First 升级进度存档

- **工作树路径**：`/Users/gavin/Documents/Fosun-AI/kite-v2-harness`
- **当前分支**：`feat/v2-harness-core`（基于 `main@31c6856` 切出，尚未 `git push`）
- **当前状态**：工作树干净，本地 `pnpm test`（**102/102**：Core 92 + Server 10）与 `pnpm typecheck` 全绿。

---

## 已完成部分

### Phase 1 · 确定性与安全底座（Commit `a8db068`）
- `packages/core/src/runtime/seatbelt-sandbox.ts`：macOS 原生 `/usr/bin/sandbox-exec`（Seatbelt）默认进程写边界沙箱，按次隔离 `TMPDIR`，仅允许写入当前 `worktreePath` 与包缓存，内核级封堵对外部目录与 `.git/` 的写入（即便通过 `node -e` 等解释器绕过也会被 XNU 内核拦下）。
- `packages/core/src/runtime/hooks-runner.ts`：支持 `.kite/hooks.json` 的 `preToolUse` / `postToolUse` / `preHandoff` 确定性执行级钩子。
- `packages/core/src/runtime/harness-gate.ts` + `orchestrator.ts`：支持 `.kite/verify.json` 宿主强制验收门禁——`@研发` 交棒前由宿主亲自跑校验命令，失败直接拦截打回，通过后自动采集真实 `git status/diff` 与命令退出码写入 `HandoffCardPayload.harnessAttestation` 与 `[宿主实测通过]` Evidence。
- **Plan-First 读写双态锁**：`setPlanMode` / `submit_plan` 工具 / `resolveGate` 批准计划自动解锁写文件；同时已开放 `@评审` 的受控 `run_command` 权限。
- 回归单测：`packages/core/src/__tests__/harness-phase1.test.ts`（4 项全绿）。

### Phase 2A · 控制循环、实时插话、Trace 恢复与计费（Commit `f54161b`）
- `packages/core/src/runtime/model-pricing.ts`：多模型真实单价计费表（`calculateModelCostUsd`）+ 429/5xx 指数退避重试与 `fallbackModel` 自动切换（`withRetryAndFallback`）。
- `packages/core/src/runtime/run-trace.ts`：每次运行自动向 `.kite/traces/<runId>.jsonl` 落盘结构化轨迹，支持 `buildResumeContextFromTrace` 与 `orchestrator.resumeLastRun()` 断点续跑。
- `packages/core/src/runtime/native-runtime.ts` + `orchestrator.ts`：
  - 解除 12 步硬锁，改为 `maxSteps (默认 40) / maxTokens (180k) / maxDurationMs (5min)` 三重预算分批控制循环，触顶时执行无工具优雅降级总结步生成 `[预算触顶 · 续跑断点]`；
  - **群聊中途实时插话（Streaming Steer）**：Agent 运行中人类发消息不再暴力杀掉重跑，自动入队 `steerQueues` 在下一批工具步前热注入上下文；
  - **交互式工具审批卡**：新增 `tool_approval_card`、`requestToolApproval` 与 `resolveToolApproval`（中止时自动释放挂起 Promise）。
- 回归单测：`packages/core/src/__tests__/harness-phase2a.test.ts`（4 项全绿）。

---

## 明天续做顺序

1. **先同步主干**：在 `/Users/gavin/Documents/Fosun-AI/kite-v2-harness` 执行 `git fetch origin && git rebase origin/main`，吸收已合并进 `main` 的 `K-01 ~ K-16`（特别保留 `K-01` `fullStream` error 抛出与 `K-02/K-14` controller 归属守卫），跑通全量测试。
2. **Phase 2B · 工具内核换代与真 MCP Client**：
   - 真 `stdio / HTTP` JSON-RPC 2.0 MCP Client（`mcp-client.ts`）挂载 `.kite/mcp.json` 为可执行 `CoreTool`；
   - `rg / git grep` 正则 + Glob 检索、原子多块 `edit_file`（附增量 TS 语法 Diagnostics 直注）、大输出落盘分页；
   - `@path/to/file.ts#L10-50` 上下文切片自动注入；
   - `BackgroundSessionManager` 持久后台进程会话管理器。
3. **Phase 3 · 内部 Eval Harness (`packages/eval`)**：基准微仓库任务集与量化回归记分卡。
4. **Phase 4 · 顶级工程师控盘 UI + 重新打包**：流式气泡、交互式行级批注 Diff、输入框 `@文件` 补全与 `⌘V` 粘贴截图、一键打开 IDE/终端、`git merge-tree` 冲突预检与 Squash Merge、实时成本账单与按角色配异构模型 UI、更新 `docs/FEATURE_MAP.md` 与三语 `README` 沙箱说明，最后 `pnpm dist:mac` 重新打包并通过 PR 合入 `main`。
