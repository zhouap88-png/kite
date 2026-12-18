import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { buildSystemPrompt, compileRunContext } from '../runtime/context-compiler.js';
import { formatRuntimeMeter, inferModelTier } from '../runtime/model-pricing.js';
import { createRuntimeTools, resolveEffectivePermissionMode } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';

describe('AC-M6: Model-Tier Adaptive Harness, Runtime Meter, Org Security Posture & Atomic Worktree Fork', () => {
  it('infers model capability tiers accurately and adapts prompt guidance for flash vs frontier models', async () => {
    expect(inferModelTier('deepseek-v4.1-flash-128k')).toBe('flash');
    expect(inferModelTier('gpt-4.1-mini')).toBe('flash');
    expect(inferModelTier('claude-opus-4-6')).toBe('frontier');
    expect(inferModelTier('deepseek-reasoner')).toBe('frontier');
    expect(inferModelTier('claude-sonnet-4-20250514')).toBe('standard');
    expect(inferModelTier('custom-model', 'frontier')).toBe('frontier');

    const meter = formatRuntimeMeter({
      stepsUsed: 6,
      maxSteps: 40,
      tokensUsed: 24_120,
      maxTokens: 180_000,
      elapsedMs: 14_230,
    });
    expect(meter).toBe('[Runtime Meter: step 6/40 | tokens 24.1k/180k (13%) | elapsed 14.2s]');

    const db = await RelayDatabase.open(null);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-m6-tier-'));
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'tier-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '修一个按钮对齐样式',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      const devActor = db.getActorByRole('dev')!;
      const ctx = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: devActor,
        latestSpec: null,
        allMessages: [],
        actorsById: new Map(db.listActors().map((a) => [a.id, a])),
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      });

      const flashSys = buildSystemPrompt(ctx, { prefixCacheSafe: true, modelTier: 'flash' });
      const frontierSys = buildSystemPrompt(ctx, { prefixCacheSafe: true, modelTier: 'frontier' });

      // Flash tier gets explicit structured edit_file + syntax diagnostics guardrails; Frontier gets thin loop
      expect(flashSys).toContain('edit_file');
      expect(flashSys).toContain('diagnostics');
      expect(frontierSys.length).toBeLessThan(flashSys.length);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('clamps permissionMode monotonically to ask_every_time when orgSecurityPosture is strict', async () => {
    expect(
      resolveEffectivePermissionMode({
        permissionMode: 'full_access',
        orgSecurityPosture: 'strict',
      })
    ).toBe('ask_every_time');
    expect(
      resolveEffectivePermissionMode({
        permissionMode: 'full_access',
        orgSecurityPosture: 'auto',
      })
    ).toBe('full_access');

    const db = await RelayDatabase.open(null);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-m6-posture-'));
    try {
      const orch = new RelayOrchestrator(db);
      orch.saveSettings({ permissionMode: 'full_access', orgSecurityPosture: 'strict' });
      const ws = await orch.createWorkspace({ name: 'posture-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        kind: 'chat',
        title: '严格安全基线测试',
      });
      const devActor = db.getActorByRole('dev')!;
      const ctx = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: devActor,
        latestSpec: null,
        allMessages: [],
        actorsById: new Map(db.listActors().map((a) => [a.id, a])),
        worktreeStatusSummary: 'clean',
        settings: orch.getSettings(),
      });

      // Without an approval callback, write_file must be blocked under strict org posture even though permissionMode='full_access'
      const tools = createRuntimeTools(ctx, {} as never, new WorktreeManager());
      const writeRes = (await tools.write_file.execute!(
        { filePath: 'a.txt', content: 'hello' } as never,
        { toolCallId: 'w_strict', messages: [] }
      )) as { ok: boolean; blockedByPolicy?: boolean; requiresApproval?: boolean };

      expect(writeRes.ok).toBe(false);
      expect(writeRes.blockedByPolicy).toBe(true);
      expect(writeRes.requiresApproval).toBe(true);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('forks conversation history up to message K + creates an isolated Git Worktree with zero pollution on source', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-m6-fork-repo-'));
    const db = await RelayDatabase.open(null);
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
      execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: repoDir });
      execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: repoDir });
      fs.writeFileSync(path.join(repoDir, 'app.ts'), 'export const v = 1;\n', 'utf-8');
      execFileSync('git', ['add', '.'], { cwd: repoDir });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'fork-repo', repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '双分叉隔离测试',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      const m1 = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: '保留消息 1',
      });
      const m2 = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_dev',
        msgType: 'text',
        content: '保留消息 2（分叉锚点）',
      });
      db.createMessage({
        requirementId: req.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: '分叉点之后的旧方案消息 3（不应出现在新分叉）',
      });

      const forked = await orch.forkRequirement({
        sourceRequirementId: req.id,
        upToMessageId: m2.id,
        mode: 'new_worktree',
      });

      expect(forked.forkedFromId).toBe(req.id);
      expect(forked.worktreePath).toBeTruthy();
      expect(forked.worktreePath).not.toBe(req.worktreePath);

      const forkedMsgs = db.listMessages(forked.id);
      const contents = forkedMsgs.map((m) => m.content).join('\n');
      expect(contents).toContain(m1.content);
      expect(contents).toContain(m2.content);
      expect(contents).not.toContain('分叉点之后的旧方案消息 3');

      // Mutating a file in the forked worktree leaves the original requirement's worktree 100% clean!
      fs.writeFileSync(path.join(forked.worktreePath!, 'app.ts'), 'export const v = 999;\n', 'utf-8');
      const sourceStatus = execFileSync('git', ['status', '--porcelain'], {
        cwd: req.worktreePath!,
        encoding: 'utf-8',
      }).trim();
      expect(sourceStatus).toBe('');
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
