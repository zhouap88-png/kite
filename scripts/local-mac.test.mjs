import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('local Mac packaging excludes signing credentials and cannot publish', {
  skip: process.platform === 'win32',
}, () => {
  const entry = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['dist:mac:local'];
  assert.equal(entry, 'bash scripts/build-mac-local.sh');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-build-test-'));
  try {
    const secretNames = ['CSC_NAME', 'CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID',
      'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_API_KEY', 'GH_TOKEN', 'GITHUB_TOKEN'];
    const stub = [
      '#!/bin/sh', 'set -e',
      'test "$CSC_IDENTITY_AUTO_DISCOVERY" = false',
      ...secretNames.map(name => 'test -z "$' + name + '"'),
      'echo "$*"',
    ];
    fs.writeFileSync(path.join(bin, 'pnpm'), stub.join('\n'), { mode: 0o700 });
    const output = execFileSync('/bin/bash', ['scripts/build-mac-local.sh'], {
      cwd: root, encoding: 'utf8', env: { HOME: bin, PATH: bin + ':/usr/bin:/bin',
        ...Object.fromEntries(secretNames.map(name => [name, 'ignored-test-value'])) },
    });
    assert.match(output, /^build\n--filter @relay-space\/desktop exec electron-builder --mac --arm64 --publish never /);
    assert.match(output, /-c\.afterPack=.*sign-local-app\.cjs/);
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

test('the local signing hook refuses an application outside its build folder', async () => {
  const { default: sign } = await import('../packages/desktop/scripts/sign-local-app.cjs');
  await assert.rejects(sign({ appOutDir: os.tmpdir() }), /dist-release/);
});
