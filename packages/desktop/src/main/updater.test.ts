// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { shell } from 'electron';
import { chooseReleaseAsset, KiteUpdater } from './updater';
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
