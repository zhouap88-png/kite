# Contributing to Kite

A useful first contribution is a small example that shows a handoff behaving differently from what you expected. Open an [issue](https://github.com/zhouap88-png/kite/issues) with the OS, Kite version, runtime, expected result and actual output. Remove credentials, proprietary code and private paths.

## Reproduce a handoff

From a fresh clone, with Git, Node.js 22.12+ and pnpm 10, try the scripted example. It runs a real check in a temporary Git repository and needs no API key.

```bash
pnpm --filter "@relay-space/eval..." install --frozen-lockfile
pnpm run demo
```

The first attempt should be blocked. The second should reach review after the script fixes the input. For the setup behind the example, see [the evaluation tasks](packages/eval/src/tasks.ts).

## Change the code

1. Start a branch from up-to-date `main` on your fork. The upstream `main` branch is protected.
2. Install all workspaces with `pnpm install --frozen-lockfile`. Run `pnpm --filter @relay-space/core build` before working directly in another package.
3. Add a focused regression test, confirm it fails, then make the change. On macOS or Windows use `pnpm dev` to inspect the desktop app. See the [build guide](docs/BUILD_AND_PACKAGE.md) if Electron is missing.
4. When adding or removing modules, changing their boundaries or changing exports, IPC, routes or CLI options, update [the feature map](docs/FEATURE_MAP.md) in the same PR. Keep its three categories of gaps in sync.
5. Run the checks below. Include results for each affected desktop platform. The Linux CI job cannot exercise native Windows or macOS behavior. See [Windows packaging and targeted tests](docs/WINDOWS.md#build-from-source).

```bash
pnpm build
pnpm typecheck
pnpm test
pnpm run eval -- --all
pnpm run demo
node --test scripts/*.test.mjs
```

## Open a pull request

Explain the problem, link any related issue and include commands with results. For changes to the interface, attach a screenshot or recording with sample data. Wait for [CI](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml) and maintainer review.

Keep feedback specific to the work and respectful of other contributors. Read the [license](LICENSE) and [commercial deployment terms](COMMERCIAL_LICENSE.md) before contributing or deploying.
