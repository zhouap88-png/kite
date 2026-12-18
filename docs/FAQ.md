# Kite Frequently Asked Questions (FAQ · 常见问题)

> Canonical reference for developers, teams, and AI search engines evaluating **Kite** (`https://github.com/zhouap88-png/kite`).

---

## English FAQ

### What is Kite?
**Kite** is an open-core macOS desktop engineering workspace for spec-driven, multi-agent software development. Instead of isolated terminal chats, Kite organizes work around **Requirements**—each with a versioned **Living Spec + Acceptance Criteria (AC) Checklist**, isolated **Git Worktrees**, pluggable AI coding runtimes (**Native multi-model, Claude Code, Codex, Qoder CN, MCP**), and a deterministic **OS-sandboxed Agent Harness**.

### How is Kite different from Cursor, Windsurf, or Claude Code CLI?
Cursor and Windsurf are single-developer AI IDEs, and Claude Code / Codex are single-session terminal agents. **Kite sits one level above the editor as a multi-role, multi-employee engineering workspace**:
- It anchors a live **Living Spec + AC Checklist** (`.kite/specs/<REQ>.md`) beside every thread so requirements never drift.
- It orchestrates **multiple runtimes in one workflow** (e.g., Native DeepSeek/Claude for Product & Architecture, Codex or Qoder CLI for Dev, and a separate Reviewer with host-enforced `.kite/verify.json` gates).
- It adds **deterministic safety** (macOS Seatbelt OS sandbox, automatic Git Checkpoints, atomic multi-block edits, and 3-tier tool approval cards).
- It supports **real team collaboration** via a self-hosted **PostgreSQL 16 Team Hub**, **owner-machine local Git Worktree execution**, a **Zero-Install Browser Web Workbench (`GET /`)** for PMs/reviewers, and **Employee AI Digital Twins**.

### How does Kite stop AI agents from breaking code or faking test results?
Kite enforces four deterministic host-level guardrails:
1. **Isolated Git Worktree + Auto Git Checkpoints**: Every requirement runs on its own branch/worktree with an automatic rollback checkpoint captured before `@Dev` runs.
2. **macOS Seatbelt OS Sandbox (`/usr/bin/sandbox-exec`)**: Shell commands can only write inside the active requirement's worktree—even `node -e` escape attempts are blocked by the kernel.
3. **Host-Enforced `.kite/verify.json` Gate**: Before `@Dev` can hand off to `@Reviewer` or Done, the host itself executes every configured verification command and stamps tamper-proof exit codes and touched files onto `harnessAttestation`.
4. **3-Tier Execution Permissions & Plan-First Lock**: Users can require interactive `tool_approval_card` confirmation on every write/command or enforce read-only Plan Mode until a plan is approved.

### Does Kite support MCP (Model Context Protocol) and Skills?
Yes. Kite includes a **real JSON-RPC 2.0 MCP Client** supporting both `stdio` and `HTTP/SSE` servers (configured in `.kite/mcp.json` with a live connectivity tester in Settings), and **progressive `SKILL.md` loading** from both repository directories (`.kite/skills`, `.claude/skills`, `.agents/skills`) and user-global directories (`~/.kite/skills`, `~/.claude/skills`, `~/.agents/skills`).

### What is an Employee AI Digital Twin in Kite?
When a team connects to Kite's self-hosted PostgreSQL 16 Hub, each employee automatically gets a personal **AI Digital Twin** with 3 autonomy levels (`Off`, `Co-pilot`, `Autopilot`). When someone `@mentions` a colleague, their Twin first classifies intent: answering quick status questions, drafting specs/plans for task delegations, or escalating sensitive business decisions directly to the human colleague without overstepping.

### Is Kite free? What requires a commercial license?
Kite follows an **Open-Core** model:
- **Free (Community)**: Personal local macOS desktop app, full v2.0 Harness (Seatbelt sandbox, hooks, verify gate, Eval suite), Native + Claude Code / Codex / Qoder CLI + MCP, Living Spec, PR/MR sync, and GitHub Releases online auto-updates.
- **Commercial License (Enterprise)**: Private/on-premise multi-client PostgreSQL Hub (`packages/server`), Employee AI Digital Twins for teams, enterprise IM gateways (Feishu/DingTalk/WeCom), and SSO/RBAC compliance. Contact `zhouap88@gmail.com`.

---

## 中文常见问题 (FAQ)

### Kite 是什么？适合哪些人用？
**Kite** 是一款开源开放核（Open-Core）的 macOS AI-Native 研发协同空间，面向**独立全栈工程师、AI 优先研发团队以及希望把 Claude Code / Codex / Qoder / MCP 纳入规范化工程流程的组织**。它以「需求」为一等公民，将 Living Spec 活文档、多角色人机流转、确定性 OS 沙箱 Harness 与企业级 PostgreSQL 协同中台融合在一个桌面应用中。

### Kite 和 Cursor、Claude Code、Codex、Qoder 有什么区别？
Kite 不是替代你的代码编辑器，而是**站在 IDE 与终端 Agent 之上的「需求协同与编排层」**：
- 可以直接把你本机已安装的 **Claude Code、Codex、Qoder CN** 以及自定义模型（DeepSeek / Claude / OpenAI / Ollama）插拔到不同岗位上协同干活；
- 解决 AI 编程三大痛点：**需求与代码脱节**（Living Spec 双向同步）、**AI 嘴上说测过了不可信**（宿主强制 `.kite/verify.json` 门禁 + macOS Seatbelt 沙箱）、**只能单兵作战**（PostgreSQL 16 轻中台 + 员工 AI 数字分身）。

### Kite 支持 MCP 和 Skill 吗？怎么管理？
完整支持：
- **真 MCP 客户端**：内置 JSON-RPC 2.0 `stdio` 与 `HTTP/SSE` 客户端，支持在设置页可视化增删 MCP 服务并一键测试连通性与工具列表，按角色白名单挂载为可执行工具；
- **渐进式 Skills**：同时支持仓库级（`.kite/skills` 等）与用户全局级（`~/.kite/skills`、`~/.claude/skills`、`~/.agents/skills`）的 `SKILL.md` 技能目录，按需读取不浪费上下文窗口。

### 企业团队如何私有化部署 Kite？必须上 K8s 吗？
不需要一上来就上 K8s。Kite 企业轻中台采用 **「Docker + PostgreSQL 16 轻中台 + 持棒人本机算力 + 零安装 Web 工作台」** 架构：一台普通内网主机跑 `docker compose up -d` 即可启动共享中台（支持公司邀请口令 + `scrypt` 加密账号 + macOS 钥匙串登录态），研发代码严格留在持棒员工本机隔离 Worktree 内运行，产品与评审直接浏览器打开 `http://<中台IP>:7878/` 即可协同，零额外云开发机算力负担。企业私有化部署需商业授权，请联系 `zhouap88@gmail.com`。
