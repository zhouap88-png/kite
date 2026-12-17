import { describe, expect, it } from 'vitest';
import { nextAcId } from '../state-machine/relay-rules.js';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

describe('unique AC ids after deletions (K-08)', () => {
  it('derives the next id from the highest numeric suffix', () => {
    expect(nextAcId([])).toBe('AC-1');
    expect(nextAcId([{ id: 'AC-1' }, { id: 'AC-2' }])).toBe('AC-3');
    expect(nextAcId([{ id: 'AC-2' }])).toBe('AC-3');
    expect(nextAcId([{ id: 'AC-1' }, { id: 'AC-3' }])).toBe('AC-4');
    expect(nextAcId([{ id: 'custom' }])).toBe('AC-1');
  });

  it('promoteMessageToAc does not collide when earlier AC items were removed', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'ac-repo', repoPath: '/tmp' });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: 'AC 编号测试需求',
        autoStartClarify: false,
      });
      orch.saveHumanSpecEdit({
        requirementId: req.id,
        contentMd: '# t',
        acChecklist: [{ id: 'AC-2', text: 'b', status: 'todo' }],
      });
      const msg = db.createMessage({
        requirementId: req.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: '补充一条验收',
      });
      const spec = orch.promoteMessageToAc(req.id, msg.id);
      const ids = spec.acChecklist.map((a) => a.id);
      expect(ids).toEqual(['AC-2', 'AC-3']);
      expect(new Set(ids).size).toBe(ids.length);
    } finally {
      db.close();
    }
  });
});
