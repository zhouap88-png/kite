import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ExternalAppId, ExternalAppOption } from '../types.js';

interface ExternalAppSpec extends ExternalAppOption {
  macBundles: string[];
  macCliRelPath?: string;
  alwaysAvailableOnMac?: boolean;
}

const APP_SPECS: ExternalAppSpec[] = [
  {
    id: 'cursor',
    label: 'Cursor',
    kind: 'ide',
    macBundles: ['Cursor.app'],
    macCliRelPath: 'Contents/Resources/app/bin/cursor',
  },
  {
    id: 'qoder',
    label: 'Qoder',
    kind: 'ide',
    macBundles: ['Qoder CN IDE.app', 'Qoder.app', 'Qoder CN.app'],
    macCliRelPath: 'Contents/Resources/app/bin/qoder',
  },
  {
    id: 'trae',
    label: 'Trae',
    kind: 'ide',
    macBundles: ['Trae.app', 'Trae CN.app'],
    macCliRelPath: 'Contents/Resources/app/bin/trae',
  },
  {
    id: 'vscode',
    label: 'VS Code',
    kind: 'ide',
    macBundles: ['Visual Studio Code.app', 'Visual Studio Code - Insiders.app'],
    macCliRelPath: 'Contents/Resources/app/bin/code',
  },
  { id: 'iterm', label: 'iTerm', kind: 'terminal', macBundles: ['iTerm.app'] },
  { id: 'warp', label: 'Warp', kind: 'terminal', macBundles: ['Warp.app'] },
  {
    id: 'terminal',
    label: '终端',
    kind: 'terminal',
    macBundles: ['Terminal.app'],
    alwaysAvailableOnMac: true,
  },
  {
    id: 'finder',
    label: '访达',
    kind: 'file_manager',
    macBundles: [],
    alwaysAvailableOnMac: true,
  },
];

function defaultMacAppDirs(): string[] {
  return ['/Applications', path.join(os.homedir(), 'Applications'), '/System/Applications/Utilities'];
}

function findMacBundlePath(spec: ExternalAppSpec, searchDirs: string[]): string | null {
  for (const dir of searchDirs) {
    for (const bundle of spec.macBundles) {
      const candidate = path.join(dir, bundle);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

export function detectAvailableExternalApps(
  searchDirs: string[] = defaultMacAppDirs(),
  platform: NodeJS.Platform = process.platform
): ExternalAppOption[] {
  if (platform !== 'darwin') {
    return [{ id: 'finder', label: '文件管理器', kind: 'file_manager' }];
  }

  const found: ExternalAppOption[] = [];
  for (const spec of APP_SPECS) {
    if (spec.alwaysAvailableOnMac || findMacBundlePath(spec, searchDirs)) {
      found.push({ id: spec.id, label: spec.label, kind: spec.kind });
    }
  }
  return found;
}

export function buildOpenInAppArgs(
  appId: ExternalAppId,
  targetDir: string,
  searchDirs: string[] = defaultMacAppDirs(),
  platform: NodeJS.Platform = process.platform,
  fileTarget?: { filePath: string; line?: number }
): { command: string; args: string[] } {
  const spec = APP_SPECS.find((s) => s.id === appId);
  if (!spec) {
    throw new Error(`Unsupported external application: ${String(appId)}`);
  }

  const resolvedTarget = path.resolve(targetDir);
  if (!fs.existsSync(resolvedTarget) || !fs.statSync(resolvedTarget).isDirectory()) {
    throw new Error(`Target directory does not exist: ${resolvedTarget}`);
  }

  let resolvedFile: string | null = null;
  if (fileTarget?.filePath) {
    const raw = fileTarget.filePath.startsWith('~/')
      ? path.join(os.homedir(), fileTarget.filePath.slice(2))
      : fileTarget.filePath;
    const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(resolvedTarget, raw);
    const kiteHome = path.resolve(path.join(os.homedir(), '.kite'));
    if (
      (candidate.startsWith(`${resolvedTarget}${path.sep}`) ||
        candidate.startsWith(`${kiteHome}${path.sep}`)) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      resolvedFile = candidate;
    }
  }

  if (platform !== 'darwin' || appId === 'finder') {
    if (platform === 'darwin' && appId === 'finder' && resolvedFile) {
      return {
        command: 'open',
        args: ['-R', resolvedFile],
      };
    }
    return {
      command: platform === 'darwin' ? 'open' : 'xdg-open',
      args: [resolvedTarget],
    };
  }

  if (appId === 'terminal') {
    const bundle = findMacBundlePath(spec, searchDirs) ?? 'Terminal';
    return {
      command: 'open',
      args: ['-a', bundle, resolvedTarget],
    };
  }

  const bundlePath = findMacBundlePath(spec, searchDirs);
  if (!bundlePath) {
    throw new Error(`未在本机检测到已安装的 ${spec.label}`);
  }

  if (resolvedFile && spec.kind === 'ide') {
    if (spec.macCliRelPath) {
      const cliBin = path.join(bundlePath, spec.macCliRelPath);
      if (fs.existsSync(cliBin)) {
        const line = Math.max(1, Math.floor(fileTarget?.line ?? 1));
        return {
          command: cliBin,
          args: ['--reuse-window', '-g', `${resolvedFile}:${line}`, resolvedTarget],
        };
      }
    }
    return {
      command: 'open',
      args: ['-a', bundlePath, resolvedFile],
    };
  }

  return {
    command: 'open',
    args: ['-a', bundlePath, resolvedTarget],
  };
}

/**
 * Classifies an outgoing link or window-open URL in Electron so external HTTP(S) links
 * (PRs, docs, preview URLs) open in the system browser instead of spawning blank Electron windows,
 * while unsafe schemes (`file:`, `javascript:`, `data:`) are blocked.
 */
export function resolveExternalUrlAction(
  targetUrl: string,
  appRendererOrigin?: string
): 'open_external' | 'allow_in_app' | 'block' {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return 'block';
  }
  if (appRendererOrigin) {
    try {
      if (parsed.origin === new URL(appRendererOrigin).origin) {
        return 'allow_in_app';
      }
    } catch {
      // Ignore malformed dev renderer origin
    }
  }
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
    return 'open_external';
  }
  return 'block';
}
