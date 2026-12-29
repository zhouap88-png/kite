import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { app, shell } from 'electron';

const execFileAsync = promisify(execFile);

const GITHUB_REPO = process.env.KITE_RELEASE_REPO || 'zhouap88-png/kite';

export interface UpdateState {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'up_to_date'
    | 'downloading'
    | 'installing'
    | 'error';
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string;
  releaseUrl: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  progress: number; // 0..100
  error: string | null;
  checkedAt: number | null;
}

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  digest?: string;
}

const RELEASES = 'https://github.com/' + GITHUB_REPO + '/releases';

export function chooseReleaseAsset(
  assets: GitHubReleaseAsset[], version: string, platform: NodeJS.Platform, arch: string
): GitHubReleaseAsset | null {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !['arm64', 'x64'].includes(arch)) return null;
  const prefix = 'Kite-' + version + '-';
  const names = platform === 'win32'
    ? [prefix + 'win-' + arch + '-setup.exe']
    : platform === 'darwin'
      ? [prefix + arch + '-mac.zip', prefix + arch + '.dmg']
      : [];
  for (const name of names) {
    const expected = RELEASES + '/download/v' + version + '/' + name;
    const match = assets.find((item) => item.name === name && item.browser_download_url === expected);
    if (match) return match;
  }
  return null;
}

interface GitHubReleaseResponse {
  tag_name: string;
  name?: string;
  body?: string;
  html_url: string;
  assets?: GitHubReleaseAsset[];
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function macBundlePath(executable: string): string | null {
  const suffix = '/Contents/MacOS/Kite';
  if (!executable.startsWith('/') || !executable.endsWith('.app' + suffix)) return null;
  return executable.slice(0, -suffix.length);
}

// Pass paths as arguments. On rollback failure leave the previous bundle
// inside the private staging directory for recovery.
export const MAC_SWAP = `
set -eu
while kill -0 "$1" 2>/dev/null; do /bin/sleep 0.2; done
/bin/mv "$2" "$3/previous.app"
if [ ! -e "$2" ] && /bin/mv "$3/Kite.app" "$2"; then
  "$4" "$2"
  /bin/rm -rf "$3"
else
  if [ ! -e "$2" ]; then
    /bin/mv "$3/previous.app" "$2"
    "$4" "$2"
    /bin/rm -rf "$3"
  fi
  exit 1
fi
`;

export class KiteUpdater {
  private state: UpdateState;
  private onStateChange: (state: UpdateState) => void;

  private digest: string | undefined;

  constructor(
    onStateChange: (state: UpdateState) => void,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly arch: string = process.arch
  ) {
    this.onStateChange = onStateChange;
    this.state = {
      status: 'idle',
      currentVersion: app.getVersion(),
      latestVersion: null,
      releaseNotes: '',
      releaseUrl: `https://github.com/${GITHUB_REPO}/releases`,
      downloadUrl: null,
      assetName: null,
      progress: 0,
      error: null,
      checkedAt: null,
    };
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  private update(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.getState());
    return this.getState();
  }

  async checkForUpdates(): Promise<UpdateState> {
    if (['checking', 'downloading', 'installing'].includes(this.state.status)) {
      return this.getState();
    }
    this.digest = undefined;
    this.update({
      status: 'checking', error: null, latestVersion: null, downloadUrl: null,
      assetName: null, releaseUrl: RELEASES, releaseNotes: '', progress: 0,
    });
    try {
      const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
        signal: AbortSignal.timeout(20_000),
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Kite/${app.getVersion()}`,
        },
      });
      if (res.status === 404) {
        return this.update({
          status: 'up_to_date',
          latestVersion: app.getVersion(),
          checkedAt: Date.now(),
        });
      }
      if (!res.ok) {
        throw new Error(`GitHub Release 检查失败 (HTTP ${res.status})`);
      }
      const data = (await res.json()) as GitHubReleaseResponse;
      const latest = (data.tag_name || '').replace(/^v/i, '').trim();
      const assets = data.assets ?? [];
      const asset = chooseReleaseAsset(assets, latest, this.platform, this.arch);
      this.digest = asset?.digest;

      const hasNewer = latest ? compareSemver(latest, app.getVersion()) > 0 : false;
      return this.update({
        status: hasNewer ? 'available' : 'up_to_date',
        latestVersion: latest || app.getVersion(),
        releaseNotes: data.body?.trim() || data.name || '',
        releaseUrl: /^\d+\.\d+\.\d+$/.test(latest) ? RELEASES + '/tag/v' + latest : RELEASES,
        downloadUrl: asset?.browser_download_url ?? null,
        assetName: asset?.name ?? null,
        progress: 0,
        error: null,
        checkedAt: Date.now(),
      });
    } catch (err) {
      return this.update({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
        checkedAt: Date.now(),
      });
    }
  }

  async downloadAndInstall(): Promise<UpdateState> {
    if (this.state.status !== 'available') return this.getState();
    if (!this.state.downloadUrl || !this.state.assetName) {
      if (this.state.releaseUrl) {
        await shell.openExternal(this.state.releaseUrl);
      }
      return this.getState();
    }

    // If not running as a packaged macOS .app (e.g. dev mode) or asset is .dmg, open download directly
    const currentAppPath = this.platform === 'darwin' && app.isPackaged ? macBundlePath(process.execPath) : null;
    if (!currentAppPath || !this.state.assetName.endsWith('.zip') || !/^sha256:[a-f0-9]{64}$/.test(this.digest ?? '')) {
      await shell.openExternal(this.state.downloadUrl);
      return this.getState();
    }

    this.update({ status: 'downloading', progress: 1, error: null });
    let tmpDir: string | undefined;
    let stage: string | undefined;
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-update-'));
      const zipPath = path.join(tmpDir, this.state.assetName);
      const res = await fetch(this.state.downloadUrl, {
        headers: { 'User-Agent': `Kite/${app.getVersion()}` },
        redirect: 'follow',
        signal: AbortSignal.timeout(10 * 60_000),
      });
      if (!res.ok || !res.body) {
        throw new Error(`下载安装包失败 (HTTP ${res.status})`);
      }

      const totalBytes = Number(res.headers.get('content-length') || 0);
      let receivedBytes = 0;
      const hash = createHash('sha256');
      const reader = res.body.getReader();
      const out = await fs.promises.open(zipPath, 'wx', 0o600);
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          await out.writeFile(value);
          hash.update(value);
          receivedBytes += value.byteLength;
          if (totalBytes > 0) {
            const pct = Math.min(99, Math.max(1, Math.round((receivedBytes / totalBytes) * 100)));
            if (pct !== this.state.progress) this.update({ progress: pct });
          }
        }
      } finally {
        await out.close();
        await reader.cancel().catch(() => {});
      }

      if ('sha256:' + hash.digest('hex') !== this.digest) throw new Error('更新包 SHA-256 校验失败');
      this.update({ status: 'installing', progress: 100 });

      // Stage on the same volume. A read-only location fails before Kite quits.
      stage = fs.mkdtempSync(path.join(path.dirname(currentAppPath), '.kite-update-'));
      await execFileAsync('/usr/bin/ditto', ['-xk', zipPath, stage]);
      const bundle = path.join(stage, 'Kite.app');
      if (!fs.lstatSync(bundle).isDirectory()) throw new Error('更新包内未找到 Kite.app');
      await execFileAsync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
      const { stdout: id } = await execFileAsync('/usr/bin/plutil', [
        '-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(bundle, 'Contents/Info.plist'),
      ]);
      if (id.trim() !== 'com.kite.workspace') throw new Error('更新包的应用标识不匹配');

      const child = spawn('/bin/sh', [
        '-c', MAC_SWAP, 'kite-update', String(process.pid), currentAppPath, stage, '/usr/bin/open',
      ], { detached: true, stdio: 'ignore' });
      await once(child, 'spawn');
      child.unref();
      stage = undefined; // The detached process now owns this directory.
      setTimeout(() => app.quit(), 250);
      return this.getState();
    } catch (err) {
      return this.update({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      for (const dir of [tmpDir, stage]) {
        if (dir) await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  async openReleasesPage(): Promise<void> {
    await shell.openExternal(this.state.releaseUrl || `https://github.com/${GITHUB_REPO}/releases`);
  }
}
