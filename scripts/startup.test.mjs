import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function scripts(relativePath) {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8')).scripts;
}

const root = scripts('../package.json');

for (const [entry, target] of [['dev', 'desktop'], ['server', 'server']]) {
  test(`pnpm ${entry} builds core before starting ${target} and stops if that build fails`, () => {
    // Exercise the script's control flow without starting Electron or opening a port.
    const command = `
      pnpm() {
        echo "$*"
        if [ "$2" = "@relay-space/core" ]; then return "$BUILD_EXIT"; fi
      }
      ${root[entry]}
    `;
    const run = (exit) => spawnSync('/bin/sh', ['-c', command], {
      encoding: 'utf8', env: { BUILD_EXIT: String(exit), PATH: '' },
    });

    const ok = run(0);
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(ok.stdout.trim().split('\n'), [
      '--filter @relay-space/core build',
      `--filter @relay-space/${target} dev`,
    ]);

    const failed = run(1);
    assert.equal(failed.status, 1, failed.stderr);
    assert.equal(failed.stdout.trim(), '--filter @relay-space/core build');
  });
}

test('the server suite discovers all test files, including pm-routes.test.mjs', () => {
  const server = scripts('../packages/server/package.json');
  assert.match(server.test, /\bnode --test\s*$/);
});
