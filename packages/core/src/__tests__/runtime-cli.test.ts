import { describe, expect, it } from 'vitest';
import { buildExternalCliArgs } from '../runtime/external-cli-runtime.js';
import { resolveSubagentTools } from '../runtime/native-runtime.js';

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

  it('Q-15: grants only allow-listed test/read-only Bash patterns when canRunShell is true', () => {
    const args = buildExternalCliArgs('claude_code', 'run tests', {
      canWrite: true,
      canRunShell: true,
      isGitRepo: true,
    });
    expect(args).toContain('--allowedTools');
    expect(args).toContain('Bash(pnpm test:*)');
    expect(args).toContain('Bash(pnpm typecheck:*)');
    expect(args.some((a) => a.includes('rm ') || a === 'Bash(*)')).toBe(false);
  });
});

describe('Q-16 subagents never exceed their parent role', () => {
  const readOnlyParent = ['read_file', 'grep_search', 'spawn_subagent'];
  const devParent = ['read_file', 'grep_search', 'edit_file', 'write_file', 'run_command', 'git_diff', 'spawn_subagent'];

  it('denies write/shell tools to a subagent spawned by a read-only role even when readOnly=false', () => {
    const tools = resolveSubagentTools(readOnlyParent, false);
    expect(tools).not.toContain('write_file');
    expect(tools).not.toContain('edit_file');
    expect(tools).not.toContain('run_command');
    expect(tools).toContain('read_file');
  });

  it('lets a writing role delegate writing work', () => {
    expect(resolveSubagentTools(devParent, false)).toEqual(
      expect.arrayContaining(['edit_file', 'write_file', 'run_command'])
    );
  });

  it('keeps readOnly subagents read-only for everyone and never re-grants spawn_subagent', () => {
    for (const parent of [readOnlyParent, devParent]) {
      const tools = resolveSubagentTools(parent, true);
      expect(tools.some((t) => ['edit_file', 'write_file', 'run_command', 'spawn_subagent'].includes(t))).toBe(false);
    }
  });
});
