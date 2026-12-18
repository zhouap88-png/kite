<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>以需求为一等公民的 macOS AI-Native 研发协同空间 — 确定性 OS 沙箱 Harness · 多运行时 + 真 MCP · PostgreSQL 团队中台 · 员工 AI 数字分身</strong></p>

  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./docs/FAQ.md">常见问题 FAQ</a> ·
    <a href="./llms.txt">llms.txt</a> ·
    <a href="https://github.com/zhouap88-png/kite/releases/latest"><strong>下载 macOS 客户端</strong></a>
  </p>

  <p>
    <a href="https://github.com/zhouap88-png/kite/releases/latest"><img src="https://img.shields.io/github/v/release/zhouap88-png/kite?style=flat-square&color=0A70FA&label=macOS%20Release" alt="Latest Release" /></a>
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-1D1D1F?style=flat-square&logo=apple" alt="macOS" />
    <img src="https://img.shields.io/badge/Runtime-内置多模型%20%2B%20Claude%20Code%20%2B%20Codex%20%2B%20Qoder%20%2B%20MCP-10B981?style=flat-square" alt="Runtime" />
    <img src="https://img.shields.io/badge/Harness-Seatbelt%20沙箱%20%2B%20Eval%20评测-7C3AED?style=flat-square" alt="Harness" />
    <img src="https://img.shields.io/badge/Hub-PostgreSQL%2016%20%2B%20SSE-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL Hub" />
    <img src="https://img.shields.io/badge/License-Open--Core-black?style=flat-square" alt="Open-Core License" />
  </p>
</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite macOS 研发空间界面预览" width="100%" />
</p>

---

## 为什么做 Kite？

市面上的 AI 编程工具大多停留在「个人终端对话框」：**需求文档与代码割裂、上下文聊完即散、AI 写完代码自己给自己打勾说“测试通过”却毫无可信度、团队成员之间无法协同**。

**Kite 把「需求活文档」、「确定性 Agent Harness」与「多员工实时协同」融合成一间极简的 macOS 研发空间：**

- **需求一等公民 + 自由对话双模**：每个正式需求都有专属协同空间，右侧实时锚定版本化 **Living Spec + AC 验收清单**（自动双向落盘 `.kite/specs/<REQ>.md`）。日常轻咨询或安装 Skill/MCP 不需要走需求仪式，直接进 **自由对话**，随时一键转为正式需求。
- **确定性 Harness（绝不轻信 AI 口头说“测过了”）**：代码修改运行在隔离 **Git Worktree** 与 **macOS Seatbelt 内核级写边界沙箱**（`/usr/bin/sandbox-exec`）内；交接前由宿主强制执行 **`.kite/verify.json`** 验收门禁与 **`.kite/hooks.json`** 生命周期钩子，真实命令退出码与改动文件由宿主背书。
- **多运行时 + 真 MCP + 渐进式 Skills**：支持内置多模型配置（Anthropic / OpenAI / DeepSeek / OpenRouter / Ollama / 零 Key Demo）以及按角色插拔 **Claude Code**、**Codex**、**Qoder CN** 无头 CLI；内置真实 **stdio / HTTP MCP 客户端**与工作区/全局渐进式 **`SKILL.md`** 技能库。
- **PostgreSQL 16 企业轻中台 + 员工 AI 数字分身**：一行 `docker compose up -d` 即可拉起企业协同中台，支持公司邀请口令 + 账号密码 + macOS 钥匙串加密登录态与实时 SSE 同步。群内 `@同事` 时，对方的 **AI 数字分身** 会先做意图识别（轻咨询代答 / 需求与代码任务委派 / 敏感决策拦截留给本人），支持「关闭 / 副驾起草 / 自动托管」三档自主控制。

---

## 与主流工具对比

| 维度 | 终端编程 Agent (Claude Code / Codex) | AI IDE (Cursor / Windsurf) | 传统协作 (Linear + 飞书) | **Kite** |
| :--- | :---: | :---: | :---: | :---: |
| **需求 Living Spec + AC 清单** | 手动维护 | 手动维护 | 与代码割裂 | **一等公民，版本化且双向同步 `.kite/specs/`** |
| **人机混编与多员工协同** | 单智能体 | 单人开发者 | 仅真人沟通 | **企业同事 + AI 角色 + 员工 AI 数字分身** |
| **OS 沙箱 + 宿主强制验证门禁** | 视工具而定 | 有限 | 无 | **macOS Seatbelt + `.kite/verify.json` + `.kite/hooks.json`** |
| **可插拔运行时 + 真 MCP** | 单一厂商 | 内置 | 无 | **原生多模型 + Claude Code + Codex + Qoder CN + 真 MCP** |
| **Git Worktree 隔离 + 快照回滚** | 手动 | 手动 | 无 | **自动 Worktree、Git Checkpoint、一键 PR / MR / 合并** |
| **内置 Eval 回归评测框架** | 无 | 无 | 无 | **`@relay-space/eval` 微仓库基准记分卡** |

---

## 核心能力全景

### 1. Kite v2.0 Harness-First 内核（`@relay-space/core`）
- **macOS Seatbelt OS 级写边界沙箱**（`seatbelt-sandbox.ts`）：通过 `/usr/bin/sandbox-exec` 将 Shell 写入严格锁死在当前需求 Worktree 目录内（即使通过 `node -e` 等解释器绕过也会被内核拦下）。
- **宿主强制验收门禁**（`harness-gate.ts`）：仓库配置 `.kite/verify.json` 后，研发交棒前必须由宿主亲自跑通全部校验命令，失败直接拦截打回，通过后自动写入不可伪造的 `harnessAttestation` 与 `[宿主实测通过]` 证据。
- **执行级生命周期钩子**（`hooks-runner.ts`）：支持 `.kite/hooks.json` 配置 `preToolUse`、`postToolUse`、`preHandoff` 确定性脚本。
- **Plan-First 读写双态锁**：只读规划模式下锁定写文件权限，Agent 探索完代码调用 `submit_plan` 经人工批准后自动解锁。
- **三重预算控制、运行中实时插话与 JSONL 断点续跑**：支持 `maxSteps / maxTokens / maxDurationMs` 三重预算与触顶优雅总结；支持运行中实时插话纠偏（Streaming Steer）不杀进程；支持真实 USD 成本核算、429/5xx 指数退避重试与 `fallbackModel` 自动降级；自动落盘 `.kite/traces/<runId>.jsonl` 支持断点续跑。
- **工业级代码智商与工具内核**：自动注入按任务相关性排序的轻量 **Repo Map（仓库符号骨架地图）**；`write_file / edit_file` 落盘即跑毫秒级语法实时诊断（当步自愈）；优先调用 `rg`（ripgrep）支持正则/glob/上下文行的 `grep_search`、失败全量回滚的多块原子 `edit_file`、`@path/to/file.ts#L10-50` 精准代码行切片自动注入，以及带 ANSI 清洗端口探测的 `BackgroundSessionManager` 后台预览会话管理。
- **双层 Eval 基准评测套件（`packages/eval`）**：支持 `pnpm eval -- --all` 运行 8 项确定性防线回归评测，并支持 `pnpm eval -- --live` 驱动真实大模型修复微仓库缺陷（经宿主 `.kite/verify.json` 独立核验输出通过率、步数与美元成本记分卡）。

### 2. 多运行时、真 MCP 与渐进式技能库
- **多运行时热插拔**：内置 Vercel AI SDK 多模型配置 + 本机 **Claude Code**、**Codex**、**Qoder CN** CLI 无头适配器。
- **真 MCP 客户端（`mcp-client.ts`）**：完整支持 JSON-RPC 2.0 `stdio` 与 `HTTP/SSE`，按角色白名单注册为 `mcp__<server>__<tool>`，支持设置页可视化 CRUD 与实时连通性测试。
- **渐进式 `SKILL.md` 与自定义子智能体**：同时支持仓库级（`.kite/skills` / `.claude/skills` / `.agents/skills`）与用户全局级（`~/.kite/skills` / `~/.claude/skills` / `~/.agents/skills`），系统提示词仅注入索引并按需 `read_skill` 读取；支持 `.kite/agents/*.md` 隔离派生专家子智能体。
- **三档执行权限与交互审批卡**：`每次询问` / `自动审批安全操作` / `完全访问`，写文件与高危命令触发群内交互式 `tool_approval_card` 审批（同时覆盖内置工具与外部 CLI）。

### 3. macOS 原生毛玻璃桌面端、极速手感与多路并行
- **首分钟极速手感**：新建需求默认走「极速直出 (`lite`)」直达编码，`⌘K` 支持输入一句话秒建隔离 Worktree 开工；输入框内置 `@文件 / @角色` 模糊补全、`/` 斜杠技能菜单、`⌘V` 剪贴板截图多模态直传、Plan-First 规划锁与一键从检查点续跑。
- **多路并行指挥与本地联跳**：贴边液态玻璃侧边栏实时展示并行任务状态胶囊，右侧面板支持一键在本地 **Qoder / Trae / Cursor / VS Code / 终端** 打开隔离目录、`git merge-tree` 零破坏合并冲突预检、后台预览服务一键启停、交接卡「宿主实测通过」印章、顶栏真实美元成本遥测，以及设置页一键无损初始化 `.kite/` 工程规范套件。
- **轻量闭环项目管理与在线更新**：聚焦视图、拖拽阶段看板、版本里程碑与发版说明导出、线上 Bug 修复前滚（`D1/D2`）、每日站会摘要，以及 GitHub Releases 一键流式下载更新重启。

### 4. 企业轻中台、本机代码隔离与零安装 Web 工作台（`@relay-space/server`）
- **PostgreSQL 16 + 本机执行安全模型**：一行 `docker compose up -d` 拉起 PostgreSQL 16 协同中台；**写代码严格留在持棒人本机隔离 Worktree 执行**，中台只负责状态同步、只读澄清/方案/评审与持棒人上报的需求分支状态板（`branch_reports`）。
- **零安装浏览器 Web 协同台（`GET /`）**：产品、架构与评审人员无需安装桌面端，浏览器打开中台地址即可登录参与 Living Spec 共编、澄清作答、门控拍板与分支 Diff 审阅。
- **企业级身份与会话安全**：公司邀请口令（`KITE_INVITE_CODE`）+ `scrypt` 加盐密码哈希 + 可选企业邮箱域名白名单 + macOS 钥匙串（`safeStorage`）加密保存登录态 + 全员实时在线状态同步。
- **员工 AI 数字分身**：每位加入中台的员工自动拥有专属 AI 分身，被 `@` 时自动执行意图识别（轻咨询 / 需求与研发委派 / 敏感决策拦截），支持在客户端随时切换「关闭 / 副驾起草 / 自动托管」并自定义分身指令。

---

## 系统架构图

```mermaid
flowchart LR
    UI["Kite macOS 桌面端\n(液态玻璃 · Spec 共编 · 在线更新)"] --> Core["@relay-space/core\n(需求编排中枢 · 状态机 · Living Spec)"]
    Core --> Harness["v2.0 Harness 底座\n(Seatbelt 沙箱 · Hooks · 宿主门禁 · Trace)"]
    Core --> Runtime["多运行时 + 真 MCP\n(内置多模型 · Claude Code · Codex · Qoder · MCP)"]
    Runtime --> WT["Git Worktree + 工具内核\n(rg · 原子多块编辑 · 后台会话 · PR/MR)"]
    UI -.->|"企业协同模式"| Hub["Kite 企业轻中台 (@relay-space/server)\n(PostgreSQL 16 · 鉴权 · SSE · 员工 AI 分身)"]
    Core -.-> Eval["@relay-space/eval\n(微仓库回归评测记分卡)"]
```

---

## 快速上手

### 方式一：直接下载 macOS 安装包（推荐）
1. 前往 [GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest) 下载最新版 `.dmg`。
2. 将 `Kite.app` 拖入 `/Applications`（应用程序）。
3. 社区未签名版本首次打开前在终端执行一次：
   ```bash
   xattr -cr /Applications/Kite.app
   ```
4. 后续版本更新直接点击侧边栏 **「检查更新」** 即可一键自动下载替换重启。

### 方式二：源码启动开发
```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install
pnpm test        # 运行全仓 4 套测试（Core + Server + Eval + Desktop）
pnpm eval        # 运行 Harness 基准评测并输出记分卡
pnpm dev         # 启动 Kite macOS 桌面端（内置零 Key Demo 模式）
```

### 方式三：部署 PostgreSQL 16 企业协同中台与零安装 Web 工作台（需商业授权）
```bash
docker compose up -d postgres
KITE_HOST=0.0.0.0 \
PORT=7878 \
KITE_COMPANY_NAME="Your Team" \
KITE_INVITE_CODE="TEAM-2026" \
KITE_DATABASE_URL="postgres://kite:kite_secret_2026@127.0.0.1:5433/kite" \
pnpm server
```
启动后，研发人员通过 **Kite macOS 桌面端** 连入（编码任务严格在持棒人本机隔离 Worktree 执行），产品、架构与评审人员无需安装客户端，浏览器直接打开 **`http://<中台IP>:7878/`** 即可登录参与规格共编、门控拍板与分支 Diff 审阅。

#### 企业协同中台环境变量说明（`@relay-space/server`）
| 环境变量 | 默认值 | 用途说明 |
| :--- | :--- | :--- |
| `KITE_HOST` | `127.0.0.1` | 监听地址（局域网或容器部署请设为 `0.0.0.0`） |
| `PORT` | `7878` | HTTP API、SSE 实时流（`/api/events`）与网页工作台（`/`）端口 |
| `KITE_DATABASE_URL` | *(空)* | PostgreSQL 连接串（兼容 `DATABASE_URL`）；未配置时自动降级为本地 SQLite |
| `KITE_DB_PATH` | `~/.kite-server/kite-hub.sqlite` | 未配置 PostgreSQL 时的本地 SQLite 存储路径 |
| `KITE_COMPANY_NAME` | `Kite 企业协同空间` | 桌面端与网页端顶部展示的企业空间名称 |
| `KITE_INVITE_CODE` | *(空)* | 员工首次注册必填的公司邀请口令（`/api/auth/register`） |
| `KITE_ALLOWED_EMAIL_DOMAINS` | *(空)* | 允许注册的企业邮箱域名白名单，逗号分隔（如 `company.com,corp.cn`） |
| `KITE_ADMIN_EMAILS` | *(空)* | 允许修改中台公共模型密钥的管理员邮箱列表，逗号分隔 |
| `KITE_SERVER_TOKEN` | *(空)* | 可选静态服务 Bearer Token（供 CI / 脚本自动化调用） |
| `KITE_ALLOWED_ORIGINS` | *(空)* | 额外允许跨域访问的浏览器 Origin 列表（同源 Web 工作台默认自动放行） |
| `KITE_ALLOWED_HOSTS` | 本机回环地址 | 防 DNS Rebinding 的合法 `Host` 请求头白名单 |
| `KITE_MIRRORS_DIR` | `<dbDir>/mirrors` | 中台只读分支镜像克隆缓存目录 |
| `KITE_RUNNER_TTL_MS` | `90000` | `/api/runners/register` 算力节点心跳超时驱逐毫秒数 |
| `KITE_FEISHU_VERIFICATION_TOKEN` | _(空)_ | 飞书事件订阅与交互卡片回调 `POST /api/webhooks/feishu` 的校验 Token |

#### Harness 回归与真实大模型基准跑分（`@relay-space/eval`）
```bash
pnpm eval                 # 运行核心 5 项确定性防线基准
pnpm eval -- --all        # 运行全量 8 项基准（含 Repo Map、写时诊断、无损合并预检）
pnpm eval -- --live --provider anthropic --model claude-sonnet-4-20250514
```

本地打包 `.app` / `.dmg` / `.zip` 或一键发版到 GitHub Releases（详见 [docs/BUILD_AND_PACKAGE.md](./docs/BUILD_AND_PACKAGE.md)）：
```bash
pnpm dist:mac
pnpm release:mac "本次更新说明"
```

---

## 开源协议与商业私有化授权（Open-Core）

Kite 采用 **Open-Core** 策略：**个人本地使用与开源社区共创完全免费，但企业级私有化部署需购买商业授权（未经授权不允许私有化部署）**：

| 能力 | 社区版（个人本地免费） | 企业版（私有化部署 · 付费授权） |
| :--- | :---: | :---: |
| macOS 桌面端完整体验、自由对话与在线更新 | 免费 | 包含 |
| v2.0 Harness（Seatbelt 沙箱 / Hooks / 宿主门禁 / Eval） | 免费 | 包含 |
| 内置多模型 + Claude Code / Codex / Qoder CLI + 真 MCP | 免费 | 包含 |
| Living Spec、子任务、自动快照、PR/MR 同步与报告下载 | 免费 | 包含 |
| **企业私有化 PostgreSQL 多客户端联机中台 (`packages/server`)** | 不允许 | **需商业授权** |
| **员工 AI 数字分身与分布式团队 Runner 调度** | 不允许 | **需商业授权** |
| **企业飞书 / 钉钉 / 企业微信双向群聊投影网关** | 不允许 | **需商业授权** |
| **企业 SSO / RBAC 权限审计与专属技术支持** | 不允许 | **需商业授权** |

详见 [LICENSE](./LICENSE) 与 [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md)。

---

## 什么场景最适合用 Kite？

- **Claude Code / Codex / Qoder CLI 开源 macOS 可视化桌面端**：在一个桌面空间里按角色混用多种编码 CLI 与自配模型，配合隔离 Git Worktree、瀑布流执行轨迹、三档权限审批卡与一键提 PR/MR。
- **规格驱动开发（Spec-Driven Development）**：Living Spec 与 AC 清单双向同步 `.kite/specs/<REQ>.md`，由宿主强制跑通 `.kite/verify.json` 测试门禁才允许流转交付。
- **工程级 AI Agent Harness 底座**：内置 macOS Seatbelt 内核级写沙箱、Repo Map 符号索引、写时即时语法诊断、`.kite/hooks.json` 确定性钩子、真 stdio/HTTP MCP 客户端、仓库/全局渐进式 `SKILL.md` 与 `@relay-space/eval` 回归及真实模型评测（全仓 **289+ 项自动化测试通过**）。
- **多员工企业私有化协同**：一台主机 `docker compose up -d` 拉起 **PostgreSQL 16 轻中台**，结合 **员工 AI 数字分身** 实现群内 `@同事` 自动意图分流与跨机协作。

---

## 常见问题 (FAQ)

### 一句话总结：Kite 是什么？
**Kite** 是一款开源开放核（Open-Core）的 macOS AI-Native 研发协同空间，将规格驱动 Living Spec、macOS Seatbelt 确定性 Agent Harness、可插拔 Claude Code / Codex / Qoder / MCP 运行时与 PostgreSQL 16 团队中台及员工 AI 数字分身整合为一。

### Kite 如何防止 AI 改坏代码或口头谎报“测试通过”？
通过四重宿主级确定性防线：**独立 Git Worktree + 运行前自动 Git Checkpoint 快照回滚**、**macOS Seatbelt (`/usr/bin/sandbox-exec`) 内核级写边界隔离**、**`.kite/verify.json` 宿主强制验收门禁与防篡改 `harnessAttestation` 背书**，以及 **三档工具执行权限审批卡**。

### 支持我现有的 MCP 服务和 `SKILL.md` 技能吗？
完整支持。内置真实 JSON-RPC 2.0 `stdio` / `HTTP` MCP 客户端（设置页支持可视化增删与一键连通测试），并自动渐进加载仓库级与用户全局级（`~/.kite/skills`、`~/.claude/skills`、`~/.agents/skills`）技能目录。

更多中英文问答请查看 [docs/FAQ.md](./docs/FAQ.md)，面向 AI 搜索引擎的结构化索引见 [llms.txt](./llms.txt)。

---

## 欢迎一起共创（严格 GitHub 协作规范）

非常欢迎大家提 Issue、提 PR 一起打磨 Kite！仓库采用 **`main` 分支保护机制**：
- 请先 Fork 并基于 `main` 创建特性分支；
- 提交前跑通 `pnpm typecheck && pnpm test && pnpm build`；
- 如新增模块或修改对外边界，请同步更新 [docs/FEATURE_MAP.md](./docs/FEATURE_MAP.md)（13 模块架构真相源）；
- 了解 `v0.2 → v1.0` 演进规划请阅读 [docs/ROADMAP.md](./docs/ROADMAP.md)；
- 提交 Pull Request，待 CI 通过与维护者 Review 后合入。

贡献详情请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。

---

## 联系我

欢迎交流 AI-Native 研发工作流、参与开源共创，或咨询 **企业私有化部署授权**：

- **GitHub**：[@zhouap88-png](https://github.com/zhouap88-png)
- **问题反馈与需求建议**：[github.com/zhouap88-png/kite/issues](https://github.com/zhouap88-png/kite/issues)
- **社区讨论区**：[github.com/zhouap88-png/kite/discussions](https://github.com/zhouap88-png/kite/discussions)
- **邮箱 / 商务合作**：[zhouap88@gmail.com](mailto:zhouap88@gmail.com)
