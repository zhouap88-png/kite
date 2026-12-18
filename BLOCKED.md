# Kite 自主迭代阻塞记录 (BLOCKED)

> 遇到环境问题（缺 API Key、端口冲突、无网络、需人工授权等）登记于此，然后切去做其他条目，不硬绕。

- **Electron 桌面窗口无法在当前无头 shell 启动（`iter/agent-kite-20261216`）**：涉及桌面渲染层的改动（K-08 `SpecRightPanel` 新增 AC 编号、K-09 `ProjectBoardView` 未闭环缺陷/负载口径、K-13 `SettingsModal` 打开时同步 settings）已通过 `pnpm typecheck` / `pnpm build` 与共享 core 纯函数单测覆盖（`nextAcId` / `isActiveWorkItem` / `isOpenBug`），但**未做 Electron 界面肉眼走查**；桌面端自动化测试框架仍缺失（FEATURE_MAP GAP-05）。

- **外部联网搜索接口瞬时 503（`iter/v3-usability-harness` · 2026-12-17）**：调用 `search_web` 时上游返回 `503 No available channel for model gemini-3.5-flash`。本轮调研飞轮（`R-U01 ~ R-U03`）已改为结合本机已安装的真实竞品应用/CLI 实测（`/Applications/Qoder*.app`、`Trae CN.app`、`WorkBuddy.app`、`claude`、`codex`、`git 2.54.0`）与仓库源码取证完成，不影响本地 TDD 闭环推进；Electron 渲染层交互统一补充 `vitest + jsdom` 组件自动化测试验证。
