import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { appendProjectMemory } from '../runtime/skills-memory.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitUntilIdle(orch: RelayOrchestrator, reqId: string, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const req = orch.db.getRequirement(reqId);
    if (req && req.status !== 'running') return req;
    await sleep(30);
  }
  throw new Error(`Timed out waiting for requirement ${reqId} to settle`);
}

describe('last compiled context budget (W-07)', () => {
  it('is unknown before any run has happened', async () => {
    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      expect(orch.getLastContextBudget('REQ-NOPE')).toBeNull();
    } finally {
      db.close();
    }
  });

  it('reports the pinned sections the last run actually injected', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-budget-'));
    appendProjectMemory(root, { title: '经验 A', detail: 'x'.repeat(500), author: 'probe' });

    const db = await RelayDatabase.open(null);
    try {
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'budget-repo', repoPath: root });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '上下文预算',
        initialPrompt: '请先澄清需求边界',
      });
      await waitUntilIdle(orch, req.id);

      const budget = orch.getLastContextBudget(req.id);
      expect(budget).not.toBeNull();
      // The renderer cannot read .kite/* itself; this is the only way it learns the pinned size.
      expect(budget!.pinnedChars).toBeGreaterThan(500);
      expect(budget!.maxBudgetChars).toBeGreaterThan(0);
    } finally {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
