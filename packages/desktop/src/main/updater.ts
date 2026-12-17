import { execFile, spawn } from 'node:child_process';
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

function resolveCurrentMacAppBundle(): string | null {
  if (process.platform !== 'darwin' || !app.isPackaged) return null;
  // process.execPath is typically /Applications/Kite.app/Contents/MacOS/Kite
  const idx = process.execPath.indexOf('.app/');
  if (idx === -1) return null;
  return process.execPath.slice(0, idx + 4);
}

export class KiteUpdater {
  private state: UpdateState;
  private onStateChange: (state: UpdateState) => void;

  constructor(onStateChange: (state: UpdateState) => void) {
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
    if (this.state.status === 'downloading' || this.state.status === 'installing') {
      return this.getState();
    }
    this.update({ status: 'checking', error: null });
    try {
      const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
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
      const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
      const zipAsset =
        assets.find((a) => a.name.includes(arch) && a.name.endsWith('.zip')) ??
        assets.find((a) => a.name.endsWith('-mac.zip')) ??
        assets.find((a) => a.name.endsWith('.zip')) ??
        assets.find((a) => a.name.endsWith('.dmg')) ??
        null;

      const hasNewer = latest ? compareSemver(latest, app.getVersion()) > 0 : false;
      return this.update({
        status: hasNewer ? 'available' : 'up_to_date',
        latestVersion: latest || app.getVersion(),
        releaseNotes: data.body?.trim() || data.name || '',
        releaseUrl: data.html_url || `https://github.com/${GITHUB_REPO}/releases`,
        downloadUrl: zipAsset?.browser_download_url ?? null,
        assetName: zipAsset?.name ?? null,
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
    if (!this.state.downloadUrl || !this.state.assetName) {
      if (this.state.releaseUrl) {
        await shell.openExternal(this.state.releaseUrl);
      }
      return this.getState();
    }

    // If not running as a packaged macOS .app (e.g. dev mode) or asset is .dmg, open download directly
    const currentAppPath = resolveCurrentMacAppBundle();
    if (!currentAppPath || !this.state.assetName.endsWith('.zip')) {
      await shell.openExternal(this.state.downloadUrl);
      return this.getState();
    }

    this.update({ status: 'downloading', progress: 1, error: null });
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-update-'));
    const zipPath = path.join(tmpDir, this.state.assetName);

    try {
      const res = await fetch(this.state.downloadUrl, {
        headers: { 'User-Agent': `Kite/${app.getVersion()}` },
        redirect: 'follow',
      });
      if (!res.ok || !res.body) {
        throw new Error(`下载安装包失败 (HTTP ${res.status})`);
      }

      const totalBytes = Number(res.headers.get('content-length') || 0);
      let receivedBytes = 0;
      const out = fs.createWriteStream(zipPath);
      const reader = res.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          out.write(Buffer.from(value));
          receivedBytes += value.byteLength;
          if (totalBytes > 0) {
            const pct = Math.min(99, Math.max(1, Math.round((receivedBytes / totalBytes) * 100)));
            if (pct !== this.state.progress) {
              this.update({ progress: pct });
            }
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on('error', reject);
      });

      this.update({ status: 'installing', progress: 100 });

      // Extract with ditto (preserves macOS .framework symlinks accurately)
      const extractDir = path.join(tmpDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      await execFileAsync('/usr/bin/ditto', ['-xk', zipPath, extractDir]);

      const extractedApp = fs
        .readdirSync(extractDir)
        .find((name) => name.endsWith('.app'));
      if (!extractedApp) {
        throw new Error('更新包内未找到 Kite.app');
      }
      const newAppPath = path.join(extractDir, extractedApp);

      // Clear quarantine attribute so macOS launches the updated app cleanly
      await execFileAsync('/usr/bin/xattr', ['-cr', newAppPath]).catch(() => {});

      // Spawn detached swap script: wait for current PID to exit -> swap bundle -> relaunch
      const scriptPath = path.join(tmpDir, 'apply-update.sh');
      const pid = process.pid;
      const backupPath = `${currentAppPath}.old`;
      const script = [
        '#!/bin/sh',
        `while kill -0 ${pid} 2>/dev/null; do sleep 0.2; done`,
        `rm -rf "${backupPath}"`,
        `mv "${currentAppPath}" "${backupPath}" && mv "${newAppPath}" "${currentAppPath}"`,
        'if [ $? -eq 0 ]; then',
        `  rm -rf "${backupPath}"`,
        `  xattr -cr "${currentAppPath}" 2>/dev/null || true`,
        `  open "${currentAppPath}"`,
        'else',
        `  mv "${backupPath}" "${currentAppPath}" 2>/dev/null || true`,
        'fi',
        `rm -rf "${tmpDir}"`,
      ].join('\n');
      fs.writeFileSync(scriptPath, script, { mode: 0o755 });

      const child = spawn('/bin/sh', [scriptPath], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();

      // Quit current app so the swap script completes and relaunches the new version
      setTimeout(() => app.quit(), 250);
      return this.getState();
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      return this.update({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async openReleasesPage(): Promise<void> {
    await shell.openExternal(this.state.releaseUrl || `https://github.com/${GITHUB_REPO}/releases`);
  }
}
