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

describe('private files from older clients', () => {
  const picture = '.kite/screenshots/page-1798588093157.png';

  it.each([
    ['untracked', picture],
    ['staged', picture],
    ['nested', '项目 A/' + picture],
    ['staged', '.kite/traces/run_x-32.jsonl'],
    ['nested', '项目 A/.kite/traces/run_3.jsonl'],
    ['mixed-case', '.KITE/Traces/run_Y.jsonl'],
  ])('blocks PR, merge and push before touching the index for %s files (%s)', async (state, capture) => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const { branchName, worktreePath } = await wm.ensureWorktree(repo, 'REQ-321', 'preview');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: worktreePath }).toString();
    const trace = capture.endsWith('.jsonl');
    const folder = trace ? '.kite/traces/' : '.kite/screenshots/';
    if (trace && state !== 'staged') fs.writeFileSync(path.join(worktreePath, '.gitignore'), '!.kite/traces/\n');
    fs.mkdirSync(path.dirname(path.join(worktreePath, capture)), { recursive: true });
    fs.writeFileSync(path.join(worktreePath, capture), 'private data');
    fs.writeFileSync(path.join(worktreePath, 'pending.txt'), 'user work');
    if (state === 'staged') git('add', '-f', capture);
    const head = git('rev-parse', 'HEAD');
    const before = git('status', '--porcelain', '-uall');
    const blocked = { ok: false, message: expect.stringContaining(folder) };
    expect(await wm.createPullRequest(worktreePath, 'Task', 'Report', { repoPath: repo, branchName })).toMatchObject(blocked);
    expect(await wm.checkMergeClean(repo, branchName, 'main', worktreePath)).toMatchObject(blocked);
    expect(await wm.mergeBranchToDefault(repo, branchName, 'main', worktreePath)).toMatchObject(blocked);
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-local-remote-'));
    tempDirs.push(remote);
    git('init', '-q', '--bare', remote);
    git('remote', 'add', 'origin', remote);
    expect(await wm.commitAndPush(worktreePath, branchName, 'sync')).toMatchObject({
      ok: false, reason: expect.stringContaining(folder),
    });
    expect(git('ls-remote', 'origin')).toBe('');
    expect(git('status', '--porcelain', '-uall')).toBe(before);
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(fs.readFileSync(path.join(worktreePath, capture), 'utf8')).toBe('private data');
  });

  it('does not fork old captures and still copies user files with similar names', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    fs.mkdirSync(path.dirname(path.join(repo, picture)), { recursive: true });
    const fixture = '.kite/screenshots/page-1-spec.png';
    for (const file of [picture, fixture]) fs.writeFileSync(path.join(repo, file), file);
    const fork = await wm.forkWorktree(repo, 'REQ-322', 'another');
    expect(fs.existsSync(path.join(fork.worktreePath, picture))).toBe(false);
    expect(fs.readFileSync(path.join(fork.worktreePath, fixture), 'utf8')).toBe(fixture);
    expect(await wm.checkMergeClean(repo, fork.branchName, 'main', fork.worktreePath)).toMatchObject({
      ok: true, uncommittedFiles: 1,
    });
  });

  it('allows removal of an already tracked capture and keeps ignored photos private', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const { branchName, worktreePath } = await wm.ensureWorktree(repo, 'REQ-323', 'remove');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: worktreePath }).toString();
    fs.mkdirSync(path.dirname(path.join(worktreePath, picture)), { recursive: true });
    fs.writeFileSync(path.join(worktreePath, picture), 'tracked');
    git('add', picture);
    git('commit', '-qm', 'historic capture');
    fs.unlinkSync(path.join(worktreePath, picture));
    fs.writeFileSync(path.join(worktreePath, '.gitignore'), '.kite/screenshots/\n');
    fs.writeFileSync(path.join(worktreePath, '.kite/screenshots/page-999.png'), 'ignored');
    expect(await wm.mergeBranchToDefault(repo, branchName, 'main', worktreePath)).toMatchObject({ ok: true });
    expect(git('ls-files', '.kite/screenshots')).toBe('');
    expect(git('ls-files', '.gitignore')).toContain('.gitignore');
  });
});

describe('U-10 non-destructive git merge-tree conflict preflight & parallel badges', () => {
  it('does not claim a merge when a linked checkout is missing or no longer readable as Git', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-304', 'removed-checkout');
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-empty-worktree-'));
    tempDirs.push(empty);
    for (const dir of [path.join(empty, 'missing'), empty]) {
      const result = await wm.checkMergeClean(repo, wt.branchName, 'main', dir);
      expect(result.ok).toBe(false);
      expect(result.clean).toBe(false);
      expect(result.alreadyMerged).not.toBe(true);
      expect(result.message).toContain('独立工作区');
    }
  });

  it('does not use a different branch in the same checkout as evidence that the task is merged', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-305', 'moved-checkout');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: wt.worktreePath });
    git('checkout', '--quiet', '-b', 'different-branch');
    const result = await wm.checkMergeClean(repo, wt.branchName, 'main', wt.worktreePath);
    expect(result.ok).toBe(false);
    expect(result.clean).toBe(false);
    expect(result.alreadyMerged).not.toBe(true);
    expect(result.message).toContain('分支');
    expect(git('branch', '--show-current').toString().trim()).toBe('different-branch');
  });

  it('distinguishes committed changes from pending edits before and after committing', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-306', 'pending-edits');
    const check = () => wm.checkMergeClean(repo, wt.branchName, 'main', wt.worktreePath);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: wt.worktreePath });
    expect(await check()).toMatchObject({ ok: true, clean: true, alreadyMerged: true });
    fs.writeFileSync(path.join(wt.worktreePath, 'extra.ts'), 'export const n = 1;\n');
    const pending = await check();
    expect(pending).toMatchObject({ ok: true, alreadyMerged: false, uncommittedFiles: 1 });
    expect(pending.message).toContain('1 个未提交文件');
    git('add', 'extra.ts');
    git('commit', '-q', '-m', 'add extra file');
    git('mv', 'extra.ts', 'renamed.ts');
    fs.writeFileSync(path.join(wt.worktreePath, 'notes.md'), 'local draft\n');
    const mixed = await check();
    expect(mixed).toMatchObject({ ok: true, clean: true, uncommittedFiles: 2 });
    expect(mixed.message).toContain('已提交');
    expect(mixed.message).toContain('2 个未提交文件');
    expect(mixed.message).not.toContain('可无冲突合入');
    expect(git('status', '--porcelain').toString()).toContain('renamed.ts');
    expect(fs.existsSync(path.join(repo, 'extra.ts'))).toBe(false);
  });

  it('reports a missing base as an unavailable check rather than a merge conflict', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-307', 'unknown-base');
    const result = await wm.checkMergeClean(repo, wt.branchName, 'missing-base', wt.worktreePath);
    expect(result).toMatchObject({ ok: false, clean: false, conflictingFiles: [] });
    expect(result.message).not.toContain('冲突');
  });

  it('keeps a manually switched branch untouched when merge or PR is requested', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const { branchName, worktreePath } = await wm.ensureWorktree(repo, 'REQ-308', 'switch-before-action');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: worktreePath }).toString().trim();
    git('checkout', '--quiet', '-b', 'req/someone-else');
    fs.writeFileSync(path.join(worktreePath, 'local.txt'), 'other branch\n');
    const head = git('rev-parse', 'HEAD');
    const before = git('status', '--porcelain');
    const merged = await wm.mergeBranchToDefault(repo, branchName, 'main', worktreePath);
    expect(merged.ok).toBe(false);
    expect(merged.message).toContain('与任务');
    // This fixture has no remote. Check the target before even selecting a hosting provider.
    const pr = await wm.createPullRequest(worktreePath, 'Task', 'Report', { repoPath: repo, branchName });
    expect(pr.ok).toBe(false);
    expect(pr.message).toContain('与任务');
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(git('status', '--porcelain')).toBe(before);
    expect(git('branch', '--show-current')).toBe('req/someone-else');
    expect(fs.existsSync(path.join(repo, 'local.txt'))).toBe(false);
  });

  it('refuses to act on an unrelated checkout with the same branch name', async () => {
    const repo = createGitRepo();
    const other = createGitRepo();
    const wm = new WorktreeManager();
    const { branchName } = await wm.ensureWorktree(repo, 'REQ-309', 'same-name');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: other }).toString().trim();
    git('checkout', '--quiet', '-b', branchName);
    fs.writeFileSync(path.join(other, 'unrelated.txt'), 'local draft\n');
    const before = git('status', '--porcelain');
    const status = await wm.checkMergeClean(repo, branchName, 'main', other);
    expect(status.ok).toBe(false);
    expect((await wm.mergeBranchToDefault(repo, branchName, 'main', other)).ok).toBe(false);
    const pr = await wm.createPullRequest(other, 'Task', 'Report', { repoPath: repo, branchName });
    expect(pr.ok).toBe(false);
    expect(pr.message).toContain('工作区');
    expect(git('status', '--porcelain')).toBe(before);
  });

  it('recognizes a worktree by both its original path and the native path Git may use on Windows', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-312', 'checkout-alias');
    fs.writeFileSync(path.join(wt.worktreePath, '新 文档.txt'), 'pending\n');
    // On Windows the temp root can contain a DOS short name (e.g. ADMINI~1).
    for (const cwd of [wt.worktreePath, fs.realpathSync.native(wt.worktreePath)]) {
      const status = await wm.checkMergeClean(repo, wt.branchName, 'main', cwd);
      expect(status).toMatchObject({ ok: true, alreadyMerged: false, uncommittedFiles: 1 });
    }
  });

  it('rejects a different repository that replaced a linked checkout at the same path and branch', async () => {
    const repo = createGitRepo();
    const other = createGitRepo();
    const wm = new WorktreeManager();
    const { branchName, worktreePath } = await wm.ensureWorktree(repo, 'REQ-313', 'replaced');
    fs.renameSync(worktreePath, worktreePath + '-moved');
    fs.renameSync(other, worktreePath);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: worktreePath }).toString().trim();
    git('checkout', '--quiet', '-b', branchName);
    fs.writeFileSync(path.join(worktreePath, 'only-here.txt'), 'draft\n');
    const before = git('status', '--porcelain');
    expect((await wm.checkMergeClean(repo, branchName, 'main', worktreePath)).ok).toBe(false);
    expect((await wm.mergeBranchToDefault(repo, branchName, 'main', worktreePath)).ok).toBe(false);
    const pr = await wm.createPullRequest(worktreePath, 'Task', 'Body', { repoPath: repo, branchName });
    expect(pr.ok).toBe(false);
    expect(pr.message).toContain('独立工作区');
    expect(git('status', '--porcelain')).toBe(before);
  });

  it('does not auto-commit task edits if the main checkout is dirty or the target is missing', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-310', 'main-not-ready');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: wt.worktreePath }).toString().trim();
    fs.writeFileSync(path.join(wt.worktreePath, 'pending.txt'), 'draft\n');
    const before = git('status', '--porcelain');
    const missing = await wm.mergeBranchToDefault(repo, wt.branchName, 'missing-base', wt.worktreePath);
    expect(missing.ok).toBe(false);
    expect(git('status', '--porcelain')).toBe(before);
    fs.writeFileSync(path.join(repo, 'mine.txt'), 'unrelated\n');
    const blocked = await wm.mergeBranchToDefault(repo, wt.branchName, 'main', wt.worktreePath);
    expect(blocked.ok).toBe(false);
    expect(git('status', '--porcelain')).toBe(before);
    expect(fs.readFileSync(path.join(repo, 'mine.txt'), 'utf8')).toBe('unrelated\n');
  });

  it('refuses to merge a stale branch if its expected checkout went away', async () => {
    const repo = createGitRepo();
    const wm = new WorktreeManager();
    const wt = await wm.ensureWorktree(repo, 'REQ-311', 'missing-on-merge');
    const result = await wm.mergeBranchToDefault(repo, wt.branchName, 'main', path.join(repo, 'missing'));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('独立工作区');
  });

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
