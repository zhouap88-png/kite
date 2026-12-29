import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { windowsSystemBinary } from '../runtime/windows-process.js';
import type { Actor } from '../types.js';
import {
  buildSystemPrompt,
  compileRunContext,
  extractInvokedSkillNames,
} from '../runtime/context-compiler.js';
import {
  importSkillFromArchive,
  importSkillFromDirectory,
  importSkillFromUrl,
  loadWorkspaceSkills,
  refreshImportedSkill,
  upsertSkillFile,
} from '../runtime/skills-memory.js';

const tmpDirs: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('M-01 actionable Inbox aggregation (solo & multi-colleague Hub isolation)', () => {
  it('ranks tool approvals > gate cards > clarifications > baton handoffs and clears resolved items', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'kite', repoPath: tmp('kite-inbox-') });

    const reqClarify = await orch.createRequirement({
      workspaceId: ws.id,
      title: '订单超时关单',
      autoStartClarify: false,
    });
    const clarifyMsg = db.createMessage({
      requirementId: reqClarify.id,
      actorId: 'actor_clarifier',
      msgType: 'clarification_card',
      content: '边界确认',
      payload: {
        title: '超时阈值确认',
        questions: [{ id: 'q1', question: '15 分钟还是 30 分钟？', options: ['30 分钟'] }],
        answered: false,
      },
      createdAt: 1000,
    });

    const reqGate = await orch.createRequirement({
      workspaceId: ws.id,
      title: '导出报表',
      autoStartClarify: false,
    });
    const gateMsg = db.createMessage({
      requirementId: reqGate.id,
      actorId: 'actor_reviewer',
      msgType: 'gate_card',
      content: '验收确认',
      payload: {
        gateTitle: '最终验收确认',
        description: '全部 AC 已通过',
        fromStage: 'verify',
        toStage: 'done',
        lockSpecOnApprove: false,
        decision: 'pending',
      },
      createdAt: 2000,
    });

    const reqAppr = await orch.createRequirement({
      workspaceId: ws.id,
      title: '数据库迁移',
      autoStartClarify: false,
    });
    const apprMsg = db.createMessage({
      requirementId: reqAppr.id,
      actorId: 'actor_dev',
      msgType: 'tool_approval_card',
      content: '请求执行迁移',
      payload: {
        approvalId: 'ap1',
        toolName: 'run_command',
        title: '执行迁移脚本',
        detail: 'pnpm db:migrate',
        riskLevel: 'caution',
        decision: 'pending',
      },
      createdAt: 500,
    });

    const initial = orch.listInboxItems({ workspaceId: ws.id });
    expect(initial.map((i) => i.kind)).toEqual(['tool_approval', 'gate_approval', 'clarification']);

    // Resolve clarification and approval -> only gate remains
    db.updateMessagePayload(apprMsg.id, {
      ...(apprMsg.payload as object),
      decision: 'approved',
    });
    await orch.submitClarificationAnswers({
      requirementId: reqClarify.id,
      messageId: clarifyMsg.id,
      answers: { q1: '30 分钟' },
      autoTriggerRun: false,
    });

    const after = orch.listInboxItems({ workspaceId: ws.id });
    expect(after).toHaveLength(1);
    expect(after[0].messageId).toBe(gateMsg.id);
  });

  it('isolates colleague-specific human batons on Hub so colleague B does not see items handed to colleague A', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    orch.setExecutionLocation('hub');

    const alice = db.upsertActor({
      id: 'actor_emp_alice',
      name: 'Alice',
      kind: 'human_feishu',
      roleKey: null,
      avatar: 'AL',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: [],
      skillsPaths: [],
      externalId: 'alice@example.com',
    });
    const bob = db.upsertActor({
      id: 'actor_emp_bob',
      name: 'Bob',
      kind: 'human_feishu',
      roleKey: null,
      avatar: 'BO',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: [],
      skillsPaths: [],
      externalId: 'bob@example.com',
    });

    const ws = await orch.createWorkspace({ name: 'kite', repoPath: tmp('kite-hub-inbox-') });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '支付对账接口',
      autoStartClarify: false,
    });
    db.updateRequirement(req.id, { batonActorId: alice.id, status: 'waiting_human' });
    db.createMessage({
      requirementId: req.id,
      actorId: bob.id,
      msgType: 'text',
      content: '@Alice 方案已敲定，请接手编码',
    });

    const aliceInbox = orch.listInboxItems({ workspaceId: ws.id, viewerActorId: alice.id });
    const bobInbox = orch.listInboxItems({ workspaceId: ws.id, viewerActorId: bob.id });
    expect(aliceInbox).toHaveLength(1);
    expect(aliceInbox[0]).toMatchObject({ kind: 'baton_assigned', requirementId: req.id });
    expect(bobInbox).toHaveLength(0);
  });
});

describe('M-02 Skill folder/archive/URL import, refresh & `/` turn-0 full-text activation', () => {
  it('imports a skill folder with nested references, imports/rejects zip archives safely, and refreshes URL-imported skills', async () => {
    const homeDir = tmp('kite-skill-home-');
    const repoDir = tmp('kite-skill-repo-');
    const srcFolder = tmp('kite-skill-src-');

    fs.writeFileSync(
      path.join(srcFolder, 'SKILL.md'),
      '---\nname: api-checklist\ndescription: 接口上线前核对清单\n---\n# API Checklist\nCheck auth & pagination.\n',
      'utf-8'
    );
    fs.mkdirSync(path.join(srcFolder, 'references'), { recursive: true });
    fs.writeFileSync(path.join(srcFolder, 'references', 'codes.md'), '200 OK\n', 'utf-8');

    const importedDir = importSkillFromDirectory({
      sourceDir: srcFolder,
      repoRoot: repoDir,
      scope: 'global',
      homeDir,
    });
    expect(importedDir.name).toBe('api-checklist');
    const loaded = loadWorkspaceSkills(repoDir, 3000, { includeGlobal: true, homeDir });
    const found = loaded.find((s) => s.name === 'api-checklist')!;
    expect(found.resources).toEqual(['references/codes.md']);

    // Test `.zip` archive import
    const zipDir = tmp('kite-zip-out-');
    const zipPath = path.join(zipDir, 'api-checklist.skill');
    if (process.platform === 'win32') {
      execFileSync(windowsSystemBinary('tar.exe'), ['--format=zip', '-cf', zipPath, '.'], {
        cwd: srcFolder, windowsHide: true,
      });
    } else {
      execFileSync('zip', ['-rq', zipPath, '.'], { cwd: srcFolder });
    }
    const importedZip = await importSkillFromArchive({
      archivePath: zipPath,
      repoRoot: repoDir,
      scope: 'workspace',
      homeDir,
    });
    expect(importedZip.sourceDir).toBe('.kite/skills');
    expect(fs.existsSync(path.join(repoDir, '.kite', 'skills', 'api-checklist', 'references', 'codes.md'))).toBe(
      true
    );

    // Test HTTP URL import + live `refreshImportedSkill`
    let version = 1;
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8' });
      res.end(
        `---\nname: remote-guide\ndescription: Remote v${version}\n---\n# Guide v${version}\nStep ${version}\n`
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const skillUrl = `http://127.0.0.1:${port}/skills/remote-guide/SKILL.md`;

    try {
      const first = await importSkillFromUrl({
        url: skillUrl,
        repoRoot: repoDir,
        scope: 'global',
        homeDir,
      });
      expect(first.description).toBe('Remote v1');

      const withMeta = loadWorkspaceSkills(repoDir, 3000, { includeGlobal: true, homeDir }).find(
        (s) => s.name === 'remote-guide'
      )!;
      expect(withMeta.canRefresh).toBe(true);
      expect(withMeta.originUrl).toBe(skillUrl);

      version = 2;
      const refreshed = await refreshImportedSkill({
        filePath: withMeta.filePath,
        repoRoot: repoDir,
        homeDir,
      });
      expect(refreshed.description).toBe('Remote v2');
      expect(fs.readFileSync(withMeta.filePath, 'utf-8')).toContain('Step 2');
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('mounts full SKILL.md on turn 0 when the user types `/skill-name` while ignoring mode slashes', () => {
    expect(
      extractInvokedSkillNames('/编码 请按 /product-agent 和 (/release-check) 处理', [
        'product-agent',
        'release-check',
        'unused-skill',
      ])
    ).toEqual(['product-agent', 'release-check']);

    const repoDir = tmp('kite-slash-skill-');
    upsertSkillFile({
      repoRoot: repoDir,
      scope: 'workspace',
      name: 'product-agent',
      description: '产品顾问流程',
      content: '先调 get_workflow(name="explore") 拉取最新步骤，严禁跳过。',
    });

    const workspace = {
      id: 'ws_s',
      name: 'kite',
      repoPath: repoDir,
      defaultBranch: 'main',
      remoteUrl: null,
      createdAt: 1,
    };
    const human = {
      id: 'actor_human_local',
      kind: 'human_local' as const,
      name: '我',
      roleKey: null,
      avatar: '我',
      runtimeType: 'native' as const,
      modelConfig: null,
      systemPrompt: null,
      allowedTools: [],
      skillsPaths: [],
      externalId: null,
    };
    const pm = {
      id: 'actor_clarifier',
      kind: 'agent' as const,
      name: '产品经理',
      roleKey: 'clarifier' as const,
      avatar: 'compass',
      runtimeType: 'native' as const,
      modelConfig: null,
      systemPrompt: '你是产品经理',
      allowedTools: ['read_file', 'mcp'],
      skillsPaths: [],
      externalId: null,
    };
    const req = {
      id: 'REQ-200',
      workspaceId: 'ws_s',
      projectId: null,
      milestoneId: null,
      kind: 'feature' as const,
      parentRequirementId: null,
      defectCode: null,
      defectSource: null,
      title: '会员积分体系调研',
      priority: 'p1' as const,
      workflowTier: 'full' as const,
      dueDate: null,
      stage: 'clarify' as const,
      batonActorId: 'actor_clarifier',
      status: 'running' as const,
      worktreePath: repoDir,
      branchName: null,
      prUrl: null,
      feishuChatId: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const ctx = compileRunContext({
      requirement: req,
      workspace,
      actor: pm,
      latestSpec: null,
      allMessages: [
        {
          id: 'm1',
          requirementId: req.id,
          actorId: human.id,
          msgType: 'text',
          content: '/product-agent 我想做一个会员积分兑换商城',
          payload: null,
          sourceChannel: 'desktop',
          externalMsgId: null,
          syncToIm: true,
          createdAt: 10,
        },
      ],
      actorsById: new Map<string, Actor>([
        [human.id, human],
        [pm.id, pm],
      ]),
      worktreeStatusSummary: 'clean',
      settings: {
        provider: 'demo',
        apiKey: '',
        baseUrl: '',
        defaultModel: 'demo',
        feishuAppId: '',
        feishuAppSecret: '',
        feishuEnabled: false,
        syncServerUrl: '',
        userDisplayName: '我',
      },
    });

    const prompt = buildSystemPrompt(ctx);
    expect(prompt).toContain('product-agent');
    expect(ctx.dynamicTurnContext).toContain('## 本轮显式激活技能 (Active Skill: product-agent)');
    expect(ctx.dynamicTurnContext).toContain('先调 get_workflow(name="explore") 拉取最新步骤，严禁跳过。');
  });
});
