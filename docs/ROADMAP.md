# Kite 产品定位与演进路线图 (Product Positioning & Roadmap v3)

> **核心定位**：**AI-Native 研发任务指挥舱 + 多 Agent 确定性调度底座（Mission Control & Deterministic Harness）**
> - **不做什么**：不重造代码编辑器 / 不卷行内 Tab 补全（一键联跳用户自己的 Qoder / Trae / Cursor / VS Code）；不做臃肿的 Jira 表单工厂或闲聊 IM。
> - **核心壁垒**：既有单兵工具的**首分钟极速手感**，又具备单窗口工具做不到的 **① 多路 Git Worktree 并行指挥、② Living Spec 活文档与代码同步、③ Seatbelt 沙箱 + 宿主强制验证门禁、④ 持棒人本机执行的跨机人机接力**。
> - **配套真相源**：13 模块架构边界与缺口见 [docs/FEATURE_MAP.md](./FEATURE_MAP.md)；跨机协作规范见 [docs/AI_NATIVE_COLLAB_MODEL_SPEC.md](./AI_NATIVE_COLLAB_MODEL_SPEC.md)；迭代规范见 [AUTONOMOUS_TASK.md](../AUTONOMOUS_TASK.md)。

---

## 一、已落地能力基座（`v0.1 ~ v0.2+` 已完成并全量回归验证）

全仓现有 **289+ 项自动化测试**（Core 238 + Server 20 + Eval 3 组 + Desktop 28）与 **8/8 确定性 Harness 基准评测**全绿覆盖：

1. **首分钟极速手感与多路并行指挥（`U-01 ~ U-06`, `U-09`, `U-10`, `U-12`）**
   - 新建任务默认走「极速直出 (`lite`)」直达编码，全局 `⌘K` 支持输入一句话回车秒建隔离 Git Worktree 开工；
   - 输入框支持 `@文件 / @角色` 毫秒级模糊补全（联动 `#L起始-结束` 行切片注入）、`/` 斜杠技能菜单、`⌘V` 剪贴板截图多模态直传；
   - 控制栏外显 **Plan-First 只读规划锁**、中断/异常 **一键从检查点续跑**、交接单 **「宿主实测通过」防伪印章** 与顶栏 **真实美元成本遥测**；
   - 右侧变更面板支持一键在 `Qoder / Trae / Cursor / VS Code / iTerm / Warp / 终端 / 访达` 打开隔离目录、基于 `git merge-tree --write-tree` 的零破坏合并冲突预检、以及后台预览服务启停与端口链接自动提取。
2. **代码智商内核、工程模板与真实模型评测（`U-07`, `U-08`, `U-13`, `U-15`）**
   - `ContextCompiler` 自动注入按任务相关性排序的轻量 **Repo Map（仓库符号骨架地图）**；
   - `write_file / edit_file` 落盘即跑毫秒级语法诊断（打包安全探测 `typescript` + 零依赖括号/引号平衡兜底 + `JSON.parse`），当步喂回 Agent 自愈；
   - 设置页「工作区与 Git」支持一键无损初始化 `.kite/` 工程规范套件（`fullstack-ts` / `python-service` / `go-rust-service`）；
   - `@relay-space/eval` 支持 `--all` 8 项确定性防线基准与 `--live` 真实大模型微仓库修复跑分器。
3. **本机执行跨机协作模型 P0/P1 + 零安装 Web 工作台（`PR #25`, `PR #31`, `U-11`, `U-14`）**
   - 确立 **「写代码严格留在持棒人本机隔离 Worktree，Hub 只做状态协调与只读澄清/方案/评审」** 铁律；
   - 跑通 `remote_dispatches` 离线排队/取消/实时轨迹回传与 `branch_reports` 需求分支状态板；
   - `kite-server` 内置 `GET /` 零安装响应式 **Web 协同工作台**（支持邀请口令登录、SSE 实时群聊、Living Spec 编辑、澄清作答、门控拍板与分支 Diff 查看）及 Runner 心跳超时清理。

---

## 二、下一阶段演进规划：从「功能跑通」走向「极致打磨与商用闭环」

### Phase A · `v0.3.x`：桌面端精细化交互打磨（最高优先级 · 消除日常高频毛刺）

**目标**：把高频看代码、首次上手和连续工具调用的体感打磨到“零粗糙感”。

- [ ] **A1 · 结构化交互式 Diff 审阅器（替代裸 `<pre>` 文本块）**
  - **现状痛点**：`SpecRightPanel.tsx:1079` 与 Web 端目前以纯文本 `<pre>` 渲染整份 `git diff`，多文件改动时缺乏目录折叠、红绿增删高亮与行级引用。
  - **打磨目标**：实现零外部重依赖的结构化 Diff 组件——按文件分组折叠 + `+x / -y` 统计胶囊、双色增删行号高亮、单文件一键回滚、点击任意代码行/块一键插入 `@path/to/file.ts#L10-25` 到输入框要求 AI 定点返修。
- [ ] **A2 · 新用户首次启动 10 秒向导（First-Run Onboarding）**
  - **现状痛点**：首次打开默认处于零 Key `Demo` 模拟态且未绑定本地 Git 仓库，新用户容易误以为模型未干活。
  - **打磨目标**：空状态首次进入时展示极简三步引导卡：① 选择本地代码仓库（或克隆）→ ② 自动勾选本机已探测到的 `Qoder / Claude Code / Codex` CLI 或填入首个模型 API Key / 连入企业中台 → ③ 可选一键初始化 `.kite/` 规范模板。
- [ ] **A3 · MCP Server 会话级热连接池复用**
  - **现状痛点**：`M-04` 每次 `run()` 均冷启动 spawn 并关闭 stdio MCP 进程，连续多轮对话每轮额外损耗 1～3 秒握手延迟。
  - **打磨目标**：按 `workspaceId + serverName + configHash` 维护带空闲 TTL（如 5 分钟）与进程崩溃自愈的 MCP 连接池，退出应用或切换配置时确定性回收。
- [ ] **A4 · 代码卫生收尾与桌面 IPC 自动化测试补齐**
  - 清理 `packages/desktop/package.json` 未使用的 `zustand` 依赖（关闭 `GAP-07`）；
  - 为 Electron Main 侧的本机派发桥接（仓库匹配、离线排队唤醒、交棒前强制推送）补齐无头单元/集成测试（收敛 `GAP-05`）。

---

### Phase B · `v0.4`：「人持棒 + 工作模式」模型彻底统一 & 外部 IM 闭环

**目标**：彻底消除「虚拟 AI 角色 vs 真实同事」的最后一层心智噪音，并打通手机端审批。

- [ ] **B1 · 协作模型 P2 收口（见 [AI_NATIVE_COLLAB_MODEL_SPEC.md](./AI_NATIVE_COLLAB_MODEL_SPEC.md#p2-模型统一界面和数据都改成人持棒--模式)）**
  - `P2-1`：`handoff_baton` 只提交建议进入的下一阶段，门控卡显式指定**人类接收人**（`requirement.batonActorId` 永远指向真人，单机模式恒为「我」）；
  - `P2-2 / P2-3`：将「产品经理 / 架构师 / 研发 / 评审」从 `actors` 表虚拟员工重构为纯粹的 **工作模式（Work Modes）**；输入框快捷栏清晰拆分为 **「模式切换」** 与 **「`@同事 / @文件`」**，彻底去掉“公共 AI”概念；
  - `P2-4`：支持将自定义专家/模式模板同步至企业 Hub 供全团队复用。
- [ ] **B2 · 飞书 / 企微双向交互卡片网关（关闭唯一 P0 缺口 `GAP-01` & `GAP-06`）**
  - 实现 `FeishuChannelBridge` 真实事件订阅与卡片回调：当需求处于 `waiting_human`（`@真人`、澄清卡、Gate 审批卡）或生成每日站会时直推飞书群，群内点击「批准放行 / 提交回答」实时回流驱动状态机。

---

### Phase C · `v0.5`：前端视觉实证与公开大模型 Harness 评测榜

**目标**：解决“单测过了但界面破版”的行业顽疾，并用公开客观跑分建立技术口碑。

- [ ] **C1 · 前端改动自动视觉实证（Visual Verification Evidence）**
  - 在 `verify` 阶段联动 `BackgroundSessionManager` 探测到的本地预览端口，通过无头浏览器自动抓取关键路由截图并挂载为 AC 的 `screenshot` 证据，随交接单与 Web 工作台一并展示给产品/设计师验收。
- [ ] **C2 · `@relay-space/eval --live` 12 题真实仓库公开跑分榜**
  - 将 `LIVE_BENCH_TASKS` 从 2 题扩充至 12 题（覆盖跨文件重构、异步竞态修复、SQL/Schema 演进、组件交互修复、安全漏洞修补），输出 Claude Sonnet/Opus、GPT、DeepSeek、Qwen、Codex/Qoder CLI 在 Kite 底座上的**一次宿主门禁通过率 × 平均步数 × 耗时 × 真实美元成本**横向对比报告。

---

### Phase D · `v1.0`：零摩擦分发与企业私有化治理（Open-Core 商业闭环）

- [ ] **D1 · macOS Developer ID 签名与 Apple 公证（Notarization）**
  - 接入 `.github/workflows/release.yml` 自动签名与公证流水线，彻底消除新电脑首次安装 `.dmg` 手动执行 `xattr -cr /Applications/Kite.app` 的门槛。
- [ ] **D2 · 企业私有化治理三件套（Enterprise Commercial License）**
  - **企业 SSO & RBAC**：飞书 / 企微 / OIDC / LDAP 单点登录 + 项目/工作区级成员权限隔离；
  - **统一 LLM Gateway 审计**：按部门/项目统计 Token 账单、敏感密钥与内网代码外发脱敏拦截、全链路合规审计导出；
  - **可选无人值守云端沙箱 Runner**：日常编码走持棒人本机，夜间批量回归/缺陷巡检可按需挂载隔离容器 Runner 池。
