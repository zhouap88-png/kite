import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { shouldProjectToExternalIm } from '../channels/channel-adapter.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitUntilIdle(orch: RelayOrchestrator, reqId: string, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const req = orch.db.getRequirement(reqId);
    if (req && req.status !== 'running') return req;
    await sleep(30);
  }
  throw new Error(`Timed out waiting for requirement ${reqId} to settle`);
}

describe('RelaySpace Core Engine (v0.1)', () => {
  it('runs a full Requirement-First Group Relay lifecycle in Demo mode', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);

    const ws = await orch.createWorkspace({
      name: 'demo-repo',
      repoPath: os.tmpdir(),
    });

    // 1. Create requirement -> @Clarifier asks clarification card
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '订单 30 分钟未支付自动关单',
      initialPrompt: '请帮我实现下单 30 分钟未支付自动关单，并释放库存',
    });

    const afterClarifyAsk = await waitUntilIdle(orch, req.id);
    expect(afterClarifyAsk.stage).toBe('clarify');
    expect(afterClarifyAsk.status).toBe('waiting_human');

    const detail1 = orch.getRequirementDetail(req.id);
    const clarifyCard = detail1.messages.find((m) => m.msgType === 'clarification_card');
    expect(clarifyCard).toBeDefined();
    expect(shouldProjectToExternalIm(clarifyCard!)).toBe(true);

    const toolTrace = detail1.messages.find((m) => m.msgType === 'tool_trace');
    expect(toolTrace).toBeDefined();
    expect(toolTrace?.content).toContain('演示');
    expect(shouldProjectToExternalIm(toolTrace!)).toBe(false);

    // 2. Human answers clarification card -> @Clarifier updates Living Spec & emits Gate 1
    await orch.submitClarificationAnswers({
      requirementId: req.id,
      messageId: clarifyCard!.id,
      answers: { q1: '返回明确错误提示并记录日志（推荐）', q2: '先经 @Arch 出技术方案' },
    });

    const afterSpecDraft = await waitUntilIdle(orch, req.id);
    expect(afterSpecDraft.status).toBe('waiting_human');

    const detail2 = orch.getRequirementDetail(req.id);
    expect(detail2.specs.length).toBeGreaterThanOrEqual(1);
    expect(detail2.specs[0].acChecklist.length).toBe(3);

    const gate1 = detail2.messages.find((m) => m.msgType === 'gate_card');
    expect(gate1).toBeDefined();

    // 3. Human approves Gate 1 -> Spec locks, @Arch designs & emits Gate 2
    await orch.resolveGate({
      requirementId: req.id,
      messageId: gate1!.id,
      decision: 'approved',
    });

    const afterArch = await waitUntilIdle(orch, req.id);
    expect(afterArch.stage).toBe('design');
    expect(afterArch.status).toBe('waiting_human');

    const detail3 = orch.getRequirementDetail(req.id);
    const gate2 = [...detail3.messages].reverse().find((m) => m.msgType === 'gate_card');
    expect(gate2).toBeDefined();

    // 4. Human approves Gate 2 -> @Dev builds -> auto-relays to @Reviewer -> emits Final Gate 3
    await orch.resolveGate({
      requirementId: req.id,
      messageId: gate2!.id,
      decision: 'approved',
    });

    // Wait for Dev -> Reviewer chain to finish
    await sleep(300);
    const afterVerify = await waitUntilIdle(orch, req.id);
    expect(afterVerify.stage).toBe('verify');
    expect(afterVerify.status).toBe('waiting_human');

    const detail4 = orch.getRequirementDetail(req.id);
    expect(detail4.specs[0].acChecklist).toHaveLength(3);
    expect(detail4.specs[0].acChecklist.every((ac) => ac.status === 'todo' && !ac.evidence)).toBe(true);
    expect(detail4.evidences).toEqual([]);
    expect(detail4.subtasks).toHaveLength(2);
    expect(detail4.subtasks.every((task) => task.title.includes('演示') && task.status === 'done')).toBe(true);
    const handoffs = detail4.messages.filter((m) => m.msgType === 'handoff_card');
    expect(handoffs).toHaveLength(4);
    expect(handoffs.every((m) => m.content.includes('演示'))).toBe(true);

    const gate3 = [...detail4.messages].reverse().find((m) => m.msgType === 'gate_card');
    expect(gate3).toBeDefined();

    // 5. Human approves Final Gate 3 -> Requirement Done!
    const doneReq = await orch.resolveGate({
      requirementId: req.id,
      messageId: gate3!.id,
      decision: 'approved',
    });
    expect(doneReq.stage).toBe('done');
    expect(doneReq.batonActorId).toBeNull();

    db.close();
  });
});
