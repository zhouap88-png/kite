# Kite · First handoff

[中文操作步骤](#中文操作步骤) · [Kite desktop](https://github.com/zhouap88-png/kite) · [Replay](https://zhouap88-png.github.io/kite/)

This small practice branch gives you a Git project with a failing test. You can see Kite stop a handoff and try the fix yourself. No packages, model or API key are needed. Git and Node.js 22.12+ should be on your PATH.

```sh
git clone --depth 1 --single-branch --branch examples/first-handoff https://github.com/zhouap88-png/kite.git kite-practice
```

Choose a new directory name if `kite-practice` already exists. Review [the one command](.kite/verify.json) and [its source](check.mjs). Running `node check.mjs` in this directory should fail with **exit 1**. The file [val.txt](val.txt) starts at `0`, and the test expects `42`.

## Try it in Kite

[See the three steps with screenshots](https://zhouap88-png.github.io/kite/#practice). The Windows preview is unsigned. The Mac package uses an ad hoc signature and is not notarized. Keep system protections enabled.

1. Start [Kite 0.4.3 or later](https://github.com/zhouap88-png/kite/releases/latest) in local **Demo 模式**. The interface uses Chinese labels. Select Demo in **设置 → 模型管理**. Check **自定义角色** (roles) and use the built-in runtime for every agent in this exercise. A separately bound CLI or model can still receive project context and use your quota.
2. Choose **选择 Git 仓库** and open `kite-practice`. Press **Ctrl+K** on Windows or **⌘K** on Mac. Enter `让校验值等于 42`, choose **极速直出** and wait until the check stops the handoff. The task stays in development. You can run it again under **变更 → 运行宿主门禁** to see the exit code.
3. Under **变更**, click **文件资源管理器** on Windows or **访达** on Mac. This opens the task's worktree. Edit **its** `val.txt` to contain only `42` and save. The original checkout should still contain `0`. Run `git worktree list` in the checkout if you need the two paths. Return to **变更** and look for `val.txt` in pending edits. Switching back refreshes the diff without rerunning the test.
4. In the task chat send `@研发 交接`. The demo simulates the conversation. Kite runs the real command again and records **exit 0** on the handoff to review. Check that the changed file is `val.txt`. If you ran a manual check earlier, expand the older result to compare **上次手动检查** (manual) and **上次交接检查** (handoff). A manual check on its own does not send a handoff.

You can stop here. This exercise requires no commit, push or pull request. If you found the failure useful, [star Kite](https://github.com/zhouap88-png/kite) or [tell us which check you tried](https://github.com/zhouap88-png/kite/issues).

**One more exercise.** A [dashboard](https://zhouap88-png.github.io/kite/#orders) shows zero orders even though 36 have shipped. [Use the seven-file example](https://github.com/zhouap88-png/kite/tree/examples/visual-review) to see the same test alongside real browser screenshots. Clone it in a separate folder.

## 中文操作步骤

[看三步图解](https://zhouap88-png.github.io/kite/zh.html#practice)。Windows 预览版未签名，Mac 版仅临时签名、未经公证。请保持系统保护开启。

这个分支只有一个故意失败的小测试。准备好 Git、Node.js 22.12+，在新目录的上一级执行本文开头的克隆命令。无需安装依赖、登录模型或配置密钥。

先看[检查配置](.kite/verify.json)和[检查脚本](check.mjs)。在 `kite-practice` 里执行 `node check.mjs` 会得到 **exit 1**，因为 [val.txt](val.txt) 里是 `0`，测试要求 `42`。

1. 打开 [Kite 0.4.3 或更高版本](https://github.com/zhouap88-png/kite/releases/latest)，使用本地 **Demo 模式**。在「设置 → 模型管理」选 Demo，再到「自定义角色」确认各角色都用内置引擎。单独绑定的 CLI 或模型仍可能接收项目内容并消耗额度。
2. 点「选择 Git 仓库」，打开 `kite-practice`。Windows 按 **Ctrl+K**，Mac 按 **⌘K**，输入 `让校验值等于 42`，选择「极速直出」。等第一次交接被拦截，任务仍在开发阶段。点「变更 → 运行宿主门禁」可手动复查退出码。
3. 在右侧「变更」里点「文件资源管理器」或「访达」，打开任务的独立工作树。把**这个目录**里的 `val.txt` 改成 `42` 并保存。原目录里的值应仍为 `0`。在原目录运行 `git worktree list` 可核对两个路径。切回「变更」，确认 `val.txt` 出现在未提交的改动里。切回窗口只会刷新改动，不会重跑测试。
4. 在任务对话中发送 `@研发 交接`。Demo 模拟对话，Kite 实际运行检查。开发交给评审时应有一条 **exit 0** 的记录，改动文件为 `val.txt`。如果之前手动复查过，可以展开较早的记录，对比「上次手动检查」和「上次交接检查」。单独点手动检查不会发起交接。

到这里就完成了，不需要提交或推送。也可以[看网页回放](https://zhouap88-png.github.io/kite/zh.html)，或回到 [Kite 主页](https://github.com/zhouap88-png/kite/blob/main/README.zh-CN.md) 查看如何接入自己的项目。

**再试一个网页例子。** [已经发了 36 单，为什么总数是 0？](https://zhouap88-png.github.io/kite/zh.html#orders) 在新目录克隆[七个文件的练习](https://github.com/zhouap88-png/kite/tree/examples/visual-review#中文操作步骤)，在同一条命令旁边核对修复前后的浏览器截图。

---

[License](LICENSE) · [Windows preview notes](https://github.com/zhouap88-png/kite/blob/main/docs/WINDOWS.md)
