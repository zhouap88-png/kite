import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

const opened: RelayDatabase[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

async function setup() {
  const db = await RelayDatabase.open(null);
  opened.push(db);
  const orch = new RelayOrchestrator(db);
  const ws = await orch.createWorkspace({ name: 'w', repoPath: os.tmpdir() });
  const project = db.createProject({ workspaceId: ws.id, name: 'p' });
  const ms = db.createMilestone({ projectId: project.id, name: 'v1.0' });
  const add = (title: string, kind: 'feature' | 'bug' | 'chore' = 'feature') =>
    db.createRequirement({ workspaceId: ws.id, projectId: project.id, milestoneId: ms.id, title, kind });
  return { db, orch, ms, add };
}

describe('Q-19 release notes ignore archived items', () => {
  it('counts only live open bugs as blockers and omits archived entries', async () => {
    const { db, orch, ms, add } = await setup();
    add('bug one', 'bug');
    add('bug two', 'bug');
    const archivedBug = add('bug archived', 'bug');
    const archivedFeature = add('feature archived');
    add('feature live');
    db.updateRequirement(archivedBug.id, { stage: 'archived' });
    db.updateRequirement(archivedFeature.id, { stage: 'archived' });

    const notes = orch.generateReleaseNotes(ms.id);
    expect(notes).toContain('当前仍有 2 个未闭环缺陷阻断项');
    expect(notes).not.toContain(archivedBug.id);
    expect(notes).not.toContain(archivedFeature.id);
    expect(notes).toContain('feature live');
  });
});
