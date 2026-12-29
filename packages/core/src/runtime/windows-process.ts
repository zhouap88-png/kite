import { execFile, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

export function windowsSystemBinary(
  binary: 'cmd.exe' | 'taskkill.exe' | 'tar.exe',
  root = process.env.SystemRoot || 'C:\\Windows'
): string {
  return path.win32.join(root, 'System32', binary);
}

// Only project shell commands belong here. CLI prompts and editor paths use spawn's
// argument array directly, never cmd.exe. /d disables registry-based AutoRun scripts.
export function windowsCommand(line: string) {
  return {
    command: windowsSystemBinary('cmd.exe'),
    args: ['/d', '/s', '/c', '"' + line + '"'],
    windowsVerbatimArguments: true,
    windowsHide: true,
  } as const;
}

const stopping = new WeakSet<ChildProcess>();

export function stopWindowsTree(child: ChildProcess): void {
  // Never target an exited process. Its PID could already belong to another child.
  if (!child.pid || child.exitCode !== null || child.signalCode !== null || stopping.has(child)) return;
  stopping.add(child);
  execFile(
    windowsSystemBinary('taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'],
    { windowsHide: true, timeout: 10_000 },
    (error) => {
      if (error && child.exitCode === null && child.signalCode === null) child.kill();
    }
  );
}

export function execWindowsCommand(
  line: string,
  options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number }
): Promise<{ stdout: string; stderr: string }> {
  const { command, args, ...flags } = windowsCommand(line);
  // execFile's built-in timeout only kills cmd.exe. Keep it alive until taskkill
  // has seen the full child tree, including the actual test runner.
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      ...flags, cwd: options.cwd, env: options.env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const streams = { stdout: [] as Buffer[], stderr: [] as Buffer[] };
    const sizes = { stdout: 0, stderr: 0 };
    let failure: Error | null = null;
    const stop = (reason: string) => {
      failure ??= new Error(reason);
      stopWindowsTree(child);
    };
    const timer = options.timeout > 0
      ? setTimeout(() => stop('Command timed out after ' + options.timeout + 'ms'), options.timeout)
      : undefined;
    for (const stream of ['stdout', 'stderr'] as const) {
      child[stream].on('data', (chunk: Buffer) => {
        const remaining = options.maxBuffer - sizes[stream];
        if (remaining > 0) streams[stream].push(chunk.subarray(0, remaining));
        sizes[stream] += chunk.length;
        if (chunk.length > remaining) stop(stream + ' exceeded the command output limit');
      });
    }
    child.on('error', (err) => { failure ??= err; });
    child.once('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(streams.stdout).toString('utf8');
      const stderr = Buffer.concat(streams.stderr).toString('utf8');
      if (failure) {
        reject(Object.assign(failure, { code: null, stdout, stderr: [stderr, failure.message].filter(Boolean).join('\n') }));
      } else if (code !== 0) {
        reject(Object.assign(new Error('Command exited with status ' + code), { code, stdout, stderr }));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}
