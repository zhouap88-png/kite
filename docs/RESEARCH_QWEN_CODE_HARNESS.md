# Qwen Code (`QwenLM/qwen-code`) 深度源码拆解与 Kite Harness 对标升级档案

> **调研基准时间**：2026-12-22
> **调研对象**：`https://github.com/QwenLM/qwen-code`（`main` 分支 · 31.5k+ Stars，已合入 Qoder 商业版 1.0 Agent Harness `packages/harness/core`）
> **对标基线**：Kite `v0.3.2`（对应能力盘点见 [CAPABILITIES.md](./CAPABILITIES.md)）→ 本轮补齐目标版本 **`v0.3.3`**

---

## 一、核心结论先行：Qwen Code 有没有浏览器能力？它到底强在哪？

### 1. Qwen Code 的浏览器与联网能力（共四层，远不止 `curl`）
直接拆解 `QwenLM/qwen-code` 源码仓库，它的 Web 与浏览器能力并非单一工具，而是分层构建的**四级体系**：

| 层级 | Qwen Code 源码模块 | 底层技术实现细节 | 实际局限与耦合点 |
| :--- | :--- | :--- | :--- |
| **L1 · 受控网页抓取 (`web_fetch`)** | `packages/core/src/tools/web-fetch.ts` | 内置 SSRF 私网地址拦截（`isPrivateHost` 阻断 `127.0.0.0/8`、`10.x`、`172.16-31.x`、`192.168.x`、`169.254.169.254` 云元数据）、10MB 体积上限、HTML 转可读 Markdown、15 分钟 LRU 缓存、转译后 `100,000` 字符截断（避免截断原始 HTML 标签破坏正文）。 | 仅抓取静态响应，无法执行 SPA（React / Vue）客户端渲染脚本，也抓不到前端运行时报错。 |
| **L2 · 联网搜索 (`web_search`)** | `packages/core/src/tools/web-search.ts` / `web-search-dashscope.ts` | 将搜索查询发往后端检索并返回去重后的 `{ answerText, sources: [{ url, opened }] }`。 | **强绑定阿里云 DashScope 或 Qwen 订阅态**（`WebSearchBackendConfig` 仅支持 `dashscope` 与 `qwen-subscription`），切换第三方 OpenAI / Claude / DeepSeek 模型时无法开箱即用。 |
| **L3 · 浏览器自动化 (`browser-use` + Chrome 插件)** | `packages/browser-use` + `packages/chrome-extension` (`@qwen-code/chrome-bridge`) | 基于 `playwright-core` + Chrome Native Messaging (`com.qwen.browser_use`) 或 CDP 隧道：支持提取精简 ARIA 无障碍树快照（`snapshotTab`，限制 `20,000` 字符防爆 Token）、按元素引用点击/填表、以及受预算约束的页面截图（`screenshot-budget.ts`）。 | 强依赖用户额外安装 Chrome Web Store 扩展 + 注册本机 Native Host + Node REPL，无法在零插件条件下对本地 `localhost` 预览服务做全自动门禁截图验收。 |
| **L4 · 桌面/浏览器 CUA 驱动 (`cua-driver`)** | `packages/cua-driver` (`qwen-cua-driver`) | 基于 Rust 封装的跨平台 Computer-Use MCP 驱动，走屏幕坐标点击与键鼠模拟。 | 需单独运行脚本安装 `~/.local/bin/qwen-cua-driver` 二进制并手动 `qwen mcp add` 挂载。 |

### 2. Qwen Code Harness 在 SWE-bench Verified 拿到 77%+ 的底层工程秘诀
除浏览器外，深入 `packages/core/src/tools/` 与 `packages/harness/core/src/` 可以看到其单兵编码底座之所以扎实，核心靠以下 **4 项确定性工程护栏**：
1. **`priorReadEnforcement.ts`（强制先读后改 & 文件快照防陈旧覆盖）**：Agent 对已存在文件调用 `edit` 或 `write_file` 前，Harness 强制校验当前会话的 `FileReadCache` 是否读过该文件，且核对 `(mtimeMs, sizeBytes)` 是否在读取后被外部进程改写；未读盲改或快照过期一律打回重读，彻底杜绝小模型用 `write_file` 把几百行老代码直接覆盖清空。
2. **`glob.ts`（原生高速文件名模式匹配）**：提供独立于 `grep_search` 和 `run_shell_command` 的原生 `glob` 工具，只读角色无需调 Shell `find` 即可 1 步定位 `**/*.test.ts` 或 `*auth*.tsx`。
3. **`manage-memory.ts` + `search-memory.ts`（结构化记忆增删改查）**：突破只追加不删除的 Markdown 账本局限，支持 `remember`（同名去重更新）与 `forget`（清理过时规范），并提供主动检索工具 `search_memory`。
4. **分层沙箱与多运行时协同**：macOS Seatbelt + Linux `bwrap / Landlock`（`packages/core/src/sandbox/`）+ `acp-bridge`。

---

## 二、十二维度深度对比：Qwen Code 1.0 vs Kite (`v0.3.2`)

> **定位锚点（严防做成四不像）**：
> - **Qwen Code** 的本质是**个人全渠道编程 Agent**（Terminal / IDE 插件 / 个人 Web Shell / 12 种聊天机器人入口），核心解决「**一个开发者和自己的 AI 怎么写代码**」。
> - **Kite** 的本质是**规格驱动的多人多 Agent 研发协同空间 + 企业轻中台 Harness**，核心解决「**从模糊想法 → Living Spec 与 AC 锁定 → 跨员工本机安全编码与自测实证 → PR 交付的全链路团队接力**」。

| 对比维度 | Qwen Code (`QwenLM/qwen-code`) | Kite (`v0.3.2` 现状) | 客观差距判定 |
| :--- | :--- | :--- | :--- |
| **1. 需求规格与多阶段接力** | 无 Living Spec / AC 清单，仅靠单会话 `/plan` 或 `todo_write` | **Kite 独有护城河**：一等公民 `.kite/specs/<REQ>.md` 版本化文档 + AC 勾选实证 + 5 阶段接力 | **Kite 领先** |
| **2. 企业多人协同与跨机派发** | 单机个人 `qwen serve` Daemon，无多人项目空间与职责边界 | **Kite 独有护城河**：PostgreSQL 16 轻中台 +「写代码严格在持棒人本机、中台只读」+ 员工 AI 数字分身 | **Kite 领先** |
| **3. 平行赛马与会话分叉** | `Agent Arena`（实验性 CLI 多模型 Worktree 对比）+ `/resume` | 任意历史消息一键双模式 `Fork`（原地裁剪上下文 / 完整复制未提交变更到新隔离 Worktree） | **双方持平，Kite 桌面交互更直观** |
| **4. 隐私脱敏与密钥安全** | MCP 错误日志脱敏，无中国本土 PII 与落盘回填保险箱 | **Kite 独有护城河**：GB 11643-1999 二代身份证校验位脱敏 + 手机号/API Key 掩码 + `PiiRedactionVault` 本机无损落盘回填 | **Kite 领先** |
| **5. 宿主强制验收门禁** | `/goal` 提示词级独立 Verifier 循环 | `.kite/verify.json` 宿主亲自在 Seatbelt 内跑测试并盖不可伪造 `verifiedByHarness` 印章 | **Kite 确定性更强，但缺视觉截图实证** |
| **6. 网页抓取 (`web_fetch`)** | 内置 SSRF 防护 + HTML 转 Markdown + 15min 缓存 | **缺失**（原生 Agent 无 `web_fetch`，只读角色甚至无法用 `curl` 看文档） | **Kite 必补缺口 (P0)** |
| **7. 联网搜索 (`web_search`)** | 内置 `web_search`（但强耦合 DashScope / Qwen 订阅） | **缺失**（原生 Agent 无内置联网搜索工具） | **Kite 必补缺口 (P0，且需做成零厂商绑定)** |
| **8. 浏览器渲染与视觉检查** | `browser-use` (Playwright ARIA 快照 + 截图，需装 Chrome 扩展) | **缺失**（仅 `probeLocalPreviewUrl` 抓 HTTP 状态码与 `<title>`，看不到 SPA 渲染报错与真实画面，对应 `GAP-04`） | **Kite 必补缺口 (P0，直接用本机 Chrome 原生 CDP 免装插件落地)** |
| **9. 读写防盲改守卫 (`Prior-Read`)** | `priorReadEnforcement.ts` 强制先 `read_file` 再 `edit/write`，校验 `mtime/size` | **缺失**（模型可直接对未读过的老文件调 `write_file` 造成内容误覆盖） | **Kite 必补缺口 (P0)** |
| **10. 文件名模式检索 (`glob`)** | 内置高速 `glob` 工具 | **缺失**（只有单目录 `list_dir` 与内容正则 `grep_search`，找文件需绕道 Shell） | **Kite 必补缺口 (P1)** |
| **11. 长期记忆治理 (`Memory`)** | `save_memory` + `manage_memory` (`remember`/`forget`) + `search_memory` | 仅有只追加的 `save_memory`，无法修订、删除过时记忆或跨全局/仓库主动检索 | **Kite 必补缺口 (P1)** |
| **12. 外部 CLI 生态互通** | 自带 CLI 与 `acp-bridge` | 已接入 `Claude Code`、`Codex`、`Qoder`、`WorkBuddy (ACP)`，**尚未把 `qwen` CLI 纳入一键探测** | **Kite 顺手补齐 (P1)** |

---

## 三、明确取舍边界：哪些必须吸收？哪些坚决不做？

### 坚决不盲目照搬的功能（防止偏离定位、沦为臃肿四不像）
1. **不做音视频转码与实时语音唤醒（`omni_*` 15 个媒体裁剪/关键帧工具、`qwen-live`、`audio-capture`）**：Kite 服务严肃软件工程与团队研发交付，不堆砌个人语音助手噱头。
2. **不做多语言 SDK 分发（`sdk-java` / `sdk-python`）与个人社交娱乐通道（QQ 机器人 / 个人微信 / 邮件通道）**：保持轻中台 HTTP+SSE 标准接口与飞书企业群深度卡片体验。
3. **不强迫用户安装 Chrome 浏览器插件才能用浏览器能力**：Qwen Code 的 `@qwen-code/chrome-bridge` 需要手动配置扩展 ID 与 Native Host；Kite 作为 macOS 桌面软件，直接通过**零外部依赖的本机 Chrome/Edge/Brave 无头 CDP 协议**开箱即用，并在宿主验收门禁中自动产出真实页面截图证据。

---

## 四、本轮补齐工程目标与硬性验收标准（`v0.3.3`）

| 编号 | 补齐模块 | 核心实现方案 | 硬性验收标准（必须有自动化单测 / 实机验证） |
| :--- | :--- | :--- | :--- |
| **H-01** | **`web_fetch` 安全网页读取** | 新增 `packages/core/src/runtime/web-browser-harness.ts`：内置私网/云元数据 SSRF 阻断（含 DNS 解析校验）、HTML → 干净 Markdown 提纯、JSON 格式化、15 分钟 LRU 缓存与 80k 字符截断；向全体内置角色开放。 | 单测验证：① `127.0.0.1 / 169.254.169.254 / 10.x` 外网请求被 SSRF 确定性拦截；② 真实 HTML 页面被剥离 `<script>/<style>` 并转为带标题、链接与代码块的干净 Markdown。 |
| **H-02** | **`web_search` 零厂商绑定联网检索** | 支持自动识别环境变量 `TAVILY_API_KEY` / `BRAVE_API_KEY`，并在**零 API Key 配置**下内置 DuckDuckGo HTML + Bing RSS 双通道免 Key 搜索兜底，返回结构化 `{ title, url, snippet }[]`。 | 单测验证：解析器与多通道降级逻辑准确提取标题、真实目标链接与摘要，不绑定任何特定云厂商模型订阅。 |
| **H-03** | **`browser_inspect` 原生 CDP 无头浏览器工具 + 门禁自动截图实证** | 零 Playwright 依赖直连本机 Chrome / Edge / Brave / Chromium `--headless=new` WebSocket CDP：支持 `click / fill / wait / evaluate` 交互动作，一次性返回 **① 真实 PNG 截图**、**② Console 报错与未捕获页面异常 (`pageerror`)**、**③ 精简无障碍交互元素树快照**；同时接入 `orchestrator.ts` 宿主验收门禁，预览服务存活时自动抓图存入 `VerificationEvidence (kind: 'screenshot')`，并在桌面端 `SpecRightPanel.tsx` 直接渲染可视化截图预览。 | 实机真 Chrome 单测验证：启动本地测试 Web 服务（含按钮交互与故意抛出的 `console.error`），真跑无头 Chrome 验证成功捕获 PNG 截图、DOM 交互文本与控制台错误；右侧面板组件单测验证 `screenshot` 证据渲染为 `<img>` 预览。 |
| **H-04** | **`Prior-Read` 读写防盲改守卫 (`FileReadTracker`)** | 在 `createRuntimeTools` 会话内维护文件读取指纹 `(mtimeMs, size)`：新建不存在文件直接放行；对已存在非空文件未读先 `write_file` / `edit_file` 或读取后文件被外部改写时，确定性拦截并提示先 `read_file`。 | 单测验证：① 未读直接 `write_file` 覆盖已有文件被拦截且原文件毫发无损；② `read_file` 后正常 `edit_file` 成功；③ 外部篡改文件后再次编辑触发过期重读保护。 |
| **H-05** | **`glob_files` + 结构化记忆 `manage_memory / search_memory` + `qwen_code` CLI 接入** | ① 新增跨全角色可用的高速 `glob_files` 工具；② 为经验账本增加 `manage_memory`（`remember` 同名更新去重 / `forget` 删除过期条目）与跨全局 `~/.kite/memory.md` + 仓库 `.kite/memory.md` 的 `search_memory`；③ `ExternalCliRuntime` 新增 `qwen_code` (`qwen`) 自动探测与非交互参数映射。 | 单测验证：`glob_files` 精准匹配嵌套目录并排除 `.git / node_modules`；`manage_memory` 更新与删除条目无残留，`search_memory` 跨作用域召回；`buildExternalCliArgs('qwen_code', ...)` 映射正确；数据库老角色自动升级挂载新工具。 |
