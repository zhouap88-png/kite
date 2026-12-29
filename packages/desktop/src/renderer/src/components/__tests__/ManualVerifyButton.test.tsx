import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManualVerificationResult, Requirement } from '@relay-space/core/shared';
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
});

vi.mock('../../utils/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../utils/platform')>();
  return { ...original, desktop: original.desktopLabels('win32') };
});

async function renderPanel(
  onRunVerificationGate: () => Promise<ManualVerificationResult>,
  requirement = mockReq
) {
  await act(async () => {
    root.render(
      <SpecRightPanel
        requirement={requirement}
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

it('does not refresh task A into task B when a manual check finishes late', async () => {
  const { default: App } = await import('../../App');
  const first = { ...mockReq, branchName: null };
  const second = { ...first, id: 'REQ-B', title: '另一项任务' };
  const empty = async () => [];
  const subscribe = () => () => {};
  let focus!: (id: string) => void;
  let finish!: (result: ManualVerificationResult) => void;
  const pending = new Promise<ManualVerificationResult>((resolve) => { finish = resolve; });
  const runVerificationGate = vi.fn(() => pending);
  const getRequirementDetail = vi.fn(async (id: string) => ({
    requirement: id === first.id ? first : second, specs: [], messages: [], runs: [], actors: [],
    subtasks: [], logs: [], evidences: [], checkpoints: [], branchReport: null, planModeActive: false,
  }));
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
  });
  try {
    await act(async () => { root.render(<App />); });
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
  } finally {
    vi.unstubAllGlobals();
  }
});
