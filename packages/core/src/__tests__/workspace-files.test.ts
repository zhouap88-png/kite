import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listWorkspaceFiles } from '../runtime/workspace-files.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u03-files-'));
  tempDirs.push(dir);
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

describe('U-03 listWorkspaceFiles bounded safe indexer', () => {
  it('returns POSIX relative paths while skipping ignored build/git/worktree directories and symlinks', () => {
    const outside = makeTempDir();
    const externalFile = path.join(outside, 'external.txt');
    fs.writeFileSync(externalFile, 'outside the workspace');
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(root, '.git', 'objects'), { recursive: true });
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.mkdirSync(path.join(root, '.relay-worktrees', 'req-1'), { recursive: true });
    fs.mkdirSync(path.join(root, '.kite', 'traces'), { recursive: true });
    fs.mkdirSync(path.join(root, '.kite', 'skills', 'demo'), { recursive: true });

    fs.writeFileSync(path.join(root, 'README.md'), '# hi\n');
    fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(root, 'src', 'components', 'Button.tsx'), 'export const Btn = () => null;\n');
    fs.writeFileSync(path.join(root, '.kite', 'skills', 'demo', 'SKILL.md'), '# skill\n');
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), '');
    fs.writeFileSync(path.join(root, '.git', 'objects', 'abc'), '');
    fs.writeFileSync(path.join(root, 'dist', 'bundle.js'), '');
    fs.writeFileSync(path.join(root, '.relay-worktrees', 'req-1', 'leak.ts'), '');
    fs.writeFileSync(path.join(root, '.kite', 'traces', 'run_1.jsonl'), '');
    // Windows permits a standard user to create a directory junction. File
    // symlinks require privileges that contributors may not have.
    const windows = process.platform === 'win32';
    fs.symlinkSync(outside, path.join(root, 'src', 'linked-dir'), windows ? 'junction' : 'dir');
    if (!windows) fs.symlinkSync(externalFile, path.join(root, 'src', 'linked-file.txt'));

    const files = listWorkspaceFiles(root);
    expect(files).toContain('README.md');
    expect(files).toContain('src/index.ts');
    expect(files).toContain('src/components/Button.tsx');
    expect(files).toContain('.kite/skills/demo/SKILL.md');
    expect(files).not.toContain('node_modules/pkg/index.js');
    expect(files).not.toContain('dist/bundle.js');
    expect(files).not.toContain('.relay-worktrees/req-1/leak.ts');
    expect(files).not.toContain('.kite/traces/run_1.jsonl');
    expect(files).not.toContain('src/linked-dir/external.txt');
    if (!windows) expect(files).not.toContain('src/linked-file.txt');
  });

  it('respects maxFiles upper bound', () => {
    const root = makeTempDir();
    for (let i = 0; i < 15; i++) {
      fs.writeFileSync(path.join(root, `file-${String(i).padStart(2, '0')}.ts`), 'export {};\n');
    }
    const files = listWorkspaceFiles(root, { maxFiles: 5 });
    expect(files).toHaveLength(5);
  });
});
