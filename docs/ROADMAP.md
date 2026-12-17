# Kite Product & Architecture Roadmap (演进路线图)

> **定位**：本文档与 [docs/FEATURE_MAP.md](./FEATURE_MAP.md)（当前 13 模块现状与缺口真相源）配套使用，为维护者、社区共创者及协作 Agent 提供清晰的版本演进节奏与边界共识。

---

## 当前基线（已落地 · `v0.1.x`）

- **Spec-Driven 核心空间**：Living Spec + AC 清单双向同步 `.kite/specs/<REQ>.md`、自由对话（Quick Chat）与正式需求一键升级、项目管理四视图与每日站会。
- **Kite v2.0 Harness-First 底座**：macOS Seatbelt OS 级写边界沙箱、`.kite/verify.json` 宿主强制验收门禁、`.kite/hooks.json` 生命周期钩子、Plan-First 读写双态锁、三重预算与运行中实时插话（Streaming Steer）、JSONL Trace 断点续跑、`rg` 检索 / 多块原子 `edit_file` / `@file#L` 切片注入 / 后台会话、`@relay-space/eval` 回归评测套件。
- **多运行时 + 真 MCP + 渐进式 Skills**：内置多模型 + `Claude Code / Codex / Qoder CN` CLI、真 stdio/HTTP MCP 客户端、仓库级 & 用户全局级 `SKILL.md`、`.kite/agents/*.md` 自定义子智能体。
- **企业轻中台与协作模型 P0**：PostgreSQL 16 + SSE 实时中台（`docker-compose.yml`）、邀请口令 + `scrypt` + macOS 钥匙串安全登录态、员工 AI 数字分身（意图识别 + 3 档托管）、**写代码严格留在持棒人本机（Collab Model P0）**、GitHub Releases 一键在线自动更新。

---

## 阶段 1 · `v0.2`：协作闭环收口 + Harness UI 全面露面

**核心目标**：把底座已就绪的强能力完整暴露到桌面端 UI，打磨团队日常高频使用体验。

- [ ] **协作模型 P1 收尾**（进行中 · `feat/collab-model-p1`）：
  - `remote_dispatches` 远程派发状态机全链路闭环；
  - `branch_reports` 实时分支状态卡片（展示本机未推送提交数、未提交文件数、MR 状态）+ 一键 `Commit & Push` 交接；
  - 中台严格只读镜像 + 外部 CLI 强制持棒人本机执行。
- [ ] **v2 Harness 桌面端 UI 接线**：
  - 输入框 `@文件#L行号` 自动补全 + `⌘V` 粘贴截图（多模态发图排查 UI 问题）；
  - 需求顶部/输入框增加 **Plan Mode 只读规划锁开关** 与中断/触顶后的 **一键「断点续跑」按钮**；
  - 交接卡展示 **`harnessAttestation` 宿主实测通过徽章**，顶部与每轮轨迹展示 **真实 USD 成本**；
  - 右侧代码区支持 **一键在 Cursor / VS Code / 终端打开当前 Worktree**。
- [ ] **工程与分发打磨**：
  - `.kite/traces/` 加入 `.gitignore`，避免本地运行轨迹误提交；
  - 补齐桌面端核心组件与 IPC 自动化测试（关闭 `GAP-05`）；
  - 接入 Apple Developer ID 代码签名与公证（Notarization），消除首次安装 `.dmg` 运行 `xattr -cr` 的门槛。

---

## 阶段 2 · `v0.3`：代码语义层 + 真实大模型 Eval 驱动

**核心目标**：让 Kite 的 Agent 执行比直接使用裸 CLI 更稳、更省 Token、且效果可量化回归。

- [ ] **代码语义直注（增量 TypeScript / LSP Diagnostics）**：
  - 每次 `edit_file` / `write_file` 落盘后宿主自动执行轻量增量诊断，将类型/Lint 错误与精确行号结构化返回给 Agent，显著减少无效编译重试步数。
- [ ] **UI 变更自动视觉实证**：
  - 前端需求在 `verify` 阶段支持自动拉起本地 dev server + 无头浏览器截图，将真实页面截图作为 `screenshot` 证据挂载到对应 AC 项。
- [ ] **`@relay-space/eval --live` 真实模型评测榜单**：
  - 在现有 5 项确定性底座回归基准基础上，扩展 10 个真实微仓库 Coding 任务（Bug 修复、跨文件重构、测试补齐）；
  - 横向量化对比 DeepSeek / Claude / Codex / Qoder 在 Kite Harness 下的通过率、平均步数、Token 消耗与美元成本，输出版本回归榜单。

---

## 阶段 3 · `v0.4`：全角色企业协同触达

**核心目标**：打破「只有研发装客户端才能协作」的限制，让产品、测试、管理者无缝进入同一条研发流。

- [ ] **Web 瘦客户端**：
  - 复用 `packages/desktop/src/renderer` 输出 Web 静态包挂在 `kite-server` 上；
  - 产品经理、测试、项目管理者通过浏览器即可编辑 Living Spec、查看分支状态与看板、点击 Gate 放行（零客户端安装成本）。
- [ ] **飞书 / 企微双向卡片网关（关闭 `GAP-01`）**：
  - `@真人`、澄清卡、Gate 验收拍板、每日站会摘要自动投影推送到飞书群；
  - 支持在飞书群内直接回复或点击交互卡片按钮，结果实时回流 Kite 需求空间。
- [ ] **员工分身长期记忆与个人 Skill 同步**：
  - 员工的个人偏好、常用 Skill 与历史经验随企业账号沉淀，跨需求自动召回。

---

## 阶段 4 · `v1.0`：企业私有化商业版与社区生态

**核心目标**：完善 Open-Core 商业化闭环（个人本地免费开源 + 企业私有化收费交付）并建立开放插件生态。

- [ ] **企业治理三件套（Enterprise License）**：
  - 飞书 / 企微 / OIDC / LDAP 单点登录（SSO）+ 项目/仓库级 RBAC 权限隔离；
  - 统一 **LLM Gateway**（部门预算限额、敏感词脱敏、按项目/人成本分摊报表、全链路合规审计日志）；
  - **可选混合算力池（Hybrid Runner）**：默认员工本机 Runner，同时支持挂接 Docker / K8s 短生命周期隔离容器 Runner，满足夜间无人值守批量执行或金融/政企“代码不落地个人电脑”合规诉求。
- [ ] **社区工作流与模板市场**：
  - 沉淀开箱即用的 `.kite/` 最佳实践模板包（`skills` + `agents` + `hooks.json` + `verify.json`，覆盖前端 React/Next.js、后端 Go/Java/Node、安全审计等场景）。
