import os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

const opened: RelayDatabase[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened.splice(0)) db.close();
});

async function fixture() {
  const db = await RelayDatabase.open(null);
  opened.push(db);
  const orch = new RelayOrchestrator(db);
  const ws = db.createWorkspace({ name: 'Local', repoPath: os.tmpdir() });
  const req = db.createRequirement({ workspaceId: ws.id, title: 'Improve search', initialStage: 'verify' });
  const id = req.id;
  db.updateRequirement(id, { branchName: 'req/test' });
  const actorId = db.listActors()[0].id;
  db.createSpecVersion({
    requirementId: id, authorActorId: actorId, changeSummary: 'PRIVATE changes',
    contentMd: 'PRIVATE spec', acChecklist: [{ id: 'AC1', text: 'PRIVATE checklist', status: 'passed' }],
  });
  db.appendWorkflowLog(id, '[fixture]', 'PRIVATE log');
  const diff = vi.spyOn(orch, 'getWorktreeDiff').mockResolvedValue('+PRIVATE diff');
  const remote = vi.spyOn(orch.worktreeManager, 'createPullRequest').mockResolvedValue({
    ok: true, message: 'Intercepted before Git',
  });
  const handoff = (createdAt: number, harnessAttestation?: unknown, fromStage = 'build') =>
    db.createMessage({
      requirementId: id, actorId, msgType: 'handoff_card', content: 'PRIVATE conversation', createdAt,
      payload: { fromStage, toStage: fromStage === 'build' ? 'verify' : 'done', harnessAttestation },
    });
  const body = async () => {
    await orch.createPullRequestForRequirement(id);
    expect(remote).toHaveBeenCalledTimes(1);
    const [, title, markdown] = remote.mock.calls[0];
    expect(title).toBe(id + ': Improve search');
    remote.mockClear();
    return markdown;
  };
  return { orch, id, db, handoff, diff, body };
}

const run = { command: 'PRIVATE command', exitCode: 0, durationMs: 10, outputSnippet: 'PRIVATE output' };
const passed = {
  verifiedByHarness: true, verificationStatus: 'passed', verificationRuns: [run, run],
  touchedFiles: ['PRIVATE path'], diffStat: 'PRIVATE stat', attestedAt: 3,
};

describe('PR and MR descriptions', () => {
  it('keeps spec, checklist, logs, paths, command text, output and diff local', async () => {
    const { orch, id, handoff, diff, body } = await fixture();
    handoff(1, passed);
    const report = await orch.buildDeliveryReportMarkdown(id);
    for (const s of ['PRIVATE spec', 'PRIVATE checklist', 'PRIVATE log', 'PRIVATE diff']) {
      expect(report).toContain(s);
    }
    diff.mockClear();
    const text = await body();
    expect(text).not.toContain('PRIVATE');
    expect(text).toContain('宿主实测通过');
    expect(text).toContain('2 条命令');
    expect(text).toContain('最新提交');
    expect(text.length).toBeLessThan(180);
    expect(diff).not.toHaveBeenCalled();
  });

  it('uses the latest development handoff, never an older pass or the final review card', async () => {
    const { handoff, body } = await fixture();
    expect(await body()).toContain('未验证');
    handoff(1, passed);
    handoff(2, { verificationStatus: 'invalid_config' });
    handoff(3, passed, 'verify');
    expect(await body()).toContain('配置错误');
    handoff(4, { ...passed, verificationRuns: [] });
    expect(await body()).toContain('未验证');
    handoff(5, { ...passed, verificationRuns: [{ ...run, exitCode: 1 }] });
    expect(await body()).toContain('校验失败');
    handoff(6);
    expect(await body()).toContain('未验证');
  });

  it('does not claim an earlier pass after returning to development', async () => {
    const { id, db, handoff, body } = await fixture();
    handoff(1, passed);
    db.updateRequirement(id, { stage: 'build' });
    const text = await body();
    expect(text).toContain('未验证');
    expect(text).not.toContain('通过');
  });
});
