# Kite FAQ · 常见问题

[English](#english) · [简体中文](#简体中文) · [Team Hub](#team-hub) · [Issues](https://github.com/zhouap88-png/kite/issues)

## English

### Can I try Kite without a model account?

Yes. The [browser replay](https://zhouap88-png.github.io/kite/) shows a recorded example. To rerun the check locally, follow the [terminal instructions](../README.md#try-it-without-an-api-key). The `pnpm run demo` script changes a file in a disposable repository and Kite runs the real check twice. For coding, connect a model directly or assign an installed CLI to a role.

The desktop **Demo** simulates agent messages and handoffs. A CLI or model assigned to a role can still receive project context and use your quota. For this exercise, use the built-in runtime on all roles with Demo selected. The script itself does not edit your source code or generate test results. At handoff, Kite still runs the commands in a valid `.kite/verify.json`. A failure blocks the handoff. Try Demo only in a repository you trust.

### Connect a model directly

Kite's [built-in runtime](../packages/core/src/runtime/native-runtime.ts) calls the model and runs the tools available to that role. No coding CLI is required. Try a trusted example repository first.

1. Choose **设置 → 模型管理 → 添加模型**. Pick a provider and enter its Model ID and API Key. Kite 0.4.4 requires a nonempty API Key outside Demo, even for local models.
   - For [Ollama running locally](https://docs.ollama.com/api/openai-compatibility) with its default settings, select **OpenAI 兼容 / 中转 / Ollama**. Use `http://localhost:11434/v1` for Base URL and `ollama` for API Key. Local Ollama ignores that value. Choose an installed model with tool support.
   - For other endpoints, follow your provider’s settings. [Kite stores model settings](../packages/core/src/db/database.ts) in the local app database. Keep that file private.
2. Select **保存模型**. Check the active profile and use **设为默认** if needed. Open **自定义角色** and confirm the role uses **Kite 内置原生 Runtime**. A role-specific model can override the default.
3. Open a clean copy of the [order example](https://github.com/zhouap88-png/kite/tree/examples/visual-review). Start a free chat and send this request.

> @研发 Use read_file to read both val.txt and check.mjs. Explain the current value, expected value and failing exit code in one sentence. Do not run commands or edit files.

Look for two file reads in the chat. A model can skip them and guess. To verify the answer, open a development task and choose **变更 → 运行宿主门禁**. With the original files, `node check.mjs` expects `42`, reads `0` and exits with code `1`.

One Mac run with Ollama and `qwen3:1.7b`. The developer used `read_file` twice. The answer is a prediction. Kite did not execute a command during this chat.

![Kite shows reads of val.txt and check.mjs, then the model reports an actual value of 0, expected value of 42 and exit code 1.](assets/native-runtime.png)

**Let a model try a fix.** In a fresh copy of the example, start a development task in Demo, using the built-in runtime for every role. Wait for the first handoff to stop. Switch the default to your model. Review **自定义角色 → 研发** and select **读取代码** and **修改代码** for this exercise. Then ask the developer in the same task.

> @研发 Read check.mjs, then val.txt. Use edit_file to replace just the incorrect number in val.txt. Preserve the newline. Do not run commands, modify the test or hand off.

On Mac, the [original check failed](assets/native-before.png). With `qwen3:4b` on Ollama, [Kite showed two reads and one edit](assets/native-edit.png). Only the worktree's `val.txt` changed, from 0 to 42. We reran the **same** check manually and [it passed](assets/native-after.png). In a separate trial the model skipped the test file, guessed 124 and failed the check. Always inspect the diff and rerun the project command. A manual pass leaves the task in development.

**Review saved tools after upgrading.** Earlier builds could restore default tools on restart. Starting with 0.4.3, Kite keeps the list it finds, including any grants already restored. Review each role once and save your choices. **配置 Skill** and **配置 MCP 服务** control the corresponding configuration tools separately from **外部 MCP 工具**. In regular native chats the read-only `read_skill` tool is also available. Tasks can include other tools such as `attach_evidence` for recording evidence. An external CLI has its own permission settings.

Use a trusted model endpoint. It can receive code and prompts, and your provider may charge for the request. Review what a role can do before starting. A Git worktree separates files. It does not restrict process permissions. On Windows, project commands run with your account permissions.

### Connect a CLI

![The Windows role editor shows the developer selected on the left and Codex CLI selected under Agent Runtime. Choose 保存角色 at bottom right to save.](assets/choose-cli.png)

Try the [practice repo](https://github.com/zhouap88-png/kite/tree/examples/first-handoff) first. Read its scripts. The model picker applies to the built-in runtime. Switching it to Demo leaves role bindings in place. Check **自定义角色** before starting a task. A CLI can send context to its provider, use your quota and change files.

1. In a fresh terminal, run `codex --version` or `claude --version`. Confirm you can use the CLI with your own account there. Never paste credentials into a task.
2. Restart Kite. Open **自定义角色** (roles), select **研发** (developer), then **运行引擎** (Agent Runtime). Choose **Codex CLI** or **Claude Code CLI** and click **保存角色** (save). On a fresh setup the onboarding card in a task also offers **一键启用已装** for tools it finds.
3. In a new task, address the developer with `@研发`. For the practice repo, ask it to explain why `node check.mjs` fails without editing files. Use **变更 → 运行宿主门禁** to see the actual exit code. Changing the engine affects the role across tasks. To undo, select the original engine and save.

**未检测到 CLI** means Kite could not locate a supported program. Compare `where.exe codex` or `where.exe claude` on Windows with the directories on PATH. On Mac, try `command -v codex` or `command -v claude`. A shell alias alone is insufficient. Check [Windows setup](WINDOWS.md#first-handoff) for npm launchers. **已就绪** indicates detection only. A login or a provider connection may still be required.

### What does a verified handoff tell me?

Kite ran the configured commands in the task directory and captured successful exit codes. It records the commands and a summary of changes for review. Check that the commands actually cover your change. A successful run cannot guarantee correctness or cover later edits.

On a local handoff from `build` to `verify`, Kite checks `.kite/verify.json` in the worktree, then the repository root. If a command fails, handoff stops. Missing or invalid configuration without a usable fallback lets the task proceed, marked **Unverified** or **Configuration error**. A `preHandoff` hook can still block it. A preview responding to HTTP does not count as a passed test command.

### Why don't I see a test record after an agent finishes?

An external CLI may finish without requesting a handoff. Use **右侧面板 → 变更 → 运行宿主门禁** (right panel → Changes → Run checks) to run verification manually. If you edit the code during review, rerun these checks before final approval. Check that the active worktree has the dependencies your commands need. A fresh Git worktree does not include ignored files such as `node_modules`. Create a configuration using **设置 → 工作区与 Git** or use the [JSON example](../README.md#use-your-own-checks).

### Where does my code go?

Kite uses Git worktrees for development tasks in a Git repository. A plain folder has no separate worktree. Local execution can still send prompts or file contents to configured model providers, tools or CLIs. Team Hub can receive branch reports, diffs and evidence. Review what you connect and the commands, hooks and MCP servers in a repository before using it.

Kite can limit writes by some built-in commands with macOS Seatbelt. Worktree, temporary and selected cache directories can be writable. External tools can have their own permissions. See [capabilities and limits](CAPABILITIES.md).

### Run traces

Starting with 0.4.3, Kite saves new [run traces](../packages/core/src/runtime/run-trace.ts) under `~/.relay-space/run-traces/`, grouped by project. On Windows, start at `%USERPROFILE%\.relay-space\run-traces`. Traces can contain paths, code and tool output. Keep them private.

Earlier versions could write `.kite/traces/*.jsonl` inside a project. Kite can read a matching older trace when resuming a run. It pauses automatic commits on pending additions or edits to these files. Check each checkout before pushing, including ignored and staged files. Moving a file out of a project leaves its Git history intact.

Run these read-only commands from a trusted checkout to list matching files, staged changes and paths in local history. They cannot find renamed copies or commits you have not fetched.

```sh
git ls-files --cached --others -- ":(top,icase,glob)**/.kite/traces/*.jsonl"
git diff --cached --name-status --no-renames -- ":(top,icase,glob)**/.kite/traces/*.jsonl"
git log --all --full-history --format="%h" --name-only -- ":(top,icase,glob)**/.kite/traces/*.jsonl"
```

### Preview images

Start a local server in **变更 → 后台预览进程**. When a local address appears, click **运行宿主门禁**. With Chrome or Edge available, you can open screenshots in the task. A page can return HTTP 200 with the wrong data. [Compare a real failure and fix](https://zhouap88-png.github.io/kite/#orders).

Starting with 0.4.3, manual previews and the browser tool save PNGs in separate `kite-screenshots-*` folders in the system temporary directory, outside your checkout. They may remain after Kite closes. Task evidence can contain an embedded copy, the URL and console messages. Use sample data and review what you share. On macOS, the disposable preview browser uses a separate profile and a mock keychain.

**Upgrading from an earlier version** — Review `.kite/screenshots/page-*.png` in each checkout before pushing. Kite pauses automatic commits for pending captures with the old timestamped names. Inspect your staged files and move private images outside the repository. Kite leaves existing files and commit history intact. Check earlier commits separately, including branches you have already shared.

Run these read-only commands from each trusted checkout in Terminal or PowerShell. They list matching paths in the checkout and index (including ignored files), staged changes, and paths in locally available Git history, in that order.

```sh
git ls-files --cached --others -- ":(top,icase,glob)**/.kite/screenshots/page-*.png"
git diff --cached --name-status --no-renames -- ":(top,icase,glob)**/.kite/screenshots/page-*.png"
git log --all --full-history --format="%h" --name-only -- ":(top,icase,glob)**/.kite/screenshots/page-*.png"
```

Inspect matches locally. An empty result cannot rule out renamed files, history missing from a shallow clone, or copies already shared. Adding a file to `.gitignore` does not unstage it or remove it from history.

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

[网页回放](https://zhouap88-png.github.io/kite/?lang=zh)可以直接看结果。[终端示例](../README.zh-CN.md#免密钥跑一次)中的 `pnpm run demo` 会在临时仓库里真实跑两次检查，由脚本修改文件。要让助手实际编写代码，可以直接接入模型，也可以给某个角色绑定本机 CLI。

桌面端的 **Demo 模式** 模拟助手消息和交接。单独为角色绑定的 CLI 或模型仍可能接收项目内容并消耗额度。练习前请确认所有角色都用内置引擎，默认模型选 Demo。脚本本身不修改项目源码，也不生成测试结果。项目配置了有效的 `.kite/verify.json` 时，Kite 仍会在交接时实际运行其中的命令，失败会阻止交接。请只在你信任的项目中试用。

### 直接接入模型

Kite 的[内置运行时](../packages/core/src/runtime/native-runtime.ts)负责调用模型和该角色可用的工具。无需安装编程 CLI。初次接入建议先用可信的示例仓库试跑。

1. 打开**设置 → 模型管理 → 添加模型**。选择提供方，填写 Model ID 和 API Key。Kite 0.4.4 中，除 Demo 外的模型都要求 API Key 非空，本地模型也一样。
   - 以本机默认配置的 [Ollama](https://docs.ollama.com/api/openai-compatibility) 为例，选择 **OpenAI 兼容 / 中转 / Ollama**，Base URL 填 `http://localhost:11434/v1`，API Key 填 `ollama`。本机 Ollama 会忽略这个值。Model ID 填本机已安装且支持工具调用的模型名。
   - 其他服务请按提供方要求填写。Kite 将[模型设置](../packages/core/src/db/database.ts)保存在本机应用数据库中，请勿分享此文件。
2. 点击**保存模型**，核对当前默认模型，需要时点**设为默认**。打开**自定义角色**，确认角色使用 **Kite 内置原生 Runtime**。单独指定的角色模型可能优先于默认模型。
3. 打开刚克隆的[订单示例](https://github.com/zhouap88-png/kite/tree/examples/visual-review#中文操作步骤)，新建自由对话，发送以下请求。

> @研发 用 read_file 分别读取 val.txt 和 check.mjs，两个文件都读完再回答。为什么当前检查会失败？用一句话列出 val.txt 的当前值、期望值和失败退出码。不要运行命令或修改文件。

展开对话里的文件读取记录，核对两个文件名。有些模型会跳过工具调用，直接猜答案。要验证回答，可以新建开发任务，在**变更 → 运行宿主门禁**中运行检查。示例初始状态下，`node check.mjs` 期望读到 `42`，实际读到 `0`，退出码为 `1`。

下图是 Mac 直连 Ollama 的一次实测。模型使用 `qwen3:1.7b`，研发角色调用了两次 `read_file`。这次对话没有执行命令，退出码由模型根据源码推断。

![Kite 显示已读取 val.txt 和 check.mjs，模型回答当前值 0、期望值 42、失败退出码 1。](assets/native-runtime.png)

**让模型试着修复。** 重新克隆示例，用 Demo 新建开发任务，所有角色都选内置引擎。第一次交接被拦下后，将默认模型切换为本地模型。打开**自定义角色 → 研发**，这次练习只勾选**读取代码**和**修改代码**。在同一个任务里发送以下请求。

> @研发 请修复当前任务工作树里失败的检查。先用 read_file 读 check.mjs，再读 val.txt。根据脚本的要求，用 edit_file 只替换 val.txt 里错误的数字，保留换行。请勿修改其他文件、运行命令或交接。改好后用一句话概括改动。

Mac 上的[初次检查失败](assets/native-before.png)。直连 Ollama 的 `qwen3:4b` 后，Kite 记录了[两次读取和一次修改](assets/native-edit.png)。任务工作树中只有 `val.txt` 从 0 改为 42。手动重跑同一条检查，[退出码变为 0](assets/native-after.png)。另一次模型跳过了测试脚本、猜了 124，检查依然失败。请核对改动并重跑项目命令。手动检查通过后，任务仍在开发阶段。

**升级后请核对一次角色权限。** 旧版重启时可能恢复默认工具。从 0.4.3 起，Kite 保留数据库中的现有选择，无法判断哪些权限是旧版自动补回的。请逐个核对角色并保存。**配置 Skill** 和 **配置 MCP 服务** 分别控制对应的配置工具，可与**外部 MCP 工具**分开选择。内置引擎的常规自由对话还提供只读的 `read_skill`。开发任务可能有 `attach_evidence` 等记录证据的工具。外部 CLI 另有自己的权限设置。

只连接可信的模型服务。服务可能收到提示词和代码，调用也可能产生费用。开始前请检查角色的工具权限。独立 Git 工作树只隔离文件改动。Windows 以当前账户的权限运行项目命令。

### 接入本机 CLI

![Windows 实测。左侧选中研发，右侧运行引擎选择 Codex CLI，右下角有保存角色按钮。](assets/choose-cli.png)

建议先用[练习仓库](https://github.com/zhouap88-png/kite/tree/examples/first-handoff#中文操作步骤)，先看一遍里面的脚本。切换到 Demo 会保留角色绑定。开始任务前，点「自定义角色」核对各角色的运行引擎。单独绑定的 CLI 仍可能把上下文发给模型服务、消耗额度或改动文件。

1. 在新终端运行 `codex --version` 或 `claude --version`，确认工具能找到，并在终端确认账号可用。不要把登录凭证粘贴到任务里。
2. 重启 Kite，打开**自定义角色 → 研发 → 运行引擎**，选择 **Codex CLI** 或 **Claude Code CLI**，点击**保存角色**。首次使用时，任务内的引导卡也提供「一键启用已装」按钮。
3. 在练习项目的新任务里输入「@研发 解释一下为什么 node check.mjs 会失败，请不要改文件」。打开**变更 → 运行宿主门禁**看实际退出码。角色设置会影响其他任务。需要还原时，选回原来的引擎并保存。

看到**未检测到 CLI**时，Windows 用 `where.exe codex` 或 `where.exe claude` 查看程序位置，Mac 用 `command -v codex` 或 `command -v claude`。只有终端别名还不够。检查 PATH 和 [Windows 的 npm 启动方式](WINDOWS.md#中文安装说明)。显示**已就绪**说明找到了工具，账号登录和服务连接仍需单独确认。

### 「宿主实测通过」能说明什么？

Kite 在任务目录执行了已配置的命令，记录了成功退出码。评审时也要看这些命令是否覆盖了本次改动。之后又改了文件，需要重新验证。

本机从 `build` 转到 `verify` 时，Kite 先找任务工作树里的 `.kite/verify.json`，再尝试仓库根目录。检查命令失败就暂停交接。缺少配置，或配置有误且没有可用的备用配置时，任务仍可交接，分别显示**未验证**或**配置错误**。其他审批及 `preHandoff` 钩子依然有效。预览网址返回 HTTP 200 不能代替测试结果。

### 助手说完成了，为什么没看到运行记录？

外部 CLI 返回结果时未必会触发交接。在本机任务中打开**右侧面板 → 变更 → 运行宿主门禁**可手动执行。评审中又改了代码，请在最终验收前手动重跑。新建工作树通常没有 `node_modules` 等被 Git 忽略的文件，请先准备好项目依赖。可以在**设置 → 工作区与 Git**里初始化模板，或参考 [JSON 示例](../README.zh-CN.md#用自己的项目试试)。

### 我的代码会离开电脑吗？

Git 仓库中的开发任务可使用独立工作树，普通文件夹没有这种隔离。接入外部模型、CLI、MCP 工具后，提示词或代码片段可能发给相应服务。团队中台还会收到分支状态、差异和证据。使用前请审阅仓库中的命令、钩子和工具配置。

macOS Seatbelt 可限制部分内置命令的写入范围，工作树、临时目录和部分缓存目录仍可写。外部工具有各自的权限机制。详见[能力与限制](CAPABILITIES.md)。

### 运行记录存在哪里？

从 0.4.3 起，Kite 把新的[运行记录](../packages/core/src/runtime/run-trace.ts)按项目保存在 `~/.relay-space/run-traces/`。在 Windows 上可打开 `%USERPROFILE%\.relay-space\run-traces`。记录可能包含文件路径、代码和工具输出，请勿直接分享。

旧版可能在项目内留下 `.kite/traces/*.jsonl`。恢复任务时，Kite 仍能读取对应的旧记录。如果发现这类文件有待提交的新增或修改，Kite 会暂停自动提交。推送前请检查所有工作树，包括被忽略的文件和暂存区。移走文件后，Git 历史里仍可能有副本。

在可信仓库里运行以下只读命令，依次查看匹配的文件、暂存的改动和本地历史中的路径。改名后的副本和未拉取的提交需要另行核对。

```sh
git ls-files --cached --others -- ":(top,icase,glob)**/.kite/traces/*.jsonl"
git diff --cached --name-status --no-renames -- ":(top,icase,glob)**/.kite/traces/*.jsonl"
git log --all --full-history --format="%h" --name-only -- ":(top,icase,glob)**/.kite/traces/*.jsonl"
```

### 截图存在哪里？

在「变更 → 后台预览进程」启动本地服务，出现地址后点「运行宿主门禁」。装有 Chrome 或 Edge 时，可以在任务里点开截图。网页返回 HTTP 200 时数据也可能有误，[看一次真实的订单修复](https://zhouap88-png.github.io/kite/zh.html#orders)。

从 0.4.3 起，手动预览和浏览器工具把 PNG 写到项目外的系统临时目录，每次单独创建一个 `kite-screenshots-*` 文件夹。关闭应用后文件仍可能保留。任务证据还可能包含图片副本、网址和控制台消息。建议使用示例数据，分享前先核对内容。Mac 上的临时预览浏览器使用独立配置和模拟钥匙串。

**从旧版升级时**，推送前请在每个工作树中检查 `.kite/screenshots/page-*.png`。遇到旧版以时间戳命名的待提交截图，Kite 会暂停自动提交。请核对暂存区，把私密图片移出仓库。升级会保留原有文件和提交历史，之前的提交和已经分享的分支也需单独检查。

在 Mac 终端或 Windows PowerShell 中，进入每个信任的工作树再运行以下只读命令。三行依次列出工作区与索引中的匹配路径（包括被忽略的文件）、已暂存的变更，以及本地已有历史中的相关路径。

```sh
git ls-files --cached --others -- ":(top,icase,glob)**/.kite/screenshots/page-*.png"
git diff --cached --name-status --no-renames -- ":(top,icase,glob)**/.kite/screenshots/page-*.png"
git log --all --full-history --format="%h" --name-only -- ":(top,icase,glob)**/.kite/screenshots/page-*.png"
```

请在本地核对结果。没有输出也可能漏掉改过名的图片、浅克隆缺失的历史和已外发的副本。写进 `.gitignore` 不会取消暂存或清除历史。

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
