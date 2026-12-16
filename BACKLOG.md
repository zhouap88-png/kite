# Kite 自主迭代 BACKLOG

> 状态枚举：`待处理` | `进行中` | `已完成` | `待人决定`
> 规则：每条必须附具体证据（报错/文件行号/复现路径），单条改动不超过 300 行。

## 待处理

- [ ] **[B-01] `packages/server` 缺少自动化集成测试**
  - **证据**：`packages/server/src/index.ts` 已实现 `/api/health`、`/api/presence`、`/api/events` (SSE)、`/api/projects`、`/api/requirements`、`/api/runners/register`，但 `packages/server` 下无任何 Vitest 测试，CI 仅测了 `packages/core`。
  - **预期改动**：为 `packages/server` 补充 HTTP + SSE 联机与在线状态检测测试（<150 行）。

- [ ] **[B-02] 需求作战群顶部缺少直接修改「标题 / 优先级 / 所属项目 / 截止日期」的内联编辑**
  - **证据**：`packages/desktop/src/renderer/src/App.tsx` 作战群顶部只展示了标题和阶段胶囊，用户在群里发现优先级或归属项目不对时必须退回项目看板修改。
  - **预期改动**：在作战群顶部支持点击优先级胶囊循环切换 `P0/P1/P2`（<80 行）。

- [ ] **[B-03] 角色编辑弹窗切换左侧角色时，若刚保存或新建后状态需自动同步最新 `actors`**
  - **证据**：`packages/desktop/src/renderer/src/components/Modals.tsx` 中 `RolesManagerModal` 仅在挂载时初始化 `name / avatar / kind` state，关闭后再重新打开时可能保留上一次编辑的旧表单内容。
  - **预期改动**：在 `useEffect([open, selectedId])` 中同步表单状态（<60 行）。

- [ ] **[B-04] 飞书长连接（`FeishuChannelBridge`）真实事件收发与卡片回调接入**
  - **状态**：`待人决定`（需真实飞书应用 App ID / Secret 联调验证，且需决定是否引入 `@larksuiteoapi/node-sdk` 依赖）。
