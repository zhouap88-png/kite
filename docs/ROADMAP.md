# Kite 产品定位与演进路线图 (Product Positioning & Roadmap v3)

> **核心定位**：**AI-Native 研发任务指挥舱 + 多 Agent 确定性调度底座（Mission Control & Deterministic Harness）**
> - **不做什么**：不重造代码编辑器 / 不卷行内 Tab 补全（一键联跳用户自己的 Qoder / Trae / Cursor / VS Code）；不做臃肿的 Jira 表单工厂或闲聊 IM。
> - **核心壁垒**：既有单兵工具的**首分钟极速手感**，又具备单窗口工具做不到的 **① 多路 Git Worktree 并行指挥、② Living Spec 活文档与代码同步、③ Seatbelt 沙箱 + 宿主强制验证门禁、④ 持棒人本机执行的跨机人机接力**。
> - **配套真相源**：现有能力全景与统一缺口清单见 [docs/CAPABILITIES.md](./CAPABILITIES.md)；13 模块架构边界与接口见 [docs/FEATURE_MAP.md](./FEATURE_MAP.md)；跨机协作规范见 [docs/AI_NATIVE_COLLAB_MODEL_SPEC.md](./AI_NATIVE_COLLAB_MODEL_SPEC.md)；迭代规范见 [AUTONOMOUS_TASK.md](../AUTONOMOUS_TASK.md)。

---

## 一、已落地能力基座（`v0.1 ~ v0.2.7` 已完成并全量回归验证）

全仓现有 **343 项自动化测试**（Core 62 文件/272 项 + Server 11 文件/24 项 + Eval 3 组 + Desktop 20 文件/44 项）与 **8/8 确定性 Harness 基准评测**全绿覆盖，**13/13 核心模块全部达到 `稳定` 状态（P0 断路缺口 = 0）**：

1. **首分钟极速手感、零仪式自由对话与个人待办收件箱（`U-01 ~ U-06`, `v0.2.3 ~ v0.2.7`）**
   - 侧边栏内置**「自由对话」**（免 `git ls-remote`、免建 `req/*` 分支与流程工具打扰）与**「待我处理 (`Inbox`)」**（精准聚合待批工具权限、待拍板门控、待答澄清与真人 `@` 接棒，处理完即清零）；
   - 新建任务默认走「极速直出 (`lite`)」直达编码，全局 `⌘K` 支持一句话回车秒建隔离 Git Worktree 开工，任意历史消息轮次支持**一键双模式分叉（仅分叉上下文 / 携带未提交改动分叉全新隔离 Worktree）**；
   - 输入框支持 `@文件 / @角色` 毫秒级模糊补全（联动 `#L起始-结束` 行切片注入）、`/` 斜杠技能当轮全文激活、`⌘V` 剪贴板截图多模态直传与运行中实时插话纠偏（`Streaming Steer`）；
   - 控制栏外显 **Plan-First 只读规划锁**、中断/异常 **一键从检查点续跑**、交接单 **「宿主实测通过」防伪印章** 与顶栏 **真实美元成本遥测**；
   - 右侧变更面板支持结构化双色 Diff 审阅、单文件无损回滚、一键在 `Qoder / Trae / Cursor / VS Code / iTerm / Warp / 终端 / 访达` 打开隔离目录、基于 `git merge-tree --write-tree` 的零破坏合并冲突预检、以及 Seatbelt 沙箱内的后台预览服务启停与端口探活。
2. **多引擎 ACP 生态、原生 Skill/MCP 管理、隐私脱敏与前缀缓存优化（`v0.2.5 ~ v0.2.7`）**
   - 同时支持内置多模型 `NativeRuntime`、**标准双向 `ACP v1` 协议（原生接入腾讯 `WorkBuddy` / `CodeBuddy`，实时流式工具轨迹与权限弹窗回调）**以及 `Claude Code / Codex / Qoder CN` 无头 CLI；
   - 内置受控安装工具 `upsert_skill` / `upsert_mcp_server`（一句话秒装全局或仓库级 Skill/MCP，4 秒 2 步完成），支持 **本地目录 / `.zip` / GitHub·GitLab URL / 直链** 四种方式一键导入 Skill 并保留来源同步更新；支持 `~/.kite/mcp.json`（全局）与 `.kite/mcp.json`（仓库）双作用域热连接池，以及远程工具 `> 8` 个时自动启用 **`tool_search` 渐进式按需解锁**；
   - 默认开启**中国本土 PII（手机号、国标 GB 11643-1999 校验位 18 位身份证号）与 API Key 出站脱敏网关**，配合 `PiiRedactionVault` 本机写盘无损回填真实密钥；
   - `ContextCompiler` 物理分离静态 `System Prompt` 与动态 `<turn_context>`（100% 保护大模型 **Prefix KV-Cache**），注入相关性排序 **Repo Map**、写时毫秒级语法诊断、`[Runtime Meter]` 自省仪表盘与 `TencentDB-Agent-Memory` 代理头互通。
3. **本机执行跨机协作模型 + 零安装 Web 工作台 + 免公网飞书长连接（`PR #25`, `PR #31`, `v0.2.6 ~ v0.2.7`）**
   - 确立 **「写代码严格留在持棒人本机隔离 Worktree，Hub 只做状态协调与只读澄清/方案/评审」** 铁律，支持组织级 `orgSecurityPosture: 'strict'` 安全底线锁；
   - 跑通 `remote_dispatches` 离线排队/取消/实时轨迹回传、`branch_reports` 需求分支状态板、门控卡在线真人接棒优先推荐及 `/api/actors` 跨端自定义专家模板同步；
   - `kite-server` 内置 `GET /` 零安装响应式 **Web 协同工作台**，并支持**飞书免公网 IP 原生 WebSocket 长连接（`pbbp2`）+ 群聊非 Owner 只读工具天花板**。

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
- [x] **B1b · 协作模型 P2 收口与反「四不像」精准提效（`M-01 ~ M-03`，`v0.2.7`）**
  - `M-01`：**「待我处理（Inbox）」精准聚合**：侧边栏顶部实时汇总待批工具权限、待放行阶段门控、待回答需求澄清与真人接棒事项，单机与企业中台多成员严格隔离，处理完自动清零；
  - `M-02`：**Skill 本地文件夹 / `.zip` / Git 或 HTTP 链接一键导入与来源同步更新 + `/` 当轮全文激活**：保留附属 `references/scripts`，记住远程来源一键拉取更新，输入 `/skill名` 第 0 轮自动挂载全文；
  - `M-03`：**门控卡真人接棒优先级与企业中台自定义专家模板同步**：修复多成员工作区门控移交优先推荐在线真人同事，并打通 `POST/PATCH/DELETE /api/actors` 跨端共享专家模板。
- [ ] **B1c · 数据层持棒模型最后一公里解耦（收敛 `GAP-15`）**
  - 将 `requirements` 的人类责任人 `ownerActorId` 与当前工作模式 `activeMode` 彻底从内置 `agent` ID 解耦（附老库自动迁移），确保多人交叉发言同一需求群时，跨机研发任务始终稳定派发给当前持棒责任人机器。
- [x] **B2 · 飞书双向交互卡片网关与免公网长连接（已关闭 `GAP-01` & `GAP-06`，`P-07` + `M3`）**
  - 已实现 `FeishuChannelBridge`（支持群机器人 Webhook HMAC-SHA256 签名卡片、飞书应用 OpenAPI 推送、以及零公网 IP 的 `pbbp2` 官方 WebSocket 长连接双向收发，自动过滤 `tool_trace` 与防环路回声 + 群聊非 Owner 只读工具天花板）及 `POST /api/webhooks/feishu`；右侧面板同步新增「运行宿主门禁」一键实测与本地预览端口 HTTP 探活（`P-06`）。
- [ ] **B3 · 零安装 Web 协同工作台交互追平桌面端（收敛 `GAP-14`）**
  - 在 `packages/server/src/web-ui.ts` 补齐「待我处理 Inbox」视图、消息 GFM Markdown 渲染、`tool_approval_card` 远程审批、门控指定下一棒接收人选择器以及一键会话分叉入口。

---

### Phase C · `v0.5`：前端视觉实证与公开大模型 Harness 评测榜

**目标**：解决“单测过了但界面破版”的行业顽疾，并用公开客观跑分建立技术口碑。

- [ ] **C1 · 前端改动自动视觉实证（Visual Verification Evidence）**
  - 在 `verify` 阶段联动 `BackgroundSessionManager` 探测到的本地预览端口，通过无头浏览器自动抓取关键路由截图并挂载为 AC 的 `screenshot` 证据，随交接单与 Web 工作台一并展示给产品/设计师验收。
- [ ] **C2 · `@relay-space/eval --live` 12 题真实仓库公开跑分榜**
  - 将 `LIVE_BENCH_TASKS` 从 2 题扩充至 12 题（覆盖跨文件重构、异步竞态修复、SQL/Schema 演进、组件交互修复、安全漏洞修补），输出 Claude Sonnet/Opus、GPT、DeepSeek、Qwen、Codex/Qoder CLI 在 Kite 底座上的**一次宿主门禁通过率 × 平均步数 × 耗时 × 真实美元成本**横向对比报告。

---

### Phase D · `v1.0`：零摩擦分发与企业私有化治理（Open-Core 商业闭环）

- [ ] **D1 · macOS Developer ID 签名公证、更新包哈希校验与跨平台沙箱**
  - 接入 `.github/workflows/release.yml` 自动签名与 Apple 公证流水线（消除新电脑首次安装 `xattr -cr` 门槛），为内置在线自更新器增加 `SHA256` 完整性校验，并为 Linux 环境补齐 `bubblewrap / Landlock` 对等写沙箱。
- [ ] **D2 · 企业私有化治理三件套（Enterprise Commercial License）**
  - **企业 SSO & RBAC**：飞书扫码 / 企微 / OIDC / LDAP 单点登录 + 飞书 `open_id` 员工映射 + 项目/工作区级私有成员权限隔离 + 企微/钉钉 IM 扩展；
  - **统一 LLM Gateway 审计**：按部门/项目统计 Token 账单、敏感密钥与内网代码外发脱敏拦截、全链路合规审计导出；
  - **可选无人值守云端沙箱 Runner**：日常编码走持棒人本机，夜间批量回归/缺陷巡检可按需挂载隔离容器 Runner 池。
