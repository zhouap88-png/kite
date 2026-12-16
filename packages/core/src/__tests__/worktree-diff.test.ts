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
