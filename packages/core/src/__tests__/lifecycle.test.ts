import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

describe('Q-13 runs interrupted by quitting the app are recovered on next launch', () => {
  it('marks stale running requirements as blocked and their runs as interrupted', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kite-q13-')), 'kite.sqlite');
    const db = await RelayDatabase.open(file);
    const ws = db.createWorkspace({ name: 'w', repoPath: os.tmpdir() });
    const stale = db.createRequirement({ workspaceId: ws.id, title: 'stale' });
    const untouched = db.createRequirement({ workspaceId: ws.id, title: 'waiting' });
    db.updateRequirement(stale.id, { status: 'running' });
    db.updateRequirement(untouched.id, { status: 'waiting_human' });
    const run = db.createAgentRun({ requirementId: stale.id, actorId: 'actor_dev', stage: 'build' });
    db.close();

    const reopened = await RelayDatabase.open(file);
    new RelayOrchestrator(reopened);

    expect(reopened.getRequirement(stale.id)?.status).toBe('blocked');
    expect(reopened.getRequirement(untouched.id)?.status).toBe('waiting_human');
    const recovered = reopened.listAgentRuns(stale.id).find((r) => r.id === run.id);
    expect(recovered?.status).toBe('interrupted');
    expect(recovered?.finishedAt).not.toBeNull();
    expect(reopened.listWorkflowLogs(stale.id).some((l) => l.tag === '[运行中断]')).toBe(true);
    reopened.close();
  });
});
