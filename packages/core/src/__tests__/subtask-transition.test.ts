import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

describe('subtask transitions tolerate omitted optional fields (K-03)', () => {
  it('keeps the previous note when note is explicitly undefined or omitted', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'subtask-repo', repoPath: '/tmp' });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '高复杂度状态机重构',
        autoStartClarify: false,
      });
      const sub = db.createSubtask({
        requirementId: req.id,
        prefix: 'BE',
        type: 'dev',
        title: '核心状态转移逻辑',
      });

      const first = orch.transitionSubtaskWithGuard(req.id, sub.id, 'in_progress', '开始实现');
      expect(first.subtask?.note).toBe('开始实现');

      // LLM tool calls omit the optional `note` field -> callback passes note: undefined.
      const second = orch.transitionSubtaskWithGuard(req.id, sub.id, 'in_review');
      expect(second.subtask?.status).toBe('in_review');
      expect(second.subtask?.note).toBe('开始实现');

      const direct = db.updateSubtask(req.id, sub.id, { status: 'done', note: undefined });
      expect(direct?.status).toBe('done');
      expect(direct?.note).toBe('开始实现');
      expect(db.listSubtasks(req.id)[0]).toMatchObject({ status: 'done', note: '开始实现' });
    } finally {
      db.close();
    }
  });
});
