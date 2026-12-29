import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RelayDatabase, RelayOrchestrator, type HandoffCardPayload } from '../index.js';

async function runDemo(command?: string, kind: 'chat' | 'feature' = 'feature') {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-demo-evidence-'));
  const db = await RelayDatabase.open(null);
  const orch = new RelayOrchestrator(db);
  const dispatch = vi.spyOn(orch, 'triggerBatonRun');
  try {
    if (command) {
      fs.mkdirSync(path.join(repo, '.kite'));
      fs.writeFileSync(path.join(repo, '.kite/verify.json'), JSON.stringify({ commands: [command] }));
    }
    const ws = await orch.createWorkspace({ name: 'demo', repoPath: repo });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      kind,
      title: '演示交接',
      workflowTier: 'lite',
      autoStartClarify: false,
    });
    db.updateRequirement(req.id, { worktreePath: repo });
    const original = orch.saveHumanSpecEdit({
      requirementId: req.id,
      contentMd: 'Actual specification',
      acChecklist: [{ id: 'AC-1', text: 'Known issue', status: 'failed', evidence: 'Reproduced' }],
    });
    const task = db.createSubtask({ requirementId: req.id, prefix: 'BE', type: 'dev', title: 'Real work' });

    await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 交接' });
    // The first run may start its reviewer before it resolves. Follow each real
    // dispatch, including those added while awaiting the previous one.
    for (let i = 0; i < dispatch.mock.results.length; i++) {
      const result = dispatch.mock.results[i];
      if (result.type !== 'return') throw result.value;
      await result.value;
    }
    const runs = db.listAgentRuns(req.id);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((run) => run.status === 'completed')).toBe(true);
    expect(db.getRequirement(req.id)?.status).not.toBe('running');

    const detail = orch.getRequirementDetail(req.id);
    const cards = detail.messages.filter((msg) => msg.msgType === 'handoff_card');
    const text = detail.messages.filter((msg) => msg.msgType === 'text').map((msg) => msg.content).join(' ');
    expect(db.getLatestSpec(req.id)).toEqual(original);
    expect(detail.subtasks.find((sub) => sub.id === task.id)).toEqual(task);
    expect(JSON.stringify(detail)).not.toMatch(/7 passed|simulated implementation verified|Review Report: LGTM/);
    expect(text).toMatch(/演示/);
    return { detail, cards, text };
  } finally {
    dispatch.mockRestore();
    await orch.interruptAllRunsAndWait();
    db.close();
    fs.rmSync(repo, { recursive: true, force: true });
  }
}

describe('Built-in demo verification evidence', { timeout: 30_000 }, () => {
  it.each(['chat', 'feature'] as const)('does not bill the model-free %s demo for tokens', async (kind) => {
    const { detail, cards } = await runDemo(undefined, kind);
    expect(cards).toHaveLength(kind === 'chat' ? 0 : 2);
    expect(detail.runs).toHaveLength(kind === 'chat' ? 1 : 2);
    for (const run of detail.runs) {
      expect(run).toMatchObject({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
    }
  });

  it('labels simulated handoffs, leaves prior work intact and creates no test evidence by default', async () => {
    const { detail, cards } = await runDemo();
    expect(detail.evidences).toEqual([]);
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card.content).toMatch(/演示/);
    expect((cards[0].payload as HandoffCardPayload).harnessAttestation).toMatchObject({
      verifiedByHarness: false, verificationStatus: 'unverified', verificationRuns: [],
    });
  });

  it('retains only evidence from commands actually run at handoff', async () => {
    const { detail, cards } = await runDemo('echo DEMO_GATE_OUTPUT');
    expect(cards).toHaveLength(2);
    expect(detail.evidences).toHaveLength(1);
    expect(detail.evidences[0]).toMatchObject({
      createdBy: 'Kite Harness', kind: 'test_log', content: expect.stringMatching(/exit=0.*\nDEMO_GATE_OUTPUT/),
    });
  });

  it('reports a failed real gate and stays in build without handing off', async () => {
    const { detail, cards, text } = await runDemo('exit 7');
    expect(detail.requirement.stage).toBe('build');
    expect(cards).toEqual([]);
    expect(detail.evidences).toEqual([]);
    expect(text).toContain('拦截');
  });
});
