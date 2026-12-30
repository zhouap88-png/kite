# Why does this dashboard show zero orders?

[中文操作步骤](#中文操作步骤) · [Kite desktop](https://github.com/zhouap88-png/kite) · [Try just the handoff](https://github.com/zhouap88-png/kite/tree/examples/first-handoff)

The shop shipped **36** orders and has **6** more to pack. Its dashboard shows **0**. Both the web page and a failing test read [the same file](val.txt). Fix it in a task worktree and compare the two screenshots in Kite.

You need Git, Node.js 22.12+ and [Kite 0.4.3 or later](https://github.com/zhouap88-png/kite/releases/latest). Use Chrome on macOS or Edge on Windows for screenshots. No dependencies to install, model login or API key. The Windows preview is unsigned. The Mac app has an ad hoc signature and is not notarized. Keep system protections enabled.

```sh
git clone --depth 1 --single-branch --branch examples/visual-review https://github.com/zhouap88-png/kite.git kite-orders
```

Use a fresh folder. Review [the check](.kite/verify.json), [its source](check.mjs) and [the local server](preview.mjs) first. In `kite-orders`, `node check.mjs` should exit with **1**. To try just the page, run `node preview.mjs` there, open the printed local address and press **Ctrl+C** in the terminal when done.

## Compare the two screenshots in Kite

1. Choose local **Demo 模式** in **设置 → 模型管理**. Check **自定义角色** (roles) first. For this exercise use the built-in runtime for every agent. A separate CLI or model can still receive project context and use your quota. Open `kite-orders` with **选择 Git 仓库**. Press **⌘K** on Mac or **Ctrl+K** on Windows. Enter `修复订单总数，正确值为 42`, choose **极速直出** and let the first handoff fail. Demo simulates the conversation. The command runs on your computer.
2. In **变更 → 后台预览进程**, enter `node preview.mjs` and click **启动**. Wait for the `127.0.0.1` link. Click **运行宿主门禁**. Expand the screenshot to see **0** alongside **36** and **6**. HTTP 200 tells you the page loaded. The command still exits with **1**.
3. Click **访达** or **文件资源管理器** under **变更**. In **this task folder**, replace the contents of `val.txt` with `42` and save. The original clone should still show `0`. The preview server reads the task file on every request.
4. Click **运行宿主门禁** again. Check the new total, **exit 0** and the diff for `val.txt`. Click **停止** to stop the server. Manual checks leave the task in development. Send `@研发 交接` in the task chat to run the command once more and hand off to review.

No commit, push or pull request is needed. If the page opens without a screenshot, check for a supported browser and rerun the manual check. Use only synthetic data for this exercise. Kite keeps screenshots in task evidence and writes temporary PNG files outside the checkout. See [preview privacy](https://github.com/zhouap88-png/kite/blob/main/docs/FAQ.md#preview-images).

## 中文操作步骤

已经发货 **36 单**，还有 **6 单** 待发货，为什么总数是 **0**？这个小项目把错值放在 [val.txt](val.txt) 里，网页和检查命令都从这一个文件读数。用 Kite 留下修复前后的两张截图，再看同一个测试由失败变为通过。

准备 Git、Node.js 22.12+ 和 [Kite 0.4.3 或更高版本](https://github.com/zhouap88-png/kite/releases/latest)。截图需要本机的 Chrome 或 Edge。Windows 预览版未签名，Mac 版使用临时签名、未经公证。请保持系统保护开启。无需安装项目依赖或登录模型。

运行文首的克隆命令，使用新目录。先看[检查配置](.kite/verify.json)、[检查脚本](check.mjs)和[本机预览服务](preview.mjs)。在 `kite-orders` 中运行 `node check.mjs` 应得到 **exit 1**。只想看网页也可以在这里运行 `node preview.mjs`，打开打印出的本地地址，看完按 **Ctrl+C** 停止。

1. 在「设置 → 模型管理」选择本地 **Demo 模式**。到「自定义角色」确认各角色都用内置引擎。单独绑定的 CLI 或模型仍可能接收项目内容并消耗额度。点「选择 Git 仓库」打开 `kite-orders`。Mac 按 **⌘K**，Windows 按 **Ctrl+K**，输入 `修复订单总数，正确值为 42`，选择「极速直出」，等第一次交接被拦截。Demo 模拟对话，检查命令在本机实际运行。
2. 在「变更 → 后台预览进程」输入 `node preview.mjs`，点「启动」。等 `127.0.0.1` 地址出现，点「运行宿主门禁」。点开截图看 **0、36、6** 三个数。网页能打开，HTTP 返回 200，测试依然是 **exit 1**。
3. 点「变更」里的「访达」或「文件资源管理器」。把**任务目录里**的 `val.txt` 改成 `42` 并保存。原克隆目录里仍应是 `0`。网页每次加载都会重读任务中的值。
4. 再点「运行宿主门禁」，核对新截图的 **42**、命令的 **exit 0** 和 `val.txt` 的改动。点「停止」关闭预览。手动检查后任务仍在开发阶段，在对话中发 `@研发 交接` 才会再次检查并交给评审。

不需要提交或推送。若网页能打开但没有截图，请检查本机是否装了支持的浏览器，再手动复查。练习只用虚构数据。截图会留在任务证据中，PNG 临时文件保存在项目外，详见[截图说明](https://github.com/zhouap88-png/kite/blob/main/docs/FAQ.md#preview-images)。

[Star Kite](https://github.com/zhouap88-png/kite) · [反馈体验](https://github.com/zhouap88-png/kite/issues) · [License](LICENSE) · [Windows](https://github.com/zhouap88-png/kite/blob/main/docs/WINDOWS.md)
