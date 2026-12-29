import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function scripts(relativePath) {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8')).scripts;
}

const root = scripts('../package.json');

for (const [entry, target] of [['dev', 'desktop'], ['server', 'server']]) {
  test(`pnpm ${entry} builds core before starting ${target} and stops if that build fails`, (t) => {
    // Use the host's package-script shell, with only a fake pnpm on PATH.
    const cwd = mkdtempSync(join(tmpdir(), 'kite startup '));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const windows = process.platform === 'win32';
    const stub = windows
      ? '@echo off\r\necho %*\r\nif "%~2"=="@relay-space/core" exit /b %BUILD_EXIT%\r\nexit /b 0\r\n'
      : '#!/bin/sh\necho "$*"\nif [ "$2" = "@relay-space/core" ]; then exit "$BUILD_EXIT"; fi\n';
    writeFileSync(join(cwd, windows ? 'pnpm.cmd' : 'pnpm'), stub, { mode: 0o700 });

    function run(exit) {
      const result = spawnSync(root[entry], {
        cwd, shell: true, windowsHide: true, encoding: 'utf8',
        env: { PATH: cwd, BUILD_EXIT: String(exit), ...(windows && { PATHEXT: '.CMD', SystemRoot: process.env.SystemRoot }) },
      });
      assert.ifError(result.error);
      return result;
    }

    const ok = run(0);
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(ok.stdout.trim().split(/\r?\n/), [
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
