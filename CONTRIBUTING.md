# Contributing to Kite

Thank you for your interest in co-creating **Kite**! We strictly manage all code through **GitHub Pull Requests** and protect the `main` branch.

## Development Workflow

1. **Fork & Branch**: Never push directly to `main`. Create a feature/fix branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Install & Verify Locally**:
   ```bash
   pnpm install
   pnpm test
   pnpm typecheck
   pnpm build
   ```
3. **Run macOS Desktop Dev**:
   ```bash
   pnpm dev
   ```
4. **Keep Feature Map in Sync (Multi-Agent & Contributor Contract)**:
   - Whenever a PR **adds/removes a module**, **changes module boundaries**, or **modifies public interfaces** (exports, IPC channels, HTTP routes, CLI flags), you **MUST update [docs/FEATURE_MAP.md](./docs/FEATURE_MAP.md) in the same commit/PR** (keeping module-level granularity and refreshing the 3-category gap table). Purely internal implementation changes do not require updating the map.
5. **Open a Pull Request**:
   - Fill out the PR template (motivation, linked Issue, Acceptance Criteria & test evidence).
   - Ensure GitHub Actions CI (`build`, `typecheck`, `test`) passes.
   - Wait for maintainer review & approval before merging into `main`.

## Code of Conduct
- Keep discussions constructive, requirement-first, and focused on craft.
- Respect the Open-Core boundary defined in [LICENSE](./LICENSE) and [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md).
