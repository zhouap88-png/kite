# Kite FAQ · 常见问题

[English](#english) · [简体中文](#简体中文) · [Team Hub](#team-hub) · [Issues](https://github.com/zhouap88-png/kite/issues)

## English

### Can I try Kite without a model account?

Yes. The [browser replay](https://zhouap88-png.github.io/kite/) shows a recorded example. To rerun the check locally, follow the [terminal instructions](../README.md#try-it-without-an-api-key). The `pnpm run demo` script changes a file in a disposable repository and Kite runs the real check twice. For actual coding, connect an installed CLI such as Claude Code or Codex, or configure a model.

The desktop **Demo** simulates agent messages and handoffs. The script itself does not edit your source code or generate test results. At handoff, Kite still runs the commands in a valid `.kite/verify.json`. A failure blocks the handoff. Try Demo only in a repository you trust.

### What does a verified handoff tell me?

Kite ran the configured commands in the task directory and captured successful exit codes. It records the commands and a summary of changes for review. Check that the commands actually cover your change. A successful run cannot guarantee correctness or cover later edits.

On a local handoff from `build` to `verify`, Kite checks `.kite/verify.json` in the worktree, then the repository root. If a command fails, handoff stops. Missing or invalid configuration without a usable fallback lets the task proceed, marked **Unverified** or **Configuration error**. A `preHandoff` hook can still block it. A preview responding to HTTP does not count as a passed test command.

### Why don't I see a test record after an agent finishes?

An external CLI may finish without requesting a handoff. Use **右侧面板 → 变更 → 运行宿主门禁** (right panel → Changes → Run checks) to run verification manually. If you edit the code during review, rerun these checks before final approval. Check that the active worktree has the dependencies your commands need. A fresh Git worktree does not include ignored files such as `node_modules`. Create a configuration using **设置 → 工作区与 Git** or use the [JSON example](../README.md#use-your-own-checks).

### Where does my code go?

Kite uses Git worktrees for development tasks in a Git repository. A plain folder has no separate worktree. Local execution can still send prompts or file contents to configured model providers, tools or CLIs. Team Hub can receive branch reports, diffs and evidence. Review what you connect and the commands, hooks and MCP servers in a repository before using it.

Kite can limit writes by some built-in commands with macOS Seatbelt. Worktree, temporary and selected cache directories can be writable. External tools can have their own permissions. See [capabilities and limits](CAPABILITIES.md).

### Can I bring my tools?

Configure MCP servers in `~/.kite/mcp.json` or `.kite/mcp.json` in the repository. Repository settings take precedence for duplicate names. Settings also supports importing skills from a directory, ZIP or repository URL. Invoke a skill with `/skill-name`. See the [architecture map](FEATURE_MAP.md) for the CLI, ACP and native runtime paths.

### What does the PR / MR button send?

Review the task title, files and remote before clicking. Kite can commit pending edits and push the task branch. It uses the task ID and title as the review title. Starting with 0.4.2, the generated description summarizes the last development handoff. A passing result includes the number of successful commands. Recheck the latest commit before relying on that result.

The description omits raw commands, their output, the spec, logs and the diff. The pushed branch still includes the files you commit. To inspect the full report locally, choose **下载完整交付报告 (.md)**. Review it before sharing. Older versions can include the full report in a PR description.

### How do I start on Windows?

The [Windows x64 guide](WINDOWS.md) covers the installer, ZIP, checksum and source build. Use **Ctrl+K** for search. Review project checks and hooks first. They run with your Windows account permissions through cmd.exe.

### Why did Kite reopen in local mode on my Mac?

macOS can ask for Keychain access when an app decrypts a saved Hub session. Kite waits until you choose **企业协同中台 → 恢复上次登录**. A failed unlock leaves the saved file in place. New sessions stay in memory when system encryption is unavailable.

### Which Mac should I use?

The [Mac downloads](https://github.com/zhouap88-png/kite/releases/latest) target Apple Silicon. Check the release notes for signing status. If macOS blocks a download, verify its origin and follow [Apple's guidance](https://support.apple.com/en-us/102445). You can also [build from source](BUILD_AND_PACKAGE.md). The desktop interface currently uses Chinese labels.

## 简体中文

### 没有模型账号，能试哪些功能？

[网页回放](https://zhouap88-png.github.io/kite/?lang=zh)可以直接看结果。[终端示例](../README.zh-CN.md#免密钥跑一次)中的 `pnpm run demo` 会在临时仓库里真实跑两次检查，由脚本修改文件。要让助手实际编写代码，请接入本机已登录的 CLI 或配置模型。

桌面端的 **Demo 模式** 模拟助手消息和交接。脚本本身不修改项目源码，也不生成测试结果。项目配置了有效的 `.kite/verify.json` 时，Kite 仍会在交接时实际运行其中的命令，失败会阻止交接。请只在你信任的项目中试用。

### 「宿主实测通过」能说明什么？

Kite 在任务目录执行了已配置的命令，记录了成功退出码。评审时也要看这些命令是否覆盖了本次改动。之后又改了文件，需要重新验证。

本机从 `build` 转到 `verify` 时，Kite 先找任务工作树里的 `.kite/verify.json`，再尝试仓库根目录。检查命令失败就暂停交接。缺少配置，或配置有误且没有可用的备用配置时，任务仍可交接，分别显示**未验证**或**配置错误**。其他审批及 `preHandoff` 钩子依然有效。预览网址返回 HTTP 200 不能代替测试结果。

### 助手说完成了，为什么没看到运行记录？

外部 CLI 返回结果时未必会触发交接。在本机任务中打开**右侧面板 → 变更 → 运行宿主门禁**可手动执行。评审中又改了代码，请在最终验收前手动重跑。新建工作树通常没有 `node_modules` 等被 Git 忽略的文件，请先准备好项目依赖。可以在**设置 → 工作区与 Git**里初始化模板，或参考 [JSON 示例](../README.zh-CN.md#用自己的项目试试)。

### 我的代码会离开电脑吗？

Git 仓库中的开发任务可使用独立工作树，普通文件夹没有这种隔离。接入外部模型、CLI、MCP 工具后，提示词或代码片段可能发给相应服务。团队中台还会收到分支状态、差异和证据。使用前请审阅仓库中的命令、钩子和工具配置。

macOS Seatbelt 可限制部分内置命令的写入范围，工作树、临时目录和部分缓存目录仍可写。外部工具有各自的权限机制。详见[能力与限制](CAPABILITIES.md)。

### 怎样接入 MCP 和技能？

全局 MCP 配置位于 `~/.kite/mcp.json`，项目配置位于仓库的 `.kite/mcp.json`，同名配置优先使用仓库版本。可在设置中从文件夹、ZIP 或仓库地址导入技能，在对话中输入 `/技能名` 调用。

### 一键提 PR / MR 会发送哪些内容？

点击前先核对任务标题、文件和远程地址。Kite 可能自动提交待处理改动并推送任务分支。新建的 PR 或 MR 使用任务编号和标题。从 0.4.2 起，正文只概述上次开发交接的检查结果，实测通过时会写明成功的命令数量。请对最新提交重新检查。

正文不附原始命令、输出、需求文档、日志和代码差异。已提交的文件仍会随分支推送。需要完整记录时，可在本地选择「下载完整交付报告 (.md)」，分享前请自行核对。较早版本可能将完整报告写入 PR 正文。

### Windows 上怎么开始？

参阅 [Windows x64 安装与校验](WINDOWS.md#中文安装说明)。用 Ctrl+K 打开命令面板。项目检查和钩子使用 cmd.exe，以当前用户权限执行，请先审阅仓库中的配置。

### 为什么 Mac 上次登录了中台，重新打开却是本地模式？

为了避免启动时弹出钥匙串窗口，Kite 只在你点击「企业协同中台 → 恢复上次登录」后解密已有登录文件。解密被拒绝时文件仍保留。系统加密不可用时，新登录只在本次启动期间有效。

### 可以在 Intel Mac 上直接安装吗？

[发行版](https://github.com/zhouap88-png/kite/releases/latest)中的 Mac 包面向 Apple Silicon。Intel 用户可参考[源码构建指南](BUILD_AND_PACKAGE.md)，具体兼容性尚需在目标机器验证。

## Team Hub

**Private team deployment requires a [commercial license](../COMMERCIAL_LICENSE.md).** [Personal use](../LICENSE) on your Mac does not need a server.

**团队私有化部署需另行取得[商业授权](../COMMERCIAL_LICENSE.md)。** 个人在本机使用不需要中台。

With the supplied [Compose file](../docker-compose.yml), `docker compose up -d postgres` starts PostgreSQL only. A separate Node process serves the API and web interface. The example below assumes a fresh local database, the default database name and user (`kite`), and Docker Compose with `--wait` support.

[Compose 配置](../docker-compose.yml)仅启动 PostgreSQL。API 与网页由单独启动的 Node 服务提供。以下示例适用于本机新数据库，默认数据库和用户名均为 `kite`，Docker Compose 需要支持 `--wait`。

Before running the example, export a private, URL-safe `KITE_PG_PASSWORD` and a separate `KITE_INVITE_CODE`. For an existing database, use its current credentials. The server prints the invitation code on startup, so keep those logs private.

请事先通过环境变量设置适合直接放入 URL 的数据库密码 `KITE_PG_PASSWORD` 和独立的邀请码 `KITE_INVITE_CODE`。已有数据库需使用原凭据。启动日志会显示邀请码，请勿公开日志。

```bash
pnpm install --frozen-lockfile
KITE_PG_PASSWORD="${KITE_PG_PASSWORD:?Set KITE_PG_PASSWORD first}" \
KITE_PG_PORT=127.0.0.1:5433 docker compose up -d --wait postgres

KITE_HOST=127.0.0.1 PORT=7878 \
KITE_INVITE_CODE="${KITE_INVITE_CODE:?Set KITE_INVITE_CODE first}" \
KITE_DATABASE_URL="postgres://kite:${KITE_PG_PASSWORD}@127.0.0.1:5433/kite" \
pnpm server
```

Open [the local web interface](http://127.0.0.1:7878/) and check [server health](http://127.0.0.1:7878/api/health). The server log should identify PostgreSQL. Without a database URL the server uses SQLite.

打开[本机工作台](http://127.0.0.1:7878/)，查看[服务状态](http://127.0.0.1:7878/api/health)。启动日志应显示 PostgreSQL。没有数据库连接地址时服务端默认使用 SQLite。

### Hub configuration · 中台配置

| Variable | Purpose | 用途 |
| --- | --- | --- |
| `KITE_HOST`, `PORT` | HTTP binding, default `127.0.0.1:7878` | HTTP 监听地址和端口 |
| `KITE_DATABASE_URL` or `DATABASE_URL` | PostgreSQL connection URL | PostgreSQL 连接地址 |
| `KITE_DB_PATH` | Local SQLite path | 本地 SQLite 文件路径 |
| `KITE_COMPANY_NAME` | Display name | 中台显示名称 |
| `KITE_INVITE_CODE` | Registration invite code | 注册邀请码 |
| `KITE_ALLOWED_EMAIL_DOMAINS` | Allowed registration domains | 允许注册的邮箱域名 |
| `KITE_ADMIN_EMAILS` | Model settings administrators | 可维护模型设置的管理员邮箱 |
| `KITE_ALLOWED_ORIGINS`, `KITE_ALLOWED_HOSTS` | Allowed origins and hosts | 允许的请求来源和主机 |
| `KITE_SERVER_TOKEN` | Optional bearer token | 可选服务令牌 |
| `KITE_MIRRORS_DIR` | Local read-only Git mirrors | Git 只读镜像目录 |
| `KITE_RUNNER_TTL_MS` | Runner expiry in milliseconds | 执行节点超时时间，单位毫秒 |
| `KITE_FEISHU_VERIFICATION_TOKEN` | Incoming Feishu callbacks | 飞书回调验证令牌 |
