import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ExternalCliRuntime } from '../runtime/external-cli-runtime.js';
import type { CompiledRunContext, RuntimeToolCallbacks } from '../types.js';

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const originalPath = process.env.PATH;

/**
 * Puts a fake `claude` on PATH so the adapter can be exercised without the real CLI.
 * `body` is a shell snippet; it always ends with a long sleep so an un-killed run hangs.
 */
function installFakeCli(body: string): { binDir: string; workDir: string } {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cli-bin-'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cli-work-'));
  const script = path.join(binDir, 'claude');
  fs.writeFileSync(script, `#!/bin/sh\n${body}\nsleep 30\n`, { mode: 0o755 });
  process.env.PATH = `${binDir}:${originalPath}`;
  return { binDir, workDir };
}

function makeCtx(workDir: string): CompiledRunContext {
  return {
    requirement: { id: 'REQ-1', title: 't', stage: 'build', worktreePath: workDir },
    workspace: { id: 'w', name: 'w', repoPath: workDir },
    actor: { id: 'a', name: '研发', kind: 'agent', roleKey: 'dev', allowedTools: [], systemPrompt: 'p' },
    latestSpec: null,
    lastHandoff: null,
    recentMessages: [],
    worktreeStatusSummary: 'clean',
    settings: {},
  } as unknown as CompiledRunContext;
}

async function drain(
  runtime: ExternalCliRuntime,
  ctx: CompiledRunContext,
  signal: AbortSignal,
  onStart?: () => void
): Promise<void> {
  for await (const _chunk of runtime.run(ctx, {} as RuntimeToolCallbacks, signal)) {
    onStart?.();
  }
}

/** Fails loudly instead of hanging: a run that ignores the abort never yields another chunk. */
async function drainWithin(
  runtime: ExternalCliRuntime,
  ctx: CompiledRunContext,
  signal: AbortSignal,
  ms: number,
  onStart?: () => void
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`run did not stop within ${ms}ms`)), ms);
  });
  try {
    await Promise.race([drain(runtime, ctx, signal, onStart), guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

describe('W-05 pausing an external CLI run actually stops it', () => {
  afterEach(() => {
    process.env.PATH = originalPath;
  });

  it(
    'does not run to completion when the signal was already aborted',
    async () => {
      const doneFile = path.join(os.tmpdir(), `wb-abort-done-${Date.now()}`);
      const { workDir } = installFakeCli(`sleep 2\necho x > ${JSON.stringify(doneFile)}`);

      const controller = new AbortController();
      controller.abort();

      const runtime = new ExternalCliRuntime('claude_code');
      await drainWithin(runtime, makeCtx(workDir), controller.signal, 8000);

      expect(fs.existsSync(doneFile)).toBe(false);
    },
    30_000
  );

  it(
    'kills the tool subprocesses the CLI spawned, not just the CLI itself',
    async () => {
      const grandchildFile = path.join(os.tmpdir(), `wb-abort-grand-${Date.now()}`);
      const { workDir } = installFakeCli(
        `sleep 30 &\necho $! > ${JSON.stringify(grandchildFile)}\nsleep 1`
      );

      const controller = new AbortController();
      const runtime = new ExternalCliRuntime('claude_code');
      const run = drainWithin(runtime, makeCtx(workDir), controller.signal, 8000);

      for (let i = 0; i < 100 && !fs.existsSync(grandchildFile); i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const grandchildPid = Number(fs.readFileSync(grandchildFile, 'utf8').trim());
      expect(alive(grandchildPid)).toBe(true);

      controller.abort();
      await run;
      await new Promise((r) => setTimeout(r, 500));

      expect(alive(grandchildPid)).toBe(false);
    },
    30_000
  );
});

describe('ExternalCliRuntime respects an already-aborted signal (K-15)', () => {
  it('does not spawn the CLI binary when the signal is already aborted', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-cli-abort-'));
    const binDir = path.join(tmpDir, 'bin');
    const marker = path.join(tmpDir, 'cli-ran');
    fs.mkdirSync(binDir, { recursive: true });
    const fakeClaude = path.join(binDir, 'claude');
    fs.writeFileSync(fakeClaude, `#!/bin/sh\ntouch "${marker}"\necho done\n`, { mode: 0o755 });
    const oldPath = process.env.PATH ?? '';
    process.env.PATH = `${binDir}:${oldPath}`;

    const controller = new AbortController();
    controller.abort();
    const ctx = {
      requirement: { id: 'REQ-1', title: 'x', worktreePath: tmpDir, stage: 'build' },
      workspace: { name: 'w', repoPath: tmpDir },
      actor: {
        id: 'a',
        name: '研发',
        kind: 'agent',
        allowedTools: ['write_file', 'run_command'],
        roleKey: 'dev',
      },
      latestSpec: null,
      lastHandoff: null,
      recentMessages: [],
      worktreeStatusSummary: '',
      settings: {},
    } as unknown as CompiledRunContext;
    try {
      const chunks: unknown[] = [];
      for await (const chunk of new ExternalCliRuntime('claude_code').run(
        ctx,
        {} as never,
        controller.signal
      )) {
        chunks.push(chunk);
      }
      expect(chunks).toEqual([]);
      expect(fs.existsSync(marker)).toBe(false);
    } finally {
      process.env.PATH = oldPath;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
