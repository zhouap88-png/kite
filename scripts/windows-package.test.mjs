import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('the local Windows entry builds before packaging and never auto-publishes', () => {
  const entry = JSON.parse(read('package.json')).scripts['dist:win'];
  assert.match(entry, /^pnpm build && .*electron-builder --win --x64 --publish never$/);
});

test('ships x64 per-user setup and an unpacked ZIP distinct from the old Mac updater', () => {
  const config = read('packages/desktop/electron-builder.yml');
  const section = (name) => config.split('\n' + name + ':\n')[1]?.split(/\n\S/)[0] ?? '';
  const win = section('win');
  const installer = section('nsis');
  assert.match(win, /- nsis\b/);
  assert.match(win, /- zip\b/);
  // Kite <= 0.3.5 on Intel looked for any ZIP containing "x64".
  assert.match(win, /Kite-\$\{version\}-win-amd64\.zip/);
  assert.match(installer, /Kite-\$\{version\}-win-x64-setup\.exe/);
  assert.match(installer, /perMachine: false/);
  assert.match(installer, /deleteAppDataOnUninstall: false/);
  assert.match(config, /LICENSE\.kite\.txt/);
  assert.match(section('mac'), /- dmg\b/);
  assert.match(section('mac'), /- zip\b/);
});
