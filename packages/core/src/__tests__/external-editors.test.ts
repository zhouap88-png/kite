import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildOpenInAppArgs,
  detectAvailableExternalApps,
} from '../runtime/external-editors.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u09-apps-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-09 external IDE & terminal discovery and safe open args', () => {
  it('detects installed macOS IDE bundles (including CN variants) and includes terminal + finder', () => {
    const appsDir = makeTempDir();
    fs.mkdirSync(path.join(appsDir, 'Qoder CN IDE.app'));
    fs.mkdirSync(path.join(appsDir, 'Trae CN.app'));

    const detected = detectAvailableExternalApps([appsDir], 'darwin');
    const ids = detected.map((a) => a.id);
    expect(ids).toContain('qoder');
    expect(ids).toContain('trae');
    expect(ids).toContain('terminal');
    expect(ids).toContain('finder');
    expect(ids).not.toContain('cursor');
  });

  it('builds safe open -a arguments without shell interpolation and rejects unknown app ids', () => {
    const appsDir = makeTempDir();
    const targetDir = makeTempDir();
    const cursorBundle = path.join(appsDir, 'Cursor.app');
    fs.mkdirSync(cursorBundle);

    const cmd = buildOpenInAppArgs('cursor', targetDir, [appsDir], 'darwin');
    expect(cmd).toEqual({
      command: 'open',
      args: ['-a', cursorBundle, targetDir],
    });

    const finderCmd = buildOpenInAppArgs('finder', targetDir, [appsDir], 'darwin');
    expect(finderCmd).toEqual({
      command: 'open',
      args: [targetDir],
    });

    expect(() =>
      buildOpenInAppArgs('unknown_app' as never, targetDir, [appsDir], 'darwin')
    ).toThrow();
  });
});

describe('Windows application integrations', () => {
  it('discovers only installed editors plus Command Prompt and Explorer', () => {
    const apps = makeTempDir();
    fs.mkdirSync(path.join(apps, 'Microsoft VS Code'));
    fs.writeFileSync(path.join(apps, 'Microsoft VS Code', 'Code.exe'), '');
    const installed = detectAvailableExternalApps([apps], 'win32');
    expect(installed.map(({ id }) => id)).toEqual(['vscode', 'terminal', 'finder']);
    expect(installed.find(({ id }) => id === 'finder')?.label).toBe('文件资源管理器');
    expect(installed.find(({ id }) => id === 'terminal')?.label).toBe('命令提示符');
  });

  it('opens line numbers and paths with spaces as literal arguments', () => {
    const apps = makeTempDir();
    const target = makeTempDir();
    const editor = path.join(apps, 'Cursor', 'Cursor.exe');
    fs.mkdirSync(path.dirname(editor));
    fs.writeFileSync(editor, '');
    const file = path.join(target, '例子 & a.ts');
    fs.writeFileSync(file, '');
    expect(buildOpenInAppArgs('cursor', target, [apps], 'win32', { filePath: file, line: 12 })).toEqual({
      command: editor, args: ['--reuse-window', '-g', file + ':12', target],
    });
    expect(buildOpenInAppArgs('finder', target, [], 'win32', { filePath: file })).toMatchObject({
      command: expect.stringMatching(/\\explorer\.exe$/i), args: ['/select,', file],
    });
    expect(buildOpenInAppArgs('finder', target, [], 'win32', { filePath: editor }).args).toEqual([target]);
    expect(() => buildOpenInAppArgs('vscode', target, [], 'win32')).toThrow(/VS Code/);
  });

  it('uses cwd rather than interpolating a workspace path into a shell command', () => {
    const target = makeTempDir();
    expect(buildOpenInAppArgs('terminal', target, [], 'win32')).toMatchObject({
      command: expect.stringMatching(/\\System32\\cmd\.exe$/i), args: ['/d'], cwd: target,
    });
  });
});
