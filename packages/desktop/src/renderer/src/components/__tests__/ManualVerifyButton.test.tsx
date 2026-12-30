import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManualVerificationResult, Message, Requirement } from '@relay-space/core/shared';
import { SpecRightPanel } from '../SpecRightPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const mockReq: Requirement = {
  id: 'REQ-VERIFY',
  workspaceId: 'ws_1',
  projectId: null,
  milestoneId: null,
  parentRequirementId: null,
  kind: 'feature',
  defectCode: null,
  defectSource: null,
  title: '手动跑门禁测试',
  priority: 'p1',
  workflowTier: 'lite',
  dueDate: null,
  stage: 'build',
  batonActorId: 'actor_dev',
  status: 'idle',
  worktreePath: '/tmp/repo/.relay-worktrees/req-verify',
  branchName: 'req/req-verify',
  prUrl: null,
  feishuChatId: null,
  createdAt: 1,
  updatedAt: 1,
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

vi.mock('../../utils/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../utils/platform')>();
  return { ...original, desktop: original.desktopLabels('win32') };
});

async function renderPanel(
  onRunVerificationGate: () => Promise<ManualVerificationResult>,
  requirement = mockReq,
  messages: Message[] = [],
) {
  await act(async () => {
    root.render(
      <SpecRightPanel
        requirement={requirement}
        messages={messages}
        specs={[]}
        runs={[]}
        subtasks={[]}
        logs={[]}
        evidences={[]}
        checkpoints={[]}
        actorsById={new Map()}
        onSaveSpec={async () => {}}
        onAttachEvidence={async () => {}}
        onEnsureWorktree={async () => {}}
        onRollbackWorktree={async () => ({ ok: true, message: '' })}
        onRestoreCheckpoint={async () => ({ ok: true, message: '' })}
        onCreatePr={async () => ({ ok: true, message: '' })}
        onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: '' })}
        onRunVerificationGate={onRunVerificationGate}
        onExportSpec={async () => ({ saved: false })}
        onExportReport={async () => ({ saved: false })}
        onFetchDiff={async () => ''}
        externalTab="diff"
      />
    );
  });
  return container.querySelector<HTMLButtonElement>('[data-testid="run-verify-gate-btn"]')!;
}

const lastCheck = () => container.querySelector('[data-testid="manual-check-result"]');

describe('Manual verification on the changes panel', () => {
  function handoff(overrides: Partial<Message> = {}, attestation: Record<string, unknown> = {}): Message {
    return {
      id: 'm1', actorId: 'actor_dev', msgType: 'handoff_card', requirementId: mockReq.id, createdAt: 5000,
      content: '', sourceChannel: 'desktop', externalMsgId: null, syncToIm: false,
      payload: {
        fromStage: 'build', toStage: 'verify',
        harnessAttestation: {
          verifiedByHarness: true, verificationStatus: 'passed', attestedAt: 5000,
          touchedFiles: ['val.txt'],
          verificationRuns: [{ command: 'node check.mjs', exitCode: 0, durationMs: 44, outputSnippet: 'private output' }],
          ...attestation,
        },
      },
      ...overrides,
    };
  }

  const review = { ...mockReq, stage: 'verify' as const };
  const handoffResult = () => container.querySelector('[data-testid="handoff-check-result"]');

  it('shows the later handoff, keeps the former manual check available and separates a new manual run', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(1000);
      const run = vi.fn().mockResolvedValue({
        message: '未通过', runs: [{ command: 'node check.mjs', exitCode: 1, durationMs: 180 }],
      });
      const btn = await renderPanel(run);
      await act(async () => { btn.click(); });
      expect(lastCheck()?.textContent).toContain('exit 1');
      vi.setSystemTime(6000);
      const next = await renderPanel(run, review, [handoff()]);
      expect(handoffResult()?.textContent).toMatch(/上次交接检查.*宿主实测通过.*node check.mjs.*exit 0.*44 ms/);
      expect(handoffResult()?.textContent).not.toContain('private output');
      expect(lastCheck()?.closest('details')?.open).toBe(false);
      expect(lastCheck()?.textContent).toContain('exit 1');
      await act(async () => { next.click(); });
      expect(lastCheck()?.closest('details')).toBeNull();
      expect(handoffResult()?.closest('details')?.open).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('chooses the last build handoff of the selected task and ignores later non-check transitions', async () => {
    const records = [
      handoff({ createdAt: 6000 }, { verificationStatus: 'invalid_config', verifiedByHarness: false,
        verificationRuns: [], attestedAt: 6000 }),
      handoff({ id: 'earlier' }),
      handoff({ id: 'other', requirementId: 'REQ-other', createdAt: 9000 }),
      handoff({ id: 'final', createdAt: 11000, payload: { fromStage: 'verify', toStage: 'done' } }),
    ];
    await renderPanel(vi.fn(), review, records);
    expect(handoffResult()?.textContent).toContain('配置错误');
    expect(container.textContent).not.toContain('宿主实测通过');
    await renderPanel(vi.fn(), mockReq, records);
    expect(handoffResult()).toBeNull();
    await renderPanel(vi.fn(), { ...review, id: 'REQ-new' }, records);
    expect(handoffResult()).toBeNull();
  });

  it('never treats an old empty check record as proof of a pass', async () => {
    await renderPanel(vi.fn(), review, [handoff({}, { verificationRuns: [] })]);
    expect(handoffResult()?.textContent).toContain('未验证');
    expect(handoffResult()?.textContent).not.toContain('宿主实测通过');
    await renderPanel(vi.fn(), review, [handoff({ payload: null })]);
    expect(handoffResult()).toBeNull();
  });

  it('hides a previous manual receipt after the task branch changes', async () => {
    const run = vi.fn().mockResolvedValue({ message: '分支测试', runs: [] });
    const btn = await renderPanel(run);
    await act(async () => { btn.click(); });
    expect(lastCheck()?.textContent).toContain('分支测试');
    await renderPanel(run, { ...mockReq, branchName: 'req/replaced' });
    expect(lastCheck()).toBeNull();
  });

  it('explains Windows permissions before running and keeps a receipt without command output', async () => {
    const run = vi.fn().mockResolvedValue({
      ok: true, configured: true,
      runs: [{ command: 'pnpm test', exitCode: 0, durationMs: 120, outputSnippet: 'private output' }],
      previewChecks: [], message: '宿主门禁通过（1 条校验命令 exit 0）',
    });
    const btn = await renderPanel(run);
    expect(btn.title).toContain('cmd.exe');
    expect(container.textContent).toContain('当前用户权限');
    expect(btn.title).not.toContain('Seatbelt');
    expect(lastCheck()).toBeNull();
    await act(async () => { btn.click(); });
    expect(run).toHaveBeenCalledTimes(1);
    expect(lastCheck()?.textContent).toContain('上次手动检查');
    expect(lastCheck()?.textContent).toContain('宿主门禁通过');
    expect(lastCheck()?.textContent).toContain('pnpm test');
    expect(lastCheck()?.textContent).toContain('exit 0');
    expect(lastCheck()?.textContent).toContain('120 ms');
    expect(lastCheck()?.textContent).not.toContain('private output');
  });

  it.each(['未验证', '配置错误'])('keeps %s even if the preview probe succeeded', async (message) => {
    const btn = await renderPanel(vi.fn().mockResolvedValue({
      ok: true, configured: false, runs: [], previewChecks: [{ ok: true }], message,
    }));
    await act(async () => { btn.click(); });
    expect(lastCheck()?.textContent).toContain(message);
    expect(lastCheck()?.textContent).not.toMatch(/通过|exit 0/);
  });

  it('shows every exit code and never substitutes success for a missing status', async () => {
    const run = vi.fn().mockResolvedValue({
      ok: false, configured: true, message: '门禁命令未通过', previewChecks: [],
      runs: [
        { command: 'node precheck', exitCode: 0, durationMs: 123, outputSnippet: '' },
        { command: 'node check', exitCode: null, durationMs: 475, outputSnippet: 'private' },
      ],
    });
    const btn = await renderPanel(run);
    await act(async () => { btn.click(); });
    expect(lastCheck()?.textContent).toMatch(/node precheck.*exit 0.*node check.*无退出码/);
    await renderPanel(run, { ...mockReq, worktreePath: '/new/location' });
    expect(lastCheck()).toBeNull();
  });

  it('does not leak late results to a different task or show a stale pass after a retry', async () => {
    let finish!: (result: ManualVerificationResult) => void;
    const pending = new Promise<ManualVerificationResult>((resolve) => { finish = resolve; });
    const result = { ok: true, configured: true, message: '任务 A', runs: [], previewChecks: [] };
    const run = vi.fn().mockResolvedValueOnce(result).mockReturnValueOnce(pending)
      .mockRejectedValueOnce(new Error('internal details'));
    const btn = await renderPanel(run);
    await act(async () => { btn.click(); });
    expect(lastCheck()?.textContent).toContain('任务 A');
    await act(async () => { btn.click(); });
    expect(lastCheck()).toBeNull();
    const other = await renderPanel(run, { ...mockReq, id: 'REQ-B' });
    await act(async () => { finish(result); });
    expect(lastCheck()).toBeNull();
    expect(container.textContent).not.toContain('任务 A');
    await act(async () => { other.click(); });
    expect(lastCheck()?.textContent).toContain('未取得检查结果');
    expect(container.textContent).not.toContain('internal details');
  });
});

const first = { ...mockReq, branchName: null };
const second = { ...first, id: 'REQ-B', title: '另一项任务' };

function detail(requirement: Requirement, content?: string) {
  return {
    requirement, specs: [], runs: [], actors: [], subtasks: [], logs: [], evidences: [],
    checkpoints: [], branchReport: null, planModeActive: false,
    messages: content ? [{
      id: requirement.id + '-text', requirementId: requirement.id, actorId: 'actor_human_local',
      msgType: 'text', content, payload: null, createdAt: 1,
    }] : [],
  };
}

async function mountPair(
  getRequirementDetail: (id: string) => Promise<ReturnType<typeof detail>>,
  runVerificationGate = async (): Promise<ManualVerificationResult> => { throw new Error('unexpected'); },
  overrides: Record<string, unknown> = {},
) {
  const { default: App } = await import('../../App');
  const empty = async () => [];
  const subscribe = () => () => {};
  let focus!: (id: string) => void;
  vi.stubGlobal('relayApi', {
    platform: 'win32',
    listWorkspaces: async () => [{ id: first.workspaceId, name: 'Test', repoPath: '/project' }],
    getSettings: async () => ({ provider: 'demo', apiKey: '', userDisplayName: 'Kite' }),
    getHubStatus: async () => ({ mode: 'local', connected: false }),
    getUpdateState: async () => ({ status: 'idle' }),
    listActors: empty, getActorsPresence: empty, listExternalApps: empty, detectRuntimes: empty,
    listProjects: empty, listCycles: empty, listMilestones: empty, listInboxItems: empty,
    listWorkspaceFiles: empty, listWorkspaceSkills: empty, listRequirements: async () => [first, second],
    getRequirementDetail, getContextBudget: async () => null, getWorktreeDiff: async () => '',
    runVerificationGate, onHubStatusChanged: subscribe, onUpdateStateChanged: subscribe,
    onEvent: subscribe, onMentionReceived: subscribe, onDispatchReceived: subscribe,
    onFocusRequirement: (cb: typeof focus) => { focus = cb; return () => {}; },
    ...overrides,
  });
  await act(async () => { root.render(<App />); });
  return focus;
}

it('shows delayed local preview links and ignores out-of-order or unrelated session updates', async () => {
  const url = 'http://127.0.0.1:4251/';
  const state = (link: string) => ({
    defaultCommand: 'node preview.mjs',
    sessions: [{
      sessionId: 'bg1', requirementId: first.id, command: 'node preview.mjs', cwd: '/repo',
      pid: 42, status: 'running', exitCode: null, startedAt: 1, endedAt: null, previewUrls: [link],
    }],
  });
  let notify!: (id: string) => void;
  let resolve!: (value: ReturnType<typeof state>) => void;
  const stale = new Promise<ReturnType<typeof state>>(done => { resolve = done; });
  const getBgSessionState = vi.fn().mockReturnValueOnce(stale).mockResolvedValue(state(url));
  const focus = await mountPair(async id => detail(id === first.id ? mockReq : second), undefined, {
    getBgSessionState,
    onBgSessionChanged: (listener: typeof notify) => { notify = listener; return () => {}; },
    checkMergeClean: async () => ({ ok: true, clean: true, conflictingFiles: [] }),
  });
  await act(async () => { focus(first.id); });
  const changes = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '变更');
  await act(async () => { changes!.click(); });
  expect(getBgSessionState).toHaveBeenCalledTimes(1);
  expect(notify).toBeTypeOf('function');
  await act(async () => { notify(second.id); });
  expect(getBgSessionState).toHaveBeenCalledTimes(1);
  await act(async () => { notify(first.id); });
  expect(container.textContent).toContain(url);
  await act(async () => { resolve(state('http://localhost:1234/')); });
  expect(container.textContent).toContain(url);
  expect(container.textContent).not.toContain('http://localhost:1234/');
  for (const status of ['stopped', 'exited']) {
    const ended = state(url);
    ended.sessions[0].status = status;
    getBgSessionState.mockResolvedValueOnce(ended);
    await act(async () => { notify(first.id); });
    expect(container.textContent).not.toContain(url);
    expect(container.textContent).toContain(status === 'stopped' ? '已停止' : '退出');
  }
  await act(async () => { focus(second.id); });
  await act(async () => { notify(first.id); });
  expect(getBgSessionState).toHaveBeenCalledTimes(4);
  expect(container.textContent).not.toContain(url);
});

it('does not refresh task A into task B when a manual check finishes late', async () => {
  let finish!: (result: ManualVerificationResult) => void;
  const pending = new Promise<ManualVerificationResult>((resolve) => { finish = resolve; });
  const runVerificationGate = vi.fn(() => pending);
  const getRequirementDetail = vi.fn(async (id: string) => detail(id === first.id ? first : second));
  const focus = await mountPair(getRequirementDetail, runVerificationGate);
  await act(async () => { focus(first.id); });
  const changes = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '变更');
  expect(changes).toBeDefined();
  await act(async () => { changes!.click(); });
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="run-verify-gate-btn"]')!.click(); });
  expect(runVerificationGate).toHaveBeenCalledWith(first.id);
  await act(async () => { focus(second.id); });
  expect(getRequirementDetail).toHaveBeenLastCalledWith(second.id);
  await act(async () => { finish({ ok: false, configured: false, runs: [], previewChecks: [], message: '未验证' }); });
  expect(getRequirementDetail).toHaveBeenLastCalledWith(second.id);
  expect(lastCheck()).toBeNull();
});

it('does not replace the selected conversation with a late task detail response', async () => {
  let resolve!: (value: ReturnType<typeof detail>) => void;
  const late = new Promise<ReturnType<typeof detail>>((done) => { resolve = done; });
  const focus = await mountPair(async (id) => id === first.id ? late : detail(second, '最新任务的对话'));
  await act(async () => { focus(first.id); });
  await act(async () => { focus(second.id); });
  expect(container.textContent).toContain('最新任务的对话');
  await act(async () => { resolve(detail(first, '旧任务的对话')); });
  expect(container.textContent).not.toContain('旧任务的对话');
  expect(container.textContent).toContain('最新任务的对话');
});

it('hides the previous task content while the selected task is still loading', async () => {
  let resolve!: (value: ReturnType<typeof detail>) => void;
  const next = new Promise<ReturnType<typeof detail>>((done) => { resolve = done; });
  const focus = await mountPair(async (id) => id === first.id ? detail(first, '旧任务的对话') : next);
  await act(async () => { focus(first.id); });
  expect(container.textContent).toContain('旧任务的对话');
  await act(async () => { focus(second.id); });
  expect(container.textContent).not.toContain('旧任务的对话');
  await act(async () => { resolve(detail(second, '最新任务的对话')); });
  expect(container.textContent).toContain('最新任务的对话');
});
