import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

const waitFor = async (predicate: () => boolean, timeoutMs = 3000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe('aborted runs stop mutating requirement state (K-14)', () => {
  it('pausing a demo dev run leaves stage, evidence and handoff untouched', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-abort-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'abort-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调首页按钮文案错别字',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 改一下' });
      await waitFor(() => db.listAgentRuns(req.id).length > 0);
      await new Promise((r) => setTimeout(r, 10));
      expect(orch.interruptRun(req.id)).toBe(true);

      await waitFor(() => db.listAgentRuns(req.id).every((r) => r.status !== 'running'));
      await new Promise((r) => setTimeout(r, 20));

      const detail = orch.getRequirementDetail(req.id);
      expect(detail.requirement.stage).toBe('build');
      expect(detail.requirement.batonActorId).toBe('actor_dev');
      expect(detail.requirement.status).toBe('idle');
      expect(detail.evidences.length).toBe(0);
      expect(detail.messages.some((m) => m.msgType === 'handoff_card')).toBe(false);
      expect(detail.runs[0].status).toBe('interrupted');
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
