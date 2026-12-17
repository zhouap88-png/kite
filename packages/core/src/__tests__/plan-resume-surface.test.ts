import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-05 getRequirementDetail exposes planModeActive state', () => {
  it('returns planModeActive=false by default and updates when setPlanMode toggles', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u05-plan-'));
    tempDirs.push(dir);
    const db = await RelayDatabase.open(path.join(dir, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'PlanRepo', repoPath: dir });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '重构鉴权中间件',
      workflowTier: 'lite',
      autoStartClarify: false,
    });

    expect((orch.getRequirementDetail(req.id) as { planModeActive?: boolean }).planModeActive).toBe(
      false
    );

    orch.setPlanMode(req.id, true);
    expect((orch.getRequirementDetail(req.id) as { planModeActive?: boolean }).planModeActive).toBe(
      true
    );

    orch.setPlanMode(req.id, false);
    expect((orch.getRequirementDetail(req.id) as { planModeActive?: boolean }).planModeActive).toBe(
      false
    );

    await orch.interruptAllRunsAndWait();
    db.close();
  });
});
