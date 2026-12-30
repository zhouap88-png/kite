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

test('Windows users can reach setup, ZIP, checksums and build instructions in the current release', () => {
  const version = JSON.parse(read('packages/desktop/package.json')).version;
  const prefix = 'https://github.com/zhouap88-png/kite/releases/download/v' + version + '/';
  const files = ['Kite-' + version + '-win-x64-setup.exe', 'Kite-' + version + '-win-amd64.zip', 'SHA256SUMS.txt'];
  for (const name of ['README.md', 'README.zh-CN.md', 'README.ja.md']) {
    const text = read(name);
    assert.match(text.split('\n').slice(0, 15).join('\n'), /Windows x64/);
    assert.ok(text.includes('docs/WINDOWS.md'), name);
    assert.ok(text.includes('Ctrl+K'), name);
  }
  for (const name of ['site/index.html', 'docs/WINDOWS.md']) {
    const text = read(name);
    for (const file of files) assert.ok(text.includes(prefix + file), name + ' missing ' + file);
  }
  for (const term of ['cmd.exe', 'Get-FileHash', 'pnpm dist:win', 'Git for Windows', 'pnpm --filter "@relay-space/core" exec vitest', 'Kite.exe', 'Seatbelt']) {
    assert.ok(read('docs/WINDOWS.md').includes(term), term);
  }
});

test('the one-click installer uses the Kite name and protects unrelated folders', () => {
  const config = read('packages/desktop/electron-builder.yml');
  assert.match(config, /nsis:\n  include: kite-windows\.nsh\n/);
  const script = read('packages/desktop/resources/kite-windows.nsh');
  assert.match(script, /!define \/redef APP_FILENAME "\$\{PRODUCT_FILENAME\}"/);
  assert.match(script, /!macro customInit/);
  assert.ok(script.includes('$INSTDIR != $perUserInstallationFolder'));
  assert.ok(script.includes('IfFileExists "$INSTDIR\\*.*"'));
  assert.match(script, /SetErrorLevel [1-9]\d*\s+Abort/);
});

test('the guide shows the Windows build and names the environment actually tested', () => {
  const guide = read('docs/WINDOWS.md');
  for (const state of ['reject', 'pass', 'unverified', 'invalid']) {
    const src = 'assets/kite-windows-' + state + '.png';
    assert.ok(guide.includes('(' + src + ')'), state);
    const panel = readFileSync(new URL('../docs/' + src, import.meta.url));
    assert.equal(panel.toString('ascii', 1, 4), 'PNG');
    assert.ok(panel.readUInt32BE(16) >= 300 && panel.readUInt32BE(20) >= 70, state);
  }
  assert.match(guide, /!\[.*Windows.*exit 1.*\]\(assets\/kite-windows.png\)/);
  const compact = 'assets/kite-windows-compact.png';
  assert.ok(guide.includes('](' + compact + ')'), 'show the installed compact task window');
  const screen = readFileSync(new URL('../docs/' + compact, import.meta.url));
  assert.equal(screen.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.deepEqual([screen.readUInt32BE(16), screen.readUInt32BE(20)], [1008, 689]);
  assert.match(guide, /Windows Server 2022.*Desktop Experience/);
  const image = readFileSync(new URL('../docs/assets/kite-windows.png', import.meta.url));
  assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(image.readUInt32BE(16) >= 940 && image.readUInt32BE(20) >= 600);
});
