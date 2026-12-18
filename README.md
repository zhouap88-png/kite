<div align="center">

<img src="./docs/assets/kite-logo.png" width="88" height="88" alt="Kite Logo" />

<h1>Kite</h1>

**The AI-Native Engineering Workspace & Deterministic Agent Harness for Teams.**

Kite brings the coding agents your team already uses — **Claude Code, Codex, Qoder, WorkBuddy**, and custom LLMs — into one shared engineering space.<br/>
Anchor work in a versioned **Living Spec**, run code on your own machine inside an **OS-level sandbox & isolated Git Worktree**,<br/>
gate every handoff on **host-verified test runs**, **fork conversations & worktrees** from any turn, clear blockers from one **Actionable Inbox**, and ship together via a self-hosted **PostgreSQL Hub + Employee AI Digital Twins**.

[![CI](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml/badge.svg)](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/zhouap88-png/kite?style=flat&color=0A70FA&label=macOS%20Release)](https://github.com/zhouap88-png/kite/releases/latest)
[![GitHub stars](https://img.shields.io/github/stars/zhouap88-png/kite?style=flat)](https://github.com/zhouap88-png/kite/stargazers)
[![Tests](https://img.shields.io/badge/Tests-343%20passed-10B981?style=flat)](./docs/CAPABILITIES.md)
[![Harness Eval](https://img.shields.io/badge/Harness%20Eval-8%2F8%20PASS-7C3AED?style=flat)](./packages/eval)
[![License](https://img.shields.io/badge/License-Open--Core-18181B?style=flat)](./LICENSE)

[Download macOS App](https://github.com/zhouap88-png/kite/releases/latest) · [Quick Start](#run-your-first-requirement-in-5-minutes) · [Capabilities](docs/CAPABILITIES.md) · [Architecture Map](docs/FEATURE_MAP.md) · [Vision](VISION.md) · [Self-Host Hub](#get-started) · [Eval Benchmark](#architecture--benchmark-suite) · [FAQ](docs/FAQ.md) · [Discussions](https://github.com/zhouap88-png/kite/discussions)

**English | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [llms.txt](llms.txt)**

</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite Engineering Workspace: Humans, AI Roles, and Employee Digital Twins shipping together under one Living Spec" width="100%" />
</p>

<p align="center">
  <sub><em>Let AI agents catch the wind — while keeping the spec, sandbox boundary, and verification line firmly in human hands.</em></sub>
</p>

---

## What is Kite?

You probably already have Claude Code, Codex, Qoder, and several LLM chats open at once. Each one lives in its own isolated terminal tab — close the window and the context evaporates; hand the task to a teammate and you explain the same background for the fourth time today. Worse, an agent confidently claims *"All tests pass!"* when it never ran the test suite at all.

**Kite puts your coding agents, your Living Specs, and your teammates into one shared workspace.**

Drop a rough idea into **Quick Chat**, or press `⌘K` to spin up an isolated Git Worktree on your own laptop. As work progresses, requirements stay anchored in a versioned **Living Spec & AC Checklist** mirrored to `.kite/specs/`. Agents run inside a **macOS Seatbelt OS write sandbox**, stream every tool call live, and cannot hand off until the Kite host itself executes your `.kite/verify.json` suite and stamps a tamper-proof attestation. Nobody re-explains context, and nothing ships without human sign-off on real evidence.

### When to Use Kite

Kite is a great fit when:

- **You refuse to trust AI self-grading** — you want shell writes confined to an OS-level sandbox and handoffs blocked until the host verifies real `typecheck / test` exit codes.
- **You mix multiple coding CLIs and LLMs** — Claude Code, Codex, Qoder CN, Anthropic, OpenAI, DeepSeek, or local Ollama — and want them collaborating on one shared spec instead of five disconnected windows.
- **You explore parallel approaches** — when a thread drifts or you want to race two designs, click **Fork from here** on any message turn to branch either the clean context or a brand-new Git Worktree carrying uncommitted edits.
- **A 3–50 person team ships together** — code must stay on each engineer's own machine, while specs, branch status, gates, and `@colleague` **Employee AI Digital Twins** sync through a lightweight self-hosted PostgreSQL Hub.

You probably don't need Kite if:

- You only want single-line inline Tab autocomplete inside an editor (Cursor, Windsurf, or Copilot fit better).
- You want a pure Gantt-chart tracker with zero connection to local Git repositories or coding agents.
- You prefer a closed, single-vendor cloud sandbox where code never touches your own machine.

| Dimension | Terminal Coding CLIs (Claude Code / Codex) | AI IDEs (Cursor / Windsurf) | Trackers + Chat (Linear + Slack/Lark) | **Kite** |
| :--- | :---: | :---: | :---: | :---: |
| **Spec & Code Alignment** | Evaporates when terminal closes | Single-player file focus | Disconnected from repo | **Versioned Living Spec + ACs mirrored to `.kite/specs/`** |
| **Multi-Tool & Team Relay** | Single agent per tab | Single developer | Humans only | **Multi-CLI + Human teammates + Employee AI Twins** |
| **Branching & Exploration** | Manual branch & re-prompting | Tied to one working folder | None | **1-click Fork from any message (context or isolated Worktree)** |
| **Sandbox & Proof of Work** | Varies by CLI | No host gate | None | **macOS Seatbelt sandbox + `.kite/verify.json` host attestation** |
| **Reproducible Eval Bar** | None built in | None built in | None | **Built-in `@relay-space/eval` deterministic & live scorecard** |

---

## Assemble a Human-AI Squad

*Claude Code, Codex, Qoder, custom models, and real teammates — don't pick one, wire them into the same room.*

<p align="center">
  <img src="./docs/assets/showcase-team-twins.svg" alt="Pluggable multi-runtime roster and Employee AI Digital Twin intent triage" width="100%" />
</p>

- **[Your Existing Coding CLIs & ACP v1 Agents](#supported-agent-runtimes--ecosystem) →** Auto-detects `WorkBuddy` / `CodeBuddy` (bidirectional `ACP v1` with live tool traces & native permission prompts), `Claude Code`, `Codex`, and `Qoder CN`, alongside custom Anthropic, OpenAI, DeepSeek, OpenRouter, and Ollama profiles.
- **[Role-Based Relay & Human-First Baton](docs/FEATURE_MAP.md) →** 1-click work modes (`Direct Code`, `Architecture`, `Clarify`, `Strict Review`), team-synced custom expert templates (`/api/actors`), and online-teammate priority at gate handoffs.
- **[Employee AI Digital Twins](docs/AI_NATIVE_COLLAB_MODEL_SPEC.md) →** On a Team Hub, every teammate gets a personal AI Twin (`Off` / `Co-pilot` / `Autopilot`) that triages `@mentions` into quick Q&A drafts, local worktree task dispatches, or human-only escalations.
- **[Deferred MCP Search & Multi-Source Skills](docs/FEATURE_MAP.md) →** Pooled JSON-RPC 2.0 `stdio` & `HTTP/SSE` MCP across global (`~/.kite/mcp.json`) and workspace scopes with automatic `tool_search` deferred loading (saving 70%+ schema tokens); 1-step native chat install (`upsert_skill` / `upsert_mcp_server`), Skill import/refresh from **folders, `.zip`, or GitHub/GitLab URLs**, and `/skill-name` turn-0 activation.
- **[Code Stays on the Owner's Machine](docs/FEATURE_MAP.md) →** The Team Hub coordinates state and read-only reviews; actual file edits execute strictly on the baton holder's own laptop.

---

## Turn Three Rough Sentences into a Spec, Branches & a PR

*Start light in Quick Chat, lock a Living Spec when it counts, and fork parallel universes from any turn.*

<p align="center">
  <img src="./docs/assets/showcase-spec-fork.svg" alt="Living Spec bi-directional sync and two-mode Conversation & Worktree Forking" width="100%" />
</p>

- **[Quick Chat, `⌘K` Direct Mode & Actionable Inbox](docs/FAQ.md) →** Ask ad-hoc codebase questions or install MCPs/Skills in zero-ceremony Quick Chat; clear pending tool approvals, gates, clarifications, and `@mentions` from one personal **Inbox**; or press `⌘K` to launch an isolated Git Worktree immediately.
- **[First-Class Living Spec & AC Checklist](docs/FEATURE_MAP.md) →** Versioned specs stay pinned beside chat and sync bi-directionally with `.kite/specs/<REQ>.md`. Promote any chat insight into an AC item or `.kite/memory.md` lesson in one click.
- **[Fork Conversation & Isolated Worktree](docs/FEATURE_MAP.md) →** Click **Fork from here** under any message turn (or in the room header) with two modes: **Fork in Current Folder** (clean context slice only) or **Fork into New Isolated Worktree** (creates a fresh branch and copies all uncommitted modified, untracked, and deleted files without touching the source directory).
- **[Multimodal Paste & Repo Map](docs/FEATURE_MAP.md) →** Paste screenshots directly via `⌘V`, reference exact slices via `@src/app.ts#L10-50`, and auto-inject relevance-ranked symbol skeletons.
- **[Local IDE Jump & 1-Click PR / MR](docs/FEATURE_MAP.md) →** Open any worktree in `Cursor`, `Qoder`, `Trae`, `VS Code`, or `Terminal`; preflight merge conflicts non-destructively via `git merge-tree`, and open GitHub PRs or zero-`glab` GitLab MRs in one click.

---

## See Every Step, Gate Every Handoff

*Which agent touched what? What did it actually run? What did it cost? Open the trace — and let the host verify the tests.*

<p align="center">
  <img src="./docs/assets/showcase-harness-gate.svg" alt="Waterfall execution trace, mid-run steering, macOS Seatbelt sandbox, and host verification gate" width="100%" />
</p>

- **[Host-Enforced Verification Gate (`.kite/verify.json`)](docs/HARNESS_UPGRADE_SPEC.md) →** Agents don't grade themselves. Before `@Dev` hands off, the Kite host executes your verification commands and localhost HTTP probes — blocking broken code immediately and stamping a tamper-proof `harnessAttestation` when green.
- **[macOS Seatbelt OS Sandbox & Outbound PII Redaction Vault](docs/FEATURE_MAP.md) →** Confines foreground commands and background sessions strictly to the requirement's Git Worktree via `/usr/bin/sandbox-exec`, while masking API keys, phone numbers, and checksum-verified IDs before cloud LLM calls (restoring raw secrets locally via `PiiRedactionVault`).
- **[Waterfall Trace, Prefix-Stable Cache & Mid-Run Steer](docs/FEATURE_MAP.md) →** Separates static system prompts from dynamic `<turn_context>` to preserve LLM Prefix KV-Caches; steer running agents mid-flight and inspect millisecond syntax diagnostics, `[Runtime Meter]`, and exact USD cost per run.
- **[Plan-First Lock & 3-Tier Permissions](docs/FEATURE_MAP.md) →** Require human plan approval before unlocking file writes, and choose `Ask Every Time`, `Auto-Approve Safe`, or `Full Access` (including native macOS approval sheets on remote-dispatched tasks).
- **[Git Time-Travel & JSONL Resume](docs/FEATURE_MAP.md) →** Automatic pre-run Git Checkpoints let you roll back a single file or the entire worktree, while `.kite/traces/<runId>.jsonl` enables 1-click checkpoint resume.

---

## Own the Entire Stack

*Your laptops, your PostgreSQL instance, your Git server — zero black-box lock-in and zero Kubernetes bloat.*

- **[1-Command Self-Hosted PostgreSQL Hub](#get-started) →** Spin up a team space with `docker compose up -d postgres` and an invite passphrase (`KITE_INVITE_CODE`); client sessions are encrypted in macOS Keychain (`safeStorage`).
- **[Zero-Install Browser Web Workbench (`GET /`)](docs/FEATURE_MAP.md) →** PMs, architects, and reviewers open `http://<hub-ip>:7878/` in any browser to co-edit Living Specs, answer clarifications, inspect branch status boards, and approve gates.
- **[Zero-Public-IP Feishu / Lark WebSocket & Webhook Cards](docs/FEATURE_MAP.md) →** Supports official Feishu `pbbp2` outbound WebSocket long connections (no public callback IP required), Webhook HMAC-SHA256, and OpenAPI cards with non-owner read-only tool ceilings in group chats.
- **[Focus Board, Milestones, Fix-Forward Bugs & Standups](docs/FEATURE_MAP.md) →** Track ball-in-court focus groups, drag-and-drop Kanban stages, export release notes, spawn linked production hotfixes (`D1 / D2`), and generate daily standups.
- **[Built-in OTA Auto-Updater](docs/BUILD_AND_PACKAGE.md) →** Update in one click directly from GitHub Releases inside the app.

---

## Get Started

- **macOS Desktop App (Free for Personal Use)** — Download the latest `.dmg` from **[GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest)** and launch right away (includes a zero-API-key Demo mode).
- **Self-Hosted Team Hub** — Run PostgreSQL 16 + `@relay-space/server` on any machine on your LAN or VPC so teammates and Employee AI Digital Twins collaborate in real time.
- **Zero-Install Web Workbench** — Once a Team Hub is running, open `http://<hub-host>:7878/` in any browser.

| | Local Desktop | Self-Hosted Team Hub (`@relay-space/server`) | Zero-Install Web Workbench (`GET /`) |
| :--- | :--- | :--- | :--- |
| **What it is** | Native macOS Liquid Glass app with embedded SQLite & full Harness | Lightweight Node HTTP + SSE + PostgreSQL 16 server on your infra | Browser UI served directly by your Team Hub |
| **Where data lives** | Locally in `~/.relay-space/` | Your own PostgreSQL 16 database | Your self-hosted PostgreSQL 16 database |
| **Where code runs** | Your Mac (isolated Git Worktree + Seatbelt sandbox) | **Strictly on the baton-holding engineer's Mac** (Hub is read-only) | Reviews live branch diffs & attestations uploaded from teammates' Macs |
| **Best for** | Solo builders & parallel multi-branch workflows | 3–50 person product & engineering teams requiring full code sovereignty | PMs, architects & reviewers joining without installing an app |

<details>
<summary><b>📦 macOS Installation Note (First Launch on Unsigned Community Builds)</b></summary>

<br/>

1. Download `Kite-x.x.x-arm64.dmg` from **[GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest)** and drag `Kite.app` to `/Applications`.
2. Clear macOS quarantine once in Terminal before first launch:
   ```bash
   xattr -cr /Applications/Kite.app
   ```
3. All future updates install automatically via **Check for Updates** in the sidebar.

</details>

<details>
<summary><b>🏢 Self-Host the PostgreSQL 16 Team Hub & Environment Variables</b></summary>

<br/>

```bash
docker compose up -d postgres

KITE_HOST=0.0.0.0 \
PORT=7878 \
KITE_COMPANY_NAME="Your Studio" \
KITE_INVITE_CODE="KITE-2026" \
KITE_DATABASE_URL="postgres://kite:kite_secret_2026@127.0.0.1:5433/kite" \
pnpm server
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `KITE_HOST` | `127.0.0.1` | Bind address (`0.0.0.0` for LAN / container access) |
| `PORT` | `7878` | HTTP REST, SSE (`/api/events`), and Web Workbench (`/`) port |
| `KITE_DATABASE_URL` | *(empty)* | PostgreSQL URL (`DATABASE_URL` also accepted); falls back to SQLite when unset |
| `KITE_COMPANY_NAME` | `Kite 企业协同空间` | Organization name shown in Desktop login & Web Workbench |
| `KITE_INVITE_CODE` | *(empty)* | Required invite passphrase for employee registration |
| `KITE_ALLOWED_EMAIL_DOMAINS` | *(empty)* | Comma-separated allowed email domains (e.g. `company.com,corp.cn`) |
| `KITE_ADMIN_EMAILS` | *(empty)* | Comma-separated emails permitted to edit Hub-wide model settings |
| `KITE_SERVER_TOKEN` | *(empty)* | Optional static Bearer token for headless CI/automation |
| `KITE_MIRRORS_DIR` | `<dbDir>/mirrors` | Directory for read-only bare clones of pushed requirement branches |
| `KITE_RUNNER_TTL_MS` | `90000` | Heartbeat TTL (ms) for `/api/runners/register` nodes |
| `KITE_FEISHU_VERIFICATION_TOKEN` | *(empty)* | Verification token for inbound `POST /api/webhooks/feishu` callbacks |

</details>

### Run Your First Requirement in 5 Minutes

**1. Pick a repository & connect an agent.** Open Kite and select your local Git repo from the bottom-left repository card. Bind `@Dev` to an installed CLI (`Claude Code`, `Codex`, or `Qoder CN`) in one click, or add an API key under **Settings → Models** (or explore immediately in zero-key Demo mode).

**2. Press `⌘K` and describe the task.** Type one sentence in `⌘K` and hit Enter — Kite creates an isolated `.relay-worktrees/<REQ>` branch and starts working. For larger features, choose Full Workflow so PM & Architect agents draft and lock a **Living Spec** first.

**3. Verify host evidence, Fork, or ship a PR.** Inspect the **`Host Attested (exit=0)`** stamp and structured diff, click **Fork from here** on any turn if you want to test an alternative path, or click **Create PR / Merge** right inside chat.

---

## Supported Agent Runtimes & Ecosystem

| Layer | Supported Engines & Integrations | Notes |
| :--- | :--- | :--- |
| **ACP v1 & Headless Coding CLIs** | `WorkBuddy` / `CodeBuddy` (`ACP v1`) · `Claude Code` (`claude`) · `OpenAI Codex` (`codex`) · `Qoder CN` (`qoderclicn`) | Bidirectional `ACP v1` streams inner tool traces & routes permission prompts to Kite; CLIs reuse existing logins |
| **Native Multi-Model SDK** | `Anthropic` · `OpenAI` · `DeepSeek` · `OpenRouter` · `Ollama` · **Any OpenAI-Compatible API** (Qwen, Kimi, SiliconFlow, vLLM) | Switch saved `ModelProfile` presets from the composer; 429/5xx backoff, `fallbackModel`, and `TencentDB-Agent-Memory` headers |
| **Tools, MCP & Skills** | `MCP` (global `~/.kite/mcp.json` + workspace, `tool_search` lazy load) · `SKILL.md` (folder/`.zip`/URL import & sync) · `.kite/agents/*.md` | 1-step chat install (`upsert_skill` / `upsert_mcp_server`), `/skill-name` turn-0 activation & `roles:` loadouts |
| **IDEs & Git Hosting** | `Cursor` · `Qoder` · `Trae` · `VS Code` · `Terminal` · `GitHub` (`gh`) · `GitLab` (`glab` or zero-CLI `git push -o merge_request.create`) | 1-click worktree launch in your favorite editor and 1-click PR/MR creation |

---

## Documentation

| I want to... | Start here |
| :--- | :--- |
| Audit every shipped capability & remaining gap in one page | **[Capabilities & Gap Audit (CAPABILITIES.md)](docs/CAPABILITIES.md)** |
| Understand the philosophy and why Kite exists | [Vision (VISION.md)](VISION.md) · [Landscape Research](docs/RESEARCH.md) |
| Walk through solo Direct Mode & team workflows | [User Journey Guide](docs/用户路径.md) · [Bilingual FAQ](docs/FAQ.md) |
| See all 13 subsystem boundaries & public interfaces in 30s | [Feature & Architecture Map (FEATURE_MAP.md)](docs/FEATURE_MAP.md) |
| Dive into the OS sandbox, host gates, hooks & evals | [v2.0 Harness Spec](docs/HARNESS_UPGRADE_SPEC.md) · [Roadmap](docs/ROADMAP.md) |
| Understand Hub read-only safety & Employee AI Twins | [AI-Native Collaboration Spec](docs/AI_NATIVE_COLLAB_MODEL_SPEC.md) |
| Build from source, package `.dmg`, or publish releases | [Build & Package Guide](docs/BUILD_AND_PACKAGE.md) · [Contributing](CONTRIBUTING.md) |
| Feed a clean project summary to an LLM or AI search | [llms.txt](llms.txt) |

---

## Architecture & Benchmark Suite

```
   macOS Desktop (Electron Liquid Glass)    Zero-Install Web UI (Browser)    Feishu / Lark Cards
                    │                                     │                           │
                    │ Local SQLite                        │ HTTPS + REST + SSE        │ Webhook / OpenAPI
                    ▼                                     ▼                           ▼
     ┌──────────────────────────────┐     ┌────────────────────────────────────────────────────┐
     │      @relay-space/core       │<───>│        Kite Team Hub (@relay-space/server)         │
     │ Orchestrator · Spec · Policy │     │  Invite Auth · Presence · Twin Triage · Mirrors    │
     └──────────────┬───────────────┘     └─────────────────────────┬──────────────────────────┘
                    │                                               │ Write-through
                    │ Dispatches coding runs to owner's Mac         ▼
                    ▼                                      ┌─────────────────┐
     ┌──────────────────────────────────────────────┐      │  PostgreSQL 16  │
     │ Owner-Machine Isolated Execution             │      └─────────────────┘
     │  • .relay-worktrees/<REQ> + Git Checkpoints  │
     │  • macOS Seatbelt OS Sandbox + Hooks         │
     │  • .kite/verify.json Host Verification Gate  │
     │  • Claude Code · Codex · Qoder · Native + MCP│
     └──────────────────────────────────────────────┘
```

| Package | Stack & Responsibility |
| :--- | :--- |
| `packages/core` | TypeScript domain kernel: relay state machine, Living Spec, Prefix-Stable compiler, Seatbelt sandbox, PII vault, `ACP v1` & deferred MCP search (**272 unit tests**) |
| `packages/desktop` | Electron 35 + React 19 + Tailwind v4 macOS workbench, Actionable Inbox, two-mode Conversation/Worktree Forking, 81-method IPC bridge & OTA updater (**44 component tests**) |
| `packages/server` | Dependency-light Node HTTP + SSE Hub, PostgreSQL 16 write-through store, `scrypt` auth, Feishu webhooks & zero-install Web Workbench (**24 integration tests**) |
| `packages/eval` | Deterministic 8-task micro-repo Harness benchmark & `--live` real-model repair scorecard (**8/8 tasks passing**) |

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install

pnpm dev              # Start macOS Desktop App in dev mode
pnpm test             # Run all 343 automated tests across 4 packages
pnpm eval -- --all    # Run the 8-task Harness deterministic benchmark scorecard
```

---

## Why "Kite"?

A kite without a string doesn't fly higher — the first gust sends it crashing down. What lets a kite climb steadily into high wind is the taut **line (Harness)** in your hand.

In the age of coding agents, compute is the wind, while **Living Specs, OS-level sandboxes, and host-verified gates** are the line. Small teams shouldn't be capped at small-team output — hold the line steady, and let your agents fly. Read more in **[VISION.md](VISION.md)**.

---

## License

Kite is **Open-Core**:

- **Free for personal local desktop use and open-source contributions** (including the full macOS app, v2.0 Harness, Conversation & Worktree Forking, multi-CLI/MCP support, and eval suite) — see [LICENSE](LICENSE).
- **Commercial license required for private / on-premise organizational deployment** of the multi-client Team Hub (`packages/server`), Employee AI Digital Twins, and enterprise IM gateways — see [COMMERCIAL_LICENSE.md](COMMERCIAL_LICENSE.md).

Questions, feedback, or enterprise licensing:
[GitHub Issues](https://github.com/zhouap88-png/kite/issues) · [Discussions](https://github.com/zhouap88-png/kite/discussions) · [zhouap88@gmail.com](mailto:zhouap88@gmail.com)
