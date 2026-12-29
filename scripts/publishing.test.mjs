import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('the required CI check verifies the user-facing demo and the public entry points', () => {
  const ci = read('.github/workflows/ci.yml');
  for (const command of [
    'pnpm install --frozen-lockfile', 'pnpm build', 'pnpm typecheck', 'pnpm test',
    'pnpm run demo', 'node --test scripts/*.test.mjs', 'pnpm eval -- --all',
  ]) assert.ok(ci.includes('run: ' + command), 'Missing CI step: ' + command);
  assert.match(ci, /^  verify:$/m);
});

test('Pages publishes only the static site and cannot be triggered by pull requests', () => {
  const pages = read('.github/workflows/pages.yml');
  assert.match(pages, /github\.ref == 'refs\/heads\/main'/);
  assert.match(pages, /uses: actions\/upload-pages-artifact@[0-9a-f]{40}/);
  assert.match(pages, /^ +path: site$/m);
  assert.match(pages, /uses: actions\/deploy-pages@[0-9a-f]{40}/);
  assert.doesNotMatch(pages, /pull_request|contents: write|secrets\./);
});

test('the shipped macOS package identifies Kite and uses production release versions', () => {
  const pkg = JSON.parse(read('packages/desktop/package.json'));
  assert.match(pkg.description, /Kite/);
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.private, true);
});
