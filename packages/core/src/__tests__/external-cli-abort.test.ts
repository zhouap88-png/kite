import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { whichBin } from '../runtime/acp-runtime.js';
import { writeWindowsCli } from './fixtures/windows-cli.js';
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

const fixtures: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const dir of fixtures.splice(0)) {
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

async function installFakeCli(body: string) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-cli-abort-'));
  fixtures.push(workDir);
  const binDir = path.join(workDir, 'bin');
  fs.mkdirSync(binDir);
  const source = "import fs from 'node:fs';\n" + body;
  let executable: string;
  if (process.platform === 'win32') {
    executable = writeWindowsCli(binDir, 'claude', source);
  } else {
    executable = path.join(binDir, 'claude');
    fs.writeFileSync(path.join(binDir, 'package.json'), '{"type":"module"}');
    fs.writeFileSync(executable, '#!/usr/bin/env node\n' + source, { mode: 0o755 });
  }
  vi.stubEnv('PATH', [binDir, path.dirname(process.execPath), process.env.PATH].join(path.delimiter));
  // Never launch a developer's real Claude installation when the fixture is broken.
  expect(await whichBin('claude')).toBe(executable);
  return workDir;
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
  it(
    'does not run to completion when the signal was already aborted',
    async () => {
      const workDir = await installFakeCli(`
        setTimeout(() => fs.writeFileSync('done', 'x'), 2000);
        setTimeout(() => {}, 30000);
      `);

      const controller = new AbortController();
      controller.abort();

      const runtime = new ExternalCliRuntime('claude_code');
      await drainWithin(runtime, makeCtx(workDir), controller.signal, 8000);

      expect(fs.existsSync(path.join(workDir, 'done'))).toBe(false);
    },
    30_000
  );

  it(
    'kills the tool subprocesses the CLI spawned, not just the CLI itself',
    async () => {
      const workDir = await installFakeCli(`
        import { spawn } from 'node:child_process';
        const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)']);
        fs.writeFileSync('grandchild', String(child.pid));
      `);
      const marker = path.join(workDir, 'grandchild');
      const controller = new AbortController();
      const runtime = new ExternalCliRuntime('claude_code');
      const run = drainWithin(runtime, makeCtx(workDir), controller.signal, 25_000);
      let pid: number;
      try {
        // A spawn error or premature exit must fail immediately, not become an
        // unhandled rejection while we wait for the marker.
        await Promise.race([
          expect.poll(() => fs.existsSync(marker) && fs.statSync(marker).size > 0, {
            timeout: 15_000,
          }).toBe(true),
          run.then(() => { throw new Error('CLI exited before it started a child'); }),
        ]);
        pid = Number(fs.readFileSync(marker, 'utf8'));
        expect(pid).toBeGreaterThan(0);
        expect(alive(pid)).toBe(true);
      } finally {
        controller.abort();
        await run;
      }
      await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);
    },
    35_000
  );
});

describe('ExternalCliRuntime respects an already-aborted signal (K-15)', () => {
  it('does not spawn the CLI binary when the signal is already aborted', async () => {
    const tmpDir = await installFakeCli("fs.writeFileSync('cli-ran', 'x');");
    const marker = path.join(tmpDir, 'cli-ran');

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
  });
});
