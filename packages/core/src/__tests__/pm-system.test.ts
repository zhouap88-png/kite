import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSystemPrompt,
  compileRunContext,
  measurePinnedContextChars,
  RelayDatabase,
  RelayOrchestrator,
} from '../index.js';

describe('AI-Native Project Management System (Portfolio, Cycles, Triage & Goal Alignment)', () => {
  it('manages Project governance fields, live AI cost aggregation, and unlinks requirements on delete', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-pm-'));
    try {
      const ws = await orch.createWorkspace({ name: 'pm-repo', repoPath: tmpDir });
      const proj = orch.createProject({
        workspaceId: ws.id,
        keyPrefix: 'pay',
        name: '支付核心清结算',
        description: '统一收单与对账服务',
        goalMd: '核心接口 P99 < 80ms，金额运算全部走整数分',
        leadActorId: 'actor_arch',
        health: 'on_track',
        startDate: '2026-12-01',
        targetDate: '2026-12-31',
        budgetUsd: 25,
      });
      expect(proj.keyPrefix).toBe('PAY');
      expect(proj.health).toBe('on_track');
      expect(proj.budgetUsd).toBe(25);
      expect(proj.spentUsd).toBe(0);

      const req = await orch.createRequirement({
        workspaceId: ws.id,
        projectId: proj.id,
        title: '对账批次幂等锁',
        estimatePoints: 5,
        autoStartClarify: false,
      });
      expect(req.estimatePoints).toBe(5);

      const run = db.createAgentRun({
        requirementId: req.id,
        actorId: 'actor_dev',
        stage: 'build',
      });
      db.finishAgentRun(run.id, {
        status: 'completed',
        inputTokens: 1200,
        outputTokens: 800,
        costUsd: 0.42,
      });

      const refreshed = orch.listProjects(ws.id)[0];
      expect(refreshed.spentUsd).toBeCloseTo(0.42, 4);
      expect(refreshed.spentTokens).toBe(2000);

      const updatedProj = orch.updateProject(proj.id, { health: 'at_risk', budgetUsd: 50 });
      expect(updatedProj.health).toBe('at_risk');
      expect(updatedProj.budgetUsd).toBe(50);

      expect(orch.deleteProject(proj.id)).toBe(true);
      expect(orch.listProjects(ws.id)).toHaveLength(0);
      // Deleting a project must never delete its requirements; only unlinks projectId
      expect(db.getRequirement(req.id)?.projectId).toBeNull();
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('injects Project North Star goalMd into compiled system prompt and counts pinned budget', async () => {
    const db = await RelayDatabase.open(null);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-goal-'));
    try {
      const ws = db.createWorkspace({ name: 'goal-repo', repoPath: tmpDir });
      const proj = db.createProject({
        workspaceId: ws.id,
        keyPrefix: 'AUTH',
        name: '统一鉴权网关',
        description: '企业 SSO 与 RBAC',
        goalMd: '严禁明文记录访问令牌；兼容旧版 OAuth2 刷新协议。',
      });
      const req = db.createRequirement({
        workspaceId: ws.id,
        projectId: proj.id,
        title: '支持 Token 轮换',
      });
      const actor = db.getActor('actor_dev')!;
      const actorsById = new Map(db.listActors().map((a) => [a.id, a]));

      const withoutProject = compileRunContext({
        requirement: req,
        workspace: ws,
        project: null,
        actor,
        latestSpec: null,
        allMessages: [],
        actorsById,
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      });
      const withProject = compileRunContext({
        requirement: req,
        workspace: ws,
        project: proj,
        actor,
        latestSpec: null,
        allMessages: [],
        actorsById,
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      });

      const prompt = buildSystemPrompt(withProject);
      expect(prompt).toContain('所属项目北极星目标 (Project Goal: [AUTH] 统一鉴权网关)');
      expect(prompt).toContain('严禁明文记录访问令牌');
      expect(measurePinnedContextChars(withProject)).toBeGreaterThan(
        measurePinnedContextChars(withoutProject)
      );
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports Cycles, Intake Triage without premature AI runs, and blocker dependencies', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-cycle-'));
    try {
      const ws = await orch.createWorkspace({ name: 'cycle-repo', repoPath: tmpDir });
      const cycle = orch.createCycle({
        workspaceId: ws.id,
        name: 'Sprint 18',
        goal: '打通移动端扫码支付',
        startDate: '2026-12-15',
        endDate: '2026-12-29',
        status: 'active',
      });
      expect(cycle.status).toBe('active');

      // Triage capture must not auto-start an AI run or create a git worktree
      const triageItem = await orch.createRequirement({
        workspaceId: ws.id,
        title: '客户反馈弱网下二维码刷新偏慢',
        kind: 'bug',
        triageStatus: 'triage',
      });
      expect(triageItem.triageStatus).toBe('triage');
      expect(triageItem.worktreePath).toBeNull();
      expect(db.listAgentRuns(triageItem.id)).toHaveLength(0);

      const blocker = await orch.createRequirement({
        workspaceId: ws.id,
        title: '底层 CDN 缓存头改造',
        autoStartClarify: false,
      });

      // Accept triage item into Sprint 18 with points & blocker dependency (self-id ignored)
      const accepted = await orch.updateRequirementMeta(triageItem.id, {
        triageStatus: 'accepted',
        cycleId: cycle.id,
        estimatePoints: 3,
        blockedByIds: [blocker.id, triageItem.id],
      });
      expect(accepted.triageStatus).toBe('accepted');
      expect(accepted.cycleId).toBe(cycle.id);
      expect(accepted.estimatePoints).toBe(3);
      expect(accepted.blockedByIds).toEqual([blocker.id]);

      expect(orch.deleteCycle(cycle.id)).toBe(true);
      expect(db.getRequirement(triageItem.id)?.cycleId).toBeNull();
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
