import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execWindowsCommand } from './windows-process.js';

const execFileAsync = promisify(execFile);

export interface SandboxExecOptions {
  cwd: string;
  extraWriteDirs?: string[];
  timeoutMs?: number;
  maxBufferBytes?: number;
  env?: NodeJS.ProcessEnv;
  disableSandbox?: boolean;
}

export interface SandboxExecResult {
  ok: boolean;
  /** A signal, timeout or spawn error may leave no numeric exit status. */
  exitCode: number | null;
  stdout: string;
  stderr: string;
  sandboxed: boolean;
  durationMs: number;
}

function escapeSbplPath(p: string): string {
  return p.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/**
 * Generates an Apple macOS Seatbelt (SBPL) profile restricting all file writes
 * strictly to the active Worktree and isolated temp/cache directories, while
 * protecting `.git` hooks/config even inside the Worktree against interpreter bypasses.
 */
export function buildMacOsSeatbeltProfile(params: {
  cwd: string;
  isolatedTmpDir: string;
  extraWriteDirs?: string[];
}): string {
  const realCwd = safeRealpath(params.cwd);
  const realTmp = safeRealpath(params.isolatedTmpDir);
  const home = os.homedir();

  const allowedSubpaths = [
    realCwd,
    realTmp,
    path.join(home, '.npm'),
    path.join(home, '.cache'),
    path.join(home, 'Library', 'Caches'),
    path.join(home, 'Library', 'pnpm'),
    ...(params.extraWriteDirs ?? []).map(safeRealpath),
  ];

  // Note: In Apple SBPL, later rules override earlier rules of equal specificity,
  // so `(deny file-write* (subpath "<cwd>/.git"))` MUST come AFTER `(allow file-write* (subpath "<cwd>"))`.
  const allowLines = allowedSubpaths
    .map((dir) => `  (subpath "${escapeSbplPath(dir)}")`)
    .join('\n');

  const gitPath = escapeSbplPath(path.join(realCwd, '.git'));

  return [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    '(allow file-write*',
    '  (literal "/dev/null")',
    '  (literal "/dev/zero")',
    '  (literal "/dev/tty")',
    '  (literal "/dev/ptmx")',
    '  (literal "/dev/dtracehelper")',
    '  (regex #"^/dev/fd/")',
    '  (regex #"^/dev/ttys")',
    allowLines,
    ')',
    `(deny file-write* (subpath "${gitPath}"))`,
  ].join('\n');
}

/**
 * Runs a shell command inside macOS `/usr/bin/sandbox-exec` (Seatbelt) by default
 * on Darwin. Other hosts use the native shell directly, without Seatbelt protection.
 */
export async function execInSeatbeltSandbox(
  command: string,
  options: SandboxExecOptions
): Promise<SandboxExecResult> {
  const started = Date.now();
  const timeout = options.timeoutMs ?? 60_000;
  const maxBuffer = options.maxBufferBytes ?? 4 * 1024 * 1024;
  const useSeatbelt =
    !options.disableSandbox &&
    process.platform === 'darwin' &&
    fs.existsSync('/usr/bin/sandbox-exec');

  const isolatedTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-sb-tmp-'));
  const mergedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...options.env,
    TMPDIR: isolatedTmpDir,
    ...(process.platform === 'win32' ? { TEMP: isolatedTmpDir, TMP: isolatedTmpDir } : {}),
  };

  try {
    if (useSeatbelt) {
      const profile = buildMacOsSeatbeltProfile({
        cwd: options.cwd,
        isolatedTmpDir,
        extraWriteDirs: options.extraWriteDirs,
      });
      const { stdout, stderr } = await execFileAsync(
        '/usr/bin/sandbox-exec',
        ['-p', profile, '/bin/sh', '-c', command],
        {
          cwd: options.cwd,
          timeout,
          maxBuffer,
          env: mergedEnv,
        }
      );
      return {
        ok: true,
        exitCode: 0,
        stdout,
        stderr,
        sandboxed: true,
        durationMs: Date.now() - started,
      };
    }

    const shellOptions = { cwd: options.cwd, timeout, maxBuffer, env: mergedEnv };
    const { stdout, stderr } = process.platform === 'win32'
      ? await execWindowsCommand(command, shellOptions)
      : await execFileAsync('/bin/sh', ['-c', command], shellOptions);
    return {
      ok: true,
      exitCode: 0,
      stdout,
      stderr,
      sandboxed: false,
      durationMs: Date.now() - started,
    };
  } catch (err: unknown) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    const exitCode = typeof e.code === 'number' ? e.code : null;
    return {
      ok: false,
      exitCode,
      stdout: e.stdout ?? '',
      stderr: e.stderr || e.message || 'Command failed',
      sandboxed: useSeatbelt,
      durationMs: Date.now() - started,
    };
  } finally {
    // Windows may still hold a handle briefly after a terminated test runner.
    try {
      fs.rmSync(isolatedTmpDir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // A busy temp file must not change the project's verification result.
    }
  }
}
