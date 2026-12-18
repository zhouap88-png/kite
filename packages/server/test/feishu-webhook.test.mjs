import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

test('P-07 (GAP-01) /api/webhooks/feishu handles url_verification, inbound group messages, and interactive Gate approval callbacks', async () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-feishu-hub-'));
  const hub = await createKiteSyncServer({
    dbPath: null,
    port: 0,
    feishuVerificationToken: 'verify_tok_123',
  });
  const base = `http://127.0.0.1:${hub.port}`;

  try {
    // 1) Rejects mismatched verification token
    const badChall = await fetch(`${base}/api/webhooks/feishu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'url_verification',
        token: 'wrong_tok',
        challenge: 'chall_abc',
      }),
    });
    assert.equal(badChall.status, 403);

    // 2) Answers valid url_verification handshake
    const okChall = await fetch(`${base}/api/webhooks/feishu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'url_verification',
        token: 'verify_tok_123',
        challenge: 'chall_abc',
      }),
    });
    assert.equal(okChall.status, 200);
    assert.deepEqual(await okChall.json(), { challenge: 'chall_abc' });

    // 3) Resolves pending Gate Card when user clicks Approve in Feishu interactive card
    const ws = await hub.orchestrator.createWorkspace({ name: 'fs-ws', repoPath: tmpRepo });
    const req = await hub.orchestrator.createRequirement({
      workspaceId: ws.id,
      title: '飞书门控回调测试',
      workflowTier: 'full',
      autoStartClarify: false,
    });
    const gateMsg = hub.orchestrator.db.createMessage({
      requirementId: req.id,
      actorId: 'actor_clarifier',
      msgType: 'gate_card',
      content: '锁定 Spec',
      payload: {
        gateTitle: '锁定 Spec',
        description: '请确认进入方案阶段',
        fromStage: 'clarify',
        toStage: 'design',
        nextRole: 'arch',
        lockSpecOnApprove: true,
        decision: 'pending',
      },
    });
    hub.orchestrator.db.updateRequirement(req.id, {
      status: 'waiting_human',
      feishuChatId: 'oc_group_777',
    });

    const cardActRes = await fetch(`${base}/api/webhooks/feishu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'verify_tok_123',
        action: {
          value: {
            action: 'resolve_gate',
            requirementId: req.id,
            messageId: gateMsg.id,
            decision: 'approved',
          },
        },
      }),
    });
    assert.equal(cardActRes.status, 200);
    const updatedDetail = hub.orchestrator.getRequirementDetail(req.id);
    assert.equal(updatedDetail.requirement.stage, 'design');
    const updatedGate = updatedDetail.messages.find((m) => m.id === gateMsg.id);
    assert.equal(updatedGate.payload.decision, 'approved');

    // 4) Routes inbound Feishu group message by feishuChatId and deduplicates retries
    const msgEvent = {
      schema: '2.0',
      header: {
        event_type: 'im.message.receive_v1',
        token: 'verify_tok_123',
      },
      event: {
        message: {
          message_id: 'om_feishu_msg_001',
          chat_id: 'oc_group_777',
          message_type: 'text',
          content: JSON.stringify({ text: '请补充缓存失效策略' }),
        },
      },
    };
    const evRes1 = await fetch(`${base}/api/webhooks/feishu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msgEvent),
    });
    assert.equal(evRes1.status, 200);

    // Retry with same message_id must be idempotent
    const evRes2 = await fetch(`${base}/api/webhooks/feishu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msgEvent),
    });
    assert.equal(evRes2.status, 200);
    const evJson2 = await evRes2.json();
    assert.equal(evJson2.deduplicated, true);

    const feishuMsgs = hub.orchestrator
      .getRequirementDetail(req.id)
      .messages.filter((m) => m.sourceChannel === 'feishu');
    assert.equal(feishuMsgs.length, 1);
    assert.equal(feishuMsgs[0].content, '请补充缓存失效策略');
  } finally {
    await hub.close();
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
