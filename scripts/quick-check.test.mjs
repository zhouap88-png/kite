import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildQuickCheck } from '../packages/desktop/scripts/build-check.mjs';

const read = (name) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('the builder can be imported by a script on standard input', () => {
  const entry = new URL('../packages/desktop/scripts/build-check.mjs', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: 'import { buildQuickCheck } from ' + JSON.stringify(entry) + '; console.log(typeof buildQuickCheck);',
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'function');
});

test('the standalone file is reproducible and contains the real gate with no npm imports', async () => {
  const source = await buildQuickCheck();
  assert.equal(await buildQuickCheck(), source);
  assert.ok(source.includes(read('LICENSE').trim().replaceAll('\r\n', '\n')));
  assert.ok(source.includes('runHarnessVerificationGate'));
  assert.doesNotMatch(source, /\bfetch\(|node:(?:net|dns|http|https)|\bimport\s*\(|\brequire\(/);
  assert.ok(Buffer.byteLength(source) < 32 * 1024);
});

test('the standalone check works in a clean folder, ignores caller Git settings and removes only its fixture', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kite check 项目 & '));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const temp = path.join(cwd, 'temporary');
  fs.mkdirSync(temp);
  const file = path.join(cwd, 'kite-check.mjs');
  fs.writeFileSync(file, await buildQuickCheck());
  fs.writeFileSync(path.join(cwd, 'val.txt'), 'untouched');
  const env = {
    ...process.env,
    GIT_DIR: path.join(cwd, 'must-not-exist'),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'commit.gpgsign',
    GIT_CONFIG_VALUE_0: 'true',
    TMPDIR: temp, TMP: temp, TEMP: temp,
  };
  const run = (args, opts = {}) =>
    spawnSync(process.execPath, [file, ...args], { cwd, env, encoding: 'utf8', timeout: 60_000, ...opts });
  const result = run([]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /BLOCKED.*val\.txt = 0.*node check\.mjs.*exit 1/);
  assert.match(result.stdout, /PASSED.*val\.txt = 42.*node check\.mjs.*exit 0/);
  assert.match(result.stdout, /Changed file.*val\.txt/);
  assert.match(result.stdout, /UNVERIFIED.*no checks/);
  assert.match(result.stdout, /INVALID.*verify\.json/);
  assert.equal((result.stdout.match(/PASSED/g) ?? []).length, 1);
  assert.deepEqual(fs.readdirSync(temp), []);
  assert.deepEqual(fs.readdirSync(cwd).sort(), ['kite-check.mjs', 'temporary', 'val.txt']);
  assert.equal(fs.readFileSync(path.join(cwd, 'val.txt'), 'utf8'), 'untouched');
  const extra = run(['--repo', '.']);
  assert.notEqual(extra.status, 0);
  assert.match(extra.stderr, /Usage/);
  assert.doesNotMatch(extra.stdout, /PASSED/);
  const noGit = run([], { env: { ...env, PATH: temp } });
  assert.notEqual(noGit.status, 0);
  assert.match(noGit.stderr, /Git/);
  assert.doesNotMatch(noGit.stdout, /PASSED/);
  assert.deepEqual(fs.readdirSync(temp), []);
});

test('readers can review the sample and verify the same release across languages', () => {
  const version = JSON.parse(read('packages/desktop/package.json')).version;
  const release = 'https://github.com/zhouap88-png/kite/releases/download/v' + version + '/';
  for (const name of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'site/index.html', 'llms.txt']) {
    const text = read(name);
    assert.ok(text.includes(release + 'kite-check.mjs'), name);
    assert.ok(text.includes(release + 'SHA256SUMS.txt'), name);
    assert.ok(text.includes('node kite-check.mjs'), name);
    assert.ok(text.includes('scripts/quick-check.mjs'), name);
  }
});
