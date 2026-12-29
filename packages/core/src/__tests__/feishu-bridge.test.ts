import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FeishuChannelBridge,
  RelayDatabase,
  RelayOrchestrator,
  buildFeishuInteractiveCard,
  computeFeishuWebhookSign,
} from '../index.js';

describe('P-07 FeishuChannelBridge real HTTP projection & OpenAPI / Webhook delivery (closes GAP-01 & GAP-06)', () => {
  it('signs webhook payloads with official HMAC-SHA256 and projects desktop messages & gate cards while filtering tool_trace and feishu-origin loops', async () => {
    const receivedBodies: Array<Record<string, unknown>> = [];
    const mockFeishuServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>;
      receivedBodies.push({ url: req.url, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, msg: 'success' }));
    });

    await new Promise<void>((resolve) => mockFeishuServer.listen(0, '127.0.0.1', resolve));
    const port = (mockFeishuServer.address() as { port: number }).port;
    const webhookUrl = `http://127.0.0.1:${port}/open-apis/bot/v2/hook/test-bot`;
    const secret = 'feishu_sec_2026';

    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-feishu-repo-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);

    try {
      orch.saveSettings({
        feishuEnabled: true,
        feishuWebhookUrl: webhookUrl,
        feishuSignSecret: secret,
      });

      const ws = await orch.createWorkspace({ name: 'feishu-ws', repoPath: tmpRepo });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '接入飞书交互卡片审批',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      // 1) Emit a tool_trace -> must NOT be projected to Feishu
      const traceMsg = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_dev',
        msgType: 'tool_trace',
        content: 'read_file',
        payload: { callId: '1', toolName: 'read_file', args: {} },
      });
      await orch.projectMessageToExternalIm(req.id, traceMsg);
      expect(receivedBodies).toHaveLength(0);

      // 2) Emit an inbound Feishu message (sourceChannel: 'feishu') -> must NOT echo back
      const inboundMsg = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: '来自飞书群的回复',
        sourceChannel: 'feishu',
      });
      await orch.projectMessageToExternalIm(req.id, inboundMsg);
      expect(receivedBodies).toHaveLength(0);

      // 3) Emit a pending Gate Card -> MUST project interactive card with valid HMAC sign & action buttons
      const gateMsg = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_clarifier',
        msgType: 'gate_card',
        content: '锁定 Spec 并进入开发',
        payload: {
          gateTitle: '锁定 Spec 并进入开发',
          description: '请确认 AC 清单无误',
          fromStage: 'clarify',
          toStage: 'build',
          nextRole: 'dev',
          lockSpecOnApprove: true,
          decision: 'pending',
        },
        syncToIm: true,
      });
      await orch.projectMessageToExternalIm(req.id, gateMsg);

      expect(receivedBodies).toHaveLength(1);
      const sent = receivedBodies[0]!.body as {
        timestamp: string;
        sign: string;
        msg_type: string;
        card: { header: { title: { content: string } }; elements: unknown[] };
      };
      expect(sent.msg_type).toBe('interactive');
      const expectedSign = createHmac('sha256', `${sent.timestamp}\n${secret}`)
        .update('')
        .digest('base64');
      expect(sent.sign).toBe(expectedSign);
      expect(computeFeishuWebhookSign(sent.timestamp, secret)).toBe(expectedSign);
      expect(sent.card.header.title.content).toContain(req.id);
      expect(JSON.stringify(sent.card.elements)).toContain('resolve_gate');
    } finally {
      await new Promise<void>((resolve) => mockFeishuServer.close(() => resolve()));
      db.close();
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  });

  it('supports Feishu App OpenAPI tenant_access_token exchange and chat_id delivery', async () => {
    const calls: string[] = [];
    const apiServer = http.createServer(async (req, res) => {
      calls.push(`${req.method} ${req.url}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url?.includes('tenant_access_token')) {
        res.end(JSON.stringify({ code: 0, tenant_access_token: 't-token-xyz', expire: 7200 }));
        return;
      }
      expect(req.headers.authorization).toBe('Bearer t-token-xyz');
      res.end(JSON.stringify({ code: 0, data: { message_id: 'om_123' } }));
    });
    await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
    const port = (apiServer.address() as { port: number }).port;

    try {
      const bridge = new FeishuChannelBridge({
        appId: 'cli_test_app',
        appSecret: 'sec_test_app',
        apiBaseUrl: `http://127.0.0.1:${port}`,
      });
      await bridge.connect();
      expect(bridge.isConnected()).toBe(true);

      const fakeReq = {
        id: 'REQ-99',
        workspaceId: 'ws',
        projectId: null,
        milestoneId: null,
        kind: 'feature' as const,
        parentRequirementId: null,
        defectCode: null,
        defectSource: null,
        title: 'OpenAPI 卡片投递',
        priority: 'p1' as const,
        workflowTier: 'full' as const,
        dueDate: null,
        stage: 'clarify' as const,
        batonActorId: null,
        status: 'idle' as const,
        worktreePath: null,
        branchName: null,
        prUrl: null,
        feishuChatId: 'oc_chat_001',
        createdAt: 1,
        updatedAt: 1,
      };
      const fakeMsg = {
        id: 'msg_1',
        requirementId: 'REQ-99',
        actorId: 'actor_clarifier',
        msgType: 'text' as const,
        content: '需求初稿已生成',
        payload: null,
        sourceChannel: 'desktop' as const,
        externalMsgId: null,
        syncToIm: true,
        createdAt: 1,
      };

      const card = buildFeishuInteractiveCard(fakeReq, fakeMsg, '产品经理');
      expect(card.header.title.content).toContain('REQ-99');

      await bridge.projectMessage(fakeReq, fakeMsg, '产品经理');
      // Second call reuses cached tenant_access_token without re-fetching auth!
      await bridge.projectMessage(fakeReq, fakeMsg, '产品经理');

      expect(calls.filter((c) => c.includes('tenant_access_token'))).toHaveLength(1);
      expect(calls.filter((c) => c.includes('/open-apis/im/v1/messages'))).toHaveLength(2);
    } finally {
      await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    }
  });
});

describe('Feishu handoff verification labels', () => {
  it('uses command evidence for build handoffs and stays quiet on other transitions', async () => {
    const db = await RelayDatabase.open(null);
    try {
      const ws = db.createWorkspace({ name: 'cards', repoPath: os.tmpdir(), defaultBranch: 'main' });
      const req = db.createRequirement({ workspaceId: ws.id, title: 'Handoff', initialStage: 'build' });
      const message = db.createMessage({
        requirementId: req.id, actorId: 'actor_dev', msgType: 'handoff_card', content: 'Review',
      });
      const project = (harnessAttestation: unknown, fromStage = 'build', toStage = 'verify') => {
        const payload = { fromStage, toStage, harnessAttestation, summary: 'Review' };
        const card = buildFeishuInteractiveCard(req, { ...message, payload });
        return JSON.stringify(card.elements);
      };
      const legacy = { verifiedByHarness: true, verificationRuns: [] };
      const passed = { verifiedByHarness: true, verificationRuns: [{ command: 'pnpm test', exitCode: 0 }] };
      expect(project(legacy)).not.toContain('宿主实测通过');
      expect(project(legacy)).toContain('未验证');
      expect(project(undefined)).toContain('未验证');
      expect(project({ ...passed, verificationStatus: 'invalid_config' })).toContain('配置错误');
      expect(project({ ...passed, verificationStatus: 'failed' })).toContain('校验失败');
      expect(project(passed)).toContain('宿主实测通过');
      expect(project(passed, 'build', 'done')).toContain('宿主实测通过');
      expect(project(undefined, 'clarify', 'build')).not.toContain('未验证');
      expect(project(passed, 'verify', 'done')).not.toContain('宿主实测通过');
    } finally {
      db.close();
    }
  });
});
