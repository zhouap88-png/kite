import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ExternalCliRuntime } from '../runtime/external-cli-runtime.js';
import type { CompiledRunContext } from '../types.js';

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
