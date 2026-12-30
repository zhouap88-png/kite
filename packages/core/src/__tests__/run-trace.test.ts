import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendRunTraceEvent,
  buildResumeContextFromTrace,
  getRunTracePath,
  loadRunTrace,
} from '../runtime/run-trace.js';

describe('local run checkpoints', () => {
  let root: string;
  let repo: string;
  let home: string;
  const run = 'run_ab-123';
  const event = { type: 'run_end', status: 'interrupted', partialText: '仅用于本机续跑', ts: 1 } as const;
  const legacy = () => path.join(repo, '.kite', 'traces', run + '.jsonl');

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kite-local-trace-')));
    repo = path.join(root, '中文 项目');
    home = path.join(root, 'local user');
    fs.mkdirSync(home);
    fs.mkdirSync(repo);
    vi.spyOn(os, 'homedir').mockReturnValue(home);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { force: true, recursive: true });
  });

  it('keeps a first chat out of an unconfigured checkout, even if the user stages everything', () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
    git('init', '-q');
    const before = git('status', '--porcelain');
    const file = appendRunTraceEvent(repo, run, event);
    expect(fs.existsSync(file)).toBe(true);
    expect(git('status', '--porcelain')).toBe(before);
    git('add', '-A');
    expect(git('ls-files')).toBe('');
    expect(fs.existsSync(path.join(repo, '.kite'))).toBe(false);
    expect(file.startsWith(path.join(home, '.relay-space', 'run-traces') + path.sep)).toBe(true);
    expect(buildResumeContextFromTrace(repo, run)).toContain(event.partialText);
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o077).toBe(0);
      expect(fs.statSync(path.dirname(file)).mode & 0o077).toBe(0);
    }
  });

  it('separates workspaces and keeps private trace names safe', () => {
    const second = path.join(root, 'other');
    fs.mkdirSync(second);
    appendRunTraceEvent(repo, run, event);
    expect(loadRunTrace(second, run)).toEqual([]);
    const unsafe = appendRunTraceEvent(second, '../run', event);
    expect(path.dirname(unsafe)).toBe(path.dirname(getRunTracePath(second, run)));
    expect(loadRunTrace(repo, run)).toEqual([event]);
    expect(fs.readdirSync(second)).toEqual([]);
  });

  it('can resume an existing legacy checkpoint but never appends to it', () => {
    fs.mkdirSync(path.dirname(legacy()), { recursive: true });
    const bytes = JSON.stringify(event) + '\n';
    fs.writeFileSync(legacy(), bytes);
    expect(buildResumeContextFromTrace(repo, run)).toContain(event.partialText);
    const newer = { ...event, partialText: 'second' };
    appendRunTraceEvent(repo, run, newer);
    expect(loadRunTrace(repo, run)).toEqual([newer]);
    expect(fs.readFileSync(legacy(), 'utf8')).toBe(bytes);
  });

  it('skips persistence when the configured user home is inside the project', () => {
    const nested = path.join(repo, 'home');
    fs.mkdirSync(nested);
    vi.spyOn(os, 'homedir').mockReturnValue(nested);
    appendRunTraceEvent(repo, run, event);
    expect(fs.readdirSync(repo)).toEqual(['home']);
    expect(fs.readdirSync(nested)).toEqual([]);
    expect(loadRunTrace(repo, run)).toEqual([]);
  });

  it('does not follow a profile redirect into the checkout or fall back to writing legacy files', () => {
    fs.symlinkSync(repo, path.join(home, '.relay-space'), process.platform === 'win32' ? 'junction' : 'dir');
    appendRunTraceEvent(repo, run, event);
    expect(fs.readdirSync(repo)).toEqual([]);
  });

  it('ignores a legacy trace directory linked to an unrelated folder', () => {
    fs.mkdirSync(path.join(repo, '.kite'));
    fs.writeFileSync(path.join(home, run + '.jsonl'), JSON.stringify(event));
    fs.symlinkSync(home, path.dirname(legacy()), process.platform === 'win32' ? 'junction' : 'dir');
    expect(buildResumeContextFromTrace(repo, run)).toBe('');
  });

  it('leaves a hard-linked destination untouched and does not read it as a checkpoint', () => {
    const file = getRunTracePath(repo, run);
    const original = path.join(repo, 'user.txt');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(original, JSON.stringify(event) + '\n');
    fs.linkSync(original, file);
    appendRunTraceEvent(repo, run, event);
    expect(loadRunTrace(repo, run)).toEqual([]);
    expect(fs.readFileSync(original, 'utf8')).toBe(JSON.stringify(event) + '\n');
  });

  it('uses the same checkpoint if a repo is reopened through a directory link', () => {
    const alias = path.join(root, 'alias');
    fs.symlinkSync(repo, alias, process.platform === 'win32' ? 'junction' : 'dir');
    appendRunTraceEvent(alias, run, event);
    expect(buildResumeContextFromTrace(repo, run)).toContain(event.partialText);
  });

  it('keeps invalid legacy rows from breaking resume', () => {
    fs.mkdirSync(path.dirname(legacy()), { recursive: true });
    fs.writeFileSync(legacy(), 'null\n' + JSON.stringify({ type: 'run_end', partialText: 4 }) + '\n');
    expect(buildResumeContextFromTrace(repo, run)).toBe('');
  });
});
