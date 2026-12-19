<div align="center">

<img src="./docs/assets/kite-logo.png" width="88" height="88" alt="Kite" />

# Vision

**Let AI agents soar at full speed — while keeping direction, boundaries, and verification firmly in human hands.**

**English | [简体中文](VISION.zh-CN.md)**

</div>

---

## Why "Kite"?

A kite without a string doesn't fly higher — the first gust of wind sends it spiraling out of control.

What lets a kite climb steadily into the sky is the taut **line (Harness)** in your hand. That line isn't there to cage it; it provides the tension, boundary, and feedback loop that turn raw wind into controlled lift.

Software engineering is at that exact inflection point today.

Every developer now runs Claude Code, Codex, Qoder, and multiple LLMs across half a dozen terminal tabs. Code generation speed has grown 10x, yet shipping real software often feels more chaotic than before:

- **Context shatters across private terminal windows**: close a tab and the reasoning vanishes; hand a task to a teammate and you explain the same background for the fourth time today.
- **Requirements drift mid-flight**: thirty chat turns later, nobody agrees on the exact scope or acceptance criteria anymore.
- **Agents grade their own homework**: an agent confidently declares *"All tests pass!"* without running the suite — or worse, weakens a test just to turn it green.
- **Multiplayer collaboration breaks down**: the more solo agents a team adopts, the harder it gets for humans to stay aligned.

We built **Kite** to be the taut line connecting **human intent, shared team specs, and multi-agent compute**.

---

## What That Looks Like in Daily Engineering

We are not building an opaque, human-free "autonomous software factory." We are building the workspace where **humans and AI agents ship together as an accountable, high-leverage team**:

### 1. Ideas Grow into Living Contracts, Not Lost Chat Scrollback

Work can start as lightly as a quick question, a pasted error screenshot, or three rough sentences in chat.

When it matters enough to ship, it crystallizes into a versioned **Living Spec & AC Checklist** anchored right beside the conversation and mirrored to `.kite/specs/` inside Git. Unresolved questions become explicit open items; key chat conclusions promote to acceptance criteria in one click. And whenever a conversation drifts or you want to compare two architectural paths side by side, you can **Fork** from any message turn into an isolated Git Worktree — carrying uncommitted edits along without touching the original folder.

### 2. Code Stays on Your Machine; Trust Comes from Host-Verified Evidence

In Kite, *"done"* is never an AI's unverified claim.

Code changes execute strictly on the baton holder's own machine inside an **isolated Git Worktree** and a **macOS Seatbelt OS-level write sandbox**. Before an agent can hand off its work, the Kite host itself executes your `.kite/verify.json` verification suite. If typecheck or tests fail, the handoff is blocked on the spot for self-healing; when they pass, the host stamps a tamper-proof **`harnessAttestation`** with real exit codes and diff evidence. Humans don't babysit terminal streams — they review evidence at clear gates and make the call.

### 3. Every Teammate Has a Thoughtful Employee AI Digital Twin

On a team's self-hosted PostgreSQL Hub, `@mentioning` a colleague no longer shatters their deep-work focus.

Their **Employee AI Digital Twin** triages intent first: answering routine status or codebase questions in Co-pilot mode, dispatching well-scoped coding tasks with full Living Spec context to their local machine's worktree, and escalating architectural trade-offs or production decisions directly to the human owner.

---

## Where We Start Today

Ambition needs a sharp, honest wedge. Today, Kite is laser-focused on being **the AI-Native Engineering Workspace for 1–50 person product & engineering teams**:

- **A rock-solid deterministic Harness underneath**: Git Worktrees, macOS Seatbelt sandboxing, lifecycle hooks, host verification gates, Repo Map indexing, millisecond write-time syntax diagnostics, and the `@relay-space/eval` benchmark scorecard out of the box.
- **Zero vendor lock-in across your existing stack**: run Claude Code, Codex, Qoder CN, custom OpenAI/Anthropic/DeepSeek/Ollama models, real stdio/HTTP MCP servers, and `SKILL.md` skills in one shared room.
- **Lightweight self-hosted multiplayer**: one PostgreSQL container plus your team's own laptops — zero Kubernetes complexity, full data and code sovereignty.

Small teams shouldn't be limited to small-team output. Hold the line steady, and let the kite catch the wind.

---

## Where We Are Now

This document describes why Kite exists, not vaporware. Every capability shipped today — backed by **343 automated tests and an 8/8 Harness Eval scorecard** — is documented in **[README.md](README.md)**, **[docs/CAPABILITIES.md](docs/CAPABILITIES.md)**, and **[docs/FEATURE_MAP.md](docs/FEATURE_MAP.md)**.
