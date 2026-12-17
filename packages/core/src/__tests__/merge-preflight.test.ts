import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveParallelMissionBadge } from '../state-machine/brigade-workflow.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';

const tempDirs: string[] = [];

function createGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u10-merge-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: dir });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'shared.ts'), 'export const version = 1;\n', 'utf-8');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-10 non-destructive git merge-tree conflict preflight & parallel badges', () => {
  it('detects clean vs conflicting branches without touching the main working tree or index', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();

    // Branch 1: clean non-overlapping addition
    const wtClean = await wm.ensureWorktree(repo, 'REQ-301', 'clean-feature');
    fs.writeFileSync(path.join(wtClean.worktreePath, 'src', 'extra.ts'), 'export const ok = true;\n');
    execFileSync('git', ['add', '-A'], { cwd: wtClean.worktreePath });
    execFileSync('git', ['commit', '-m', 'feat: add extra'], { cwd: wtClean.worktreePath });

    const cleanRes = await wm.checkMergeClean(repo, wtClean.branchName, 'main');
    expect(cleanRes.ok).toBe(true);
    expect(cleanRes.clean).toBe(true);
    expect(cleanRes.conflictingFiles).toEqual([]);

    // Branch 2: conflicting edit on src/shared.ts against new commit on main
    const wtConflict = await wm.ensureWorktree(repo, 'REQ-302', 'conflict-feature');
    fs.writeFileSync(path.join(wtConflict.worktreePath, 'src', 'shared.ts'), 'export const version = 200;\n');
    execFileSync('git', ['add', '-A'], { cwd: wtConflict.worktreePath });
    execFileSync('git', ['commit', '-m', 'feat: branch version 200'], { cwd: wtConflict.worktreePath });

    fs.writeFileSync(path.join(repo, 'src', 'shared.ts'), 'export const version = 999;\n');
    execFileSync('git', ['add', '-A'], { cwd: repo });
    execFileSync('git', ['commit', '-m', 'feat: main version 999'], { cwd: repo });

    const conflictRes = await wm.checkMergeClean(repo, wtConflict.branchName, 'main');
    expect(conflictRes.ok).toBe(true);
    expect(conflictRes.clean).toBe(false);
    expect(conflictRes.conflictingFiles).toContain('src/shared.ts');

    // Main working tree must remain 100% clean
    const statusAfter = execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf-8' });
    expect(statusAfter.trim()).toBe('');
  });

  it('derives parallel mission-control status badges accurately', () => {
    expect(deriveParallelMissionBadge({ stage: 'build', status: 'waiting_human', kind: 'feature' })).toEqual({
      label: '待拍板',
      tone: 'warning',
    });
    expect(deriveParallelMissionBadge({ stage: 'build', status: 'running', kind: 'feature' })).toEqual({
      label: '运行中',
      tone: 'running',
    });
    expect(deriveParallelMissionBadge({ stage: 'build', status: 'blocked', kind: 'feature' })).toEqual({
      label: '需处理',
      tone: 'danger',
    });
    expect(deriveParallelMissionBadge({ stage: 'done', status: 'idle', kind: 'feature' })).toEqual({
      label: '已就绪',
      tone: 'success',
    });
  });
});
