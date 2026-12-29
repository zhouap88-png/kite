# Kite for Windows x64

[中文安装说明](#中文安装说明) · [Release notes](https://github.com/zhouap88-png/kite/releases/tag/v0.4.0) · [Build from source](#build-from-source)

| Kite 0.4.0 | Choose a package |
| --- | --- |
| [Windows x64 installer · EXE](https://github.com/zhouap88-png/kite/releases/download/v0.4.0/Kite-0.4.0-win-x64-setup.exe) | Installs for your current account and creates a Start menu entry. |
| [Windows x64 archive · ZIP](https://github.com/zhouap88-png/kite/releases/download/v0.4.0/Kite-0.4.0-win-amd64.zip) | Extract the entire folder before starting `Kite.exe`. Keep the DLLs and `resources` next to the executable. |
| [SHA256SUMS.txt](https://github.com/zhouap88-png/kite/releases/download/v0.4.0/SHA256SUMS.txt) | Compare the line for your exact filename with the hash of the file you downloaded. |

This Windows build is a technical preview with a Chinese interface. The [current license](../LICENSE) expressly names macOS for free personal desktop use. This preview does not change those terms. Private team deployment needs a [commercial license](../COMMERCIAL_LICENSE.md).

## Before you run it

These Windows packages are unsigned. Download only from the [project's GitHub releases](https://github.com/zhouap88-png/kite/releases). In PowerShell, open the folder containing your download and use the matching command below. The checksum verifies the downloaded bytes. It does not establish publisher identity. If Windows blocks the app, keep your protection enabled and review the source before building locally.

```powershell
Get-FileHash -Algorithm SHA256 .\Kite-0.4.0-win-x64-setup.exe
Get-FileHash -Algorithm SHA256 .\Kite-0.4.0-win-amd64.zip
```

## First handoff

![Kite Playground on Windows. The sample check returns exit 1 and pauses the handoff. Choose 查看修复后 to inspect the corrected run.](assets/kite-windows.png)

*Captured from the installed Windows x64 app. The right side is a replay. Choosing a Git repository lets you run your own commands.*

1. Start Kite. **Kite Playground** replays a failed test and a correction without a model account. To run the test yourself, use the [local demo](../README.md#try-it-without-an-api-key).
2. Install [Git for Windows](https://git-scm.com/downloads/win) for worktrees. Install the commands your project uses. Confirm `git --version`, `node --version` and any required CLI in a new terminal, then restart Kite. For global npm tools, Kite looks in `%APPDATA%\npm` as well as the system PATH. Standard npm launchers need Node.js.
3. Select **选择 Git 仓库** and choose a trusted repository with at least one commit. Review the commands in `.kite/verify.json` and hooks in `.kite/hooks.json`. Windows runs these with your account's permissions through `cmd.exe`. The macOS Seatbelt write restrictions do not apply on Windows. Use portable scripts such as `node check.mjs`.
4. Press **Ctrl+K** to find or create a task. Use **右侧面板 → 变更 → 运行宿主门禁** to inspect exit codes. A failure stops the handoff. **未验证** means no checks were configured and **配置错误** means the configuration was unusable. Neither is a passing test.
5. **文件资源管理器** opens the working directory. **命令提示符** starts a shell there. Supported editors appear when Kite finds their executables in standard installation directories.

On a fresh installation, the usual destination is `%LOCALAPPDATA%\Programs\Kite`. The installer preserves a registered Kite location during updates. If a different application already uses that folder, leave it intact and extract the ZIP into a separate directory.

Both Windows packages use the same local account data, including `%USERPROFILE%\.relay-space\relay-space.sqlite`. The ZIP stores user data outside its extraction directory. Back up your data with Kite closed. Update by closing Kite and running the new installer, or extract the new ZIP into a fresh folder. Avoid running two copies against the same profile.

## What we tested

We tested the 0.4.0 installer and ZIP in an isolated Windows Server 2022 x64 Desktop Experience VM. Both opened a real Git repository with spaces and Chinese characters in its path. We ran the same check twice, saw it fail with exit 1 and pass with exit 0, then verified the missing and invalid configuration labels. We have not tested this build on Windows 10 or 11 hardware.

A standard account with Chinese characters and spaces in its profile path installed Kite, opened Playground, and detected both **Codex CLI 0.180.0** and **Claude Code 2.1.358**. We ran the official CLIs offline to check versions and supported flags. Model login and inference were outside this test.

## 中文安装说明

上图为安装版截图。点击「查看修复后」可看回放，点击「选择 Git 仓库」可在自己的项目里实测。安装包和 ZIP 已在 Windows Server 2022 x64 桌面体验版虚拟机内验证，尚未在 Windows 10 或 11 实机上测试。普通账户安装版能识别 Codex CLI 0.180.0 和 Claude Code 2.1.358。验证只检查启动、版本和帮助参数，未登录或调用模型。

1. 点击上表中的 **EXE** 为当前账号安装，或下载 **ZIP**，完整解压后双击 `Kite.exe`。请保留同目录的 DLL 和 `resources`。此版本为 Windows x64 技术预览，个人使用范围以[现行许可](../LICENSE)为准。
2. 本版未签名。请从本仓库的 GitHub Releases 下载，用上面的 PowerShell 命令核对对应文件的 SHA-256。如果 Windows 阻止启动，请保留系统保护，先核对来源或审阅源码后在本机构建。
3. 打开后可以直接看交接回放，无需模型账号。操作自己的仓库前，请安装 Git for Windows 与项目依赖，确认 CLI 能在新开的终端运行，再重启 Kite。
4. 选择受信任且已有提交的仓库。按 **Ctrl+K** 新建任务，右侧「变更」里可手动运行检查。验证命令和钩子通过 `cmd.exe` 以当前账号权限执行。请先审阅脚本，Windows 没有 macOS Seatbelt 的写入限制。
5. Windows 版点击更新会在浏览器中打开下载链接。退出旧版本后安装新版，或将新 ZIP 解压到新目录。两种版本共用用户目录下的本地数据。若安装目录被其他程序占用，请保留原文件，将 ZIP 解压到新目录。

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
