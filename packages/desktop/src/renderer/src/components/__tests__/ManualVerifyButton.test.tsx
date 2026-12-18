import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Requirement } from '@relay-space/core/shared';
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

describe('P-06 SpecRightPanel 1-click Run Verification Gate button', () => {
  it('triggers onRunVerificationGate and displays host verification result toast', async () => {
    const onRunVerificationGate = vi.fn().mockResolvedValue({
      ok: true,
      configured: true,
      runs: [{ command: 'pnpm test', exitCode: 0, durationMs: 120, outputSnippet: 'ok' }],
      previewChecks: [],
      message: '宿主门禁通过（1 条校验命令 exit 0）',
    });

    await act(async () => {
      root.render(
        <SpecRightPanel
          requirement={mockReq}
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

    const btn = container.querySelector(
      '[data-testid="run-verify-gate-btn"]'
    ) as HTMLButtonElement | null;
    expect(btn).not.toBeNull();

    await act(async () => {
      btn!.click();
    });

    expect(onRunVerificationGate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('宿主门禁通过');
  });
});
