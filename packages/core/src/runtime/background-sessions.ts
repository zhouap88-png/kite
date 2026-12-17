import { spawn, type ChildProcess } from 'node:child_process';

export interface BackgroundSessionInfo {
  sessionId: string;
  requirementId: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: 'running' | 'exited' | 'stopped';
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
}

interface InternalSession extends BackgroundSessionInfo {
  child: ChildProcess;
  output: string;
  truncated: boolean;
  maxOutputBytes: number;
}

const DEFAULT_MAX_OUTPUT_BYTES = 32 * 1024;

export class BackgroundSessionManager {
  private sessions = new Map<string, InternalSession>();
  private counter = 0;

  start(input: {
    requirementId: string;
    cwd: string;
    command: string;
    maxOutputBytes?: number;
  }): BackgroundSessionInfo {
    this.counter += 1;
    const sessionId = `bg_${Date.now().toString(36)}_${this.counter}`;
    const maxOutputBytes = input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

    const child = spawn('/bin/sh', ['-lc', input.command], {
      cwd: input.cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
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
    };

    const appendOutput = (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      session.output += text;
      if (session.output.length > session.maxOutputBytes) {
        session.output = session.output.slice(-session.maxOutputBytes);
        session.truncated = true;
      }
    };

    child.stdout?.on('data', appendOutput);
    child.stderr?.on('data', appendOutput);

    child.on('exit', (code) => {
      if (session.status === 'running') {
        session.status = 'exited';
      }
      session.exitCode = code ?? null;
      session.endedAt = Date.now();
    });

    child.on('error', (err) => {
      appendOutput(Buffer.from(`\n[spawn error] ${err.message}\n`));
      if (session.status === 'running') {
        session.status = 'exited';
      }
      session.exitCode = -1;
      session.endedAt = Date.now();
    });

    this.sessions.set(sessionId, session);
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
    const pid = session.child.pid;
    try {
      if (pid && process.platform !== 'win32') {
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
        if (pid && process.platform !== 'win32') {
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
    };
  }
}

export const backgroundSessionManager = new BackgroundSessionManager();
