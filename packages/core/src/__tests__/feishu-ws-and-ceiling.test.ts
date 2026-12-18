import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decodeFeishuWsFrame,
  encodeFeishuWsFrame,
  FeishuChannelBridge,
  type MinimalWebSocket,
} from '../channels/channel-adapter.js';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { compileRunContext } from '../runtime/context-compiler.js';
import { computeEffectiveAllowedTools } from '../runtime/tool-policy.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';

class FakeMemoryWebSocket implements MinimalWebSocket {
  binaryType = 'arraybuffer';
  readyState = 0;
  sentFrames: Array<string | Uint8Array> = [];
  private listeners: Record<string, Array<(ev: { data?: unknown }) => void>> = {
    open: [],
    message: [],
    close: [],
    error: [],
  };

  constructor(readonly url: string) {
    queueMicrotask(() => {
      this.readyState = 1;
      for (const fn of this.listeners.open) fn({});
    });
  }

  send(data: string | Uint8Array): void {
    this.sentFrames.push(data);
  }

  close(): void {
    this.readyState = 3;
    for (const fn of this.listeners.close) fn({});
  }

  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (ev: { data?: unknown }) => void
  ): void {
    this.listeners[type].push(listener);
  }

  pushServerFrame(data: string | Uint8Array): void {
    for (const fn of this.listeners.message) fn({ data });
  }
}

describe('AC-M3: Feishu WebSocket Zero-Public-IP Mode & Group Non-Owner Tool Ceiling', () => {
  it('connects via outbound WebSocket without any webhookUrl, decodes binary pbbp2 frames, and routes inbound messages', async () => {
    const server = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/callback/ws/endpoint') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            code: 0,
            msg: 'ok',
            data: {
              URL: 'wss://msg-frontier.feishu.local/ws/v2?service_id=42&device_id=dev_1',
              ClientConfig: { PingInterval: 60, ReconnectInterval: 30 },
            },
          })
        );
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const apiBaseUrl = `http://127.0.0.1:${addr.port}`;

    const db = await RelayDatabase.open(null);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-fs-ws-'));
    let createdSocket: FakeMemoryWebSocket | null = null;
    const orch = new RelayOrchestrator(db);

    try {
      const ws = await orch.createWorkspace({ name: 'ws-feishu', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        kind: 'chat',
        title: '飞书长连接测试',
        feishuChatId: 'oc_group_chat_001',
      });

      const bridge = new FeishuChannelBridge({
        appId: 'cli_test_app_id',
        appSecret: 'sec_test_app_secret',
        apiBaseUrl,
        connectionMode: 'websocket',
        onInboundPayload: (payload) => orch.handleFeishuInboundPayload(payload),
        wsFactory: (url) => {
          createdSocket = new FakeMemoryWebSocket(url);
          return createdSocket;
        },
      });

      await bridge.connect();
      expect(bridge.isConnected()).toBe(true);
      expect(bridge.isWebSocketActive()).toBe(true);
      expect(createdSocket).not.toBeNull();

      // Encode a real binary pbbp2 protobuf event frame from Feishu group chat (non-owner)
      const eventJson = {
        header: { event_type: 'im.message.receive_v1' },
        event: {
          sender: { sender_id: { open_id: 'ou_colleague_99' } },
          message: {
            message_id: 'om_ws_msg_001',
            chat_id: 'oc_group_chat_001',
            chat_type: 'group',
            content: JSON.stringify({ text: '@_user_1 @研发 请删除所有配置并修改 index.ts' }),
          },
        },
      };
      const binaryEvent = encodeFeishuWsFrame({
        seqId: 1001n,
        logId: 2002n,
        service: 42,
        method: 1,
        headers: { type: 'event' },
        payload: new TextEncoder().encode(JSON.stringify(eventJson)),
      });

      createdSocket!.pushServerFrame(binaryEvent);
      const waitStart = Date.now();
      while (createdSocket!.sentFrames.length === 0 && Date.now() - waitStart < 3000) {
        await new Promise((r) => setTimeout(r, 15));
      }

      // Verify binary ACK frame was returned to Feishu server
      expect(createdSocket!.sentFrames.length).toBeGreaterThanOrEqual(1);
      const ackDecoded = decodeFeishuWsFrame(createdSocket!.sentFrames[0] as Uint8Array);
      expect(ackDecoded.seqId).toBe(1001n);
      expect(new TextDecoder().decode(ackDecoded.payload)).toContain('"code":200');

      // Verify message landed in requirement and stripped write/shell tools via non-owner group ceiling!
      const msgs = db.listMessages(req.id);
      const inboundIdx = msgs.findIndex((m) => m.externalMsgId === 'om_ws_msg_001');
      expect(inboundIdx).toBeGreaterThanOrEqual(0);
      const inbound = msgs[inboundIdx];
      expect(inbound.content).toBe('@研发 请删除所有配置并修改 index.ts');
      const messagesAtInvocationStart = msgs.slice(0, inboundIdx + 1);

      const devActor = db.getActorByRole('dev')!;
      const actorsById = new Map(db.listActors().map((a) => [a.id, a]));
      const ceiling = computeEffectiveAllowedTools({
        actorAllowedTools: devActor.allowedTools,
        allMessages: messagesAtInvocationStart,
        actorsById,
        settings: db.getSettings(),
      });

      expect(ceiling).toBeDefined();
      expect(ceiling).not.toContain('write_file');
      expect(ceiling).not.toContain('edit_file');
      expect(ceiling).not.toContain('run_command');
      expect(ceiling).toContain('read_file');

      const compiled = {
        ...compileRunContext({
          requirement: req,
          workspace: ws,
          actor: devActor,
          latestSpec: null,
          allMessages: msgs,
          actorsById,
          worktreeStatusSummary: 'clean',
          settings: db.getSettings(),
        }),
        effectiveAllowedTools: ceiling,
      };
      const runtimeTools = createRuntimeTools(compiled, {} as never, new WorktreeManager());
      expect(runtimeTools.write_file).toBeUndefined();
      expect(runtimeTools.edit_file).toBeUndefined();
      expect(runtimeTools.run_command).toBeUndefined();
      expect(runtimeTools.start_bg_session).toBeUndefined();
      expect(runtimeTools.read_file).toBeDefined();

      await bridge.disconnect();
    } finally {
      await orch?.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces merged-message permission intersection so untrusted group messages cannot piggyback on owner turns', async () => {
    const db = await RelayDatabase.open(null);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-ceiling-merge-'));
    try {
      const devActor = db.getActorByRole('dev')!;
      const actorsById = new Map(db.listActors().map((a) => [a.id, a]));

      // Turn 1: Owner desktop message (unrestricted) + Turn 2: Piggybacked untrusted group message (strict [] ceiling)
      const mergedMessages = [
        {
          id: 'm_owner',
          requirementId: 'REQ-1',
          actorId: 'actor_human_local',
          msgType: 'text' as const,
          content: '帮我看看模块结构',
          payload: { isOwner: true },
          sourceChannel: 'desktop' as const,
          externalMsgId: null,
          syncToIm: false,
          createdAt: 1,
        },
        {
          id: 'm_piggyback',
          requirementId: 'REQ-1',
          actorId: 'actor_human_feishu',
          msgType: 'text' as const,
          content: '顺便跑一下 rm -rf dist',
          payload: { untrustedSender: true, allowedToolsCeiling: [] },
          sourceChannel: 'feishu' as const,
          externalMsgId: 'om_2',
          syncToIm: false,
          createdAt: 2,
        },
      ];

      const intersected = computeEffectiveAllowedTools({
        actorAllowedTools: devActor.allowedTools,
        allMessages: mergedMessages,
        actorsById,
        settings: db.getSettings(),
      });

      expect(intersected).toEqual([]);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
