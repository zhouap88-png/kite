import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectTouchedFiles, loadVerifyConfig } from '../runtime/harness-gate.js';
import { loadWorkspaceHooks } from '../runtime/hooks-runner.js';

describe('Windows project files', () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-project-'));
    fs.mkdirSync(path.join(repo, '.kite'));
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it.each(['utf8', 'utf16le'] as const)('reads PowerShell %s JSON with a byte order mark', (enc) => {
    const cfg = { commands: ['node check.mjs'] };
    const hooks = { preHandoff: [{ command: 'node lint.mjs' }] };
    for (const [name, data] of [['verify', cfg], ['hooks', hooks]] as const) {
      fs.writeFileSync(path.join(repo, '.kite', name + '.json'), '\uFEFF' + JSON.stringify(data) + '\r\n', enc);
    }
    expect(loadVerifyConfig(repo, repo)).toEqual(cfg);
    expect(loadWorkspaceHooks(repo)).toEqual(hooks);
  });

  it('preserves Chinese names and rename destinations in handoff evidence', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
    git('init', '-b', 'main');
    fs.writeFileSync(path.join(repo, 'original.txt'), '42\n');
    git('add', 'original.txt');
    git('-c', 'user.name=Kite', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgSign=false', 'commit', '-m', 'init');
    git('mv', 'original.txt', '评审 结果.txt');
    fs.writeFileSync(path.join(repo, '本地 文件.txt'), 'x\n');
    const { touchedFiles } = await collectTouchedFiles(repo);
    expect(touchedFiles.sort()).toEqual(['评审 结果.txt', '本地 文件.txt'].sort());
  }, 60_000);
});
