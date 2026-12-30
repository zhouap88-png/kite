import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BackgroundSessionInfo } from '../types.js';
import { buildMacOsSeatbeltProfile } from './seatbelt-sandbox.js';
import { stopWindowsTree, windowsCommand } from './windows-process.js';

export type { BackgroundSessionInfo };

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

export function stripAnsiCodes(input: string): string {
  return input.replace(ANSI_ESCAPE_RE, '');
}

export function extractPreviewUrls(output: string): string[] {
  const clean = stripAnsiCodes(output);
  const matches = clean.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+(?:\/[^\s"'<>)]*)?/gi) ?? [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const normalized = raw.replace('://0.0.0.0:', '://localhost:');
    seen.add(normalized);
  }
  return Array.from(seen).slice(0, 6);
}

export function detectDefaultDevCommand(workingDir: string): string {
  if (!workingDir || !fs.existsSync(workingDir)) return 'npm run dev';
  const pkgPath = path.join(workingDir, 'package.json');
  let scriptName = 'dev';
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        scripts?: Record<string, string>;
      };
      const scripts = pkg.scripts ?? {};
      if (scripts.dev) scriptName = 'dev';
      else if (scripts.start) scriptName = 'start';
      else if (scripts.preview) scriptName = 'preview';
    } catch {
      // ignore malformed package.json
    }
  }
  if (fs.existsSync(path.join(workingDir, 'pnpm-lock.yaml'))) {
    return scriptName === 'start' ? 'pnpm start' : `pnpm ${scriptName}`;
  }
  if (fs.existsSync(path.join(workingDir, 'yarn.lock'))) {
    return `yarn ${scriptName}`;
  }
  if (fs.existsSync(path.join(workingDir, 'bun.lockb')) || fs.existsSync(path.join(workingDir, 'bun.lock'))) {
    return `bun run ${scriptName}`;
  }
  return scriptName === 'start' ? 'npm start' : `npm run ${scriptName}`;
}

interface InternalSession extends BackgroundSessionInfo {
  child: ChildProcess;
  output: string;
  truncated: boolean;
  maxOutputBytes: number;
  isolatedTmpDir?: string;
}

const DEFAULT_MAX_OUTPUT_BYTES = 32 * 1024;

export class BackgroundSessionManager {
  private sessions = new Map<string, InternalSession>();
  private counter = 0;
  private listeners = new Set<(requirementId: string) => void>();

  /** Notify local observers of state changes without broadcasting process output. */
  onChange(listener: (requirementId: string) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private notify(session: InternalSession): void {
    for (const listener of this.listeners) {
      try {
        listener(session.requirementId);
      } catch {
        // A closed window must not interrupt process cleanup.
      }
    }
  }

  start(input: {
    requirementId: string;
    cwd: string;
    command: string;
    maxOutputBytes?: number;
    disableSandbox?: boolean;
  }): BackgroundSessionInfo {
    this.counter += 1;
    const sessionId = `bg_${Date.now().toString(36)}_${this.counter}`;
    const maxOutputBytes = input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    const useSeatbelt =
      !input.disableSandbox &&
      process.env.KITE_DISABLE_SEATBELT !== '1' &&
      process.platform === 'darwin' &&
      fs.existsSync('/usr/bin/sandbox-exec');
    const isolatedTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-bg-tmp-'));
    const windows = process.platform === 'win32';
    const env = {
      ...process.env, TMPDIR: isolatedTmpDir,
      ...(windows ? { TEMP: isolatedTmpDir, TMP: isolatedTmpDir } : {}),
    };
    const { command, args, ...shellFlags } = windows
      ? windowsCommand(input.command)
      : useSeatbelt
        ? {
            command: '/usr/bin/sandbox-exec',
            args: ['-p', buildMacOsSeatbeltProfile({ cwd: input.cwd, isolatedTmpDir }), '/bin/sh', '-lc', input.command],
          }
        : { command: '/bin/sh', args: ['-lc', input.command] };
    const child = spawn(command, args, {
      ...shellFlags, cwd: input.cwd, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'], env,
    });

    const session: InternalSession = {
      sessionId,
      requirementId: input.requirementId,
      command: input.command,
      cwd: input.cwd,
      pid: child.pid ?? null,
      status: 'running',
      exitCode: null,
      startedAt: Date.now(),
      endedAt: null,
      child,
      output: '',
      truncated: false,
      maxOutputBytes,
      isolatedTmpDir,
      previewUrls: [],
    };

    const appendOutput = (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      session.output += text;
      if (session.output.length > session.maxOutputBytes) {
        session.output = session.output.slice(-session.maxOutputBytes);
        session.truncated = true;
      }
      const urls = extractPreviewUrls(session.output);
      const previous = session.previewUrls ?? [];
      if (urls.length !== previous.length || urls.some((u, index) => u !== previous[index])) {
        session.previewUrls = urls;
        this.notify(session);
      }
    };

    child.stdout?.on('data', appendOutput);
    child.stderr?.on('data', appendOutput);

    const cleanupTmp = () => {
      if (session.isolatedTmpDir) {
        const dir = session.isolatedTmpDir;
        session.isolatedTmpDir = undefined;
        try {
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
        } catch {
          // ignore cleanup failure
        }
      }
    };

    child.on('exit', (code) => {
      if (session.status === 'running') {
        session.status = 'exited';
      }
      session.exitCode = code ?? null;
      session.endedAt = Date.now();
      cleanupTmp();
      this.notify(session);
    });

    child.on('error', (err) => {
      appendOutput(Buffer.from(`\n[spawn error] ${err.message}\n`));
      if (session.status === 'running') {
        session.status = 'exited';
      }
      session.exitCode = -1;
      session.endedAt = Date.now();
      cleanupTmp();
      this.notify(session);
    });

    this.sessions.set(sessionId, session);
    this.notify(session);
    return this.toPublicInfo(session);
  }

  read(
    sessionId: string,
    maxChars = 6000
  ): {
    ok: boolean;
    error?: string;
    info?: BackgroundSessionInfo;
    output?: string;
    previewUrls?: string[];
    truncated?: boolean;
  } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { ok: false, error: `Background session not found: ${sessionId}` };
    }
    const capped = Math.max(256, Math.min(maxChars, 16_000));
    const output = session.output.length > capped ? session.output.slice(-capped) : session.output;
    return {
      ok: true,
      info: this.toPublicInfo(session),
      output,
      previewUrls: session.previewUrls?.slice(),
      truncated: session.truncated || session.output.length > capped,
    };
  }

  stop(sessionId: string): { ok: boolean; error?: string; info?: BackgroundSessionInfo } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return { ok: false, error: `Background session not found: ${sessionId}` };
    }
    this.terminateChild(session);
    return { ok: true, info: this.toPublicInfo(session) };
  }

  stopForRequirement(requirementId: string): number {
    let stopped = 0;
    for (const session of this.sessions.values()) {
      if (session.requirementId === requirementId && session.status === 'running') {
        this.terminateChild(session);
        stopped += 1;
      }
    }
    return stopped;
  }

  stopAll(): number {
    let stopped = 0;
    for (const session of this.sessions.values()) {
      if (session.status === 'running') {
        this.terminateChild(session);
        stopped += 1;
      }
    }
    return stopped;
  }

  list(requirementId?: string): BackgroundSessionInfo[] {
    const items: BackgroundSessionInfo[] = [];
    for (const session of this.sessions.values()) {
      if (!requirementId || session.requirementId === requirementId) {
        items.push(this.toPublicInfo(session));
      }
    }
    return items;
  }

  private terminateChild(session: InternalSession): void {
    if (session.status !== 'running') return;
    session.status = 'stopped';
    session.endedAt = Date.now();
    this.notify(session);
    if (process.platform === 'win32') {
      stopWindowsTree(session.child);
      return;
    }
    const pid = session.child.pid;
    try {
      if (pid) {
        process.kill(-pid, 'SIGTERM');
      } else {
        session.child.kill('SIGTERM');
      }
    } catch {
      try {
        session.child.kill('SIGTERM');
      } catch {
        // already exited
      }
    }
    const timer = setTimeout(() => {
      try {
        if (pid) {
          process.kill(-pid, 'SIGKILL');
        } else {
          session.child.kill('SIGKILL');
        }
      } catch {
        // already exited
      }
    }, 800);
    timer.unref?.();
  }

  private toPublicInfo(session: InternalSession): BackgroundSessionInfo {
    return {
      sessionId: session.sessionId,
      requirementId: session.requirementId,
      command: session.command,
      cwd: session.cwd,
      pid: session.pid,
      status: session.status,
      exitCode: session.exitCode,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      previewUrls: session.previewUrls?.slice(),
    };
  }
}

export const backgroundSessionManager = new BackgroundSessionManager();
