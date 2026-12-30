# <img src="./docs/assets/kite-logo.png" width="36" alt="" /> Kite

[English](README.md) · **简体中文** · [日本語](README.ja.md)

**AI 说改好了，这次到底跑了哪些测试？**

Kite 是给 Claude Code、Codex 等编程助手用的桌面工作台，支持 macOS 和 Windows。开发任务交给评审前，Kite 会在本机运行项目配置的检查。命令失败就暂停交接，评审人可以核对命令、退出码和改动文件。

**[看失败与修复回放](https://zhouap88-png.github.io/kite/zh.html)** · **[在本机复现](#免密钥跑一次)** · **[Windows x64 预览版](docs/WINDOWS.md)** · **[Mac · Apple Silicon](https://github.com/zhouap88-png/kite/releases/latest)**

[![交接实录。val.txt 的值为 0 时检查失败，脚本把它改为 42 后再次交接成功。](./docs/assets/gate-preview-zh.png)](https://zhouap88-png.github.io/kite/zh.html)

[现行许可](LICENSE)明确允许个人在 Mac 本地免费使用。Windows 版为未签名的技术预览。团队私有化部署需另行取得[商业授权](COMMERCIAL_LICENSE.md)。

## 免密钥跑一次

**只试检查命令**，有 Git 和 Node.js 22.12+ 就能跑。[下载 kite-check.mjs](https://github.com/zhouap88-png/kite/releases/download/v0.4.3/kite-check.mjs)，查看[源码](scripts/quick-check.mjs)并核对 [SHA-256](https://github.com/zhouap88-png/kite/releases/download/v0.4.3/SHA256SUMS.txt) 后，在下载目录运行 `node kite-check.mjs`。它会在临时 Git 仓库里依次演示失败、通过、未验证和配置错误，结束后删除临时仓库。无需安装依赖。

**体验完整交接**，可以看到任务进入评审阶段并留下测试记录。

准备好 Git、Node.js 22.12+ 和 pnpm 10，在终端运行以下命令。这里只安装 core、eval 及其依赖，无需安装桌面端或启动中台。Windows 跑完整示例建议先用 Node.js 22.24.0，详见[实测记录](docs/WINDOWS.md#source-demo)。

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm --filter "@relay-space/eval..." install --frozen-lockfile
pnpm run demo
```

[示例脚本](packages/eval/src/tasks.ts) 会创建临时 Git 仓库，发起两次交接。两次都真实执行 **`node check.mjs`**，文件由脚本修改，全程不调用模型。

| 交接尝试 | `val.txt` 里的值 | 命令退出码 | 结果 |
| --- | --- | --- | --- |
| 第一次 | `0` | 1 | 检查失败，任务留在开发阶段 |
| 脚本修复后 | `42` | 0 | 交给评审，留下测试记录 |

[网页回放](https://zhouap88-png.github.io/kite/zh.html) 只展示这次运行，不执行本机命令。

桌面端的 **Demo 模式** 模拟助手消息和交接。脚本本身不修改项目源码，也不生成测试结果。项目配置了有效的 `.kite/verify.json` 时，Kite 仍会在交接时实际运行其中的命令，失败会阻止交接。请只在你信任的项目中试用。

**[跟着三张截图试一次桌面交接](https://zhouap88-png.github.io/kite/zh.html#practice)**。先克隆[练习分支](https://github.com/zhouap88-png/kite/tree/examples/first-handoff#中文操作步骤)。用 Demo 模式打开它，第一次交接会被拦截。在任务工作树中把 `0` 改为 `42`，再发起交接，就能看到通过记录。无需安装示例依赖，也不用打开自己的项目。

**[发了 36 单，订单总数却是 0？](https://zhouap88-png.github.io/kite/zh.html#orders)** 两次打开网页都返回 HTTP 200，同一个测试却先失败再通过。看两张实测截图，或[亲手修复订单示例](https://github.com/zhouap88-png/kite/tree/examples/visual-review#中文操作步骤)。练习需要 Git 和 Node.js，截图可用 Chrome 或 Edge。[截图保存说明](docs/FAQ.md#截图存在哪里)

## 用自己的项目试试

[在浏览器中生成 verify.json](https://zhouap88-png.github.io/kite/zh.html#checks)。可编辑 pnpm、npm、Python、Go、Rust 和 .NET 示例。JavaScript 项目可以直接选择本机的 `package.json`，按执行顺序点选已有的检查脚本。网页只识别常用脚本名，不上传文件，也不执行命令。

1. 在 Kite 里选择一个你信任、至少有一次提交的 Git 仓库。[绑定本机已登录的 Claude Code 或 Codex](docs/FAQ.md#接入本机-cli)，也可以在**设置 → 模型管理**中配置模型。
2. 在仓库中添加 `.kite/verify.json`。如果项目已有 `typecheck` 和 `test` 脚本，可以使用下方示例。运行前先检查命令内容。
3. Windows 按 **Ctrl+K**，Mac 按 **⌘K**，输入一个小改动，选择**极速直出**。Kite 会为任务创建 Git 工作树。记得在这个工作树中安装测试需要的依赖。
4. 打开**右侧面板 → 变更 → 运行宿主门禁**，可以随时手动复查。外部 CLI 完成后如果没有发起交接，也可以用这个入口。

```json
{
  "commands": ["pnpm typecheck", "pnpm test"],
  "timeoutMs": 120000
}
```

Kite 先找任务工作树中的配置，再尝试仓库根目录。本机任务从开发阶段（`build`）交给评审（`verify`）时，[验证程序](packages/core/src/runtime/harness-gate.ts) 按顺序执行命令，遇到第一条失败就停止。

| 本机检查结果 | 能否交接 |
| --- | --- |
| 所有配置的命令都运行了，退出码均为 0 | 可以，标明**宿主实测通过**，附运行记录 |
| 执行中有命令失败 | 暂停交接，修复后重试 |
| 没有配置 | 可以，标明**未验证** |
| 配置错误且找不到可用的备用配置 | 可以，标明**配置错误** |

其他审批和钩子仍然有效。一次通过只代表当时跑过的命令成功，如果评审中又改了代码，请在最终验收前手动重跑。

## 继续做开发

- **比较两种改法**。从一条历史消息发起分叉，可以沿用当前目录，也可以把现有改动带到单独的 Git 工作树。
- **把需求和代码放在一起审**。在对话旁维护需求文档与验收清单，核对执行轨迹和代码差异，随时用熟悉的编辑器打开当前工作树。
- **按任务选工具**。可接入 Claude Code、Codex、Qoder、Qwen Code、ACP 客户端和自配模型，按需启用 [MCP 工具与技能](docs/FAQ.md)。
- **邀请同事参与评审**。另行授权的[团队中台](docs/FAQ.md#team-hub)支持共享需求、分支状态和评审决策。个人使用不需要中台。

## 从源码启动桌面端

回到仓库根目录安装完整依赖。打包、首次启动及常见问题见 [桌面端构建指南](docs/BUILD_AND_PACKAGE.md)。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

[贡献指南](CONTRIBUTING.md) · [查看 CI 结果](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml) · [反馈问题](https://github.com/zhouap88-png/kite/issues) · [常见问题](docs/FAQ.md)

[操作手册](docs/用户路径.md) · [能力与限制](docs/CAPABILITIES.md) · [模块地图](docs/FEATURE_MAP.md) · [验证机制设计](docs/HARNESS_UPGRADE_SPEC.md) · [路线图](docs/ROADMAP.md) · [项目愿景](VISION.zh-CN.md) · [llms.txt](llms.txt)

如果下次评审还想用 Kite，欢迎点个 Star 收藏。
