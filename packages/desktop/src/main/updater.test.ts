// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shell } from 'electron';
import { chooseReleaseAsset, KiteUpdater, macBundlePath, MAC_SWAP } from './updater';
vi.mock('electron', () => ({
  app: { getVersion: () => '0.3.5', isPackaged: false },
  shell: { openExternal: vi.fn() },
}));

const base = 'https://github.com/zhouap88-png/kite/releases';
const mac = 'Kite-0.4.0-arm64-mac.zip';
const dmg = 'Kite-0.4.0-arm64.dmg';
const win = 'Kite-0.4.0-win-x64-setup.exe';
const portable = 'Kite-0.4.0-win-amd64.zip';
const assets = [portable, win, dmg, mac].map((name) => ({
  name, size: 1234, browser_download_url: base + '/download/v0.4.0/' + name,
}));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('picks an exact OS and architecture even when the Windows ZIP appears first', () => {
  expect(chooseReleaseAsset(assets, '0.4.0', 'win32', 'x64')?.name).toBe(win);
  expect(chooseReleaseAsset(assets, '0.4.0', 'darwin', 'arm64')?.name).toBe(mac);
  expect(chooseReleaseAsset(assets.slice(0, 3), '0.4.0', 'darwin', 'arm64')?.name).toBe(dmg);
  expect(chooseReleaseAsset(assets, '0.4.0', 'darwin', 'x64')).toBeNull();
  expect(chooseReleaseAsset(assets, '0.4.0', 'linux', 'x64')).toBeNull();
  expect(chooseReleaseAsset(assets.slice(2), '0.4.0', 'win32', 'x64')).toBeNull();
  expect(chooseReleaseAsset(assets, '0.5.0', 'win32', 'x64')).toBeNull();
});

it('rejects untrusted package URLs and unsafe filenames', () => {
  expect(chooseReleaseAsset([{ ...assets[1], browser_download_url: 'file:///other' }], '0.4.0', 'win32', 'x64')).toBeNull();
  expect(chooseReleaseAsset([{ ...assets[3], name: '../' + mac }], '0.4.0', 'darwin', 'arm64')).toBeNull();
});

it('opens the Windows installer link only after a click, without executing it', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ tag_name: 'v0.4.0', assets })));
  const updater = new KiteUpdater(() => {}, 'win32', 'x64');
  expect(await updater.checkForUpdates()).toMatchObject({ status: 'available', assetName: win });
  expect(shell.openExternal).not.toHaveBeenCalled();
  await updater.downloadAndInstall();
  expect(shell.openExternal).toHaveBeenCalledWith(base + '/download/v0.4.0/' + win);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('opens the release page if no matching installer is available', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    html_url: 'file:///unknown', tag_name: 'v0.4.0', assets: assets.slice(2),
  })));
  const updater = new KiteUpdater(() => {}, 'win32', 'x64');
  expect(await updater.checkForUpdates()).toMatchObject({ status: 'available', assetName: null });
  await updater.downloadAndInstall();
  expect(shell.openExternal).toHaveBeenCalledWith(base + '/tag/v0.4.0');
});

it('drops stale assets when an update disappears or a later check fails', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ tag_name: 'v0.4.0', assets }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ tag_name: 'v0.4.0', assets }))
    .mockRejectedValueOnce(new Error('offline')));
  const updater = new KiteUpdater(() => {}, 'win32', 'x64');
  await updater.checkForUpdates();
  expect(await updater.checkForUpdates()).toMatchObject({ status: 'up_to_date', downloadUrl: null, assetName: null });
  await updater.checkForUpdates();
  expect(await updater.checkForUpdates()).toMatchObject({ status: 'error', downloadUrl: null, assetName: null });
  await updater.downloadAndInstall();
  expect(shell.openExternal).not.toHaveBeenCalled();
});

it('only derives the running bundle from an exact Kite executable path', () => {
  expect(macBundlePath('/private/Foo.app/Kite.app/Contents/MacOS/Kite')).toBe('/private/Foo.app/Kite.app');
  expect(macBundlePath('/Applications/Renamed Kite.app/Contents/MacOS/Kite')).toBe('/Applications/Renamed Kite.app');
  expect(macBundlePath('/Applications/Foo.app/Contents/MacOS/Foo')).toBeNull();
  expect(macBundlePath('/Applications/Kite.app/bin/Kite')).toBeNull();
  expect(macBundlePath('Kite.app/Contents/MacOS/Kite')).toBeNull();
});

it.skipIf(process.platform === 'win32')('replaces only Kite, preserves old neighbors and rolls back if a move fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-updater-test-'));
  const current = path.join(root, 'My "$HOME" Kite.app');
  const neighbor = current + '.old';
  const stage = path.join(root, '.kite-update-stage');
  const apply = () => execFileSync('/bin/sh', ['-c', MAC_SWAP, 'kite', '99999999', current, stage, '/usr/bin/true'], {
    cwd: root, stdio: 'pipe', timeout: 4000,
  });
  try {
    fs.mkdirSync(current);
    fs.writeFileSync(path.join(current, 'version'), '1');
    fs.writeFileSync(neighbor, 'unrelated');
    fs.mkdirSync(stage);
    expect(apply).toThrow();
    expect(fs.readFileSync(path.join(current, 'version'), 'utf8')).toBe('1');
    fs.mkdirSync(path.join(stage, 'Kite.app'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'Kite.app', 'version'), '2');
    apply();
    expect(fs.readFileSync(path.join(current, 'version'), 'utf8')).toBe('2');
    expect(fs.readFileSync(neighbor, 'utf8')).toBe('unrelated');
    expect(fs.existsSync(stage)).toBe(false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
