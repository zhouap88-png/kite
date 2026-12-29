import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Schema } from 'ai';
import { createRuntimeTools, tolerateInvalidToolArgs } from '../runtime/tools.js';
import {
  buildSystemPrompt,
  extractFileSliceRefs,
  resolveFileSlices,
} from '../runtime/context-compiler.js';
import { BackgroundSessionManager } from '../runtime/background-sessions.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { CompiledRunContext, RuntimeToolCallbacks } from '../types.js';

function makeTestCtx(repoDir: string, extra?: Partial<CompiledRunContext>): CompiledRunContext {
  const now = Date.now();
  return {
    requirement: {
      id: 'REQ-2B',
      workspaceId: 'ws_test',
      projectId: null,
      milestoneId: null,
      parentRequirementId: null,
      defectCode: null,
      title: 'Phase 2B Tool Kernel Test',
      kind: 'feature',
      defectSource: null,
      workflowTier: 'lite',
      dueDate: null,
      stage: 'build',
      status: 'running',
      priority: 'p1',
      batonActorId: 'actor_dev',
      worktreePath: repoDir,
      branchName: 'main',
      prUrl: null,
      feishuChatId: null,
      createdAt: now,
      updatedAt: now,
    },
    workspace: {
      id: 'ws_test',
      name: 'test-ws',
      repoPath: repoDir,
      defaultBranch: 'main',
      remoteUrl: null,
      createdAt: now,
    },
    actor: {
      id: 'actor_dev',
      name: '研发',
      kind: 'agent',
      roleKey: 'dev',
      avatar: 'dev',
      runtimeType: 'native',
      systemPrompt: 'You are Dev.',
      allowedTools: ['list_dir', 'read_file', 'grep_search', 'write_file', 'edit_file', 'run_command'],
      modelConfig: null,
      skillsPaths: [],
      externalId: null,
    },
    latestSpec: null,
    lastHandoff: null,
    recentMessages: [],
    worktreeStatusSummary: 'clean',
    settings: {
      provider: 'demo',
      apiKey: '',
      baseUrl: '',
      defaultModel: 'demo',
      permissionMode: 'full_access',
      syncServerUrl: '',
      feishuAppId: '',
      feishuAppSecret: '',
      feishuEnabled: false,
      userDisplayName: 'Tester',
    },
    ...extra,
  };
}

const dummyCallbacks: RuntimeToolCallbacks = {
  updateSpec: async () => {
    throw new Error('unused');
  },
  askClarification: async () => {
    throw new Error('unused');
  },
  handoffBaton: async () => ({ ok: true }),
  checkAcItem: async () => null,
  createSubtask: async () => {
    throw new Error('unused');
  },
  updateSubtask: async () => null,
  spawnSubagent: async () => ({ roleName: 'sub', summary: '' }),
  attachEvidence: async () => {
    throw new Error('unused');
  },
};

describe('Harness Phase 2B — Tool Kernel Upgrade', () => {
  it('run_command distinguishes forced termination from a real non-zero exit code', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-command-exit-'));
    try {
      const tools = createRuntimeTools(makeTestCtx(dir), dummyCallbacks, new WorktreeManager());
      const run = (command: string) =>
        tools.run_command.execute!({ command }, { toolCallId: 'cmd', messages: [] });
      expect(await run('exit 0')).toMatchObject({ ok: true, exitCode: 0 });
      expect(await run('exit 7')).toMatchObject({ ok: false, exitCode: 7, error: 'Command exited with code 7' });
      // cmd.exe has no SIGTERM. Exceed the 2 MiB output limit to make the
      // Windows runner terminate its child without reporting a normal exit.
      const forced = process.platform === 'win32'
        ? '"' + process.execPath + '" -e "process.stdout.write(Buffer.alloc(2097153,120))"'
        : 'kill -TERM $$';
      const result = await run(forced);
      expect(result).toMatchObject({
        ok: false, exitCode: null, error: 'Command failed without an exit code',
      });
      if (process.platform === 'win32') {
        expect(result).toMatchObject({ stderr: expect.stringContaining('exceeded the command output limit') });
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('grep_search supports regex, glob filtering, and maxMatches truncation', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-2b-grep-'));
    try {
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'src/alpha.ts'),
        'export const tokenA = 101;\nexport const tokenB = 202;\nexport const other = 303;\n',
        'utf-8'
      );
      fs.writeFileSync(
        path.join(dir, 'src/notes.md'),
        'tokenA is mentioned in markdown docs\n',
        'utf-8'
      );

      const tools = createRuntimeTools(makeTestCtx(dir), dummyCallbacks, new WorktreeManager());
      const res = (await tools.grep_search.execute!(
        { query: 'token[AB]', subdir: '.', isRegex: true, glob: '*.ts', contextLines: 0, maxMatches: 1 },
        { toolCallId: 'c1', messages: [] }
      )) as { engine: string; matchCount: number; truncated: boolean; matches: Array<{ file: string; line: number; text: string }> };

      expect(['rg', 'walk']).toContain(res.engine);
      expect(res.matchCount).toBe(1);
      expect(res.truncated).toBe(true);
      expect(res.matches[0].file).toBe(path.join('src', 'alpha.ts'));
      expect(res.matches[0].text).toContain('tokenA');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('grep_search clamps out-of-range contextLines and accepts a single file as subdir', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-2b-grep-file-'));
    try {
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'src/orchestrator.ts'), 'const a = 1;\nsyncToIm: true,\nconst b = 2;\n', 'utf-8');
      fs.writeFileSync(path.join(dir, 'src/other.ts'), 'syncToIm: true,\n', 'utf-8');

      const tools = tolerateInvalidToolArgs(
        createRuntimeTools(makeTestCtx(dir), dummyCallbacks, new WorktreeManager())
      );
      const args = { query: 'syncToIm: true', subdir: 'src/orchestrator.ts', isRegex: false, contextLines: 6, maxMatches: 5 };
      const parsed = (tools.grep_search.parameters as Schema<unknown>).validate!(args);
      expect(parsed.success).toBe(true);

      const res = (await tools.grep_search.execute!(args, { toolCallId: 'c1', messages: [] })) as {
        matches: Array<{ file: string; line: number }>;
      };
      expect(res.matches.length).toBeGreaterThan(0);
      expect(res.matches.every((m) => m.file === path.join('src', 'orchestrator.ts'))).toBe(true);
      expect(res.matches.some((m) => m.line === 2)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('invalid tool arguments come back as a tool result instead of throwing', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-2b-invalid-'));
    try {
      const tools = tolerateInvalidToolArgs(
        createRuntimeTools(makeTestCtx(dir), dummyCallbacks, new WorktreeManager())
      );
      const res = (await tools.grep_search.execute!({ query: '' }, { toolCallId: 'c1', messages: [] })) as {
        ok: boolean;
        invalidArguments: boolean;
        error: string;
      };
      expect(res).toMatchObject({ ok: false, invalidArguments: true });
      expect(res.error).toContain('query');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('edit_file supports atomic multi-block edits and rolls back completely if any snippet misses', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-2b-edit-'));
    try {
      const file = path.join(dir, 'app.ts');
      const original = 'const a = 1;\nconst b = 2;\nconst c = 3;\n';
      fs.writeFileSync(file, original, 'utf-8');

      const tools = createRuntimeTools(makeTestCtx(dir), dummyCallbacks, new WorktreeManager());

      // Failing multi-edit: first snippet matches, second snippet misses -> file must stay untouched
      const failed = (await tools.edit_file.execute!(
        {
          filePath: 'app.ts',
          edits: [
            { target: 'const a = 1;', replacement: 'const a = 10;' },
            { target: 'const nonexistent = 99;', replacement: 'const x = 0;' },
          ],
        },
        { toolCallId: 'c2', messages: [] }
      )) as { ok: boolean; atomicRollback?: boolean; failedIndex?: number };

      expect(failed.ok).toBe(false);
      expect(failed.atomicRollback).toBe(true);
      expect(failed.failedIndex).toBe(1);
      expect(fs.readFileSync(file, 'utf-8')).toBe(original);

      // Passing multi-edit: both snippets applied in one write
      const passed = (await tools.edit_file.execute!(
        {
          filePath: 'app.ts',
          edits: [
            { target: 'const a = 1;', replacement: 'const a = 10;' },
            { target: 'const c = 3;', replacement: 'const c = 30;' },
          ],
        },
        { toolCallId: 'c3', messages: [] }
      )) as { ok: boolean; appliedEdits?: number };

      expect(passed.ok).toBe(true);
      expect(passed.appliedEdits).toBe(2);
      expect(fs.readFileSync(file, 'utf-8')).toBe('const a = 10;\nconst b = 2;\nconst c = 30;\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extractFileSliceRefs & buildSystemPrompt auto-inject @file#L10-50 slices safely', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-2b-slice-'));
    try {
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'src/math.ts'),
        ['line1', 'export function add(a: number, b: number) {', '  return a + b;', '}', 'line5'].join('\n'),
        'utf-8'
      );

      const refs = extractFileSliceRefs(
        '请检查 @src/math.ts#L2-4 的实现，忽略 email@example.com 和 @../secret.txt#L1-2'
      );
      expect(refs.map((r) => r.filePath)).toEqual(['src/math.ts', '../secret.txt']);

      const sliceText = resolveFileSlices(dir, [
        { content: '请检查 @src/math.ts#L2-4 以及 @../secret.txt#L1-2' },
      ]);
      expect(sliceText).toContain('### @src/math.ts#L2-4');
      expect(sliceText).toContain('2: export function add(a: number, b: number) {');
      expect(sliceText).toContain('3:   return a + b;');
      expect(sliceText).not.toContain('line1');
      expect(sliceText).not.toContain('secret.txt');

      const prompt = buildSystemPrompt(
        makeTestCtx(dir, {
          recentMessages: [
            {
              actorName: 'Tester',
              actorKind: 'human_local',
              msgType: 'text',
              content: '看下 @src/math.ts#L2-3',
              payload: null,
            },
          ],
        })
      );
      expect(prompt).toContain('## 精准文件引用片段 (@file#L)');
      expect(prompt).toContain('export function add');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('BackgroundSessionManager and bg_session tools start, read, stop, and block dangerous commands', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-2b-bg-'));
    const mgr = new BackgroundSessionManager();
    try {
      const info = mgr.start({
        requirementId: 'REQ-2B',
        cwd: dir,
        command: process.platform === 'win32'
          ? '"' + process.execPath + '" -e "console.log(\'SERVER_READY_999\');setTimeout(()=>{},30000)"'
          : 'echo "SERVER_READY_999" && sleep 10',
      });
      expect(info.status).toBe('running');
      expect(info.pid).toBeGreaterThan(0);

      await expect.poll(() => mgr.read(info.sessionId).output, { timeout: 15_000 })
        .toContain('SERVER_READY_999');

      const stopRes = mgr.stop(info.sessionId);
      expect(stopRes.ok).toBe(true);
      expect(stopRes.info?.status).toBe('stopped');

      // Also verify tool-level policy guard on start_bg_session
      const tools = createRuntimeTools(makeTestCtx(dir), dummyCallbacks, new WorktreeManager());
      expect(tools.start_bg_session).toBeDefined();
      expect(tools.read_bg_session).toBeDefined();
      expect(tools.stop_bg_session).toBeDefined();

      const blocked = (await tools.start_bg_session.execute!(
        { command: 'rm -rf /' },
        { toolCallId: 'c4', messages: [] }
      )) as { ok: boolean; blockedByPolicy?: boolean };
      expect(blocked.ok).toBe(false);
      expect(blocked.blockedByPolicy).toBe(true);
    } finally {
      mgr.stopAll();
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 });
    }
  }, 30_000);
});
