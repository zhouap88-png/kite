# Kite 自主迭代阻塞记录 (BLOCKED)

> 遇到环境问题（缺 API Key、端口冲突、无网络、需人工授权等）登记于此，然后切去做其他条目，不硬绕。

- **Electron 桌面窗口无法在当前无头 shell 启动（`iter/agent-kite-20261216`）**：涉及桌面渲染层的改动（K-08 `SpecRightPanel` 新增 AC 编号、K-09 `ProjectBoardView` 未闭环缺陷/负载口径、K-13 `SettingsModal` 打开时同步 settings）已通过 `pnpm typecheck` / `pnpm build` 与共享 core 纯函数单测覆盖（`nextAcId` / `isActiveWorkItem` / `isOpenBug`），但**未做 Electron 界面肉眼走查**；桌面端自动化测试框架仍缺失（FEATURE_MAP GAP-05）。
