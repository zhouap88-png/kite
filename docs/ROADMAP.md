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
- [ ] **默认极速模式（Direct Mode）**：新建任务默认无需经过四角色轮流演戏，单主 Agent 直接完成「只读探索 → 简明计划 → 改代码 → 跑门禁 → 输出 Diff」，首分钟零卡片打断。
- [ ] **收敛角色噪音**：重型需求简化为清晰的 **`Spec → 编码 (Worktree) → 验收 (Verify Gate)`** 三阶段；企业模式下以**真实员工（带岗位标签）**为主角，公共 AI 角色收拢为次级辅助分组。
- [ ] **协作模型 P1 收口**（进行中）：跑通 `remote_dispatches` 状态机与 `branch_reports` 分支状态卡（未推送提交数 / 未提交文件数 / 一键 `Commit & Push` 移交）。

### 2. 补齐四大高频编码手感件
- [ ] **Composer `@文件 / @目录` 毫秒级模糊搜索补全**（配合已有的 `#L起始-结束` 行切片注入）+ **`/` 斜杠快捷调起 Skill**。
- [ ] **Composer `⌘V` 剪贴板粘贴截图 / 拖拽图片**（多模态直接发 UI 报错图与设计稿）。
- [ ] **Harness 控制舱全接线**：输入框/顶部直接暴露 **Plan Mode 只读锁开关**、中断/超预算 **一键「断点续跑」**、交接卡 **`harnessAttestation` 宿主实测通过印章** 与每轮 **真实 USD 成本显示**。
- [ ] **一键联跳本地开发环境**：右侧代码变更区支持一键 `在 Cursor / VS Code / Qoder 中打开此 Worktree`、`在终端打开`、`一键启动/查看后台预览进程`。

### 3. 多路 Worktree 并行指挥面板
- [ ] 侧边栏实时展示多路并行需求健康灯（`🟢 门禁通过待合并` / `🟡 等待人工审批命令` / `🔵 正在执行第 N 步` / `🔴 验证失败`），并支持合并前 `git merge-tree` 冲突预检。
- [ ] `.kite/traces/` 加入 `.gitignore`，补齐桌面端组件交互单测（`vitest + jsdom`）。

---

## P1 · `v0.3`：代码智商内核与真实模型 Eval 榜单（拉开硬核代差）

**阶段目标**：让 Kite 内置与编排的 Agent 在中大型仓库里“找得准、一次改对、不留低级报错”，并用客观跑分说话。

- [ ] **轻量 Repo Map（仓库符号骨架索引）**：提取工作区导出函数、类、接口签名树，按任务相关性在预算内自动注入，替代盲目 `list_dir / grep` 摸索。
- [ ] **写盘即诊断（Auto-Diagnostics）**：`edit_file` / `write_file` 执行后宿主自动跑轻量增量类型/语法检查（如增量 `tsc` / ESLint），将精确文件行号报错直接随工具结果喂回 Agent 当步自愈。
- [ ] **前端改动自动视觉实证**：`verify` 阶段支持拉起后台 dev server + 无头截图挂载为 AC 的 `screenshot` 证据。
- [ ] **`@relay-space/eval --live` 真实大模型跑分榜单**：扩展 10 个真实微仓库任务（修 Bug、跨文件重构、补测试），横向量化对比 DeepSeek / Claude / Codex / Qoder 在 Kite 下的**一次通过率、平均步数、Token 与美元成本**。

---

## P2 · `v0.4`：全角色零门槛触达（打通产品、测试、管理闭环）

**阶段目标**：研发继续用硬核桌面端，非研发角色零安装无缝参与规格共编与验收拍板。

- [ ] **Web 瘦客户端**：复用 `packages/desktop/src/renderer` 输出 Web 版直接挂在 `kite-server` 上，产品/测试/管理者浏览器打开即可写 Spec、看分支进度、点 Gate 放行。
- [ ] **飞书 / 企微双向交互卡片网关（关闭 `GAP-01`）**：`@真人`、澄清问答、Gate 审批、每日站会直推飞书群，群内点击按钮实时回流 Kite。
- [ ] **macOS 签名与公证（Apple Notarization）**：接入 Developer ID 证书，彻底消除新电脑首次安装 `.dmg` 执行 `xattr -cr` 的步骤。

---

## P3 · `v1.0`：企业私有化商业版与模板生态（Open-Core 商业闭环）

**阶段目标**：形成清晰的「个人开源免费引流 + 企业私有化高价值付费」壁垒。

- [ ] **企业治理三件套（Enterprise License）**：
  - 飞书 / 企微 / OIDC / LDAP 单点登录（SSO）+ 项目/仓库级 RBAC 权限隔离；
  - 统一 **LLM Gateway**（部门配额限流、敏感代码/密钥脱敏、按项目/人成本账单、合规审计日志）；
  - **可选混合算力池（Hybrid Runner）**：日常走员工本机 Runner，夜间无人值守批量跑任务或政企合规场景可无缝挂载 Docker / K8s 临时沙箱 Runner。
- [ ] **开箱即用 `.kite/` 工程模板库**：沉淀前端、后端、全栈、代码审计等领域的 `skills + agents + hooks.json + verify.json` 最佳实践包。
