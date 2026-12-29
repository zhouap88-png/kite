import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { runHarnessVerificationGate } from '../runtime/harness-gate.js';
import { windowsCommand, windowsSystemBinary } from '../runtime/windows-process.js';
import { execInSeatbeltSandbox } from '../runtime/seatbelt-sandbox.js';
import { evaluateCommandPolicy } from '../runtime/tool-policy.js';
import { BackgroundSessionManager } from '../runtime/background-sessions.js';

describe('Windows project commands', () => {
  it('passes one verbatim command string to the system shell with AutoRun disabled', () => {
    const line = '"C:\\工具 目录\\node.exe" "my check.js" && echo done';
    expect(windowsSystemBinary('cmd.exe', 'D:\\Windows')).toBe('D:\\Windows\\System32\\cmd.exe');
    expect(windowsCommand(line)).toMatchObject({
      command: expect.stringMatching(/\\System32\\cmd\.exe$/i),
      args: ['/d', '/s', '/c', '"' + line + '"'],
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
  });

  it.each([
    'RD /S /Q build', 'cmd.exe /c del /q file', 'git.exe reset --hard',
    'PowerShell -NoProfile -Command "Remove-Item -Recurse -Force build"',
    'C:\\Windows\\System32\\cmd.exe /d /c "git.exe clean -fd"',
    'runas /user:other app.exe',
  ])('rejects destructive Windows commands (%s)', (line) => {
    expect(evaluateCommandPolicy(line, 'win32').allowed).toBe(false);
  });

  it('does not silently allow command interpolation through the safe prefix list', () => {
    expect(evaluateCommandPolicy('git log %ARGS%', 'win32').level).toBe('caution');
    expect(evaluateCommandPolicy('git status', 'win32').level).toBe('safe');
    expect(evaluateCommandPolicy('node test.js && echo done', 'win32').allowed).toBe(true);
  });
});

describe.runIf(process.platform === 'win32')('Windows integration', () => {
  it('honours exit status, paths with spaces and the temporary directory', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'Kite 测试 '));
    try {
      const result = await execInSeatbeltSandbox('echo %TEMP% && exit /b 7', { cwd });
      expect(result).toMatchObject({ ok: false, exitCode: 7, sandboxed: false });
      expect(result.stdout).toContain('kite-sb-tmp-');
      expect(fs.existsSync(result.stdout.trim())).toBe(false);
      const success = await execInSeatbeltSandbox('"' + process.execPath + '" -p "process.cwd()"', { cwd });
      expect(success.stdout.trim()).toBe(cwd);
    } finally {
      fs.rmSync(cwd, { force: true, recursive: true });
    }
  }, 30_000);

  it('blocks the handoff when the Windows status has its high bit set', async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-status-'));
    try {
      fs.mkdirSync(path.join(cwd, '.kite'));
      // Simulate a nonzero NT status without crashing a process. In a batch file
      // "if errorlevel 1" alone can miss this signed value.
      const command = 'exit /b -1073741819';
      fs.writeFileSync(path.join(cwd, '.kite', 'verify.json'), JSON.stringify({
        commands: [command, 'exit /b 0'],
      }));
      const result = await runHarnessVerificationGate(cwd, cwd);
      expect(result.passed).toBe(false);
      expect(result.failedCommand).toBe(command);
      expect(result.attestation).toMatchObject({ verificationStatus: 'failed', verifiedByHarness: false });
      expect(result.runs).toHaveLength(1);
      expect(Number(result.runs[0].exitCode) >>> 0).toBe(0xc0000005);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
    }
  }, 30_000);

  it('stops the development server and its child process', async () => {
    const manager = new BackgroundSessionManager();
    const session = manager.start({
      requirementId: 'test', cwd: os.tmpdir(),
      command: '"' + process.execPath + '" -e "console.log(process.pid);setInterval(()=>{},500)"',
    });
    try {
      await expect.poll(() => Number(manager.read(session.sessionId).output), { timeout: 20_000 }).toBeGreaterThan(0);
      const child = Number(manager.read(session.sessionId).output);
      expect(child).toBeGreaterThan(0);
      manager.stop(session.sessionId);
      await expect.poll(() => {
        try { process.kill(child, 0); return true; } catch { return false; }
      }, { timeout: 10_000 }).toBe(false);
    } finally {
      manager.stopAll();
    }
  }, 35_000);
});
