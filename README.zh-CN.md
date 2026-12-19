<div align="center">

<img src="./docs/assets/kite-logo.png" width="88" height="88" alt="Kite Logo" />

<h1>Kite</h1>

**面向研发团队的 AI-Native 协同工作台与确定性 Agent Harness。**

Kite 把团队已经在用的 **Claude Code、Codex、Qoder、WorkBuddy** 与自配大模型智能体接到同一间需求作战室。<br/>
需求有版本化的 **Living Spec** 锚定、代码跑在持棒人自己的电脑与 **OS 内核沙箱**里、交棒前由**宿主强制跑通测试门禁**背书，<br/>
支持在任意对话轮次一键**分叉隔离 Worktree**，提供精准聚合的**「待我处理 Inbox」**，并通过 **PostgreSQL 企业轻中台 + 员工 AI 数字分身**让全队共同验收每一次交付。

[![CI](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml/badge.svg)](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/zhouap88-png/kite?style=flat&color=0A70FA&label=macOS%20Release)](https://github.com/zhouap88-png/kite/releases/latest)
[![GitHub stars](https://img.shields.io/github/stars/zhouap88-png/kite?style=flat)](https://github.com/zhouap88-png/kite/stargazers)
[![Tests](https://img.shields.io/badge/Tests-343%20passed-10B981?style=flat)](./docs/CAPABILITIES.md)
[![Harness Eval](https://img.shields.io/badge/Harness%20Eval-8%2F8%20PASS-7C3AED?style=flat)](./packages/eval)
[![License](https://img.shields.io/badge/License-Open--Core-18181B?style=flat)](./LICENSE)

[下载桌面端](https://github.com/zhouap88-png/kite/releases/latest) · [快速开始](#五分钟跑通第一个需求) · [能力全景](docs/CAPABILITIES.md) · [功能地图](docs/FEATURE_MAP.md) · [愿景](VISION.zh-CN.md) · [自托管中台](#开始使用) · [评测基准](#架构与内置评测基准) · [常见问题](docs/FAQ.md) · [Discussions](https://github.com/zhouap88-png/kite/discussions)

**[English](README.md) | 简体中文 | [日本語](README.ja.md) | [llms.txt](llms.txt)**

</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite 研发协同空间：人、AI 角色与员工数字分身在同一份 Living Spec 下接力交付" width="100%" />
</p>

<p align="center">
  <sub><em>让 AI 智能体借风高飞，而把需求契约、沙箱边界与最终验收的线稳稳握在人的手里。</em></sub>
</p>

---

## Kite 是什么

你手头很可能已经同时开着 Claude Code、Codex、Qoder 和好几个大模型标签页。每个智能体都关在各自的私人终端里，窗口一关上下文就清零，同一段业务背景今天已经讲了第四遍；更糟的是，AI 信誓旦旦地回复“测试全部通过”，合进分支才发现连类型检查都没跑过，队友也不知道你改到了哪一步。

**Kite 把这些编程智能体、需求契约和你的人类队友放进同一个工作区。**

一句想法进来，既可以在「自由对话」里随手让智能体查代码、装 Skill，也可以一键升格为带 **Living Spec（活文档）与 AC 验收清单**的正式需求。编码任务派发到持棒人本机的独立 Git Worktree 与 macOS 内核写沙箱中执行，边做边回传工具轨迹；做完必须先过宿主的 `.kite/verify.json` 真实门禁校验，再摆上桌面等你和团队验收合并——没人需要反复复述背景，也没有一行未经验证的代码能蒙混过关。

### 什么时候用 Kite

适合这些情况：

- **你厌倦了 AI“口头自评通过”**，希望写代码严格限制在独立 Git Worktree 与 OS 级写沙箱内，且必须由宿主跑通真实 `typecheck / test` 门禁才算完成。
- **你或团队混用多种模型与编程 CLI**——产品/架构用 DeepSeek 或 Claude 聊方案，研发本机跑 Claude Code、Codex 或 Qoder CN 改代码，评审用另一套模型做交叉复核——希望它们共享同一份上下文，而不是切五个软件。
- **你需要多路线并行探索**：长对话聊偏了，或者想同时试两套重构方案，在任意一条消息旁点一下**「从此处分叉」**就能连同未提交改动劈出一条全新隔离分支。
- **3–50 人的产研团队协同**：代码必须留在工程师自己的电脑上，但需求文档、分支状态、门控审批与 `@同事` 的 **员工 AI 数字分身** 需要通过自托管的 PostgreSQL 轻中台实时同步（产品和评审甚至不用装客户端，浏览器打开就能审）。

这些情况可能不需要它：

- 你只需要在编辑器里做单行 Tab 代码补全：Cursor、Windsurf 或 Copilot 的行内补全更直接。
- 你想要完全脱离代码仓库的纯人类项目排期甘特图：传统项目管理工具（Jira / 飞书项目）更合适。
- 你只想用封闭的单厂商全云端黑盒容器，不希望代码跑在自己可控的机器上。

| 对比维度 | 终端编程 CLI (Claude Code / Codex) | AI IDE (Cursor / Windsurf) | 传统看板 + IM (Linear + 飞书) | **Kite** |
| :--- | :---: | :---: | :---: | :---: |
| **需求契约与代码关系** | 聊完即散，无持久契约 | 偏重单人文件编辑 | 文档与代码仓库割裂 | **Living Spec + AC 清单双向同步 `.kite/specs/`** |
| **多工具与团队协作** | 单窗口单智能体 | 单人开发者视角 | 仅真人沟通，无执行闭环 | **多 CLI 混编 + 真人同事 + 员工 AI 数字分身** |
| **对话回退与并行探索** | 手动建分支、重敲背景 | 受限于单工作目录 | 不支持 | **任意轮次一键分叉对话或克隆未提交改动到新 Worktree** |
| **安全沙箱与结果可信度** | 视单工具配置而定 | 无统一宿主门禁 | 无 | **macOS Seatbelt 内核沙箱 + `.kite/verify.json` 宿主实测印章** |
| **可复现质量基准** | 无内置基准 | 无内置基准 | 无 | **内置 `@relay-space/eval` 微仓库回归与真模型跑分套件** |

---

## 组一支人机混编队伍

*Claude Code、Codex、Qoder、自配大模型与真实队友——不用挑一个，全都接进同一个群。*

<p align="center">
  <img src="./docs/assets/showcase-team-twins.svg" alt="多运行时角色混编与企业中台员工 AI 数字分身意图分流" width="100%" />
</p>

- **[你已经在用的编程 CLI 与 ACP 引擎](#支持的智能体运行时与模型生态) →** 自动探测本机安装好的 `WorkBuddy` / `CodeBuddy`（标准双向 `ACP v1` 协议，实时流式工具轨迹与原生权限弹窗回调）、`Claude Code`、`Codex`、`Qoder CN`，也能配置 Anthropic、OpenAI、DeepSeek、OpenRouter、Ollama 等多套模型 Profile 秒切。
- **[按角色分工接力与真人优先移交](docs/FEATURE_MAP.md#m-02--接力状态机与-brigade-派生工作流-core--relay--brigade-state-machine) →** 支持切换「编码直出 / 架构方案 / 需求澄清 / 严格评审」四档工作模式与团队共享自定义专家模板（`/api/actors` 跨端同步），门控卡自动优先推荐在线真人同事接棒。
- **[员工 AI 数字分身](docs/AI_NATIVE_COLLAB_MODEL_SPEC.md) →** 接入企业轻中台后，每位同事都有一位懂分寸的 AI 分身（支持 `关闭` / `副驾待确认` / `自动托管`）：被 `@` 时自动区分轻咨询代答、研发任务本机派发与必须本人拍板的门控。
- **[真 MCP 延迟搜索与多源 Skills 管理](docs/FEATURE_MAP.md#m-04--上下文编译器技能记忆与-mcp-连接-core--context-memory--mcp-discovery) →** 支持一句话对话直装（`upsert_skill` / `upsert_mcp_server`）、全局（`~/.kite/mcp.json`）与仓库双作用域热连接池及 `tool_search` 渐进式按需解锁（省 70%+ Schema Token）；Skill 支持从**本地文件夹、`.zip`、GitHub/GitLab URL** 一键导入与同步更新，输入 `/skill名` 当轮自动挂载全文。
- **[代码永远跑在持棒人本机](docs/FEATURE_MAP.md#m-09--多端实时同步零安装网页协同台与-runner-注册服务端-server--multi-client-sync-hub--web-workbench) →** 企业中台只同步状态与只读审阅，真正的编码执行严格落在负责人自己的电脑隔离分支上，源码不出门。

---

## 把一句话变成契约、代码与平行分支

*从随口三句话到 Pull Request；中途聊偏了或想对比两套方案，在任意节点一键分叉。*

<p align="center">
  <img src="./docs/assets/showcase-spec-fork.svg" alt="Living Spec 活文档与任意消息轮次双模式会话及 Worktree 分叉" width="100%" />
</p>

- **[自由对话、`⌘K` 极速直出 & 待我处理 Inbox](docs/用户路径.md) →** 日常问答、装 MCP/Skill 直接进零仪式的「自由对话」（不建分支、不弹交棒）；侧边栏顶部**「待我处理」**实时汇总待批权限、门控、澄清与 `@` 接棒事项；敲 `⌘K` 一句话秒建独立 Git Worktree 直奔编码。
- **[Living Spec 一等公民活文档](docs/FEATURE_MAP.md#m-03--需求编排中枢与活文档引擎-core--relay-orchestrator--living-spec) →** 需求规格与 AC 验收清单锚定在聊天右侧并双向落盘 `.kite/specs/<REQ>.md`；澄清卡片选「暂定」自动记入待决风险，群聊里的好结论点一下「+ 转为 AC」或「+ 存经验」即刻沉淀。
- **[任意轮次会话与 Worktree 分叉（Fork）](docs/FEATURE_MAP.md#m-07--git-worktree-隔离快照回滚与-pr-协同-core--worktree-checkpoints--pr-sync) →** 对标 Antigravity 的分叉体验：在任意一条历史消息下点「从此处分叉」，既可**仅在当前目录分叉干净上下文**，也可**分叉到新建隔离 Worktree（自动复制全部未提交增删改与未跟踪文件，源目录零改动）**。
- **[多模态输入与精准代码切片](docs/FEATURE_MAP.md#m-04--上下文编译器技能记忆与-mcp-连接-core--context-memory--mcp-discovery) →** 输入框直接 `⌘V` 粘贴报错/UI 截图，或用 `@src/app.ts#L10-50` 精准喂入代码片段；自动生成按相关性排序的仓库符号骨架地图（Repo Map）。
- **[本地编辑器联跳与一键提 PR / MR](docs/FEATURE_MAP.md#m-07--git-worktree-隔离快照回滚与-pr-协同-core--worktree-checkpoints--pr-sync) →** 一键在本地 `Cursor`、`Qoder`、`Trae`、`VS Code` 或终端打开当前隔离目录；内置 `git merge-tree` 内存三方合并零破坏预检冲突，支持一键发 GitHub PR 或免装 `glab` 的 GitLab MR。

---

## 看得见每一分钱，管得住每一行改动

*哪个智能体改了哪行？跑了什么命令？花了多少 Token？AI 说“测过了”真跑了吗？点开轨迹一目了然。*

<p align="center">
  <img src="./docs/assets/showcase-harness-gate.svg" alt="瀑布流工具轨迹、运行中插话纠偏、macOS Seatbelt 沙箱与宿主强制验收门禁" width="100%" />
</p>

- **[宿主强制验收门禁（绝不信口头自评）](docs/HARNESS_UPGRADE_SPEC.md) →** 仓库配置 `.kite/verify.json`（可在设置页一键初始化工程模板）后，研发交棒前由 Kite 宿主亲自跑通校验命令与本地预览端口 HTTP 探活；失败当场拦截打回，通过后自动盖上不可伪造的 `宿主实测通过` 印章。
- **[macOS Seatbelt 内核级写沙箱 + 本土 PII 出站脱敏](docs/FEATURE_MAP.md#m-06--沙箱工具箱生命周期钩子与后台会话-core--runtime-tools-sandbox--command-policy) →** 默认通过 `/usr/bin/sandbox-exec` 将前台命令与后台服务写入锁死在当前 Worktree 内；发往云端模型前自动掩码 API Key、手机号与 **GB 11643-1999 校验位 18 位身份证号**（雪花订单号零误伤），配合本机 `PiiRedactionVault` 落盘无损回填真实密钥。
- **[瀑布流轨迹、Prefix KV-Cache 零抖动与实时插话](docs/FEATURE_MAP.md#m-05--内置原生与外部-cli-双模运行时-core--native--external-cli-runtimes) →** 静态系统提示词与动态 `<turn_context>` 物理分离，100% 保护大模型前缀缓存；智能体运行中直接发话即可在下一步实时纠偏（`Streaming Steer`），每步耗时、语法诊断、`[Runtime Meter]` 与美元成本清晰可见。
- **[Plan-First 规划锁与三档权限审批](docs/FEATURE_MAP.md#m-06--沙箱工具箱生命周期钩子与后台会话-core--runtime-tools-sandbox--command-policy) →** 开启只读规划锁后，智能体必须先探索代码提交执行方案，获批后才解锁写权限；支持「每次询问 / 自动审批安全操作 / 完全访问」三档权限与群内审批卡（跨机派发时在持棒人本机弹出原生确认框）。
- **[Git 时间旅行快照与 JSONL 断点续跑](docs/FEATURE_MAP.md#m-07--git-worktree-隔离快照回滚与-pr-协同-core--worktree-checkpoints--pr-sync) →** 每次编码运行前自动打下 Git Checkpoint 快照，支持单文件无损回滚或整仓时光倒流；运行中断或触达预算上限时自动生成 `.kite/traces/<runId>.jsonl` 续跑断点。

---

## 整套都归你，连上团队原本的工作流

*你的电脑、你的 PostgreSQL 数据库、你的 Git 仓库——没有黑盒托管，也没有笨重的 K8s 负担。*

- **[一行命令自托管企业轻中台](#开始使用) →** 基于 PostgreSQL 16 + SSE，配置一个 `KITE_INVITE_CODE` 公司邀请口令即可拉起团队空间；员工输入邮箱注册即刻出现在群聊 `@` 名单，登录态由 macOS 系统钥匙串（`safeStorage`）加密保存。
- **[零安装浏览器 Web 协同台](docs/FEATURE_MAP.md#m-09--多端实时同步零安装网页协同台与-runner-注册服务端-server--multi-client-sync-hub--web-workbench) →** 产品经理、架构师与业务评审无需安装桌面端，浏览器直接打开 `http://<中台IP>:7878/` 即可审阅 Living Spec、回答澄清卡、查看持棒人上报的 `需求分支状态板` 并拍板放行。
- **[飞书群免公网长连接与双向交互卡片](docs/FEATURE_MAP.md#m-08--外部-im-渠道投影桥接-core--external-im-channel-bridge) →** 同时支持飞书**免公网 IP 官方 WebSocket 长连接（`pbbp2`）**、群机器人 Webhook（HMAC-SHA256）与自建应用 OpenAPI，门控卡与交接单自动投递并支持群内按钮回流，群聊非 Owner 消息自动施加只读工具天花板。
- **[聚焦看板、里程碑、线上热修与站会摘要](docs/FEATURE_MAP.md#m-12--项目管理全屏设置中心与全局命令面板-desktop--project-board-settings--cmdk) →** 内置「球在谁手里」聚焦视图、拖拽阶段看板、里程碑发版说明导出、关联原需求的线上 Bug 修复前滚单（`D1 / D2`）与一键生成每日站会摘要。
- **[内置在线自更新](docs/BUILD_AND_PACKAGE.md) →** 基于 GitHub Releases，侧边栏点击「检查更新」即可流式下载新包并自动替换重启。

---

## 开始使用

- **桌面单机版（个人免费）** —— 下载 **[Kite macOS 安装包](https://github.com/zhouap88-png/kite/releases/latest)**，拖入 `/Applications` 打开即用（甚至内置零 API Key 的 Demo 体验模式）。
- **企业自托管中台** —— 在团队内网服务器或任意一台主机用 Docker 启动 PostgreSQL + `@relay-space/server`，全队桌面端填入中台地址与邀请口令即可联机。
- **零安装 Web 协同台** —— 中台启动后，浏览器直接访问 `http://<中台地址>:7878/`，产品与评审零安装参与协作。

| 维度 | 桌面单机版 | 企业自托管中台 (`@relay-space/server`) | 零安装 Web 协同台 (`GET /`) |
| :--- | :--- | :--- | :--- |
| **是什么** | 原生 macOS 液态玻璃桌面应用（内置本地 SQLite 与完整 Harness） | 跑在团队自有机器/内网的轻量 HTTP + SSE + PostgreSQL 16 协同中枢 | 内置在中台服务端里的浏览器工作台，打开网页即用 |
| **数据存在哪里** | 你本机 `~/.relay-space/` | 你自己的 PostgreSQL 16 数据库 | 连接的同一个自托管 PostgreSQL 中台 |
| **代码在哪里执行** | 你自己的 Mac（独立 Git Worktree + Seatbelt 沙箱） | **严格派发回持棒员工自己的电脑执行**（中台只读不写代码） | 不在本机跑代码，直接审阅持棒员工实时上报的分支 Diff 与证据 |
| **适合谁** | 独立开发者、本地多智能体与多分支重度用户 | 重视代码与数据主权的 3–50 人产研团队 | 产品经理、架构评审、跨部门协作同事 |

<details>
<summary><b>📦 下载安装说明（macOS 首次打开提示处理）</b></summary>

<br/>

1. 前往 **[GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest)** 下载最新的 `Kite-x.x.x-arm64.dmg` 并拖入 `/Applications`。
2. 开源社区安装包未附带 Apple 商业公证签名，首次打开若 macOS 提示“已损坏 / 无法验证开发者”，在终端执行一行命令解除隔离属性即可：
   ```bash
   xattr -cr /Applications/Kite.app
   ```
3. 此后版本升级直接点击应用左下角 **「检查更新」** 即可一键自动完成。

</details>

<details>
<summary><b>🏢 整套企业轻中台自托管（Docker + PostgreSQL 16）与环境变量参考</b></summary>

<br/>

```bash
# 1. 启动 PostgreSQL 16 容器
docker compose up -d postgres

# 2. 启动 Kite 企业协同中台（同时提供桌面端同步 API 与 7878 端口零安装 Web 工作台）
KITE_HOST=0.0.0.0 \
PORT=7878 \
KITE_COMPANY_NAME="Your Studio" \
KITE_INVITE_CODE="KITE-2026" \
KITE_DATABASE_URL="postgres://kite:kite_secret_2026@127.0.0.1:5433/kite" \
pnpm server
```

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `KITE_HOST` | `127.0.0.1` | 监听地址（团队局域网/容器访问请设为 `0.0.0.0`） |
| `PORT` | `7878` | HTTP REST、SSE（`/api/events`）与零安装 Web 工作台（`/`）端口 |
| `KITE_DATABASE_URL` | *(空)* | PostgreSQL 连接串（兼容 `DATABASE_URL`）；未配置时自动回退本地 SQLite |
| `KITE_COMPANY_NAME` | `Kite 企业协同空间` | 登录弹窗与 Web 顶栏展示的团队/企业空间名称 |
| `KITE_INVITE_CODE` | *(空)* | 员工注册必填邀请口令（配置后拦截未授权外部注册） |
| `KITE_ALLOWED_EMAIL_DOMAINS` | *(空)* | 允许注册的企业邮箱域名白名单（逗号分隔，如 `corp.com,team.cn`） |
| `KITE_ADMIN_EMAILS` | *(空)* | 允许修改中台公共模型配置的管理员邮箱列表 |
| `KITE_SERVER_TOKEN` | *(空)* | 可选静态 Bearer 服务令牌（供 CI / 脚本无头调用） |
| `KITE_MIRRORS_DIR` | `<dbDir>/mirrors` | 中台按需拉取需求分支供只读角色审阅代码的裸仓库镜像目录 |
| `KITE_RUNNER_TTL_MS` | `90000` | 分布式算力节点（`/api/runners/register`）心跳超时自动清理阈值（毫秒） |
| `KITE_FEISHU_VERIFICATION_TOKEN` | *(空)* | 飞书回调（`POST /api/webhooks/feishu`）验签 Token |

*注：个人本地桌面端免费使用；企业内网私有化部署 `@relay-space/server` 详见下方[许可协议](#许可协议)。*

</details>

### 五分钟跑通第一个需求

**1. 选定仓库，配好一个模型或绑定本机 CLI。** 打开 Kite，点击左下角仓库切换卡片选择你的本地 Git 仓库。在引导卡片中，要么一键把 `@研发` 绑定到本机已装好的 `Claude Code / Codex / Qoder CN`，要么在**设置 → 模型管理**里填好你的 API Key（不填也能直接用内置 Demo 模式走完全流程）。

**2. 按 `⌘K` 一句话开工（或进自由对话）。** 按下 `⌘K` 输入你要做的改动（例如“给设置弹窗加上按 ESC 关闭并补单测”），回车即自动创建独立 `.relay-worktrees/<REQ>` 分支并由研发智能体接手；如果是复杂特性，切到「标准全流程」，先让产品与架构智能体帮你把 **Living Spec** 敛清楚。

**3. 看证据验收，一键分叉或提 PR。** 智能体改完代码后，点右侧「运行宿主门禁」或看交接单上的 **`宿主实测通过`** 印章与结构化 Diff。想试另一种写法就点消息下的**「从此处分叉」**；满意了直接点群内卡片**「一键提 PR / 合并主分支」**收工。

---

## 支持的智能体运行时与模型生态

Kite 不绑架你的工具链——同一个需求群里，不同角色可以混用本机装好的编程 CLI 与任意大模型 API：

| 接入类型 | 已支持引擎 / 工具 | 典型用法与说明 |
| :--- | :--- | :--- |
| **双向 `ACP v1` 与无头编程 CLI** | `WorkBuddy` / `CodeBuddy` (`ACP v1`) · `Claude Code` (`claude`) · `OpenAI Codex` (`codex`) · `Qoder CN` (`qoderclicn`) | `ACP v1` 双向协议实时渲染外部 Agent 工具轨迹并回调 Kite 原生审批弹窗；CLI 复用已登录订阅账号并自动映射沙箱权限 |
| **内置原生多模型 SDK** | `Anthropic` · `OpenAI` · `DeepSeek` · `OpenRouter` · `Ollama` · **任意 OpenAI 兼容接口**（通义千问 / Kimi / SiliconFlow / 智谱 / vLLM） | 支持保存多套 `ModelProfile` 秒切、429/5xx 退避与 `fallbackModel` 降级，以及 `TencentDB-Agent-Memory` 代理头互通 |
| **外部工具与技能标准** | `MCP`（全局 `~/.kite/mcp.json` + 仓库级，`tool_search` 延迟解锁） · `SKILL.md`（本地目录/`.zip`/URL 导入与同步更新） · `.kite/agents/*.md` | 支持自由对话一句话直装（`upsert_skill` / `upsert_mcp_server`）、`/` 当轮全文激活与 `roles:` 角色专属装备单 |
| **本地 IDE 与 Git 平台** | `Cursor` · `Qoder` · `Trae` · `VS Code` · `Terminal` · `GitHub` (`gh`) · `GitLab` (`glab` 或原生 `git push -o merge_request.create`) | 一键在常用 IDE 打开当前隔离 Worktree；不装 `glab` 也能生成 GitLab MR 创建链接 |

---

## 文档导航

| 我想…… | 从这里看 |
| :--- | :--- |
| 一页看全所有已落地能力与当前真实剩余缺口 | **[现有能力全景与缺口审查清单 (CAPABILITIES.md)](docs/CAPABILITIES.md)** |
| 理解 Kite 背后的设计哲学与长期方向 | [项目愿景 (VISION.zh-CN.md)](VISION.zh-CN.md) · [竞品与演进调研档案](docs/RESEARCH.md) |
| 看懂单人极速直出与多人协同的完整操作动线 | [核心用户路径指南](docs/用户路径.md) · [常见问题 FAQ](docs/FAQ.md) |
| 在 30 秒内摸清全仓 13 个模块的架构边界与接口 | [功能模块地图 (FEATURE_MAP.md)](docs/FEATURE_MAP.md) |
| 深入了解 OS 沙箱、宿主门禁、Hooks 与评测防线 | [v2.0 Harness 架构规格书](docs/HARNESS_UPGRADE_SPEC.md) · [演进路线图](docs/ROADMAP.md) |
| 搞清楚企业中台、员工分身与“代码跑在谁机器上” | [AI-Native 多人协同模型规格书](docs/AI_NATIVE_COLLAB_MODEL_SPEC.md) |
| 从源码构建、打包 macOS `.dmg` 或发布在线更新 | [构建与打包发版指南](docs/BUILD_AND_PACKAGE.md) · [贡献指南](CONTRIBUTING.md) |
| 让大模型或 AI 搜索引擎快速读懂整个项目 | [llms.txt 机器可读摘要](llms.txt) |

---

## 架构与内置评测基准

```
   macOS 桌面端（Electron 液态玻璃）      零安装 Web 工作台（浏览器）      飞书群双向交互卡片
                 │                                  │                            │
                 │ 本地单机直连 SQLite               │ HTTPS + REST + SSE         │ Webhook / OpenAPI
                 ▼                                  ▼                            ▼
  ┌──────────────────────────────┐     ┌─────────────────────────────────────────────────────┐
  │     @relay-space/core        │<───>│     Kite 企业轻中台 (@relay-space/server)            │
  │ 需求编排 · 状态机 · LivingSpec │     │  账号口令鉴权 · 在线状态 · 分身路由 · 只读分支镜像   │
  └──────────────┬───────────────┘     └──────────────────────────┬──────────────────────────┘
                 │                                                │ 写穿持久化
                 │ 派发编码任务至持棒人本机                         ▼
                 ▼                                       ┌─────────────────┐
  ┌──────────────────────────────────────────────┐       │  PostgreSQL 16  │
  │ 持棒员工本机隔离执行层（代码永远留在你的机器） │       └─────────────────┘
  │  • .relay-worktrees/<REQ> 独立分支 + 快照回滚 │
  │  • macOS Seatbelt 内核级写沙箱 + Hooks 钩子   │
  │  • .kite/verify.json 宿主强制验收门禁         │
  │  • Claude Code · Codex · Qoder · Native + MCP│
  └──────────────────────────────────────────────┘
```

| 包路径 | 技术栈与职责 |
| :--- | :--- |
| `packages/core` | TypeScript 领域内核：接力状态机、Living Spec、Prefix-Stable 上下文编译器、Seatbelt 沙箱、PII 脱敏保险箱、`ACP v1` 与真 MCP 延迟搜索池（**272 项单测**） |
| `packages/desktop` | Electron 35 + React 19 + Tailwind v4 原生 macOS 桌面工作台、待我处理 Inbox、双模式会话分叉、81 项类型安全 IPC 桥与自动更新（**44 项组件测试**） |
| `packages/server` | 零框架依赖 Node HTTP + SSE 企业轻中台、PostgreSQL 16 写穿存储、`scrypt` 鉴权、飞书双向回调与内嵌零安装 Web 协同台（**24 项集成测试**） |
| `packages/eval` | 微仓库确定性防线回归评测与真实大模型修复跑分器，输出耗时、步数与美元成本记分卡（**8/8 基准任务 100% 通过**） |

### 开发与运行验证

**环境要求：** Node.js >= 20、`pnpm` >= 9、macOS（Apple Silicon 或 Intel；服务端可运行于 Linux / Docker）。

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install

pnpm dev              # 启动 macOS 桌面端开发环境
pnpm test             # 运行全仓 343 项自动化测试（core + server + eval + desktop）
pnpm eval -- --all    # 运行 8 项 Harness 确定性回归评测记分卡
```

---

## 为什么叫 "Kite"

**Kite（风筝）** —— 没有线的风筝飞不进高空，一阵乱风就会失控坠落；真正让风筝借着狂风越飞越高、稳稳停在云端的，恰恰是手里那根有张力的**线（Harness）**。

在 AI 编程时代，算力与智能体就是风，而 **Living Spec 契约、内核级沙箱边界与宿主实测门禁**就是你手里的线。小团队不该因为人少就只能干出小团队的量——抓稳手里的线，放心把智能体放进风里。

更完整的思考与演进方向，请读：**[VISION.zh-CN.md](VISION.zh-CN.md)**。

---

## 许可协议

Kite 采用 **Open-Core** 双轨许可模式：

- **个人桌面单机使用与开源社区共建完全免费**（含完整 macOS 桌面端、v2.0 Harness 底座、会话/Worktree 分叉、多模型与外部 CLI 接入、真 MCP 与评测套件），详见 [LICENSE](LICENSE)。
- **企业组织内部私有化部署多端协同中台（`packages/server` PostgreSQL Hub、员工 AI 数字分身、企业 IM 网关与商业支持）** 需获取商业授权，详见 [COMMERCIAL_LICENSE.md](COMMERCIAL_LICENSE.md)。

问题反馈、想法交流或企业私有化部署咨询：
[GitHub Issues](https://github.com/zhouap88-png/kite/issues) · [Discussions](https://github.com/zhouap88-png/kite/discussions) · [zhouap88@gmail.com](mailto:zhouap88@gmail.com)
