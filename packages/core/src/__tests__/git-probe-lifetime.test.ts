import { execFile } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectTouchedFiles } from '../runtime/harness-gate.js';

vi.mock('node:child_process', async (load) => ({
  ...await load<typeof import('node:child_process')>(),
  execFile: vi.fn(),
}));

describe('Git process lifetime at handoff', () => {
  afterEach(() => vi.clearAllMocks());

  it.each(['status', 'diff'])('waits for the other Git process when %s fails first', async (failed) => {
    let returned = false;
    const result = collectTouchedFiles('fixture').then(value => {
      returned = true;
      return value;
    });
    const calls = vi.mocked(execFile).mock.calls;
    expect(calls).toHaveLength(2);
    const finish = (subcommand: string, error: Error | null, stdout = '') => {
      const call = calls.find(([, args]) => Array.isArray(args) && args.includes(subcommand));
      expect(call?.[0]).toBe('git');
      const done = call?.at(-1) as (error: Error | null, result: { stdout: string }) => void;
      done(error, { stdout });
    };
    finish(failed, new Error('git failed'));
    await new Promise<void>(resolve => setImmediate(resolve));
    // Windows keeps the cwd locked as long as the other process is alive.
    expect(returned).toBe(false);
    if (failed === 'diff') {
      finish('status', null, ' M changed.txt\0');
      await expect(result).resolves.toEqual({ touchedFiles: ['changed.txt'], diffStat: '' });
    } else {
      finish('diff', null, '  changed.txt | 1 +\n');
      await expect(result).resolves.toEqual({ touchedFiles: [], diffStat: 'changed.txt | 1 +' });
    }
  });
});
