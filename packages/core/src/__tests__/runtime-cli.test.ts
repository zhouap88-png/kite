import { describe, expect, it } from 'vitest';
import { buildExternalCliArgs } from '../runtime/external-cli-runtime.js';

describe('Q-14 external CLI runtimes get permissions that match the role', () => {
  it('lets a writing role edit files under Claude Code headless mode', () => {
    expect(buildExternalCliArgs('claude_code', 'do it', { canWrite: true, isGitRepo: true })).toEqual([
      '-p',
      'do it',
      '--permission-mode',
      'acceptEdits',
    ]);
  });

  it('keeps read-only roles in plan mode', () => {
    expect(buildExternalCliArgs('claude_code', 'review', { canWrite: false, isGitRepo: true })).toContain('plan');
  });

  it('opens a workspace-write sandbox for codex writers and read-only for reviewers', () => {
    expect(buildExternalCliArgs('codex', 'do it', { canWrite: true, isGitRepo: true })).toEqual([
      'exec',
      '--sandbox',
      'workspace-write',
      'do it',
    ]);
    expect(buildExternalCliArgs('codex', 'review', { canWrite: false, isGitRepo: true })).toEqual([
      'exec',
      '--sandbox',
      'read-only',
      'review',
    ]);
  });

  it('only skips the codex git check for folders Kite already runs without git', () => {
    expect(buildExternalCliArgs('codex', 'x', { canWrite: true, isGitRepo: false })).toContain('--skip-git-repo-check');
    expect(buildExternalCliArgs('codex', 'x', { canWrite: true, isGitRepo: true })).not.toContain('--skip-git-repo-check');
  });

  it('never escalates to bypass modes', () => {
    const all = [true, false].flatMap((canWrite) =>
      (['claude_code', 'codex'] as const).flatMap((t) => buildExternalCliArgs(t, 'x', { canWrite, isGitRepo: false }))
    );
    expect(all.some((a) => /bypass|danger/i.test(a))).toBe(false);
  });
});
