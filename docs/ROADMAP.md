# Kite 产品定位与演进路线图 (Product Positioning & Roadmap v3)

> **核心定位**：**AI-Native 研发任务指挥舱 + 多 Agent 确定性调度底座（Mission Control & Deterministic Harness）**
> - **不做什么**：不重造代码编辑器 / 不卷行内 Tab 补全（一键联跳用户自己的 Qoder / Trae / Cursor / VS Code）；不做臃肿的 Jira 表单工厂或闲聊 IM。
> - **核心壁垒**：既有单兵工具的**首分钟极速手感**，又具备单窗口工具做不到的 **① 多路 Git Worktree 并行指挥、② Living Spec 活文档与代码同步、③ Seatbelt 沙箱 + 宿主强制验证门禁、④ 持棒人本机执行的跨机人机接力**。
> - **配套真相源**：13 模块架构边界与缺口见 [docs/FEATURE_MAP.md](./FEATURE_MAP.md)；跨机协作规范见 [docs/AI_NATIVE_COLLAB_MODEL_SPEC.md](./AI_NATIVE_COLLAB_MODEL_SPEC.md)；迭代规范见 [AUTONOMOUS_TASK.md](../AUTONOMOUS_TASK.md)。

---

## 一、已落地能力基座（`v0.1 ~ v0.2+` 已完成并全量回归验证）

全仓现有 **305 项自动化测试**（Core 247 + Server 21 + Eval 3 组 + Desktop 34）与 **8/8 确定性 Harness 基准评测**全绿覆盖，**13/13 核心模块全部达到 `稳定` 状态（P0 断路缺口 = 0）**：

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

- [x] **A1 · 结构化交互式 Diff 审阅器（替代裸 `<pre>` 文本块，`P-02`）**
  - 已实现前后端同构 `parseUnifiedDiff`、`WorktreeManager.discardFileChanges`（支持未跟踪新文件与单文件无损回滚）及 `<StructuredDiffViewer />`：按文件分组折叠 + `+x / -y` 统计胶囊、双色增删行号高亮、单文件一键回滚、点击任意代码行/块一键插入 `@path/to/file.ts#L10-25` 到输入框（同时覆盖单机与 Hub 远程审阅）。
- [x] **A2 · 新用户首次启动 10 秒向导（First-Run Onboarding，`P-03`）**
  - 已实现 `<OnboardingGuideCard />` 与 `isDemoModeUnconfigured`：当处于零 Key 演示态时自动展示三步引导卡（绑定本地 Git 仓库、一键启用已探测到的 `Qoder / Claude Code / Codex` CLI 或配置 API Key / 连入企业中台、一键初始化 `.kite/` 规范模板）。
- [x] **A3 · MCP Server 会话级热连接池复用（`P-04`）**
  - 已实现 `McpConnectionPool` 与 `sharedMcpConnectionPool`：按工作区与服务配置哈希维护带 5 分钟空闲 TTL 及子进程崩溃自动自愈的热连接池，修改 MCP 配置或退出应用时确定性回收。
- [x] **A4a · 清理冗余依赖**：已移除 `packages/desktop/package.json` 未使用的 `zustand`（关闭 `GAP-07`，`P-01`）。
- [ ] **A4b · 桌面 Main IPC 派发链路自动化测试补齐**（收敛 `GAP-05`）。

---

### Phase B · `v0.4`：「人持棒 + 工作模式」模型彻底统一 & 外部 IM 闭环

**目标**：彻底消除「虚拟 AI 角色 vs 真实同事」的最后一层心智噪音，并打通手机端审批。

- [x] **B1a · 工作模式直选 + 移除「公共 AI」噪音 + 免 `@` 自动路由（`P-05`）**
  - `ComposerControls` 新增四档工作模式胶囊（`编码直出 / 架构方案 / 需求澄清 / 严格评审`），支持 `/编码 /方案 /澄清 /评审` 斜杠秒切，移除输入框上方冗余的「公共 AI」虚拟员工列表，且人类在 `batonActorId` 非 AI 时无需敲 `@研发` 即可按当前阶段工作模式直发推进。
- [x] **B1b · 协作模型 P2 收口与反「四不像」精准提效（`M-01 ~ M-03`，`v0.2.6`）**
  - `M-01`：**「待我处理（Inbox）」精准聚合**：侧边栏顶部实时汇总待批工具权限、待放行阶段门控、待回答需求澄清与真人接棒事项，单机与企业中台多成员严格隔离，处理完自动清零；
  - `M-02`：**Skill 本地文件夹 / `.zip` / Git 或 HTTP 链接一键导入与来源同步更新 + `/` 当轮全文激活**：保留附属 `references/scripts`，记住远程来源一键拉取更新，输入 `/skill名` 第 0 轮自动挂载全文；
  - `M-03`：**门控卡真人接棒优先级与企业中台自定义专家模板同步**：修复多成员工作区门控移交优先推荐在线真人同事，并打通 `POST/PATCH/DELETE /api/actors` 跨端共享专家模板。
- [x] **B2 · 飞书双向交互卡片网关（已关闭唯一 P0 缺口 `GAP-01` & `GAP-06`，`P-07`）**
  - 已实现 `FeishuChannelBridge`（支持群机器人 Webhook HMAC-SHA256 签名卡片与飞书应用 OpenAPI `tenant_access_token` 推送，自动过滤 `tool_trace` 与防环路回声）及 `POST /api/webhooks/feishu`（支持 `url_verification`、交互式卡片门控放行/打回回调与群内文本幂等回流）；右侧面板同步新增「运行宿主门禁」一键实测与本地预览端口 HTTP 探活（`P-06`）。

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
