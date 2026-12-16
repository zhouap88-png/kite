import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorktreeManager } from '../worktree/worktree-manager.js';

describe('Q-17 diff for a workspace that is not a git repository', () => {
  it('returns a short explanation instead of raw git usage output', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-q17-'));
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
    const diff = await new WorktreeManager().getDiff(dir);
    expect(diff).toMatch(/不是 Git 仓库/);
    expect(diff).not.toMatch(/usage|unknown option/i);
    expect(diff.length).toBeLessThan(120);
  });
});

describe('Q-18 diff covers work already committed on the requirement branch', () => {
  it('includes committed and uncommitted changes relative to where the branch forked', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-q18-'));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'kite',
      GIT_AUTHOR_EMAIL: 'kite@example.test',
      GIT_COMMITTER_NAME: 'kite',
      GIT_COMMITTER_EMAIL: 'kite@example.test',
    };
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
    git(repo, 'init', '-q');
    fs.writeFileSync(path.join(repo, 'base.ts'), 'export const base = 1;\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'base');

    const manager = new WorktreeManager();
    const { worktreePath } = await manager.ensureWorktree(repo, 'REQ-101', 'feature');
    fs.writeFileSync(path.join(worktreePath, 'feature.ts'), 'export const feature = true;\n');
    git(worktreePath, 'add', '.');
    git(worktreePath, 'commit', '-qm', 'feature');
    fs.writeFileSync(path.join(worktreePath, 'wip.ts'), 'export const wip = 1;\n');
    git(worktreePath, 'add', 'wip.ts');

    const diff = await manager.getDiff(worktreePath);
    expect(diff).toContain('feature.ts');
    expect(diff).toContain('wip.ts');
    expect(diff).not.toContain('base.ts');

    const mainDiff = await manager.getDiff(repo);
    expect(mainDiff).not.toContain('feature.ts');
  });
});
