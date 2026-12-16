import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import type { AgentRuntime, ClarificationCardPayload, GateCardPayload } from '../types.js';

describe('decided cards are immutable (K-12)', () => {
  it('rejects resolving a gate card twice and re-submitting an answered clarification card', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const runtime: AgentRuntime = {
      type: 'native',
      async *run() {
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    };
    (orch as unknown as { runtimes: Map<string, AgentRuntime> }).runtimes.set('native', runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'card-state-repo', repoPath: '/tmp' });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '重构支付回调状态机',
        workflowTier: 'full',
        autoStartClarify: false,
      });

      const gate = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_clarifier',
        msgType: 'gate_card',
        content: 'G',
        payload: {
          gateTitle: 'G',
          description: 'd',
          fromStage: 'clarify',
          toStage: 'design',
          nextRole: 'arch',
          lockSpecOnApprove: false,
          decision: 'pending',
        },
      });
      const approved = await orch.resolveGate({
        requirementId: req.id,
        messageId: gate.id,
        decision: 'approved',
      });
      expect(approved.stage).toBe('design');
      await expect(
        orch.resolveGate({ requirementId: req.id, messageId: gate.id, decision: 'rejected', feedback: 'nope' })
      ).rejects.toThrow(/already/);
      expect((db.getMessage(gate.id)?.payload as GateCardPayload).decision).toBe('approved');
      expect(db.listMessages(req.id).some((m) => m.content.includes('暂不交棒'))).toBe(false);

      const card = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_clarifier',
        msgType: 'clarification_card',
        content: 'C',
        payload: {
          title: 'C',
          answered: false,
          questions: [{ id: 'q1', question: 'Q?', answer: undefined }],
        },
      });
      await orch.submitClarificationAnswers({
        requirementId: req.id,
        messageId: card.id,
        answers: { q1: 'A' },
        autoTriggerRun: false,
      });
      await expect(
        orch.submitClarificationAnswers({
          requirementId: req.id,
          messageId: card.id,
          answers: { q1: 'B' },
          autoTriggerRun: false,
        })
      ).rejects.toThrow(/already/);
      const payload = db.getMessage(card.id)?.payload as ClarificationCardPayload;
      expect(payload.questions[0].answer).toBe('A');
      expect(
        db.listMessages(req.id).filter((m) => m.content.includes('已完成需求澄清回答')).length
      ).toBe(1);
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
    }
  });
});
