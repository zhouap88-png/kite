import { describe, expect, it } from 'vitest';
import { findWindowsCli, windowsCliPath, windowsInvocation } from '../runtime/windows-cli.js';

const bin = 'C:\\Users\\Me\\AppData\\Roaming\\npm';
const node = 'C:\\Program Files\\nodejs\\node.exe';
const shim = bin + '\\codex.cmd';
const target = bin + '\\node_modules\\@openai\\codex\\bin\\codex.js';
const search = ';"C:\\Program Files\\nodejs";.;relative;' + bin;
const files = new Map([
  [node, ''], [bin + '\\claude.exe', ''], [target, ''],
  [shim, '@ECHO off\r\n"%_prog%" "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'],
  [bin + '\\bad.cmd', 'echo arbitrary batch file %*'],
  [bin + '\\escape.cmd', '"%~dp0\\node.exe" "%~dp0\\node_modules\\..\\escape.js" %*'],
  [bin + '\\escape.js', ''], ['relative\\codex.exe', ''], ['codex.exe', ''],
]);
const io = { isFile: (file: string) => files.has(file), read: (file: string) => files.get(file)! };

describe('Windows CLI resolution', () => {
  it('adds standard npm and user locations to GUI PATH only once', () => {
    const parts = windowsCliPath(search, 'C:\\Users\\Me', { APPDATA: 'C:\\Users\\Me\\AppData\\Roaming' }).split(';');
    expect(parts.filter((item) => item === bin)).toHaveLength(1);
    expect(parts).toContain('C:\\Users\\Me\\.local\\bin');
    expect(parts).not.toContain('.');
    expect(parts).not.toContain('relative');
    expect(parts).not.toContain('/opt/homebrew/bin');
  });

  it('discovers native binaries and standard npm shims without searching the working directory', () => {
    expect(findWindowsCli('claude', search, io)).toBe(bin + '\\claude.exe');
    expect(findWindowsCli('codex', search, io)).toBe(shim);
    expect(findWindowsCli('bad', search, io)).toBeNull();
    expect(findWindowsCli('escape', search, io)).toBeNull();
    expect(findWindowsCli('missing', search, io)).toBeNull();
  });

  it('runs the npm entry point directly with literal arguments, never through cmd.exe', () => {
    const args = ['exec', '中文 "quoted" & >text\n%TEMP% | echo'];
    expect(windowsInvocation(shim, args, search, io)).toEqual({ command: node, args: [target, ...args] });
    expect(windowsInvocation('codex', args, search, io)).toEqual({ command: node, args: [target, ...args] });
    expect(windowsInvocation('claude', args, search, io)).toEqual({ command: bin + '\\claude.exe', args });
    expect(() => windowsInvocation('bad.cmd', args, search, io)).toThrow(/bad\.cmd/);
  });

  it('accepts the %~dp0 style used by bundled npx.cmd', () => {
    const npx = 'C:\\Program Files\\nodejs\\npx.cmd';
    const entry = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js';
    const npxFiles = new Map([[node, ''], [npx, 'SET "NPX_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npx-cli.js"'], [entry, '']]);
    expect(windowsInvocation('npx', ['-y', 'my-server'], search, {
      isFile: (file) => npxFiles.has(file), read: (file) => npxFiles.get(file)!,
    })).toEqual({ command: node, args: [entry, '-y', 'my-server'] });
  });
});
