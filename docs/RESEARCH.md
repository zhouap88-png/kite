# Kite 产品与技术调研档案 (RESEARCH)

> 本文件由自主迭代的「调研飞轮」持续维护。每条调研必须回答：**别人怎么做的 → 解决了什么真痛点 → Kite 该借鉴什么、该刻意拒绝什么 → 拆出的可执行 Backlog 项**。

---

## R-01 · HiFox (`help.hifox.com`) — 多人与多 Agent 协作空间
- **核心架构**：云端编排控制面 + 本地 Local Daemon + 四层解耦（`Task / Agent / Runtime / Computer`）+ Git Worktree 隔离；支持 20+ 外部 Coding CLI 作为 Runtime；飞书/钉钉/企微双向集成；经验账本与自动化触发器（Cron / 状态变更 / 评论关键词 / Webhook）。
- **对 Kite 的借鉴**：
  - 经验账本（已落盘 `.kite/memory.md`）、Worktree 隔离、支持插拔外部 CLI（已实现 `Claude Code / Codex` 适配器）。
- **Kite 的差异化取舍**：
  - HiFox 重心仍是 Linear/Jira 式工单看板、群聊只是外部通知通道；**Kite 坚持「需求是一等公民 = 专属人机作战群 + 活文档共编」**，自带原生 Runtime 零配置开箱即用。

## R-02 · Brigade (`brigade-cloud`) — 多 Agent 制衡式研发工作流
- **核心架构**：角色与流程分离；**派生状态绝不落盘**（单一真相来源）；`Clarify → Frame → Plan → Build(任务包/子任务) → Deliver`；`G1/G2/G3` 人类门控 + 事实核对闸；**修复前滚（Fix-Forward）** 处理线上缺陷；扁平追加审计日志；轻量 Slice 跳过重设计阶段。
- **对 Kite 的借鉴**：
  - 已吸收：派生「球在谁手里」、子任务拆分（`BE/FE/QA`）、扁平日志、意图分级（Lite vs Full）、线上 Bug 修复前滚（`D1/D2`）、一等公民验证证据（Evidence）。
- **待深挖演进方向**：
  - 评审轮次超限升级机制（如同一子任务连续返工 ≥ 3 轮自动触发人类介入卡点）；
  - 看板/群聊中的澄清问题支持「留到技术方案阶段再定（Tentative）」选项。

## R-03 · Meta Muse & Qoder — 极简 macOS 体验与人机文档共编
- **核心亮点**：
  - Muse：极简浅色 macOS 原生质感、毛玻璃侧边栏、大留白、去工具化、细腻点击反馈；
  - Qoder：文档同时支持「Markdown 渲染视图 + 源文件格式 + 实时编辑」无缝切换。
- **待深挖演进方向**：
  - 探索 **ACP（Agent Client Protocol）** 与 **MCP Server 动态配置面板**，让 Kite 既能作为独立 Runtime 又能无缝连接外部工具生态；
  - 探索 **需求群内消息引用回复 & 从任意群消息一键转为 AC 项 / 子任务 / 经验账本条目**（真正打通“群聊 → 结构化需求资产”的最后一厘米）。

---

## 下一轮建议重点调研主题（供调研飞轮选用）
1. **ACP (Agent Client Protocol) 与 MCP 桌面端零配置集成最佳实践**（调研 Zed / Cursor / Claude Desktop）。
2. **AI Coding Agent 上下文压缩（Compaction）与长会话成本控制**（调研 Claude Code / Codex / OpenHands）。
3. **群聊消息到结构化资产的一键转化交互**（调研 Slack Canvas / Linear Asks / Notion AI）。
