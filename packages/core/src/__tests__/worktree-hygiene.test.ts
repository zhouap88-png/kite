import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WorktreeManager } from '../worktree/worktree-manager.js';

const tempDirs: string[] = [];

function createTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u01-wt-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'README.md'), '# Test Repo\n', 'utf-8');
  execFileSync('git', ['add', 'README.md'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('U-01 worktree prune resilience & .kite/traces hygiene', () => {
  it('recovers cleanly via git worktree prune when a requirement branch was locked by a deleted worktree directory', async () => {
    const repo = createTempGitRepo();
    const wm = new WorktreeManager();
    const branchName = wm.requirementBranchName('REQ-201', 'fix-login');
    const orphanDir = path.join(repo, '.relay-worktrees', 'orphan-holder');
    fs.mkdirSync(path.dirname(orphanDir), { recursive: true });
    execFileSync('git', ['worktree', 'add', '-b', branchName, orphanDir], { cwd: repo });

    // Simulate user or crash deleting the worktree directory without `git worktree remove`
    fs.rmSync(orphanDir, { recursive: true, force: true });

    const info = await wm.ensureWorktree(repo, 'REQ-201', 'fix-login', { branchName });
    expect(fs.existsSync(info.worktreePath)).toBe(true);
    expect(info.branchName).toBe(branchName);
  });

  it('excludes .kite/traces/ from git status in both repo and requirement worktree, and ignores it in Kite root .gitignore', async () => {
    const repo = createTempGitRepo();
    const wm = new WorktreeManager();
    const info = await wm.ensureWorktree(repo, 'REQ-202', 'trace-hygiene');

    const repoTraceDir = path.join(repo, '.kite', 'traces');
    fs.mkdirSync(repoTraceDir, { recursive: true });
    fs.writeFileSync(path.join(repoTraceDir, 'run_1.jsonl'), '{"step":1}\n', 'utf-8');

    const wtTraceDir = path.join(info.worktreePath, '.kite', 'traces');
    fs.mkdirSync(wtTraceDir, { recursive: true });
    fs.writeFileSync(path.join(wtTraceDir, 'run_2.jsonl'), '{"step":1}\n', 'utf-8');

    const repoPorcelain = execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf-8' });
    const wtPorcelain = execFileSync('git', ['status', '--porcelain'], {
      cwd: info.worktreePath,
      encoding: 'utf-8',
    });
    expect(repoPorcelain.trim()).toBe('');
    expect(wtPorcelain.trim()).toBe('');

    const rootGitignore = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../../../.gitignore'),
      'utf-8'
    );
    expect(rootGitignore.split(/\r?\n/)).toContain('.kite/traces/');
  });
});
