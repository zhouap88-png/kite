import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createRuntimeTools,
  MAX_READ_FILE_CHARS,
  MAX_READ_FILE_LINE_CHARS,
  MAX_READ_FILE_LINES,
} from '../runtime/tools.js';
import type { CompiledRunContext, RuntimeToolCallbacks } from '../types.js';

const roots: string[] = [];

const makeRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-readfile-'));
  roots.push(root);
  return root;
};

afterAll(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

const toolsFor = (root: string) => {
  const ctx = {
    requirement: { id: 'REQ-1', title: 'probe', worktreePath: null },
    workspace: { repoPath: root, name: 'probe' },
    actor: { allowedTools: ['read_file'] },
  } as unknown as CompiledRunContext;
  const tools = createRuntimeTools(ctx, {} as RuntimeToolCallbacks, {} as never);
  const readFile = tools.read_file as unknown as {
    execute: (input: Record<string, unknown>) => Promise<{
      filePath: string;
      totalLines: number;
      startLine: number;
      endLine: number;
      content: string;
      truncated: boolean;
      nextStartLine: number | null;
    }>;
  };
  return (input: Record<string, unknown>) => readFile.execute(input);
};

const writeLines = (root: string, name: string, count: number, line = 'line') => {
  const file = path.join(root, name);
  fs.writeFileSync(file, Array.from({ length: count }, (_, i) => `${line}-${i}`).join('\n'));
  return file;
};

describe('read_file output bounds (W-11)', () => {
  it('keeps the default 300-line window unchanged', async () => {
    const root = makeRoot();
    writeLines(root, 'a.txt', 1000);
    const res = await toolsFor(root)({ filePath: 'a.txt' });

    expect(res.totalLines).toBe(1000);
    expect(res.truncated).toBe(false);
    expect(res.nextStartLine).toBeNull();
    expect(res.content.split('\n')).toHaveLength(300);
    expect(res.content.split('\n')[0]).toBe('line-0');
  });

  it('returns the exact requested slice when it is within bounds', async () => {
    const root = makeRoot();
    writeLines(root, 'b.txt', 500);
    const res = await toolsFor(root)({ filePath: 'b.txt', startLine: 10, endLine: 20 });

    expect(res.truncated).toBe(false);
    expect(res.nextStartLine).toBeNull();
    expect(res.startLine).toBe(10);
    expect(res.content.split('\n')[0]).toBe('line-9');
    // `endLine` has always been an exclusive slice bound (lines 10..19 -> 11 lines); this round
    // bounds the reach, it does not redefine the parameter.
    expect(res.content.split('\n')).toHaveLength(11);
  });

  it('caps an explicit huge line range instead of returning the whole file', async () => {
    const root = makeRoot();
    writeLines(root, 'big.txt', 400000);
    const res = await toolsFor(root)({ filePath: 'big.txt', startLine: 1, endLine: 400000 });

    expect(res.truncated).toBe(true);
    expect(res.content.split('\n').length).toBeLessThanOrEqual(MAX_READ_FILE_LINES);
    expect(res.nextStartLine).toBe(res.endLine + 1);
  });

  it('still reads a whole 2000-line source file in one call', async () => {
    const root = makeRoot();
    // ~40 chars per line, the usual shape of source code.
    writeLines(root, 'src.ts', 2000, 'const value = {'.padEnd(40, ' '));
    const res = await toolsFor(root)({ filePath: 'src.ts', startLine: 1, endLine: 2000 });

    expect(res.truncated).toBe(false);
    expect(res.nextStartLine).toBeNull();
    expect(res.content.split('\n')).toHaveLength(2000);
  });

  it('can page through a huge file using nextStartLine', async () => {
    const root = makeRoot();
    writeLines(root, 'big.txt', 400000);
    const read = toolsFor(root);

    const first = await read({ filePath: 'big.txt', startLine: 1, endLine: 400000 });
    const second = await read({
      filePath: 'big.txt',
      startLine: first.nextStartLine!,
      endLine: 400000,
    });

    expect(second.startLine).toBe(first.nextStartLine);
    expect(second.content.split('\n')[0]).toBe(`line-${first.nextStartLine! - 1}`);
  });

  it('caps the total characters even when every line is long', async () => {
    const root = makeRoot();
    writeLines(root, 'wide.txt', 2000, 'w'.repeat(2000));
    const res = await toolsFor(root)({ filePath: 'wide.txt', startLine: 1, endLine: 2000 });

    expect(res.truncated).toBe(true);
    expect(res.content.length).toBeLessThanOrEqual(MAX_READ_FILE_CHARS + MAX_READ_FILE_LINE_CHARS);
    expect(res.nextStartLine).toBeGreaterThan(1);
  });

  it('truncates a single pathologically long line', async () => {
    const root = makeRoot();
    fs.writeFileSync(path.join(root, 'min.js'), 'x'.repeat(1_000_000));
    const res = await toolsFor(root)({ filePath: 'min.js' });

    expect(res.content.length).toBeLessThan(MAX_READ_FILE_LINE_CHARS + 100);
    expect(res.content).toContain('已截断');
  });
});
