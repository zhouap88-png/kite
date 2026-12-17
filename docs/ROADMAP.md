# Kite 产品定位与演进路线图 (Product Positioning & Roadmap v2)

> **核心定位**：**AI-Native 研发任务指挥舱 + 多 Agent 确定性调度底座（Mission Control & Deterministic Harness）**
> - **不做什么**：不重造 VS Code / 不卷行内 Tab 补全；不做臃肿的 Jira 自定义表单工厂或闲聊 IM。
> - **核心壁垒（如何超越国内主流 Harness）**：既有单兵工具（Trae / Qoder / WorkBuddy）的**首分钟极速手感**，又具备它们做不到的 **① 多路 Git Worktree 并行指挥、② Living Spec 活文档与代码同步、③ Seatbelt 沙箱 + 宿主强制验证门禁、④ 持棒人本机执行的跨机人机接力**。
> - **配套真相源**：当前 13 模块实现现状与缺口以 [docs/FEATURE_MAP.md](./FEATURE_MAP.md) 为准；自主迭代执行规范见 [AUTONOMOUS_TASK.md](../AUTONOMOUS_TASK.md)。

---

## 当前已落地底座（`v0.1.x` 基线）

- **v2.0 Harness 内核**：macOS Seatbelt OS 级写边界沙箱、`.kite/verify.json` 宿主强制验收门禁、`.kite/hooks.json` 生命周期钩子、Plan-First 读写双态锁、三重预算与运行中实时插话（Streaming Steer）、JSONL Trace 断点续跑、`rg` 检索 / 多块原子 `edit_file` / `@file#L` 行切片自动注入 / 后台长驻会话、`@relay-space/eval` 回归评测套件。
- **多运行时 + 真 MCP + 渐进式 Skills**：内置多模型配置 + `Claude Code / Codex / Qoder CN` 无头 CLI、真 stdio/HTTP MCP 客户端、仓库级 & 用户全局级 `SKILL.md`、`.kite/agents/*.md` 隔离专家子智能体。
- **企业轻中台与本机协作模型**：PostgreSQL 16 + SSE 实时中台、邀请口令 + `scrypt` + macOS 钥匙串登录态、员工 AI 数字分身、**写代码严格留在持棒人本机（Collab Model P0）**、GitHub Releases 一键在线自动更新。

---

## P0 · `v0.2`：可用性大瘦身与单兵极速手感（最高优先级 · 追平并反超国内客户端体感）

**阶段目标**：砍掉一切不必要的流程摩擦，把底座硬实力全部露到顺手的第一现场，实现「3 秒开干、5 路并行」。

### 1. 流程减负：默认「极速直出」，按需「三步接力」
- [x] **默认极速模式（Direct Mode）**：新建任务默认走「极速直出 (`lite`)」并支持 `⌘K` 一句话回车直接建隔离 Worktree 开工（`U-02`），复杂跨角色需求可显式切入「规格接力 (`full`)」。
- [x] **收敛角色噪音**：企业模式下以**真实员工（带岗位标签）**为主角，公共 AI 角色收拢为次级辅助折叠分组。
- [x] **协作模型 P1 收口**：已跑通 `remote_dispatches` 排队/取消/完成状态机、本机轨迹与远程工具回传、以及 `branch_reports` 分支状态卡（PR #31）。

### 2. 补齐四大高频编码手感件
- [x] **Composer `@文件 / @角色` 毫秒级模糊搜索补全**（直接联动 `#L起始-结束` 行切片自动注入）+ **`/` 斜杠快捷调起 Skill**（`U-03`）。
- [x] **Composer `⌘V` 剪贴板粘贴截图**（多模态 `image` 分片直传与防挤爆上下文预算保护，`U-04`）。
- [x] **Harness 控制舱全接线**：输入框控制栏暴露 **Plan Mode 只读规划锁开关**、中断/异常 **一键「从检查点续跑」**（`U-05`）、交接卡 **`harnessAttestation` 宿主实测通过印章** 与会话顶栏 **真实 USD 成本显示**（`U-06`）。
- [x] **一键联跳本地开发环境**：右侧代码变更区支持自动探测本机应用并一键在 `Qoder / Trae / Cursor / VS Code / iTerm / 终端 / 访达` 中打开隔离 Worktree（`U-09`）。

### 3. 多路 Worktree 并行指挥面板
- [x] 侧边栏实时展示多路并行需求状态胶囊（`运行中 / 待拍板 / 需处理 / 已就绪` + 活跃计数），并在右侧变更面板提供基于 `git merge-tree --write-tree` 的零破坏合并冲突预检（`U-10`）。
- [x] `.kite/traces/` 加入 `.gitignore` 与 Worktree `info/exclude`，`ensureWorktree` 自动 `prune` 孤儿目录（`U-01`），桌面端新增 7 个 `vitest + jsdom` 交互单测文件（共 9 文件 / 26 用例）。

---

## P1 · `v0.3`：代码智商内核与真实模型 Eval 榜单（拉开硬核代差）

**阶段目标**：让 Kite 内置与编排的 Agent 在中大型仓库里“找得准、一次改对、不留低级报错”，并用客观跑分说话。

- [x] **轻量 Repo Map（仓库符号骨架索引）**：提取工作区 TS/JS/Python/Go/Rust 导出函数、类、接口签名，按任务相关性排序并在预算内自动注入（`U-07`）。
- [x] **写盘即诊断（Auto-Diagnostics）**：`edit_file` / `write_file` 执行后自动运行毫秒级语法检查（动态探测 `typescript` `transpileModule` + 打包安全的零依赖括号/引号平衡兜底 + `JSON.parse`），精确行号报错随工具结果喂回 Agent 当步自愈（`U-08`）。
- [x] **后台预览服务一键启停与端口自动提取**：右侧代码变更面板内置开发服务启停、ANSI 清洗预览 URL 自动探测、一键打开浏览器与实时日志查看（`U-12`）；无头截图自动挂载 AC 证据留待后续扩展。
- [x] **`@relay-space/eval --all / --live` 扩展评测与真实大模型跑分器**：扩展至 8 项确定性基准任务，并落地 `--live` 真实微仓库修复跑分器（强制由宿主 `.kite/verify.json` 独立核验，统计一次通过率、工具步数、Token 与美元成本，`U-13`）。

---

## P2 · `v0.4`：全角色零门槛触达（打通产品、测试、管理闭环）

**阶段目标**：研发继续用硬核桌面端，非研发角色零安装无缝参与规格共编与验收拍板。

- [x] **零安装 Web 协同工作台**：`kite-server` 直接在 `GET /` 与 `GET /app` 提供零外部依赖响应式网页工作台，产品/测试/管理者浏览器打开即可口令登录、写 Spec、看持棒人分支 Diff、回答澄清卡与点 Gate 放行（`U-14`）。
- [ ] **飞书 / 企微双向交互卡片网关（关闭 `GAP-01`）**：`@真人`、澄清问答、Gate 审批、每日站会直推飞书群，群内点击按钮实时回流 Kite。
- [ ] **macOS 签名与公证（Apple Notarization）**：接入 Developer ID 证书，彻底消除新电脑首次安装 `.dmg` 执行 `xattr -cr` 的步骤。

---

## P3 · `v1.0`：企业私有化商业版与模板生态（Open-Core 商业闭环）

**阶段目标**：形成清晰的「个人开源免费引流 + 企业私有化高价值付费」壁垒。

- [ ] **企业治理三件套（Enterprise License）**：
  - 飞书 / 企微 / OIDC / LDAP 单点登录（SSO）+ 项目/仓库级 RBAC 权限隔离；
  - 统一 **LLM Gateway**（部门配额限流、敏感代码/密钥脱敏、按项目/人成本账单、合规审计日志）；
  - **可选混合算力池（Hybrid Runner）**：日常走员工本机 Runner，夜间无人值守批量跑任务或政企合规场景可无缝挂载 Docker / K8s 临时沙箱 Runner。
- [x] **开箱即用 `.kite/` 工程模板库**：内置 `fullstack-ts`、`python-service`、`go-rust-service` 三套 `verify.json + hooks.json + skills + agents` 规范套件，支持在设置页「工作区与 Git」一键无损初始化（`U-15`）。
