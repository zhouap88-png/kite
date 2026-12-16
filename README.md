<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>Requirement-First, Group-Relay AI Engineering Space for macOS</strong></p>

  <p>
    <a href="./README.md"><strong>English</strong></a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md">日本語</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-1D1D1F?style=flat-square&logo=apple" alt="macOS" />
    <img src="https://img.shields.io/badge/License-Open--Core-0A70FA?style=flat-square" alt="Open-Core License" />
    <img src="https://img.shields.io/badge/Runtime-Built--in%20%2B%20Claude%20Code%20%2B%20Codex-10B981?style=flat-square" alt="Runtime" />
    <img src="https://img.shields.io/badge/PRs-Welcome-black?style=flat-square" alt="PRs Welcome" />
  </p>
</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite macOS Requirement Room Preview" width="100%" />
</p>

---

## Why Kite?

Most AI coding tools trap you in a solitary terminal chat where context evaporates, specs live in separate docs, and nobody holds the AI accountable for real verification.

**Kite makes the Requirement a first-class citizen**:
- Every requirement is a calm, Muse-inspired **Group Relay Room** where **real humans** (PMs, engineers, reviewers) and **customizable AI roles** pass the baton together.
- A live, versioned **Living Spec + AC Checklist** stays anchored beside the group (with rendered Markdown, raw `.kite/specs/<REQ>.md` source editing, and fullscreen split view).
- Code changes run inside isolated **Git Worktrees** with automatic **Git Checkpoints**, **First-Class Verification Evidences**, **Intent-Tiered Workflows (Lite vs. Full)**, and **Fix-Forward Production Bug Hotfixes**.

---

## Product Walkthrough & Demo Video

> **Demo Video (30s Walkthrough)**
>
> *Upload a screen recording directly to GitHub Releases or drag-and-drop an `.mp4` / `.gif` into this section to showcase Kite's live group relay.*
>
> **What the demo covers:**
> 1. Creating a requirement with automatic **Lite vs. Full** intent routing + **Cross-Requirement Memory Recall**
> 2. Interactive **Clarification Cards** → locking **Living Spec & AC Checklist**
> 3. **Human + AI Group Relay** (`@PM` → `@Arch` → `@Dev` in isolated Worktree → `@Reviewer` attaching real test evidence)
> 4. **Project Focus View**, **Milestones & Release Notes**, **Fix-Forward Production Bug (`D1`)**, and **`⌘K` Command Palette**

---

## Core Capabilities

| Pillar | What Kite Does |
| :--- | :--- |
| **Requirement-First Living Spec** | Rendered Markdown + Raw Source + Fullscreen Split Editor, auto-synced to `.kite/specs/<REQ>.md`, one-click Spec & Delivery Report `.md` download. |
| **Human + AI Group Relay** | Decoupled Roles & Actors — any role can be an **AI Agent** or a **Real Human** (with live Online/Offline presence dots and native macOS `@mention` notifications). |
| **Intent-Tiered Workflow** | Small tweaks (`Lite`) skip heavy ceremony and go straight to `@Dev`; complex features (`Full`) run `Clarify → G1 → Design/Subtasks → G2 → Build → Verify → G3 → Done`. |
| **Dual-Engine Agent Runtime** | Built-in **Requirement-Native Runtime** (Anthropic, OpenAI, DeepSeek, OpenRouter, Ollama, zero-key Demo mode) + pluggable **Claude Code CLI** / **Codex CLI** per role, isolated `spawn_subagent`, `.kite/skills/*.md` & `.kite/memory.md`, and dangerous command blocking. |
| **First-Class Evidence & Safety** | Attach real test logs / API snapshots directly to AC items; auto **Git Checkpoints** before every `@Dev` run for one-click time-travel rollback; one-click `gh`/`glab` PR creation & review comment sync. |
| **Complete Project Management** | **Ball-in-Court Focus View**, Drag-and-Drop **Stage Kanban**, **Milestones & Release Notes**, **Fix-Forward Production Bugs (`D1/D2`)**, Member Workload, and **Proactive AI Daily Standup**. |

---

## Architecture Overview

```mermaid
flowchart LR
    UI["Kite macOS Desktop\n(Muse Light Vibrancy · ⌘K · Spec Editor)"] --> Core["@relay-space/core\n(State Machine · Baton · Brigade Subtasks · SQLite)"]
    Core --> Runtime["Dual-Engine Agent Runtime\n(Built-in Native + Claude Code / Codex + Subagent)"]
    Runtime --> WT["Git Worktree Sandbox\n(Checkpoints · Tool Policy · gh/glab PR)"]
    UI -.->|"Enterprise License"| Hub["Kite Sync Hub (@relay-space/server)\n(Multi-Client SSE · Runner Pool · Feishu Bridge)"]
```

---

## Quick Start (Personal Local macOS Desktop)

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install
pnpm test    # Run core engine & runtime verification tests
pnpm dev     # Launch Kite macOS Desktop App (zero-key Demo mode ready!)
```

To package a macOS `.app` / `.dmg` / `.zip` (see [docs/BUILD_AND_PACKAGE.md](./docs/BUILD_AND_PACKAGE.md) for mirror acceleration, unsigned local builds & troubleshooting):
```bash
pnpm dist:mac
```

---

## Open-Core License & Enterprise Private Deployment

Kite is **Open-Core** — **free for personal local desktop use and open-source co-creation**, while **private / on-premise enterprise deployment is commercial and paid**:

| Capability | Community (Personal Local) | Enterprise (Private Deployment · Paid) |
| :--- | :---: | :---: |
| macOS Desktop App & Full Group Relay | Free | Included |
| Built-in Runtime + Claude Code / Codex CLI | Free | Included |
| Living Spec, Subtasks, Checkpoints, PR Sync | Free | Included |
| **On-Premise / Private Multi-Client Sync Hub (`packages/server`)** | Not Permitted | **Commercial License** |
| **Shared Enterprise Runner Pool & Container Sandbox** | Not Permitted | **Commercial License** |
| **Enterprise Feishu / DingTalk / WeCom Bidirectional Gateway** | Not Permitted | **Commercial License** |
| **SSO / RBAC / Audit Compliance & Dedicated Support** | Not Permitted | **Commercial License** |

See [LICENSE](./LICENSE) and [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md) for full details.

---

## Co-Creating with Us (Strict GitHub Workflow)

We warmly welcome contributors! All changes are strictly managed on GitHub with a **protected `main` branch**:
- Fork the repository and create a branch from `main`
- Run `pnpm build && pnpm typecheck && pnpm test`
- Open a Pull Request (CI checks and maintainer approval are required before merge)

Read [CONTRIBUTING.md](./CONTRIBUTING.md) to get started.

---

## Contact Me

Have ideas, want to co-create, or interested in **Enterprise Private Deployment**? Reach out directly:

- **GitHub**: [@zhouap88-png](https://github.com/zhouap88-png)
- **Issues & Feature Requests**: [github.com/zhouap88-png/kite/issues](https://github.com/zhouap88-png/kite/issues)
- **Discussions**: [github.com/zhouap88-png/kite/discussions](https://github.com/zhouap88-png/kite/discussions)
- **Email / Business**: [zhouap88@gmail.com](mailto:zhouap88@gmail.com)
