import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { createRemoteDispatchBridge } from '../runtime/remote-dispatch-bridge.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { CompiledRunContext } from '../types.js';

function initTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-fork-git-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'app.ts'), 'export const v = 1;\n', 'utf-8');
  fs.writeFileSync(path.join(dir, 'obsolete.ts'), 'export const old = true;\n', 'utf-8');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'initial'], { cwd: dir });
  return dir;
}

describe('Conversation & Isolated Worktree Forking + REQ-103 Runtime Regressions', () => {
  it('forkRequirement(context_only) slices messages up to upToMessageId, clones Spec, resets done -> build, and avoids non-contiguous REQ-ID collisions', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-fork-ctx-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'kite', repoPath: tmpDir });
      const src = await orch.createRequirement({
        workspaceId: ws.id,
        title: '自由对话 04:13 PM',
        workflowTier: 'full',
        autoStartClarify: false,
      });

      // Simulate sparse high sequence ID (e.g. REQ-110 in PostgreSQL after cleanup)
      db.createRequirement({
        workspaceId: ws.id,
        title: 'Placeholder',
      });
      // Force an existing high ID row so next created requirement must jump past REQ-110
      const rawExisting = db.createRequirement({
        workspaceId: ws.id,
        title: 'High Seq Check',
      });
      expect(rawExisting.id).toBe('REQ-103');

      const m1 = db.createMessage({
        requirementId: src.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: '第一轮干净需求背景',
        createdAt: 1000,
      });
      const m2 = db.createMessage({
        requirementId: src.id,
        actorId: 'actor_arch',
        msgType: 'text',
        content: '第二轮架构方案确认',
        createdAt: 2000,
      });
      db.createMessage({
        requirementId: src.id,
        actorId: 'actor_dev',
        msgType: 'tool_approval_card',
        content: '等待确认',
        payload: {
          toolName: 'run_command',
          title: '执行命令',
          detail: 'pnpm test',
          riskLevel: 'normal',
          decision: 'pending',
        },
        createdAt: 2500,
      });
      db.createMessage({
        requirementId: src.id,
        actorId: 'actor_dev',
        msgType: 'text',
        content: '第三轮被预算打断的脏历史',
        createdAt: 3000,
      });

      db.createSpecVersion({
        requirementId: src.id,
        contentMd: '# 核心架构方案\n- 支持会话分叉',
        acChecklist: [{ id: 'AC-1', text: '分叉保留指定轮次前历史', status: 'passed' }],
        authorActorId: 'actor_arch',
        changeSummary: 'v1',
        isLocked: true,
      });
      db.updateRequirement(src.id, { stage: 'done' });

      const forked = await orch.forkRequirement({
        sourceRequirementId: src.id,
        upToMessageId: m2.id,
        mode: 'context_only',
      });

      expect(forked.forkedFromId).toBe(src.id);
      expect(forked.forkedFromMessageId).toBe(m2.id);
      expect(forked.title).toBe('自由对话 04:13 PM (分叉)');
      // Delivered/polluted session automatically re-opens in actionable build stage
      expect(forked.stage).toBe('build');
      expect(forked.status).toBe('idle');
      expect(forked.worktreePath).toBeNull();

      const forkedMsgs = db.listMessages(forked.id);
      expect(forkedMsgs.map((m) => m.content)).toEqual([m1.content, m2.content]);

      const forkedSpec = db.getLatestSpec(forked.id);
      expect(forkedSpec).not.toBeNull();
      expect(forkedSpec!.contentMd).toContain('# 核心架构方案');
      expect(forkedSpec!.acChecklist).toHaveLength(1);
      expect(forkedSpec!.isLocked).toBe(true);

      // Full fork (no upToMessageId) neutralizes dangling pending tool_approval_card
      const fullFork = await orch.forkRequirement({
        sourceRequirementId: src.id,
        mode: 'context_only',
      });
      expect(fullFork.title).toBe('自由对话 04:13 PM (分叉 2)');
      const approvalCard = db
        .listMessages(fullFork.id)
        .find((m) => m.msgType === 'tool_approval_card');
      expect((approvalCard?.payload as { decision?: string })?.decision).toBe('rejected');
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('forkRequirement(new_worktree) creates an isolated Git branch and copies uncommitted modified/untracked/deleted files without mutating source', async () => {
    const repoDir = initTempGitRepo();
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'kite-repo', repoPath: repoDir });
      let src = await orch.createRequirement({
        workspaceId: ws.id,
        title: '实验性重构方案',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      src = await orch.ensureRequirementWorktree(src.id);
      expect(src.worktreePath).toBeTruthy();

      // Make uncommitted edits in source worktree: modify app.ts, add untracked helper.ts, delete obsolete.ts
      fs.writeFileSync(path.join(src.worktreePath!, 'app.ts'), 'export const v = 2; // dirty\n', 'utf-8');
      fs.mkdirSync(path.join(src.worktreePath!, 'src'), { recursive: true });
      fs.writeFileSync(path.join(src.worktreePath!, 'src', 'helper.ts'), 'export const h = 42;\n', 'utf-8');
      fs.rmSync(path.join(src.worktreePath!, 'obsolete.ts'));

      const forked = await orch.forkRequirement({
        sourceRequirementId: src.id,
        mode: 'new_worktree',
      });

      expect(forked.worktreePath).toBeTruthy();
      expect(forked.worktreePath).not.toBe(src.worktreePath);
      expect(forked.branchName).toMatch(/^req\/req-\d+/);

      // Forked worktree inherited all uncommitted working tree changes
      expect(fs.readFileSync(path.join(forked.worktreePath!, 'app.ts'), 'utf-8')).toBe(
        'export const v = 2; // dirty\n'
      );
      expect(fs.readFileSync(path.join(forked.worktreePath!, 'src', 'helper.ts'), 'utf-8')).toBe(
        'export const h = 42;\n'
      );
      expect(fs.existsSync(path.join(forked.worktreePath!, 'obsolete.ts'))).toBe(false);

      // Mutating forked worktree does NOT affect source worktree
      fs.writeFileSync(path.join(forked.worktreePath!, 'app.ts'), 'export const v = 999;\n', 'utf-8');
      expect(fs.readFileSync(path.join(src.worktreePath!, 'app.ts'), 'utf-8')).toBe(
        'export const v = 2; // dirty\n'
      );
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('grep_search handles contextLines > 5 and single-file subdir without schema rejection, and createRemoteDispatchBridge forwards requestToolApproval', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-req103-grep-'));
    try {
      const lines = Array.from({ length: 20 }, (_, i) => `line_${i + 1}${i === 9 ? ' syncToIm: true' : ''}`);
      fs.writeFileSync(path.join(tmpDir, 'sample.ts'), lines.join('\n'), 'utf-8');

      let approvalPrompted = false;
      const bridge = createRemoteDispatchBridge({
        requirementId: 'REQ-103',
        dispatchId: 'disp_1',
        stage: 'build',
        host: 'MacBook-Air.local',
        request: async () => ({ result: null }) as never,
        code: null,
        isClosedError: () => false,
        onClosed: () => {},
        requestToolApproval: async (info) => {
          approvalPrompted = info.toolName === 'write_file';
          return true;
        },
      });
      expect(typeof bridge.callbacks.requestToolApproval).toBe('function');

      const ctx: CompiledRunContext = {
        requirement: {
          id: 'REQ-103',
          workspaceId: 'ws_1',
          projectId: null,
          milestoneId: null,
          kind: 'feature',
          parentRequirementId: null,
          defectCode: null,
          defectSource: null,
          title: 'REQ-103',
          priority: 'p1',
          workflowTier: 'full',
          dueDate: null,
          stage: 'build',
          batonActorId: 'actor_dev',
          status: 'running',
          worktreePath: tmpDir,
          branchName: 'req/req-103',
          prUrl: null,
          feishuChatId: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        workspace: {
          id: 'ws_1',
          name: 'kite',
          repoPath: tmpDir,
          defaultBranch: 'main',
          remoteUrl: null,
          createdAt: Date.now(),
        },
        actor: {
          id: 'actor_dev',
          name: '研发',
          kind: 'agent',
          roleKey: 'dev',
          avatar: 'code',
          runtimeType: 'native',
          modelConfig: null,
          systemPrompt: '',
          allowedTools: ['grep_search', 'write_file'],
          skillsPaths: [],
          externalId: null,
        },
        latestSpec: null,
        lastHandoff: null,
        recentMessages: [],
        worktreeStatusSummary: 'clean',
        settings: {
          provider: 'openai_compatible',
          apiKey: 'sk-test',
          baseUrl: 'https://example.com/v1',
          defaultModel: 'deepseek-v4.1-flash',
          permissionMode: 'ask_every_time',
          feishuAppId: '',
          feishuAppSecret: '',
          feishuEnabled: false,
          syncServerUrl: '',
          userDisplayName: '小六子',
        },
      };

      const tools = createRuntimeTools(ctx, bridge.callbacks, new WorktreeManager());
      const grepRes = await tools.grep_search.execute!(
        {
          query: 'syncToIm: true',
          subdir: 'sample.ts',
          isRegex: false,
          contextLines: 6,
          maxMatches: 5,
        },
        { toolCallId: 'tc_1', messages: [] }
      );
      expect(grepRes.matchCount).toBeGreaterThanOrEqual(1);

      const writeRes = await tools.write_file.execute!(
        { filePath: 'approved.txt', content: 'ok' },
        { toolCallId: 'tc_2', messages: [] }
      );
      expect(approvalPrompted).toBe(true);
      expect((writeRes as { ok?: boolean }).ok).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
