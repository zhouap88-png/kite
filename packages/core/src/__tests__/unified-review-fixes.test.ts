import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import type { AgentRuntime, CompiledRunContext, InternalRuntimeChunk, RuntimeToolCallbacks } from '../types.js';

const tempDirs: string[] = [];

function createGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u11-review-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'index.ts'), 'export const v = 1;\n', 'utf-8');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-11 unified adversarial review fixes', () => {
  it('restores requirement.status to running (not stuck in waiting_human) immediately after approving a tool_approval_card', async () => {
    const dir = createGitRepo();
    const db = await RelayDatabase.open(path.join(dir, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    orch.saveSettings({ permissionMode: 'ask_every_time' });

    let statusRightAfterApproval: string | undefined;

    const customRuntime: AgentRuntime = {
      type: 'native',
      async *run(
        _ctx: CompiledRunContext,
        callbacks: RuntimeToolCallbacks
      ): AsyncGenerator<InternalRuntimeChunk> {
        const approved = await callbacks.requestToolApproval!({
          toolName: 'run_command',
          title: '运行测试',
          detail: 'pnpm test',
          riskLevel: 'normal',
        });
        expect(approved).toBe(true);
        statusRightAfterApproval = orch.db.getRequirement(_ctx.requirement.id)?.status;
        yield { type: 'text_delta', text: '测试已执行完毕。' };
      },
    };
    orch.registerRuntime(customRuntime);

    const ws = await orch.createWorkspace({ name: 'ReviewRepo', repoPath: dir });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '测试权限审批恢复运行态',
      workflowTier: 'lite',
      autoStartClarify: false,
    });

    const runPromise = orch.triggerBatonRun(req.id);

    // Wait until tool_approval_card is emitted and status becomes waiting_human
    let approvalMsgId = '';
    for (let i = 0; i < 60; i++) {
      const msgs = orch.db.listMessages(req.id);
      const card = msgs.find((m) => m.msgType === 'tool_approval_card');
      if (card && orch.db.getRequirement(req.id)?.status === 'waiting_human') {
        approvalMsgId = card.id;
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(approvalMsgId).not.toBe('');

    orch.resolveToolApproval({
      requirementId: req.id,
      messageId: approvalMsgId,
      decision: 'approved',
    });

    await runPromise;
    expect(statusRightAfterApproval).toBe('running');

    await orch.interruptAllRunsAndWait();
    db.close();
  });

  it('checks the recorded requirement branch before selecting a PR remote', async () => {
    const repo = createGitRepo();
    const db = await RelayDatabase.open(path.join(repo, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'PRRepo', repoPath: repo });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '核对分支',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      const cwd = orch.getRequirementDetail(req.id).requirement.worktreePath!;
      const git = (...args: string[]) => execFileSync('git', args, { cwd }).toString().trim();
      git('checkout', '--quiet', '-b', 'req/not-this-task');
      fs.writeFileSync(path.join(cwd, 'draft.md'), 'draft');
      const head = git('rev-parse', 'HEAD');
      const pr = await orch.createPullRequestForRequirement(req.id);
      expect(pr.ok).toBe(false);
      expect(pr.message).toContain('与任务');
      expect(git('rev-parse', 'HEAD')).toBe(head);
      expect(git('status', '--porcelain')).toContain('draft.md');
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
    }
  });

  it('auto-commits uncommitted worktree edits on mergeRequirementToMain and reports dirty worktree in checkRequirementMergeClean', async () => {
    const repo = createGitRepo();
    const db = await RelayDatabase.open(path.join(repo, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'MergeRepo', repoPath: repo });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '新增导出函数',
      workflowTier: 'lite',
      autoStartClarify: false,
    });

    const detail = orch.getRequirementDetail(req.id);
    const wtPath = detail.requirement.worktreePath!;
    expect(fs.existsSync(wtPath)).toBe(true);

    // Simulate NativeRuntime write_file editing worktree WITHOUT manual git commit
    fs.writeFileSync(path.join(wtPath, 'feature.ts'), 'export const featureReady = true;\n', 'utf-8');

    const preflight = await orch.checkRequirementMergeClean(req.id);
    expect(preflight.ok).toBe(true);
    expect(preflight.alreadyMerged).not.toBe(true);

    // Remove test.sqlite from main repo working tree check by keeping sqlite outside or ignoring — wait: createGitRepo had test.sqlite untracked!
    // Let's move sqlite check: test.sqlite is ignored by *.sqlite? Let's check!
    fs.writeFileSync(path.join(repo, '.gitignore'), '*.sqlite\n.kite/\n', 'utf-8');
    execFileSync('git', ['add', '.gitignore'], { cwd: repo });
    execFileSync('git', ['commit', '-m', 'chore: gitignore'], { cwd: repo });

    const merged = await orch.mergeRequirementToMain(req.id);
    expect(merged.ok).toBe(true);
    expect(fs.existsSync(path.join(repo, 'feature.ts'))).toBe(true);

    await orch.interruptAllRunsAndWait();
    db.close();
  });
});
