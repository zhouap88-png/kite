import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { windowsSystemBinary } from './windows-process.js';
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

const WINDOWS_EDITORS: Partial<Record<ExternalAppId, string[]>> = {
  vscode: ['Microsoft VS Code/Code.exe', 'Microsoft VS Code Insiders/Code - Insiders.exe'],
  cursor: ['Cursor/Cursor.exe'],
  qoder: ['Qoder/Qoder.exe', 'Qoder CN/Qoder CN.exe'],
  trae: ['Trae/Trae.exe', 'Trae CN/Trae CN.exe'],
};

function findWindowsEditor(id: ExternalAppId, searchDirs: string[]): string | null {
  for (const dir of searchDirs) {
    for (const name of WINDOWS_EDITORS[id] ?? []) {
      const candidate = path.join(dir, name);
      if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
    }
  }
  return null;
}

function defaultAppDirs(platform: NodeJS.Platform): string[] {
  if (platform === 'win32') {
    return [
      path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs'),
      process.env.ProgramFiles || 'C:\\Program Files',
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    ];
  }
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
  searchDirs: string[] | undefined = undefined,
  platform: NodeJS.Platform = process.platform
): ExternalAppOption[] {
  searchDirs ??= defaultAppDirs(platform);
  if (platform === 'win32') {
    const editors: ExternalAppOption[] = APP_SPECS
      .filter(({ id }) => findWindowsEditor(id, searchDirs))
      .map(({ id, kind, label }) => ({ id, kind, label }));
    return [
      ...editors,
      { id: 'terminal', label: '命令提示符', kind: 'terminal' },
      { id: 'finder', label: '文件资源管理器', kind: 'file_manager' },
    ];
  }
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
  searchDirs: string[] | undefined = undefined,
  platform: NodeJS.Platform = process.platform,
  fileTarget?: { filePath: string; line?: number }
): { command: string; args: string[]; cwd?: string } {
  searchDirs ??= defaultAppDirs(platform);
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

  if (platform === 'win32') {
    if (appId === 'finder') {
      return {
        command: path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe'),
        args: resolvedFile ? ['/select,', resolvedFile] : [resolvedTarget],
      };
    }
    if (appId === 'terminal') {
      return { command: windowsSystemBinary('cmd.exe'), args: ['/d'], cwd: resolvedTarget };
    }
    const editor = findWindowsEditor(appId, searchDirs);
    if (!editor) throw new Error('未在本机检测到已安装的 ' + spec.label);
    const line = Math.max(1, Math.floor(fileTarget?.line ?? 1));
    return {
      command: editor,
      args: resolvedFile
        ? ['--reuse-window', '-g', resolvedFile + ':' + line, resolvedTarget]
        : [resolvedTarget],
    };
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
