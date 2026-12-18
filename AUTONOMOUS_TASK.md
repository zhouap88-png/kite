# Kite 自主调研与深度迭代任务书（v4 · 产品精细化打磨与商用闭环版）

## 一、核心定位与战略边界（做减法，立壁垒）

- **仓库位置**：`/Users/gavin/Documents/Fosun-AI/kite`（Monorepo：`packages/core`、`packages/server`、`packages/desktop`、`packages/eval`）
- **唯一黄金定位**：**AI-Native 研发任务指挥舱 + 多 Agent 确定性调度底座（Mission Control & Deterministic Harness）**
  - Trae / Qoder / WorkBuddy / Claude Code / Codex 是单窗口里的「单兵武器」；
  - **Kite 是站在编辑器之上的「多任务并行与人机接力指挥舱」**：既自带 Seatbelt 沙箱 + 宿主门禁的硬核原生 Harness 直接干活，又能把本机的 Qoder / Claude Code / Codex / MCP 当作执行引擎统一编排。
- **当前基线（`U-01 ~ U-15` 已完成）**：
  - 首分钟极速直出（`lite` 默认 + `⌘K` 秒开）、`@文件` 模糊补全、`⌘V` 多模态截图粘贴、Plan-First 规划锁、一键断点续跑、交接单宿主实测印章、Repo Map 符号索引、写盘即时语法诊断、一键跳本地 IDE、`git merge-tree` 无损冲突预检、后台预览服务提取、`--all / --live` 评测跑分、零安装 Web 协同台（`GET /`）与 `.kite/` 规范模板均已落地，全仓 **289+ 项测试**与 **8/8 基准**全绿。
- **下一波核心打磨重点（详见 [docs/ROADMAP.md](./docs/ROADMAP.md) Phase A ～ D）**：
  1. **结构化交互式 Diff 审阅器（Phase A1）**：替换 `SpecRightPanel.tsx` 纯文本 `<pre>`，支持按文件折叠、红绿增删行号高亮、单文件回滚与点击代码行一键插入 `@file#L` 返修指令；
  2. **新用户首次启动 10 秒向导（Phase A2）**：首次空状态引导绑定本地 Git 仓库、自动关联本机 `Qoder / Claude Code / Codex` CLI 或配置首个模型 Key / 加入企业中台，避免误停在 Demo 模拟态；
  3. **MCP 会话级热连接池复用（Phase A3）**：消除每轮 `run()` 重复冷启动 stdio MCP 子进程的握手延迟；
  4. **「人持棒 + 工作模式」P2 彻底统一（Phase B1）**：将四个预设角色从 `actors` 表虚拟员工重构为纯粹的工作模式，`batonActorId` 全量指向真人，输入框清晰分离「模式切换」与「`@同事 / @文件`」；
  5. **飞书/企微双向交互卡片网关（Phase B2，关闭 `GAP-01`）** 与 **前端 `verify` 自动视觉截图实证（Phase C1）**。
- **明确不做（硬边界）**：
  - **不重造代码编辑器 / 不卷行内 Tab 补全**（一键跳回用户自己的 Cursor / VS Code / Qoder 看代码即可）；
  - **不做臃肿的 Jira 表单工厂或通用聊天 IM**（不做闲聊私信、不做几十个自定义字段、不做甘特图）；
  - **不破坏 Open-Core 商业授权边界**（见 `LICENSE` 与 `COMMERCIAL_LICENSE.md`），不擅自重写现有 Electron + React + Tailwind + Core/PG 技术栈。

---

## 二、开工前必做（建立事实基线 & 防多 Agent 踩踏）

在写任何一行代码前，必须依次完成以下动作：

1. **独立工作树与分支隔离**：
   - 基于最新 `origin/main` 使用 **`git worktree`** 创建独立工作目录与独立分支（如 `iter/<你的标识>`），严禁直接在主工作区切分支干扰其他正在运行的 Agent。
   - 在 `BACKLOG.md`、`LOG.md`、`docs/RESEARCH.md` 中使用你专属的编号前缀（避开已有的 `B-`、`Q-`、`W-`、`K-`、`H1-`），防止合并冲突。
2. **盘点全仓真相源（禁止重复造轮子）**：
   - 通读 [docs/FEATURE_MAP.md](./docs/FEATURE_MAP.md)（13 模块边界与缺口清单）与 [docs/ROADMAP.md](./docs/ROADMAP.md)；
   - 通读 `BACKLOG.md`、`LOG.md`、`docs/RESEARCH.md`、`BLOCKED.md` 与 [docs/用户路径.md](./docs/用户路径.md)；
   - 跑通基线校验：`pnpm typecheck && pnpm test && pnpm build`（含 `core` + `server` + `eval` + `desktop` 四套测试），确认起点全绿。

---

## 三、双飞轮机制：战略调研飞轮 + 工程闭环飞轮

> **核心原则**：先看清国内与国际头部 Harness 为什么顺手、它们死穴在哪，再用 ≤300 行可验证的小步 TDD 逐刀反超；拒绝无证据的拍脑袋功能，也拒绝只修无关痛痒的边角样式。

### A. 战略调研飞轮（第 1 轮必做；之后每 3 轮或缺少高优可执行项时触发）

1. **4 大对标雷达维度**：
   - **雷达 1 · 国内头部 Harness 可用性拆解**：对标 **Qoder、Trae、WorkBuddy/CodeBuddy、通义灵码** 的首分钟启动路径、`@` 上下文选择器、多模态贴图、变更审阅与本地 IDE 联动——找出它们真正顺手的细节，同时抓住它们「多任务串线、无规格锚点、AI 自评无宿主门禁、无法跨员工移交」的死穴；
   - **雷达 2 · 国际标杆代码理解与自愈内核**：对标 **Claude Code、Codex CLI、Aider (Repo Map)、OpenHands、Zed ACP** 在代码符号骨架索引（Repo Map）、编辑后增量 LSP/TSC 诊断直注、上下文精准预算与长任务恢复上的实现手法；
   - **雷达 3 · 多 Worktree 并行指挥舱体验**：对标 **Conductor、Vibe Kanban、Linear Agents** 如何让单个工程师在一个屏幕里零心智负担并行推进 3～5 个隔离分支任务（状态灯、阻塞提醒、冲突预检、一键合并）；
   - **雷达 4 · 零仪式人机接力与可信验收**：如何在保持默认「单主 Agent 极速直达」的前提下，按需平滑切入 `Spec → 持棒人本机 Worktree → 宿主门禁验收` 三段式接力，消除虚拟角色噪音。
2. **调研输出规范（写入 `docs/RESEARCH.md`）**：
   每条记录必须包含 4 段：
   - **对象与可核查事实**（附官方文档/源码/实测出处）；
   - **解决的真实可用性痛点**（具体到少点几次鼠标、少浪费几步 Tool Call）；
   - **Kite 的差异化取舍**（吸收什么、**刻意拒绝什么及原因**）；
   - **小切口拆解提案**（写入 `BACKLOG.md`，标注 `[可用性攻坚]` / `[Harness 内核]` / `[体验修复]`，附预计改动行数与可测验收标准）。

---

### B. 工程闭环飞轮（每轮严格做透 1 件事）

1. **读档对齐**：每轮开始先读 `docs/FEATURE_MAP.md`、`docs/ROADMAP.md`、`docs/RESEARCH.md`、`BACKLOG.md`、`LOG.md`、`BLOCKED.md`，不靠上下文记忆。
2. **探查与选题**：
   - 顺着真实代码链路与用户路径挑出 **1 条** **「可用性提升最大 × 改动可控（≤300 行）」** 的条目，标为 `进行中`；
   - 选题优先级顺序：**① 首分钟减负与核心手感件（`@文件` / 贴图 / 极速模式 / Harness UI 接线） > ② 代码智商内核（Repo Map / 写盘自动诊断） > ③ 多路并行与可信门禁展示 > ④ 真实链路 Bug 修复**；
   - 超过 300 行的条目必须先拆小；涉及商业协议、重大产品转向或外部付费依赖的标为 `待人决定`。
3. **先写失败测试（TDD）**：
   - 先在对应包（`packages/core`、`packages/server`、`packages/eval` 或 `packages/desktop`）编写能刻画目标行为或复现缺陷的自动化测试，运行确认**因预期原因失败**；
   - 再编写克制、干净、符合现有架构分层的实现代码让测试通过。
4. **全量硬验证（缺一不可）**：
   - `pnpm typecheck` 全绿（4 个包）；
   - `pnpm test` 全绿（`core` + `server` + `eval` + `desktop`）；
   - `pnpm eval` 基准评测 100% 通过；
   - `pnpm build` 全绿。**任何一项未过必须当轮修好，严禁带病进入下一轮**。
5. **同步地图与本地提交**：
   - 只要新增/删除模块、调整模块边界或变更对外接口（含新增 IPC / HTTP 路由 / 导出函数），**必须在同一次提交中更新 [docs/FEATURE_MAP.md](./docs/FEATURE_MAP.md)**；
   - 更新 `BACKLOG.md` 状态为 `已完成`，在 `LOG.md` 记录证据、改动文件、测试命令与结果；
   - 在你的独立工作分支执行本地 `git commit`。

---

## 四、红线与禁止事项
- **严禁直接提交到 `main` 或自行 `git push` 合入主干**：所有提交保留在独立迭代分支，待人工审核通过后走 GitHub PR 合入。
- **不删已有文件、不擅自升降级依赖版本**（确需新增依赖标为 `待人决定`）。
- **不修改、跳过（`skip`）或弱化已有测试来换取绿灯**；不把 `.kite/traces/` 等运行期临时产物提交入库。
- **遇到环境阻塞如实登记**：无头终端无法肉眼点击 Electron 窗口、缺真实外部密钥等限制写入 `BLOCKED.md`（前端改动必须至少补 `packages/desktop` 的 `vitest + jsdom` 组件交互单测覆盖），随后切去做其他条目。

---

## 五、停止条件与审核汇报
- **停止条件**（满足任一即停）：
  1. 完成 **20 轮**高质量闭环迭代；
  2. 连续 **2 轮**（含触发调研飞轮后）找不到新的高价值有证据事项；
  3. `BACKLOG.md` 中可执行项全部清空，仅剩 `待人决定` 或 `BLOCKED` 项。
- **停止时一次性输出审核交接单**（中途不打断提问）：
  1. **核心调研洞察与取舍结论**（对比国内 Harness 补齐了什么、拉开了什么差距）；
  2. **已完成条目与 Commit 清单**（附改动范围与 `pnpm test / eval / build` 实测数据）；
  3. **需人工拍板的 `待人决定` / `BLOCKED` 清单与建议方案**。
