import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RelayDatabase,
  RelayOrchestrator,
  WorktreeManager,
  formatDiffLineRangeRef,
  parseUnifiedDiff,
} from '../index.js';

function initGitRepo(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'a.ts'), 'export const a = 1;\nexport const keep = true;\n', 'utf-8');
  fs.writeFileSync(path.join(dir, 'b.ts'), 'export const b = 1;\n', 'utf-8');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

describe('P-02 structured unified diff parser & single-file revert', () => {
  it('parses multi-file unified git diffs with accurate line numbers and + / - counts', () => {
    const sample = [
      'diff --git a/src/app.ts b/src/app.ts',
      'index 1111111..2222222 100644',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -10,4 +10,5 @@ export function boot() {',
      '   const port = 3000;',
      '-  console.log("old");',
      '+  console.log("new");',
      '+  console.log("ready");',
      '   return port;',
      ' }',
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+export const created = true;',
      '+export const v = 2;',
    ].join('\n');

    const parsed = parseUnifiedDiff(sample);
    expect(parsed.emptyReason).toBeNull();
    expect(parsed.files).toHaveLength(2);
    expect(parsed.totalAdditions).toBe(4);
    expect(parsed.totalDeletions).toBe(1);

    const appFile = parsed.files[0]!;
    expect(appFile.filePath).toBe('src/app.ts');
    expect(appFile.status).toBe('modified');
    expect(appFile.additions).toBe(2);
    expect(appFile.deletions).toBe(1);
    expect(appFile.hunks[0]!.lines[0]).toEqual({
      type: 'context',
      content: '  const port = 3000;',
      oldLineNumber: 10,
      newLineNumber: 10,
    });
    expect(appFile.hunks[0]!.lines[1]).toEqual({
      type: 'del',
      content: '  console.log("old");',
      oldLineNumber: 11,
      newLineNumber: null,
    });
    expect(appFile.hunks[0]!.lines[2]).toEqual({
      type: 'add',
      content: '  console.log("new");',
      oldLineNumber: null,
      newLineNumber: 11,
    });

    const newFile = parsed.files[1]!;
    expect(newFile.status).toBe('added');
    expect(newFile.additions).toBe(2);

    expect(formatDiffLineRangeRef('src/app.ts', 11, 12)).toBe('@src/app.ts#L11-12');
    expect(formatDiffLineRangeRef('src/app.ts', 11, 11)).toBe('@src/app.ts#L11');
  });

  it('surfaces untracked files in getDiff and discards a single file without touching sibling edits', async () => {
    const repo = initGitRepo('kite-discard-file-');
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const wm = new WorktreeManager();
    try {
      const ws = await orch.createWorkspace({ name: 'discard-ws', repoPath: repo });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '单文件回滚测试',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      const wt = await orch.ensureRequirementWorktree(req.id);
      const wtPath = wt.worktreePath!;
      expect(wtPath).toBeTruthy();

      // Modify a.ts, modify b.ts, and create untracked c.ts
      fs.writeFileSync(path.join(wtPath, 'a.ts'), 'export const a = 999;\n', 'utf-8');
      fs.writeFileSync(path.join(wtPath, 'b.ts'), 'export const b = 888;\n', 'utf-8');
      fs.writeFileSync(path.join(wtPath, 'c.ts'), 'export const c = 777;\n', 'utf-8');

      const rawDiff = await wm.getDiff(wtPath);
      const parsed = parseUnifiedDiff(rawDiff);
      const paths = parsed.files.map((f) => f.filePath);
      expect(paths).toContain('a.ts');
      expect(paths).toContain('b.ts');
      expect(paths).toContain('c.ts');

      // Discard only a.ts and untracked c.ts; b.ts must stay modified!
      const resA = await orch.discardRequirementFile(req.id, 'a.ts');
      expect(resA.ok).toBe(true);
      expect(fs.readFileSync(path.join(wtPath, 'a.ts'), 'utf-8')).toContain('export const a = 1;');

      const resC = await orch.discardRequirementFile(req.id, 'c.ts');
      expect(resC.ok).toBe(true);
      expect(fs.existsSync(path.join(wtPath, 'c.ts'))).toBe(false);

      expect(fs.readFileSync(path.join(wtPath, 'b.ts'), 'utf-8')).toContain('export const b = 888;');

      // Path escape must be rejected
      const escapeRes = await orch.discardRequirementFile(req.id, '../outside.ts');
      expect(escapeRes.ok).toBe(false);
    } finally {
      db.close();
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
});
