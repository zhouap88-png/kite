import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

describe('message ownership validation (K-10)', () => {
  it('rejects gate, clarification and promotion operations that reference another requirement message', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'own-msg-repo', repoPath: '/tmp' });
      const a = await orch.createRequirement({
        workspaceId: ws.id,
        title: '需求甲',
        workflowTier: 'full',
        autoStartClarify: false,
      });
      const b = await orch.createRequirement({
        workspaceId: ws.id,
        title: '需求乙',
        workflowTier: 'full',
        autoStartClarify: false,
      });
      const bMessagesBefore = db.listMessages(b.id).length;

      const gate = db.createMessage({
        requirementId: a.id,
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
      await expect(
        orch.resolveGate({ requirementId: b.id, messageId: gate.id, decision: 'approved' })
      ).rejects.toThrow(/Gate card/);
      expect(db.getRequirement(b.id)?.stage).toBe('clarify');
      expect((db.getMessage(gate.id)?.payload as { decision: string }).decision).toBe('pending');

      const card = db.createMessage({
        requirementId: a.id,
        actorId: 'actor_clarifier',
        msgType: 'clarification_card',
        content: 'C',
        payload: { title: 'C', answered: false, questions: [{ id: 'q1', question: 'Q?' }] },
      });
      await expect(
        orch.submitClarificationAnswers({
          requirementId: b.id,
          messageId: card.id,
          answers: { q1: 'A' },
          autoTriggerRun: false,
        })
      ).rejects.toThrow(/Clarification card/);
      expect((db.getMessage(card.id)?.payload as { answered: boolean }).answered).toBe(false);
      expect(db.listMessages(b.id).length).toBe(bMessagesBefore);

      const msg = db.createMessage({
        requirementId: a.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: '甲群的讨论结论',
      });
      expect(() => orch.promoteMessageToAc(b.id, msg.id)).toThrow(/does not belong/);
      expect(() => orch.promoteMessageToMemory(b.id, msg.id)).toThrow(/does not belong/);
      expect(db.getLatestSpec(b.id)).toBeNull();
      expect(db.listMessages(b.id).length).toBe(bMessagesBefore);
    } finally {
      db.close();
    }
  });
});
