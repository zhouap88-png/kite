# Kite for Windows x64

[中文安装说明](#中文安装说明) · [Release notes](https://github.com/zhouap88-png/kite/releases/tag/v0.4.4) · [Build from source](#build-from-source)

| Kite 0.4.4 | Choose a package |
| --- | --- |
| [Windows x64 installer · EXE](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/Kite-0.4.4-win-x64-setup.exe) | Installs for your current account and creates a Start menu entry. |
| [Windows x64 archive · ZIP](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/Kite-0.4.4-win-amd64.zip) | Extract the entire folder before starting `Kite.exe`. Keep the DLLs and `resources` next to the executable. |
| [SHA256SUMS.txt](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/SHA256SUMS.txt) | Compare the line for your exact filename with the hash of the file you downloaded. |

This Windows build is a technical preview with a Chinese interface. The [current license](../LICENSE) expressly names macOS for free personal desktop use. This preview does not change those terms. Private team deployment needs a [commercial license](../COMMERCIAL_LICENSE.md).

## Before you run it

You can [check your download in the browser](https://zhouap88-png.github.io/kite/#downloads). Choose the original EXE or ZIP before opening it. The page computes SHA-256 locally and compares it with the release record. It never uploads the file. If the bytes differ, discard that copy and download it again.

These Windows packages are unsigned. Download only from the [project's GitHub releases](https://github.com/zhouap88-png/kite/releases). In PowerShell, open the folder containing your download and use the matching command below. The checksum verifies the downloaded bytes. It does not establish publisher identity. If Windows blocks the app, keep your protection enabled and review the source before building locally.

```powershell
Get-FileHash -Algorithm SHA256 .\Kite-0.4.4-win-x64-setup.exe
Get-FileHash -Algorithm SHA256 .\Kite-0.4.4-win-amd64.zip
```

## First handoff

![Kite Playground on Windows. The sample check returns exit 1 and pauses the handoff. Choose 查看修复后 to inspect the corrected run.](assets/kite-windows.png)

*Captured in Kite 0.4.3 on Windows, installed from the EXE. The right side is a replay. Choosing a Git repository lets you run your own commands.*

1. Start Kite. **Kite Playground** replays a failed test and a correction without a model account. To run the test yourself, use the [local demo](../README.md#try-it-without-an-api-key).
2. Install [Git for Windows](https://git-scm.com/downloads/win) for worktrees. Install the commands your project uses. Confirm `git --version`, `node --version` and any required CLI in a new terminal, then restart Kite. For global npm tools, Kite looks in `%APPDATA%\npm` as well as the system PATH. Standard npm launchers need Node.js.
3. Select **选择 Git 仓库** and choose a trusted repository with at least one commit. Review the commands in `.kite/verify.json` and hooks in `.kite/hooks.json`. Windows runs these with your account's permissions through `cmd.exe`. The macOS Seatbelt write restrictions do not apply on Windows. Use portable scripts such as `node check.mjs`.
4. Press **Ctrl+K** to find or create a task. Use **右侧面板 → 变更 → 运行宿主门禁** to inspect each command, exit code and duration. This panel labels the last manual run separately from the handoff check. Run it again after changing code or configuration. A failure stops the handoff. **未验证** means no checks were configured and **配置错误** means the configuration was unusable. Neither is a passing test.
5. **文件资源管理器** opens the working directory. **命令提示符** starts a shell there. Supported editors appear when Kite finds their executables in standard installation directories.

[Choose Claude Code or Codex CLI for the developer role](FAQ.md#connect-a-cli). You can switch back from the same menu.

### Compact task window

In 0.4.4, opening task details in a window narrower than 1180 pixels collapses the navigation to icons by default. Use the top left button to expand it. Below 920 pixels, switch between navigation and task details with the buttons at the top left and top right. Your check result stays in **变更**. Hover over a long task title, model name or worktree path to read it in full.

![Kite 0.4.4 installed on Windows at 1008 × 689. The order task has a full title, two rows of controls and a manual check with exit 0.](assets/kite-windows-compact.png)

*The first handoff failed. The test script then changed only `val.txt` to `42` in the task worktree. The manual check passed. The task stays in development until you try handing it off again.*

### Check a page in Edge

For an exercise without a model request, select Demo and check **自定义角色** first. Use the built-in runtime for each role. A bound CLI or model can still receive project context and use your quota.

The [order dashboard](https://zhouap88-png.github.io/kite/#orders) shows **0** orders even though **36** shipped and **6** are waiting. [Clone the seven-file exercise](https://github.com/zhouap88-png/kite/tree/examples/visual-review) to try it in Demo mode. Under **变更 → 后台预览进程**, start `node preview.mjs`. Wait for the local link and run **运行宿主门禁**. In the task folder, change `val.txt` to `42` and rerun. The page returns HTTP 200 both times. Compare the screenshots and command exit codes, stop the server and send `@研发 交接` to retry the handoff.

### Updates and local data

When upgrading from 0.4.2 or earlier, review the files in `.kite/screenshots/`, the staging area and prior commits before pushing. Since 0.4.3, Kite has kept new automatic captures outside the checkout. It pauses automatic commits when it finds pending legacy timestamped captures. [Where preview images are saved](FAQ.md#preview-images)

On a fresh installation, the usual destination is `%LOCALAPPDATA%\Programs\Kite`. The installer preserves a registered Kite location during updates. If a different application already uses that folder, leave it intact and extract the ZIP into a separate directory.

Both Windows packages use the same local account data, including `%USERPROFILE%\.relay-space\relay-space.sqlite`. The ZIP stores user data outside its extraction directory. Back up your data with Kite closed. Update by closing Kite and running the new installer, or extract the new ZIP into a fresh folder. Avoid running two copies against the same profile.

## What we tested

We tested 0.4.4 with a standard account in an offline Windows Server 2022 x64 Desktop Experience VM. We installed the EXE and also ran Kite from the extracted ZIP. The default content area measured 1008 × 689 in both. The chat pane was 564 pixels wide, all four action labels fit on one line each, and the real `node check.mjs` returned 1 before the fix and 0 after it. We have not tested Windows 10 or 11 hardware.

### Earlier tests

We tested the 0.4.3 installer and ZIP in an isolated Windows Server 2022 x64 Desktop Experience VM. Both opened a Git repository with spaces and Chinese characters in its path. We saw the check fail with exit 1 and pass with exit 0, confirmed the missing and invalid configuration labels, then captured two local page previews. The ZIP also completed both practice projects, including the order dashboard, in Demo mode.

A standard account with Chinese characters and spaces in its profile path upgraded from 0.4.2, reinstalled, and uninstalled. The test database survived each step. The app detected **Codex CLI 0.180.0** and **Claude Code 2.1.358**.

In a separate 0.4.3 ZIP test, we bound the developer role to each CLI and sent a multiline message in Chinese. Each official CLI connected to a local test server. The reply appeared in the task without triggering a handoff. The check still failed until the test script corrected the order count. These CLI checks required no provider account.

### Check history · 检查记录

In **变更**, **上次手动检查** shows a check you started and **上次交接检查** shows the last build handoff. When both exist, the newer result appears first. Expand the earlier record to compare the two. A successful preview probe alone cannot verify the code. These screenshots come from the installed Windows app.

「变更」中会分别标明「上次手动检查」和「上次交接检查」。两条记录都在时，较新的显示在上面，展开即可对比之前的结果。手动检查不会发起交接。

| Command failed · 命令失败 | Command passed · 命令通过 |
| --- | --- |
| ![node check.mjs failed with exit 1](assets/kite-windows-reject.png) | ![node check.mjs passed with exit 0](assets/kite-windows-pass.png) |
| **Missing configuration · 未验证** | **Invalid configuration · 配置错误** |
| ![No checks configured, unverified](assets/kite-windows-unverified.png) | ![Configuration error, no checks ran](assets/kite-windows-invalid.png) |

Only the first outcome blocks handoff at this step. Missing or invalid configuration allows handoff with a warning. Other hooks and approvals still apply.

仅第一种情况会让这一步的交接暂停。没有配置或配置出错时，Kite 会标明原因，允许继续交接。其他钩子和审批仍然生效。代码或配置变化后，请重新检查。

When creating a PR or MR, check the task title, files and remote. Kite pushes the branch. The review description contains only the previous handoff check summary. [What is shared](FAQ.md#what-does-the-pr--mr-button-send)

提 PR 或 MR 前，请核对任务标题、文件和远程地址。分支仍会推送。正文只包含上次交接检查摘要。完整交付报告可在本地下载。

### After editing in another app · 从编辑器返回

Keep **变更** open when switching back to Kite. The file list and the merge check refresh together. **刷新** does the same on demand. Neither action runs the project's test scripts. Git compares commits when checking for conflicts. Uncommitted edits are listed separately. Review them before creating a PR or merging, since Kite can commit those edits for you.

从外部编辑器切回 Kite 时，已打开的「变更」会重新读取文件和合并状态，也可以点「刷新」。两种操作都不会运行项目测试。合并预检只比较已经提交的内容。看到未提交文件时，请在点「一键提 PR / MR」或「合并主分支」前核对，因为这两项操作可能自动提交它们。若工作目录或检出的分支已改变，请先用 `git worktree list` 和 `git status` 核对位置和分支。

## 中文安装说明

从 0.4.4 起，任务详情打开时，如果窗口宽度不足 1180 像素，左侧导航默认只显示图标。点左上角可展开。宽度不足 920 像素时，点左上角打开导航，点右上角切回详情，「变更」里的检查记录会保留。任务名、模型名或工作树路径过长时，把鼠标移上去可看全文。

[查看 0.4.4 安装版原图](assets/kite-windows-compact.png)。在 Windows Server 2022 x64 桌面体验版离线虚拟机里，普通账户运行安装版和 ZIP 版，默认窗口内容区都是 1008 × 689。检查失败后，测试脚本只改了任务工作树里的 `val.txt`，手动复查返回 0。手动复查不会自动交接。尚未在 Windows 10 或 11 实机上测试。

以下是 0.4.3 的测试结果。普通账户从 0.4.2 升级、重装和卸载后测试数据库都保留了。安装版能识别 Codex CLI 0.180.0 和 Claude Code 2.1.358。

在 0.4.3 ZIP 版里，我们分别给研发角色绑定两款官方 CLI，发送含换行的中文消息。两次都能看到本机测试服务的回复。收到回复后，任务留在开发阶段，检查仍然失败。测试脚本改正订单总数后，重新检查才通过。这两次 CLI 测试使用本机测试服务，未登录模型账号。

1. 点击上表中的 **EXE** 为当前账号安装，或下载 **ZIP**，完整解压后双击 `Kite.exe`。请保留同目录的 DLL 和 `resources`。此版本为 Windows x64 技术预览，个人使用范围以[现行许可](../LICENSE)为准。
2. 本版未签名。请从本仓库的 GitHub Releases 下载。打开前到[下载页](https://zhouap88-png.github.io/kite/zh.html#downloads)选择原始 EXE 或 ZIP，在本机核对 SHA-256，也可以用上面的 PowerShell 命令。校验值不符请勿打开。若 Windows 阻止启动，请保留系统保护，先核对来源或审阅源码后在本机构建。
3. 打开后可以直接看交接回放，无需模型账号。操作自己的仓库前，请安装 Git for Windows 与项目依赖，确认 CLI 能在新开的终端运行，再重启 Kite。想让研发角色调用本机工具时，参阅[接入 Claude Code 或 Codex CLI](FAQ.md#接入本机-cli)。
4. 选择受信任且已有提交的仓库。按 **Ctrl+K** 新建任务，在右侧「变更」中点击「运行宿主门禁」，可查看上次手动检查的命令、退出码和耗时。修改代码或配置后请重新运行。验证命令和钩子通过 `cmd.exe` 以当前账号权限执行。请先审阅脚本，Windows 没有 macOS Seatbelt 的写入限制。
5. Windows 版点击更新会在浏览器中打开下载链接。退出旧版本后安装新版，或将新 ZIP 解压到新目录。两种版本共用用户目录下的本地数据。若安装目录被其他程序占用，请保留原文件，将 ZIP 解压到新目录。

**练习前核对角色。** 打开「自定义角色」，确认所有角色都使用内置引擎，默认模型选 Demo。单独绑定的 CLI 或模型仍可能接收项目内容并消耗额度。

**在 Edge 里看修复前后。** [订单示例](https://zhouap88-png.github.io/kite/zh.html#orders)有 36 单已发货，6 单待发货，总数却是 0。在 Demo 模式打开[练习仓库](https://github.com/zhouap88-png/kite/tree/examples/visual-review#中文操作步骤)，在「变更 → 后台预览进程」里启动 `node preview.mjs`，等本地链接出现后点「运行宿主门禁」。在任务目录把 `val.txt` 改成 `42` 再点一次。两次 HTTP 状态都是 200，可以比较截图和命令退出码。停止预览，发 `@研发 交接` 再次检查后交给评审。

**旧版用户请留意。** 推送前核对每个工作树的 `.kite/screenshots/`、暂存区和历史提交。从 0.4.3 起，Kite 把新截图存到项目外，发现旧版时间戳截图待提交时会暂停自动提交。[查看截图保存位置](FAQ.md#截图存在哪里)

[反馈 Windows 安装或交接问题](https://github.com/zhouap88-png/kite/issues/new?template=bug_report.md)时，请注明系统版本、安装方式和出错步骤。请先移除密钥、私有路径和项目内容。

## Source demo

For the full `pnpm run demo` example on Windows, start with **Node.js 22.24.0**. It passed a fresh install on our Server 2022 x64 VM. Two first runs from separate clean 0.4.0 source trees on Node.js 22.12.0 and 24.24.0 returned `3221225477` (`-1073741819` in PowerShell). Subsequent runs also succeeded on those versions. We have not isolated the cause. The packaged client uses its own runtime.

We retested the 0.4.2 sources on all three Node.js versions under a standard Windows account with Chinese characters and spaces in the path. Per version, we ran the standalone check five times, installed from a warm offline cache in a fresh folder, ran the full demo once and repeated it four times in new processes. All 30 runs completed with the expected failures and successes.

To try just the checks, [download kite-check.mjs](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/kite-check.mjs), inspect it, compare [SHA-256](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/SHA256SUMS.txt), and run `node kite-check.mjs` with Git on your PATH. This standalone example passed on Windows with Node.js 22.12.0 and 24.24.0. It creates a temporary Git repo and cleans up after itself. It does not create a task or save a handoff.

Windows 上运行完整源码示例建议先用 Node.js 22.24.0，已在上述虚拟机全新安装后通过。0.4.0 在 22.12.0 和 24.24.0 上各有一次首次运行异常退出，退出码均为 `3221225477`，后续复测有成功记录，原因尚未确定。桌面客户端自带运行环境。只试四种检查结果时，可下载上面的单文件示例，核对源码和哈希值后运行 `node kite-check.mjs`，这两个版本均已通过。

另用含中文和空格的 Windows 普通账户路径复测 0.4.2。上述三个 Node.js 版本各跑 5 次单文件示例，再分别在新目录从本地缓存安装，首次构建并运行完整示例，接着用新进程再跑 4 次。共 30 次，都得到预期结果。

## Build from source

Use Git, Node.js 22.12+ and pnpm 10 in a terminal at the repository root. The targeted tests include real Windows command and process tests on Windows hosts. To build the two x64 artifacts, run the last command. It builds locally without publishing a release.

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm --filter "@relay-space/core" exec vitest run windows-runtime windows-cli windows-files external-editors
pnpm dist:win
```

Look in `packages/desktop/dist-release/` for the installer and ZIP. On macOS the same build entry can cross-compile x64 packages. Test the packaged program on Windows before publishing.

[Report a Windows issue](https://github.com/zhouap88-png/kite/issues/new?template=bug_report.md) with the Windows version, processor architecture, Kite version and package type. Remove personal paths, tokens and private source code from evidence.
