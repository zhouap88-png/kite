# Kite 自主迭代 BACKLOG

> 状态枚举：`待处理` | `进行中` | `已完成` | `待人决定`
> 规则：每条必须附具体证据（报错/文件行号/复现路径），单条改动不超过 300 行。

## 待处理

- [x] **[B-01] `[体验修复]` `packages/server` 缺少自动化集成测试** — `已完成`
  - **证据**：`packages/server/src/index.ts` 已实现 `/api/health`、`/api/presence`、`/api/events` (SSE)、`/api/projects`、`/api/requirements`、`/api/runners/register`，但 `packages/server` 下无任何 Vitest 测试，CI 仅测了 `packages/core`。
  - **预期改动**：为 `packages/server` 补充 HTTP + SSE 联机与在线状态检测测试（<150 行）。

- [ ] **[B-02] `[体验修复]` 需求作战群顶部缺少直接修改优先级的内联编辑**
  - **证据**：`packages/desktop/src/renderer/src/App.tsx` 作战群顶部只展示了标题和阶段胶囊，用户在群里发现优先级不对时必须退回项目看板修改。
  - **预期改动**：在作战群顶部支持点击优先级胶囊循环切换 `P0/P1/P2`（<80 行）。

- [ ] **[B-03] `[体验修复]` 角色编辑弹窗重新打开时表单状态未与最新 `actors` 同步**
  - **证据**：`packages/desktop/src/renderer/src/components/Modals.tsx` 中 `RolesManagerModal` 仅在挂载时初始化 `name / avatar / kind` state，关闭后再重新打开时可能保留上一次编辑的旧表单内容。
  - **预期改动**：在 `useEffect([open])` 中同步表单状态（<60 行）。

- [ ] **[B-05] `[战略演进]` 工作区 `.kite/mcp.json` / `.mcp.json` 自动探测与 Runtime 上下文注入**
  - **调研证据**：R-04（ACP/MCP 桌面端零配置架构）表明工作区级 MCP 配置自动透传是桌面 AI 工具的标配。
  - **预期改动**：在 `packages/core` 实现 `loadWorkspaceMcpServers()` + 单测，并在 `ContextCompiler` 注入已配置 MCP 服务清单（<120 行）。

- [x] **[B-06] `[战略演进]` 子任务评审轮次 ≥ 3 自动触发人工升级门控（防 AI 无限返工）** — `已完成`
  - **调研证据**：R-02（Brigade）+ R-05（Claude Code/OpenHands 程序化守卫）指出必须程序化拦截无限返工循环。
  - **预期改动**：在 `orchestrator.ts` 中检测 `subtask.reviewRounds >= 3` 且进入 `rework` 时，自动发出人工升级门控卡片并置需求为 `waiting_human` + TDD 单测（<100 行）。

- [x] **[B-07] `[战略演进]` 群聊消息悬停一键「转为 AC 验收项」与「沉淀至经验账本」** — `已完成`
  - **调研证据**：R-06（Linear Asks / Slack Message Action UX）指出低摩擦悬停操作是打通非结构化群聊到结构化资产的关键。
  - **预期改动**：在 `orchestrator.ts` 增加 `promoteMessageToAc` / `promoteMessageToMemory`，IPC 透出，并在 `MessageCards.tsx` 增加极简悬停操作胶囊 + TDD 单测（<180 行）。

- [ ] **[B-04] 飞书长连接（`FeishuChannelBridge`）真实事件收发与卡片回调接入**
  - **状态**：`待人决定`（需真实飞书应用 App ID / Secret 联调验证，且需决定是否引入 `@larksuiteoapi/node-sdk` 依赖）。
