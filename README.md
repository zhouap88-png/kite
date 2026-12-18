<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>AI-Native Engineering Space for macOS — Spec-Driven Multi-Agent Relay, Deterministic OS Sandbox Harness & Employee AI Digital Twins</strong></p>

  <p>
    <a href="./README.md"><strong>English</strong></a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./docs/FAQ.md">FAQ</a> ·
    <a href="./llms.txt">llms.txt</a> ·
    <a href="https://github.com/zhouap88-png/kite/releases/latest"><strong>Download macOS App</strong></a>
  </p>

  <p>
    <a href="https://github.com/zhouap88-png/kite/releases/latest"><img src="https://img.shields.io/github/v/release/zhouap88-png/kite?style=flat-square&color=0A70FA&label=macOS%20Release" alt="Latest Release" /></a>
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-1D1D1F?style=flat-square&logo=apple" alt="macOS" />
    <img src="https://img.shields.io/badge/Runtime-Built--in%20%2B%20Claude%20Code%20%2B%20Codex%20%2B%20Qoder%20%2B%20MCP-10B981?style=flat-square" alt="Runtime" />
    <img src="https://img.shields.io/badge/Harness-Seatbelt%20Sandbox%20%2B%20Eval%20Suite-7C3AED?style=flat-square" alt="Harness" />
    <img src="https://img.shields.io/badge/Hub-PostgreSQL%2016%20%2B%20SSE-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL Hub" />
    <img src="https://img.shields.io/badge/License-Open--Core-black?style=flat-square" alt="Open-Core License" />
  </p>
</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite macOS Engineering Space Preview" width="100%" />
</p>

---

## Why Kite?

Most AI coding tools trap developers in a solitary terminal chat where **requirements drift, context evaporates, AI grades its own homework, and teammates are completely disconnected**.

**Kite unifies Spec-Driven Engineering, a Deterministic Agent Harness, and Multi-Employee Collaboration into one calm macOS desktop workspace:**

- **Requirement-First Space + Quick Chat**: Every formal requirement gets a dedicated relay room with a versioned **Living Spec + AC Checklist** anchored beside it (auto-mirrored to `.kite/specs/<REQ>.md`). Need a quick task without ceremony? Switch to **Quick Chat** and promote to a formal requirement in one click.
- **Deterministic Harness (Zero Blind Trust)**: Code changes run inside isolated **Git Worktrees** and a **macOS Seatbelt OS-level write sandbox** (`/usr/bin/sandbox-exec`). Handoffs are gated by host-enforced **`.kite/verify.json`** commands and **`.kite/hooks.json`** lifecycle hooks — the host verifies tests and stamps real exit codes & touched files, never trusting AI self-reports.
- **Pluggable Multi-Runtime + Real MCP + Progressive Skills**: Mix built-in multi-model LLM profiles (Anthropic, OpenAI, DeepSeek, OpenRouter, Ollama, or zero-key Demo) with headless **Claude Code**, **Codex**, and **Qoder CN** CLIs per role, connected to real **stdio / HTTP MCP Servers** and progressive **`.kite/skills` / `~/.kite/skills` (`SKILL.md`)**.
- **PostgreSQL 16 Team Hub & Employee AI Digital Twins**: Connect a whole engineering team to a lightweight self-hosted **PostgreSQL 16 + SSE Hub** (`docker compose up -d`). When you `@colleague`, their **Employee AI Digital Twin** classifies intent first (quick Q&A vs. spec/code delegation vs. human-only approval) under 3-tier autonomy (`Off` / `Co-pilot` / `Autopilot`).

---

## How Kite Compares

| Dimension | Terminal Coding Agents (Claude Code / Codex) | AI IDEs (Cursor / Windsurf) | Traditional PM + IM (Linear + Slack) | **Kite** |
| :--- | :---: | :---: | :---: | :---: |
| **Requirement Living Spec + AC Checklist** | Manual | Manual | Disconnected from code | **First-class, versioned, synced to `.kite/specs/`** |
| **Multi-Role & Human-AI Relay** | Single agent | Single developer | Humans only | **Human colleagues + AI roles + Employee AI Twins** |
| **OS Sandbox + Host Verification Gate** | Varies | Limited | None | **macOS Seatbelt + `.kite/verify.json` + `.kite/hooks.json`** |
| **Pluggable Runtimes + Real MCP** | Single vendor | Built-in | None | **Native + Claude Code + Codex + Qoder CN + stdio/HTTP MCP** |
| **Git Worktree Isolation + Time-Travel** | Manual | Manual | None | **Auto Worktree, Git Checkpoints, 1-Click PR / Merge** |
| **Built-in Regression Eval Suite** | None | None | None | **`@relay-space/eval` micro-repo benchmark scorecard** |

---

## Core Capabilities

### 1. Kite v2.0 Harness-First Core (`@relay-space/core`)
- **macOS Seatbelt OS Sandbox** (`seatbelt-sandbox.ts`): Default OS-level write boundary via `/usr/bin/sandbox-exec` restricting writes strictly to the requirement's Git Worktree (blocks even `node -e` escape attempts).
- **Host-Enforced Deterministic Gate** (`harness-gate.ts`): Configure `.kite/verify.json` — `@Dev` cannot hand off to `@Reviewer` until the host runs every verification command and attaches tamper-proof `harnessAttestation` + `test_log` evidence.
- **Deterministic Lifecycle Hooks** (`hooks-runner.ts`): `.kite/hooks.json` supports `preToolUse`, `postToolUse`, and `preHandoff` scripts.
- **Plan-First Read/Write Lock**: Enforce read-only exploration until the agent calls `submit_plan` and a human approves.
- **3D Budget Loop, Mid-Run Streaming Steer & JSONL Resume**: Configurable `maxSteps / maxTokens / maxDurationMs` with graceful wrap-up, live mid-run human steering without killing runs, real USD cost accounting + 429/5xx retry & `fallbackModel`, and `.kite/traces/<runId>.jsonl` checkpoint resume.
- **Code Intelligence & Production Tool Kernel**: Relevance-ranked **Repo Map** symbol skeleton auto-injection, millisecond **write-time syntax diagnostics** on `write_file`/`edit_file`, `rg` (ripgrep) `grep_search`, atomic multi-block `edit_file` with rollback, `@path/to/file.ts#L10-50` context slice auto-injection, and `BackgroundSessionManager` with ANSI-clean localhost preview URL detection.
- **2-Tier Eval & Live Model Benchmark (`packages/eval`)**: Reproducible 8-task deterministic benchmarks (`pnpm eval -- --all`) plus `--live` real-LLM micro-repo bugfix benchmarking verified independently by host `.kite/verify.json` gates.

### 2. Multi-Runtime, Real MCP & Progressive Skills
- **Pluggable Runtimes**: Native Vercel AI SDK multi-model profiles + headless **Claude Code**, **Codex**, and **Qoder CN** CLI adapters per role.
- **Real MCP Client (`mcp-client.ts`)**: Full JSON-RPC 2.0 `stdio` & `HTTP/SSE` client with per-role tool whitelisting (`mcp__<server>__<tool>`), live connectivity test UI, and secret-safe prompt boundaries.
- **Progressive `SKILL.md` & Custom Subagents**: Auto-discovers workspace (`.kite/skills`, `.claude/skills`, `.agents/skills`) and user-global (`~/.kite/skills`, `~/.claude/skills`, `~/.agents/skills`) skills via index + on-demand `read_skill`, plus `.kite/agents/*.md` isolated subagents.
- **3-Tier Execution Permissions**: `Ask Every Time` / `Auto-Approve Safe` / `Full Access` with interactive in-chat `tool_approval_card` pausing both built-in tools and external CLIs.

### 3. macOS Liquid Glass Desktop, Direct Mode & Parallel Mission Control
- **First-Minute Speed & Ergonomics**: Defaults to **Direct Mode (`lite`)** with 1-step `⌘K` isolated Git Worktree launch, `@file / @role` fuzzy autocomplete, `/` skill slash menu, `⌘V` clipboard screenshot multimodal paste, Plan-First read-only lock, and 1-click JSONL checkpoint resume.
- **Parallel Worktrees & Local IDE Jump**: Live parallel mission status badges in sidebar, 1-click open worktree in local **Qoder / Trae / Cursor / VS Code / Terminal**, non-destructive `git merge-tree` conflict preflight, background dev server controls, host-attested `harnessAttestation` stamps, live USD cost telemetry, and 1-click `.kite/` starter templates.
- **Project Management & Online Auto-Updater**: Focus View, Drag-and-Drop Stage Kanban, Milestones & Release Notes export, Fix-Forward Production Bugs (`D1/D2`), Daily Standup summary, and 1-click GitHub Releases self-update.

### 4. Enterprise Light Hub, Owner-Machine Execution & Zero-Install Web Workbench (`@relay-space/server`)
- **PostgreSQL 16 + Owner-Machine Code Safety**: Run a shared company hub via `docker compose up -d`; **code modifications strictly execute on the baton holder's local machine** inside isolated worktrees while the Hub coordinates state, read-only reviews, and uploaded branch reports.
- **Zero-Install Browser Web Workbench (`GET /`)**: PMs, architects, and reviewers open `http://<hub-ip>:7878/` in any browser to co-edit Living Specs, answer clarifications, approve gates, and inspect branch diffs without installing a desktop app.
- **Enterprise Auth & Security**: Company invite code (`KITE_INVITE_CODE`) + `scrypt` salted password hashing + optional email domain whitelist + macOS Keychain (`safeStorage`) encrypted client sessions + real-time presence sync.
- **Employee AI Digital Twins**: Every employee on the Hub has a personal AI Twin (`off` | `copilot` | `autopilot`) that performs intent routing on `@mentions`, drafts specs/plans, and escalates approvals to the human owner.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["Kite macOS Desktop\n(Liquid Glass · Spec Editor · Auto-Updater)"] --> Core["@relay-space/core\n(Orchestrator · State Machine · Living Spec)"]
    Core --> Harness["v2.0 Harness Layer\n(Seatbelt Sandbox · Hooks · Verify Gate · Trace)"]
    Core --> Runtime["Multi-Runtime + MCP\n(Native SDK · Claude Code · Codex · Qoder · MCP)"]
    Runtime --> WT["Git Worktree + Tools\n(rg · Atomic Multi-Edit · Bg Sessions · PR/MR)"]
    UI -.->|"Team / Enterprise Mode"| Hub["Kite Light Hub (@relay-space/server)\n(PostgreSQL 16 · Auth · SSE · AI Digital Twins)"]
    Core -.-> Eval["@relay-space/eval\n(Micro-Repo Benchmark Scorecard)"]
```

---

## Quick Start

### Option A: Download macOS App (Fastest)
1. Download the latest `.dmg` from [GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest).
2. Drag `Kite.app` into `/Applications`.
3. For unsigned community builds, clear macOS quarantine once:
   ```bash
   xattr -cr /Applications/Kite.app
   ```
4. Future updates work automatically inside Kite via **Check for Updates**.

### Option B: Run from Source
```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install
pnpm test        # Run all 4 test suites (Core + Server + Eval + Desktop)
pnpm eval        # Run the Harness benchmark scorecard
pnpm dev         # Launch Kite macOS Desktop App (zero-key Demo mode ready)
```

### Option C: Self-Host the PostgreSQL 16 Team Hub & Zero-Install Web Workbench (Enterprise License)
```bash
docker compose up -d postgres
KITE_HOST=0.0.0.0 \
PORT=7878 \
KITE_COMPANY_NAME="Your Team" \
KITE_INVITE_CODE="TEAM-2026" \
KITE_DATABASE_URL="postgres://kite:kite_secret_2026@127.0.0.1:5433/kite" \
pnpm server
```
Once running, developers connect via the **Kite macOS Desktop App** (code executes locally on the baton holder's machine), while PMs, architects, and reviewers can open **`http://<hub-ip>:7878/`** directly in any browser with zero installation.

#### Team Hub Environment Variables (`@relay-space/server`)
| Variable | Default | Description |
| :--- | :--- | :--- |
| `KITE_HOST` | `127.0.0.1` | Bind address (`0.0.0.0` for LAN / container access) |
| `PORT` | `7878` | HTTP, SSE (`/api/events`), and Web Workbench (`/`) port |
| `KITE_DATABASE_URL` | *(empty)* | PostgreSQL connection URL (`DATABASE_URL` also supported); falls back to SQLite when unset |
| `KITE_DB_PATH` | `~/.kite-server/kite-hub.sqlite` | Local SQLite file path when PostgreSQL is not configured |
| `KITE_COMPANY_NAME` | `Kite 企业协同空间` | Organization name displayed in Desktop login & Web Workbench |
| `KITE_INVITE_CODE` | *(empty)* | Required invite passphrase for employee registration (`/api/auth/register`) |
| `KITE_ALLOWED_EMAIL_DOMAINS` | *(empty)* | Comma-separated allowed email domains (e.g. `company.com,corp.cn`) |
| `KITE_ADMIN_EMAILS` | *(empty)* | Comma-separated employee emails permitted to update Hub-wide model settings |
| `KITE_SERVER_TOKEN` | *(empty)* | Optional static service Bearer token for headless automation |
| `KITE_ALLOWED_ORIGINS` | *(empty)* | Extra cross-origin browser URLs allowed via CORS (same-origin `/` is permitted automatically) |
| `KITE_ALLOWED_HOSTS` | Loopback hosts | Allowed `Host` headers when mitigating DNS rebinding |
| `KITE_MIRRORS_DIR` | `<dbDir>/mirrors` | Directory for read-only bare clones of pushed requirement branches |
| `KITE_RUNNER_TTL_MS` | `90000` | Heartbeat expiration TTL (ms) for `/api/runners/register` nodes |
| `KITE_FEISHU_VERIFICATION_TOKEN` | _(empty)_ | Verification token for inbound `POST /api/webhooks/feishu` events & interactive Gate card callbacks |

#### Benchmark & Live Model Evaluation (`@relay-space/eval`)
```bash
pnpm eval                 # Core 5 deterministic Harness tasks
pnpm eval -- --all        # Extended 8-task suite (+ Repo Map, Auto-Diagnostics, Merge Preflight)
pnpm eval -- --live --provider anthropic --model claude-sonnet-4-20250514
```

To package a macOS `.app` / `.dmg` / `.zip` or publish a GitHub Release (see [docs/BUILD_AND_PACKAGE.md](./docs/BUILD_AND_PACKAGE.md)):
```bash
pnpm dist:mac
pnpm release:mac "Release notes"
```

---

## Open-Core License & Enterprise Deployment

Kite is **Open-Core** — **free for personal local desktop use and open-source co-creation**, while **private / on-premise enterprise deployment requires a commercial license**:

| Capability | Community (Personal Local) | Enterprise (Private Deployment · Paid) |
| :--- | :---: | :---: |
| macOS Desktop App, Quick Chat & Full Group Relay | Free | Included |
| v2.0 Harness (Seatbelt Sandbox, Hooks, Verify Gate, Eval) | Free | Included |
| Native Multi-Model + Claude Code / Codex / Qoder CLI + MCP | Free | Included |
| Living Spec, Subtasks, Checkpoints, PR/MR Sync & Auto-Update | Free | Included |
| **Private / On-Premise PostgreSQL Multi-Client Hub (`packages/server`)** | Not Permitted | **Commercial License** |
| **Employee AI Digital Twins & Distributed Team Runner Pool** | Not Permitted | **Commercial License** |
| **Enterprise Feishu / DingTalk / WeCom Bidirectional Gateway** | Not Permitted | **Commercial License** |
| **SSO / RBAC / Audit Compliance & Dedicated Support** | Not Permitted | **Commercial License** |

See [LICENSE](./LICENSE) and [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md) for details.

---

## When Should You Choose Kite? (Use Cases)

- **Open-source macOS GUI for Claude Code, Codex & Qoder CLI**: Run multiple coding CLIs side by side in isolated Git Worktrees with visual waterfall traces, 3-tier tool approval cards, and 1-click PR/MR delivery.
- **Spec-Driven Development (SDD) with Verifiable Evidence**: Keep a versioned Living Spec & AC checklist synced to `.kite/specs/<REQ>.md` and enforce real tests via `.kite/verify.json` host gates.
- **Production-Grade AI Agent Harness**: Combine macOS Seatbelt OS-level write sandboxing, Repo Map symbol indexing, write-time syntax diagnostics, `.kite/hooks.json` lifecycle scripts, real `stdio`/`HTTP` MCP tools, progressive `SKILL.md` loading, and `@relay-space/eval` regression & live benchmarks (**289+ automated tests passing**).
- **Multi-Employee AI Collaboration**: Connect product, engineering, and QA teammates on a self-hosted **PostgreSQL 16 Team Hub** with **Employee AI Digital Twins** that route `@mentions` into quick replies, spec/code drafts, or human approvals.

---

## Frequently Asked Questions (FAQ)

### What is Kite in one sentence?
**Kite** is an open-core macOS AI-Native engineering workspace that combines spec-driven Living Specs, a Seatbelt-sandboxed deterministic Agent Harness, pluggable Claude Code / Codex / Qoder / MCP runtimes, and a PostgreSQL 16 Team Hub with Employee AI Digital Twins.

### How does Kite prevent AI agents from breaking code or faking test results?
Every requirement runs in an isolated Git Worktree with an automatic **Git Checkpoint** before `@Dev` starts, shell writes are confined by **macOS Seatbelt (`/usr/bin/sandbox-exec`)**, and `.kite/verify.json` forces the host itself to run tests and stamp tamper-proof `harnessAttestation` before handoff.

### Does Kite work with my existing MCP servers and `SKILL.md` skills?
Yes. Kite ships a real JSON-RPC 2.0 **stdio / HTTP MCP Client** and progressively loads `SKILL.md` skills from both workspace directories (`.kite/skills`, `.claude/skills`, `.agents/skills`) and user-global directories (`~/.kite/skills`, `~/.claude/skills`, `~/.agents/skills`).

See the full bilingual Q&A in [docs/FAQ.md](./docs/FAQ.md) and the machine-readable summary in [llms.txt](./llms.txt).

---

## Contributing & Architecture Map

We warmly welcome contributors! `main` is protected — please fork, branch from `main`, verify with `pnpm typecheck && pnpm test && pnpm build`, and open a Pull Request.

- Read [docs/FEATURE_MAP.md](./docs/FEATURE_MAP.md) for the live 13-module architecture map and explicit gap tracker.
- Read [docs/ROADMAP.md](./docs/ROADMAP.md) for the `v0.2 → v1.0` product and architecture evolution roadmap.
- Read [CONTRIBUTING.md](./CONTRIBUTING.md) for contributor guidelines.

---

## Contact

For AI-native engineering workflow discussions, open-source co-creation, or **Enterprise Private Deployment licensing**:

- **GitHub**: [@zhouap88-png](https://github.com/zhouap88-png)
- **Issues**: [github.com/zhouap88-png/kite/issues](https://github.com/zhouap88-png/kite/issues)
- **Discussions**: [github.com/zhouap88-png/kite/discussions](https://github.com/zhouap88-png/kite/discussions)
- **Email / Enterprise Licensing**: [zhouap88@gmail.com](mailto:zhouap88@gmail.com)
