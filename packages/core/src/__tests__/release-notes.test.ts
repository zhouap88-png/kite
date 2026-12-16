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

describe('Q-20 multi-line titles keep Markdown list items on one line', () => {
  it('folds newlines in requirement and subtask titles across all exported reports', async () => {
    const { db, orch, ms, add } = await setup();
    const req = add('A | pipe # hash\nsecond line', 'bug');
    db.createSubtask({ requirementId: req.id, prefix: 'BE', type: 'dev', title: 'sub one\nsub two' });

    expect(db.getRequirement(req.id)?.title).toBe('A | pipe # hash second line');

    const outputs = [
      orch.generateReleaseNotes(ms.id),
      orch.generateStandupSummary().markdown,
      await orch.buildDeliveryReportMarkdown(req.id),
    ];
    for (const md of outputs) {
      const lines = md.split('\n');
      expect(lines.some((l) => l.includes(req.id) && l.includes('second line'))).toBe(true);
      expect(lines.some((l) => l.trim() === 'second line' || l.trim() === 'sub two')).toBe(false);
    }
  });
});

describe('Q-21 fix-forward defect codes are shown once and qualified by their parent', () => {
  it('renders PARENT/Dn in release notes and standup without repeating the code', async () => {
    const { orch, ms, add } = await setup();
    const parentA = add('支付回调');
    const parentB = add('订单导出');
    const fix = (parentRequirementId: string, title: string) =>
      orch.createFixForwardBug({ parentRequirementId, title, defectSource: 'prod', reproSteps: 'x', autoStart: false });
    await fix(parentA.id, 'bug one');
    const second = await fix(parentA.id, 'bug two');
    const other = await fix(parentB.id, 'bug other');

    const notes = orch.generateReleaseNotes(ms.id);
    expect(notes).toContain(`${second.id} (${parentA.id}/D2) bug two`);
    expect(notes).not.toMatch(/\(D\d\) D\d/);

    const standup = orch.generateStandupSummary().markdown;
    expect(standup).toContain(`${parentB.id}/D1`);
    expect(standup).toContain(`${parentA.id}/D2`);
    expect(standup.split('\n').find((l) => l.includes(other.id))).not.toMatch(/D1 bug other/);
  });
});
