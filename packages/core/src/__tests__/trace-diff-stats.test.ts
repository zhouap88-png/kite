import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSyntheticUnifiedDiff,
  computeTextDiffStats,
  createRuntimeTools,
  parseUnifiedDiff,
  WorktreeManager,
  type CompiledRunContext,
} from '../index.js';

describe('Trace line diff stats & synthetic unified diff', () => {
  it('ignores unchanged surrounding context lines inside edit snippets and produces valid unified diff', () => {
    const target = [
      'const a = 1;',
      'const b = 2;',
      'const oldName = "kite";',
      'return oldName;',
      'export default a;',
    ].join('\n');
    const replacement = [
      'const a = 1;',
      'const b = 2;',
      'const newName = "kite-v2";',
      'const extra = true;',
      'return newName;',
      'export default a;',
    ].join('\n');

    const stats = computeTextDiffStats(target, replacement);
    expect(stats).toEqual({ addedLines: 3, removedLines: 2 });

    const rawDiff = buildSyntheticUnifiedDiff({
      filePath: 'src/demo.ts',
      edits: [{ target, replacement, startLine: 10 }],
    });
    const parsed = parseUnifiedDiff(rawDiff);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0]?.filePath).toBe('src/demo.ts');
    expect(parsed.totalAdditions).toBe(3);
    expect(parsed.totalDeletions).toBe(2);
  });

  it('enriches write_file and edit_file tool results with isNewFile, addedLines, removedLines, and hunkStartLines', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-trace-diff-'));
    try {
      const ctx = {
        requirement: {
          id: 'REQ-TRACE-1',
          workspaceId: 'ws_1',
          kind: 'feature',
          title: 'trace test',
          priority: 'p2',
          workflowTier: 'lite',
          stage: 'build',
          batonActorId: 'actor_dev',
          status: 'running',
          worktreePath: tmpDir,
          branchName: 'req/trace-1',
          prUrl: null,
          parentRequirementId: null,
          defectCode: null,
          defectSource: null,
          dueDate: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        workspace: {
          id: 'ws_1',
          name: 'demo',
          repoPath: tmpDir,
          defaultBranch: 'main',
          createdAt: Date.now(),
        },
        actor: {
          id: 'actor_dev',
          kind: 'agent',
          name: '研发',
          roleKey: 'dev',
          avatar: 'dev',
          runtimeType: 'native',
          systemPrompt: '',
          allowedTools: ['write_file', 'edit_file', 'read_file'],
          skillsPaths: [],
        },
        latestSpec: null,
        recentMessages: [],
        pinnedSpecSummary: '',
        worktreeStatusSummary: '',
        droppedMessageCount: 0,
        skills: [],
        mcpServers: [],
        customAgents: [],
        projectMemory: '',
        repoMap: '',
        fileSlices: [],
        settings: {
          provider: 'demo',
          apiKey: '',
          modelName: 'demo',
          baseUrl: '',
          feishuEnabled: false,
          feishuWebhookUrl: '',
          feishuSignSecret: '',
          feishuAppId: '',
          feishuAppSecret: '',
          permissionMode: 'full_access',
          enableDesktopNotifications: false,
          syncServerUrl: '',
          modelProfiles: [],
        },
      } as unknown as CompiledRunContext;

      const tools = createRuntimeTools(
        ctx,
        {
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
        },
        new WorktreeManager()
      );

      const writeRes = (await tools.write_file!.execute!(
        {
          filePath: 'docs/hello.md',
          content: '# Title\n\nline 1\nline 2\n',
        },
        { toolCallId: 'c1', messages: [] }
      )) as Record<string, unknown>;

      expect(writeRes.ok).toBe(true);
      expect(writeRes.isNewFile).toBe(true);
      expect(writeRes.addedLines).toBe(4);
      expect(writeRes.removedLines).toBe(0);

      const editRes = (await tools.edit_file!.execute!(
        {
          filePath: 'docs/hello.md',
          target: 'line 1\nline 2',
          replacement: 'line 1\nline 2 updated\nline 3 added',
        },
        { toolCallId: 'c2', messages: [] }
      )) as Record<string, unknown>;

      expect(editRes.ok).toBe(true);
      expect(editRes.addedLines).toBe(2);
      expect(editRes.removedLines).toBe(1);
      expect(editRes.hunkStartLines).toEqual([3]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
