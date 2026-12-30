# <img src="./docs/assets/kite-logo.png" width="36" alt="" /> Kite

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

**A desktop workspace for AI coding, with its own multi-model runtime**

Kite is an **agent harness** for macOS and Windows. [Connect a cloud or local model directly](docs/FAQ.md#connect-a-model-directly), then give development and review roles different tools. Claude Code, Codex and other CLIs are optional. You can assign one to a single role.

Kite gives a development task its own Git worktree and runs your configured checks locally before review. A failing command blocks the handoff. Reviewers can inspect the command, exit code and changed files. On macOS, the Seatbelt sandbox can also limit where some built-in commands write.

**[Replay a failed handoff](https://zhouap88-png.github.io/kite/)** · **[Run it locally](#try-it-without-an-api-key)** · **[Windows x64 preview](docs/WINDOWS.md)** · **[Mac · Apple Silicon](https://github.com/zhouap88-png/kite/releases/latest)**

The [license](LICENSE) covers personal use on a Mac. The Windows build is an unsigned technical preview. Private team deployments require a [commercial license](COMMERCIAL_LICENSE.md).

[![Kite demo. A check fails when val.txt contains 0. The script changes it to 42 and the next handoff passes.](./docs/assets/gate-preview.png)](https://zhouap88-png.github.io/kite/)

**[How a local model changed 0 to 124, then 42](https://zhouap88-png.github.io/kite/ollama.html)** · Compare two edits, tool calls and exit codes from a single Kite task with Ollama.

<details>
<summary>See Kite fix a failing check with a local model · no coding CLI</summary>

On Mac, the [order dashboard](docs/FAQ.md#connect-a-model-directly) failed its first check in Demo. We switched to a local `qwen3:4b` model on Ollama. The prompt asked for a fix without giving the answer. Kite ran the model's `read_file` calls on `check.mjs` and `val.txt`, then `edit_file` changed only the task's copy of `val.txt` from 0 to 42.

![Kite shows the prompt, two reads, one edit in the task worktree and the local Ollama model.](./docs/assets/native-edit.png)

Rerunning `node check.mjs` manually changed the result from [exit 1](./docs/assets/native-before.png) to [exit 0](./docs/assets/native-after.png). In another trial the model guessed 124 and the check failed. The test script stayed unchanged.
</details>

## Try it without an API key

**Run just the checks** with Git and Node.js 22.12+. [Download kite-check.mjs](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/kite-check.mjs), [review the source](scripts/quick-check.mjs) and [compare the SHA-256](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/SHA256SUMS.txt). In the download folder run `node kite-check.mjs`. The script tests four outcomes in a temporary Git repo and removes it on exit. It needs no package install.

**Run the full handoff** to see the task change stage and save a test record.

With Git, Node.js 22.12+ and pnpm 10, run this from a terminal. This installs only the core and evaluation packages and their dependencies. On Windows, try Node.js 22.24.0 for this demo. [See Windows test results](docs/WINDOWS.md#source-demo).

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm --filter "@relay-space/eval..." install --frozen-lockfile
pnpm run demo
```

The [example](packages/eval/src/tasks.ts) creates a temporary Git repository and runs **`node check.mjs`** on each handoff attempt. A script makes the edit without calling a model.

| Attempt | `val.txt` | Check | Result |
| --- | --- | --- | --- |
| First | `0` | Exit 1 | Kite keeps the task in development. |
| After the edit | `42` | Exit 0 | The task moves to review with a test record. |

The [browser replay](https://zhouap88-png.github.io/kite/) shows a recording of the same example. You can watch it without installing Kite.

The desktop **Demo** simulates agent messages and handoffs. A CLI or model assigned to a role can still receive project context and use your quota. For this exercise, use the built-in runtime on all roles with Demo selected. The script itself does not edit your source code or generate test results. At handoff, Kite still runs the commands in a valid `.kite/verify.json`. A failure blocks the handoff. Try Demo only in a repository you trust.

**[Try the desktop app in three steps](https://zhouap88-png.github.io/kite/#practice)** with the [practice repository](https://github.com/zhouap88-png/kite/tree/examples/first-handoff). Clone just this example branch, open it in Demo mode and change one value in a task worktree. The first handoff fails. Retry after the edit to see the real check pass. No package install is needed for the sample.

**[36 shipped. Zero orders?](https://zhouap88-png.github.io/kite/#orders)** Compare two real screenshots. HTTP 200 on both attempts, exit 1 before the fix and exit 0 after. The [dashboard exercise](https://github.com/zhouap88-png/kite/tree/examples/visual-review) runs locally with Git, Node.js and Chrome or Edge. [How Kite stores images](docs/FAQ.md#preview-images)

[Stuck on setup or the first handoff?](https://github.com/zhouap88-png/kite/issues/new?template=bug_report.md) Tell us which step stopped and what you saw. Remove private details before posting.

## Use your own checks

[Build a verify.json file in your browser](https://zhouap88-png.github.io/kite/#checks) with examples for pnpm, npm, Python, Go, Rust and .NET. For a JavaScript project, choose a local `package.json` and add the checks you want in order. The page suggests common script names without uploading the file or executing scripts.

1. Open a trusted Git repository with at least one commit in Kite. [Connect a model directly](docs/FAQ.md#connect-a-model-directly) under **设置 → 模型管理**, or [assign a CLI to a role](docs/FAQ.md#connect-a-cli). The desktop interface uses Chinese labels.
2. Add `.kite/verify.json` to that repository. For a project with `typecheck` and `test` scripts, start with the example below. Review the commands before running them.
3. Press **Ctrl+K** on Windows or **⌘K** on Mac, describe a small change and choose **极速直出**. Kite creates a Git worktree for the task. Install any dependencies your checks need in that worktree.
4. To run the checks yourself, use **右侧面板 → 变更 → 运行宿主门禁** (right panel → Changes → Run checks). This also works when an external CLI finishes without requesting a handoff.

```json
{
  "commands": ["pnpm typecheck", "pnpm test"],
  "timeoutMs": 120000
}
```

Kite looks in the task worktree first, then the repository root. On a local handoff from `build` to `verify`, the [verification gate](packages/core/src/runtime/harness-gate.ts) stops at the first failing command.

| Local check result | Can the handoff proceed? |
| --- | --- |
| All configured commands exit 0 | Yes, with the run details. |
| A command fails | No. Fix the failure and try again. |
| No configuration | Yes, marked **Unverified** (未验证). |
| Configuration error with no usable fallback | Yes, marked **Configuration error** (配置错误). |

Other approvals and hooks still apply. A successful check covers the commands you configured at that point in time. If the code changes during review, rerun the checks manually before final approval.

## Beyond a single task

- **Compare two fixes.** Fork a conversation at an earlier message. Keep the same folder or branch into a separate Git worktree with the current changes.
- **Keep the requirement next to the diff.** Edit a versioned spec and its acceptance checklist, inspect tool calls and open the task directory in your editor.
- **Switch tools without losing the task.** Connect Claude Code, Codex, Qoder, Qwen Code, ACP clients or a model profile. Add [MCP tools and skills](docs/FAQ.md) when needed.
- **Coordinate reviews.** A separately licensed [Team Hub](docs/FAQ.md#team-hub) shares specs, branch reports and review decisions. Personal use requires no server.

## Build and contribute

For the full desktop app, install all workspace dependencies from the repository root. See the [desktop build guide](docs/BUILD_AND_PACKAGE.md) for packaging and first launch.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

[Contributing](CONTRIBUTING.md) · [CI results](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml) · [Report an issue](https://github.com/zhouap88-png/kite/issues) · [FAQ](docs/FAQ.md)

[User guide](docs/用户路径.md) · [Capabilities and limits](docs/CAPABILITIES.md) · [Architecture](docs/FEATURE_MAP.md) · [Harness design](docs/HARNESS_UPGRADE_SPEC.md) · [Roadmap](docs/ROADMAP.md) · [Vision](VISION.md) · [llms.txt](llms.txt)

If you'd use this on your next review, star Kite to find it again.
