import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { buildSystemPrompt, compileRunContext } from '../runtime/context-compiler.js';
import { buildCoreMessagesForContext, buildMemoryProxyHeaders } from '../runtime/native-runtime.js';
import { appendProjectMemory, isTransientRuntimeErrorNoise } from '../runtime/skills-memory.js';
import { applyStarterTemplate } from '../runtime/starter-templates.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';

describe('AC-M4: Prefix-Cache Stability, Role Loadout, Memory Hygiene & Tencent Memory Interop', () => {
  it('keeps System Prompt 100% byte-identical across 3 consecutive turns while routing dynamic context to final user message', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-prefix-cache-'));
    const db = await RelayDatabase.open(null);
    try {
      fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'src', 'auth.ts'),
        'export function verifyEnterpriseSession(token: string) { return Boolean(token); }\n',
        'utf-8'
      );
      appendProjectMemory(tmpDir, {
        title: '鉴权模块不可破坏移动端旧签名',
        detail: '修改 auth.ts 时必须保留 v1 Legacy Header 兼容分支。',
        author: '架构师',
      });

      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'cache-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '优化登录会话校验',
        workflowTier: 'full',
        autoStartClarify: false,
      });

      const devActor = db.getActorByRole('dev')!;
      const actorsById = new Map(db.listActors().map((a) => [a.id, a]));
      const spec = db.createSpecVersion({
        requirementId: req.id,
        contentMd: '# 登录会话优化\n保持接口向后兼容。',
        acChecklist: [{ id: 'AC-1', text: '单测全绿', status: 'todo' }],
        authorActorId: 'actor_clarifier',
        changeSummary: 'v1 spec',
      });

      const turn1Msgs = [
        db.createMessage({
          requirementId: req.id,
          actorId: 'actor_human_local',
          msgType: 'text',
          content: '第一轮：请先帮我看看目录',
          sourceChannel: 'desktop',
        }),
      ];
      const ctx1 = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: devActor,
        latestSpec: spec,
        allMessages: turn1Msgs,
        actorsById,
        worktreeStatusSummary: '## main (clean)',
        settings: db.getSettings(),
      });
      const sys1 = buildSystemPrompt(ctx1, { prefixCacheSafe: true });

      const turn2Msgs = [
        ...turn1Msgs,
        db.createMessage({
          requirementId: req.id,
          actorId: devActor.id,
          msgType: 'text',
          content: '已查看目录结构。',
          sourceChannel: 'desktop',
        }),
        db.createMessage({
          requirementId: req.id,
          actorId: 'actor_human_local',
          msgType: 'text',
          content: '第二轮：重点检查 @src/auth.ts#L1-1 以及鉴权模块规范',
          sourceChannel: 'desktop',
        }),
      ];
      const ctx2 = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: devActor,
        latestSpec: spec,
        allMessages: turn2Msgs,
        actorsById,
        worktreeStatusSummary: ' M src/auth.ts',
        settings: db.getSettings(),
      });
      const sys2 = buildSystemPrompt(ctx2, { prefixCacheSafe: true });

      const turn3Msgs = [
        ...turn2Msgs,
        db.createMessage({
          requirementId: req.id,
          actorId: devActor.id,
          msgType: 'text',
          content: '好的，准备修改。',
          sourceChannel: 'desktop',
        }),
        db.createMessage({
          requirementId: req.id,
          actorId: 'actor_human_local',
          msgType: 'text',
          content: '第三轮：开始编写单测',
          sourceChannel: 'desktop',
        }),
      ];
      const ctx3 = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: devActor,
        latestSpec: spec,
        allMessages: turn3Msgs,
        actorsById,
        worktreeStatusSummary: ' M src/auth.ts\n?? src/auth.test.ts',
        settings: db.getSettings(),
      });
      const sys3 = buildSystemPrompt(ctx3, { prefixCacheSafe: true });

      // 100% byte-identical System Prompt across all 3 turns!
      expect(sys2).toBe(sys1);
      expect(sys3).toBe(sys1);

      // Meanwhile Turn 2's final User message carries `<recalled_memory>`, `@src/auth.ts#L1-1` slice, and live Git status!
      const coreMsgs2 = buildCoreMessagesForContext(ctx2);
      const lastUserMsg2 = String(coreMsgs2[coreMsgs2.length - 1].content);
      expect(lastUserMsg2).toContain('<turn_context>');
      expect(lastUserMsg2).toContain('<recalled_memory>');
      expect(lastUserMsg2).toContain('鉴权模块不可破坏移动端旧签名');
      expect(lastUserMsg2).toContain('@src/auth.ts#L1-1');
      expect(lastUserMsg2).toContain('M src/auth.ts');
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('filters skills by role loadout (`roles: arch`) and blocks transient runtime errors from polluting memory', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-loadout-'));
    const db = await RelayDatabase.open(null);
    try {
      const tplRes = applyStarterTemplate(tmpDir, 'tencent-memory-pack');
      expect(tplRes.ok).toBe(true);

      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'loadout-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '角色装备单测试',
        workflowTier: 'full',
        autoStartClarify: false,
      });

      const pmActor = db.getActorByRole('clarifier')!;
      const archActor = db.getActorByRole('arch')!;
      const devActor = db.getActorByRole('dev')!;
      const actorsById = new Map(db.listActors().map((a) => [a.id, a]));

      const pmCtx = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: pmActor,
        latestSpec: null,
        allMessages: [],
        actorsById,
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      });
      const archCtx = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: archActor,
        latestSpec: null,
        allMessages: [],
        actorsById,
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      });

      const pmSys = buildSystemPrompt(pmCtx, { prefixCacheSafe: true });
      const archSys = buildSystemPrompt(archCtx, { prefixCacheSafe: true });

      // `arch-guardrails` (`roles: arch, dev`) appears in Arch prompt and NOT in PM prompt!
      expect(archSys).toContain('`arch-guardrails`');
      expect(pmSys).not.toContain('`arch-guardrails`');
      // `prd-clarity` (`roles: pm`) appears in PM prompt and NOT in Arch prompt!
      expect(pmSys).toContain('`prd-clarity`');
      expect(archSys).not.toContain('`prd-clarity`');

      // Transient error hygiene guard
      expect(
        isTransientRuntimeErrorNoise(
          '调用失败',
          'Error: connect ECONNRESET 10.0.0.1:443\n429 Too Many Requests'
        )
      ).toBe(true);
      expect(
        isTransientRuntimeErrorNoise(
          '外部网关超时规避约定',
          '遇到 ECONNRESET 时必须启用指数退避重试，禁止在主线程裸调'
        )
      ).toBe(false);

      const devCtx = compileRunContext({
        requirement: req,
        workspace: ws,
        actor: { ...devActor, allowedTools: [...devActor.allowedTools, 'save_memory'] },
        latestSpec: null,
        allMessages: [],
        actorsById,
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      });
      const tools = createRuntimeTools(devCtx, {} as never, new WorktreeManager());
      const rejected = (await tools.save_memory.execute!(
        { title: '报错记录', detail: 'Error: fetch failed\n503 Service Unavailable' } as never,
        { toolCallId: 'sm_1', messages: [] }
      )) as { ok: boolean; rejectedAsTransientError?: boolean };
      expect(rejected.ok).toBe(false);
      expect(rejected.rejectedAsTransientError).toBe(true);

      // TencentDB-Agent-Memory proxy headers
      const proxyHeaders = buildMemoryProxyHeaders(
        { enabled: true, userKey: 'uk_fosun_01', teamId: 'team_ai_studio', agentId: 'kite_arch' },
        archActor.id,
        req.id
      );
      expect(proxyHeaders).toEqual({
        'X-Memory-User-Key': 'uk_fosun_01',
        'X-Memory-Team-Id': 'team_ai_studio',
        'X-Memory-Agent-Id': 'kite_arch',
        'X-Memory-Session-Id': req.id,
      });
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
