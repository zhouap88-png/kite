<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>以需求为一等公民、人机群聊接力驱动的 macOS AI-Native 研发空间</strong></p>

  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
    <a href="./README.ja.md">日本語</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-1D1D1F?style=flat-square&logo=apple" alt="macOS" />
    <img src="https://img.shields.io/badge/License-Open--Core-0A70FA?style=flat-square" alt="Open-Core License" />
    <img src="https://img.shields.io/badge/Runtime-内置原生%20%2B%20Claude%20Code%20%2B%20Codex-10B981?style=flat-square" alt="Runtime" />
    <img src="https://img.shields.io/badge/欢迎共创-PRs%20Welcome-black?style=flat-square" alt="PRs Welcome" />
  </p>
</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite macOS 需求作战室界面预览" width="100%" />
</p>

---

## 为什么做 Kite？

市面上的 AI 编程工具大多停留在「个人终端对话框」：聊完上下文就散、需求文档和代码割裂、AI 写完代码自己给自己打勾说“测试通过”却毫无可信度。

**Kite 把「需求」做成绝对一等公民**：
- 每个需求都是一间极简、安静的 **人机接力作战群**，**真实成员**（产品经理、研发、评审）和 **可自由定制的 AI 角色** 在群里一棒接一棒完成交付。
- 右侧永远锚定版本化的 **Living Spec + AC 验收清单**（支持渲染预览 / 源文件编辑 / 全屏分屏对照，自动双向落盘 `.kite/specs/<REQ>.md`）。
- 底层内置 **需求原生 Agent Runtime**（同时可按角色插拔 `Claude Code` / `Codex`），配合 **Git Worktree 隔离**、**自动快照回滚**、**结构化验证证据**、**意图分级工作流（轻量直通 vs 标准全流程）** 与 **线上 Bug 修复前滚**。

---

## 演示视频与核心流程

> **演示视频（30 秒完整闭环）**
>
> *后续可直接将录屏 `.mp4` 或 `.gif` 拖入 GitHub README 展示实时接力过程。*
>
> **核心体验链路：**
> 1. **新建需求自动分级**：小改动自动走「轻量直通」直达研发；复杂需求走「标准全流程」，并自动**召回历史经验账本**（`.kite/memory.md`）。
> 2. **带着代码上下文做需求澄清**：弹出结构化澄清卡片 → 锁定 **Living Spec 与 AC 清单**。
> 3. **人机混编群接力**：支持将任意岗位绑定为 **真人**（带实时在线状态绿点与 macOS 系统 `@` 通知推送）或 **AI 智能体**，支持同时 `@多位成员` 并行与独立隔离 `Subagent`。
> 4. **真实证据验收与交付**：每条 AC 挂载真实测试日志/接口快照，每次 `@研发` 前自动打 Git Checkpoint 快照可一键回退，一键建 PR 并下载完整交付报告。

---

## 核心功能全景

| 模块 | 核心能力 |
| :--- | :--- |
| **一等公民 Living Spec** | 参考 Qoder 支持「渲染视图 / 源文件 / 全屏分屏对照」，自动落盘 `.kite/specs/<REQ>.md`，支持一键下载 Spec 与完整交付报告 `.md`。 |
| **人机混编群接力** | 岗位与执行者解耦——任意角色可设为 **AI** 或 **真人**，快捷呼唤栏实时显示在线/离线状态，真人被 `@` 自动弹出 macOS 原生通知。 |
| **需求意图分级 Workflow** | **轻量直通（Lite）** 跳过澄清与方案直达研发；**标准全流程（Full）** 严格走 `澄清 → G1 → 方案拆解(BE/FE/QA) → G2 → 隔离编码 → 评审 → G3 交付`，支持中途一键升级。 |
| **双引擎 Agent Runtime** | 内置 **Kite 原生 Runtime**（支持 Anthropic / OpenAI / DeepSeek / OpenRouter / Ollama / 零 Key Demo 模式）+ 可插拔 **Claude Code / Codex CLI**、独立 `spawn_subagent`、`.kite/skills/*.md` 技能库与高危命令拦截。 |
| **验证证据与安全试错** | AC 挂载真实测试日志/接口快照；每次 `@研发` 前自动打 **Git Checkpoint** 支持一键回退；支持一键 `gh`/`glab` 提 PR 及拉取 PR Review 评论回流群聊。 |
| **完整项目管理** | **聚焦视图（球在谁手里）**、拖拽**阶段看板**、**版本里程碑与发版说明 (Release Notes)**、**线上 Bug 修复前滚 (`D1/D2`)**、成员负载、**主动型 AI 每日站会摘要** 与全局 **`⌘K` 命令面板**。 |

---

## 快速上手（个人本地 macOS 桌面端）

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install
pnpm test    # 运行核心引擎与 Runtime 验证测试
pnpm dev     # 启动 Kite macOS 桌面端（内置零 API Key Demo 模式，开箱即体验）
```

打包 macOS `.app` / `.dmg` / `.zip` 安装包（含国内镜像加速、免签名本地打包与排障说明，详见 [docs/BUILD_AND_PACKAGE.md](./docs/BUILD_AND_PACKAGE.md)）：
```bash
pnpm dist:mac
```

---

## 开源协议与商业私有化授权（Open-Core）

Kite 采用 **Open-Core** 策略：**个人本地使用与开源社区共创完全免费，但企业级私有化部署需购买商业授权（未经授权不允许私有化部署）**：

| 能力 | 社区版（个人本地免费） | 企业版（私有化部署 · 付费授权） |
| :--- | :---: | :---: |
| macOS 桌面端完整人机群接力体验 | 免费 | 包含 |
| 内置原生 Runtime + Claude Code / Codex 适配 | 免费 | 包含 |
| Living Spec、子任务、自动快照、PR 同步、报告下载 | 免费 | 包含 |
| **企业私有化 / 内网多客户端联机服务端 (`packages/server`)** | 不允许 | **需商业授权** |
| **团队共享算力 Runner 集群与容器沙箱** | 不允许 | **需商业授权** |
| **企业飞书 / 钉钉 / 企业微信双向群聊投影网关** | 不允许 | **需商业授权** |
| **企业 SSO / 权限审计与专属技术支持** | 不允许 | **需商业授权** |

详见 [LICENSE](./LICENSE) 与 [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md)。

---

## 欢迎一起共创（严格 GitHub 协作规范）

非常欢迎大家提 Issue、提 PR 一起打磨 Kite！仓库采用 **`main` 分支强保护机制**：
- 禁止直接向 `main` 推送代码，请先 Fork 并基于 `main` 拉取特性分支；
- 本地跑通 `pnpm build && pnpm typecheck && pnpm test`；
- 提交 Pull Request，待 GitHub Actions CI 全绿并经维护者 Review 后合入。

贡献详情请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。

---

## 联系我

欢迎交流 AI-Native 研发工作流、参与开源共创，或咨询 **企业私有化部署授权**：

- **GitHub**：[@zhouap88-png](https://github.com/zhouap88-png)
- **问题反馈与需求建议**：[github.com/zhouap88-png/kite/issues](https://github.com/zhouap88-png/kite/issues)
- **社区讨论区**：[github.com/zhouap88-png/kite/discussions](https://github.com/zhouap88-png/kite/discussions)
- **邮箱 / 商务合作**：[zhouap88@gmail.com](mailto:zhouap88@gmail.com)
