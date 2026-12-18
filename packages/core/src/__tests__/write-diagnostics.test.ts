import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkWrittenFileDiagnostics } from '../runtime/diagnostics.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { CompiledRunContext, RuntimeToolCallbacks } from '../types.js';

const tempDirs: string[] = [];

function makeDummyContext(workingDir: string): CompiledRunContext {
  return {
    requirement: {
      id: 'REQ-DIAG',
      workspaceId: 'ws_1',
      projectId: null,
      milestoneId: null,
      parentRequirementId: null,
      kind: 'feature',
      defectCode: null,
      defectSource: null,
      title: '测试写时诊断',
      priority: 'p1',
      workflowTier: 'lite',
      dueDate: null,
      stage: 'build',
      batonActorId: 'actor_dev',
      status: 'running',
      worktreePath: workingDir,
      branchName: 'req/diag',
      prUrl: null,
      feishuChatId: null,
      createdAt: 1,
      updatedAt: 1,
    },
    workspace: {
      id: 'ws_1',
      name: 'DiagRepo',
      repoPath: workingDir,
      defaultBranch: 'main',
      remoteUrl: null,
      createdAt: 1,
    },
    actor: {
      id: 'actor_dev',
      kind: 'agent',
      name: '研发',
      roleKey: 'dev',
      avatar: '💻',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: ['write_file', 'edit_file', 'read_file'],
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
      defaultModel: '',
      permissionMode: 'full_access',
      feishuAppId: '',
      feishuAppSecret: '',
      feishuEnabled: false,
      syncServerUrl: '',
      userDisplayName: '',
    },
  };
}

const noopCallbacks: RuntimeToolCallbacks = {
  updateSpec: async () => {
    throw new Error('unused');
  },
  checkAcItem: async () => null,
  attachEvidence: async () => {
    throw new Error('unused');
  },
  askClarification: async () => {
    throw new Error('unused');
  },
  createSubtask: async () => {
    throw new Error('unused');
  },
  updateSubtask: async () => null,
  spawnSubagent: async () => ({ roleName: 'dev', summary: '' }),
  handoffBaton: async () => ({ ok: true }),
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-08 write-time syntax auto-diagnostics for write_file and edit_file', () => {
  it('detects JSON and TypeScript/TSX syntax errors with line numbers and passes valid code', () => {
    expect(checkWrittenFileDiagnostics('config.json', '{"ok": true}')).toEqual([]);
    const badJson = checkWrittenFileDiagnostics('config.json', '{\n  "ok": ,\n}');
    expect(badJson.length).toBeGreaterThan(0);

    expect(
      checkWrittenFileDiagnostics(
        'src/Button.tsx',
        'export const Button = ({ label }: { label: string }) => <button>{label}</button>;\n'
      )
    ).toEqual([]);

    const badTs = checkWrittenFileDiagnostics(
      'src/broken.ts',
      'export function add(a: number, b: number) {\n  return a + ;\n}\n'
    );
    expect(badTs.length).toBeGreaterThan(0);
    expect(badTs[0]?.line).toBeGreaterThanOrEqual(1);
  });

  it('catches unclosed braces via lexical fallback even when TypeScript compiler is unavailable', () => {
    const fallbackDiags = checkWrittenFileDiagnostics(
      'src/unclosed.ts',
      'export function broken() {\n  if (true) {\n    return 1;\n',
      { disableTypeScriptProbe: true }
    );
    expect(fallbackDiags.length).toBeGreaterThan(0);
  });

  it('surfaces diagnostics directly in write_file and edit_file tool results when syntax is broken', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u08-tools-'));
    tempDirs.push(dir);
    const tools = createRuntimeTools(makeDummyContext(dir), noopCallbacks, new WorktreeManager());

    const cleanWrite = (await tools.write_file.execute!(
      { filePath: 'src/math.ts', content: 'export const sum = (a: number, b: number) => a + b;\n' },
      { toolCallId: 'c1', messages: [] }
    )) as Record<string, unknown>;
    expect(cleanWrite.ok).toBe(true);
    expect(cleanWrite.diagnostics).toBeUndefined();

    const brokenEdit = (await tools.edit_file.execute!(
      {
        filePath: 'src/math.ts',
        target: 'a + b;',
        replacement: 'a + ;',
      },
      { toolCallId: 'c2', messages: [] }
    )) as { ok: boolean; diagnostics?: Array<{ line: number; message: string }>; diagnosticNotice?: string };

    expect(brokenEdit.ok).toBe(true);
    expect(brokenEdit.diagnostics && brokenEdit.diagnostics.length > 0).toBe(true);
    expect(brokenEdit.diagnosticNotice).toContain('语法错误');
  });
});
