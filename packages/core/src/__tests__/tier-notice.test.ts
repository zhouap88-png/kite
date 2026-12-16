import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

describe('tier routing notice matches the effective tier (K-07)', () => {
  it('explains the bug default instead of a contradictory auto classification', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'tier-notice', repoPath: '/tmp' });
      const bug = await orch.createRequirement({
        workspaceId: ws.id,
        kind: 'bug',
        title: '重构支付回调状态机',
        workflowTier: 'auto',
        autoStartClarify: false,
      });
      expect(bug.workflowTier).toBe('lite');
      const bugNotice = db
        .listMessages(bug.id)
        .map((m) => m.content)
        .find((c) => c.includes('轻量直通'));
      expect(bugNotice).toBeDefined();
      expect(bugNotice).not.toContain('自动走标准全流程');
      expect(bugNotice).toContain('缺陷默认走轻量直通');

      const explicitFull = await orch.createRequirement({
        workspaceId: ws.id,
        title: '重构支付回调状态机',
        workflowTier: 'full',
        autoStartClarify: false,
      });
      const fullNotice = db
        .listMessages(explicitFull.id)
        .map((m) => m.content)
        .find((c) => c.includes('标准全流程'));
      expect(fullNotice).toContain('手动指定为标准全流程');
    } finally {
      db.close();
    }
  });
});
