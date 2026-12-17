import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Requirement } from '@relay-space/core/shared';
import { SpecRightPanel } from '../SpecRightPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const mockReq: Requirement = {
  id: 'REQ-209',
  workspaceId: 'ws_1',
  projectId: null,
  milestoneId: null,
  parentRequirementId: null,
  kind: 'feature',
  defectCode: null,
  defectSource: null,
  title: '一键打开本地 IDE',
  priority: 'p1',
  workflowTier: 'lite',
  dueDate: null,
  stage: 'build',
  batonActorId: 'actor_dev',
  status: 'idle',
  worktreePath: '/tmp/repo/.relay-worktrees/req-209',
  branchName: 'req/req-209-open-ide',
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

describe('U-09 SpecRightPanel 1-click open worktree in IDE & Terminal', () => {
  it('renders detected IDE and Terminal buttons on diff tab and invokes onOpenInApp', async () => {
    const onOpenInApp = vi.fn().mockResolvedValue({ ok: true, message: '已打开 Qoder' });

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
          availableApps={[
            { id: 'qoder', label: 'Qoder', kind: 'ide' },
            { id: 'terminal', label: '终端', kind: 'terminal' },
          ]}
          onOpenInApp={onOpenInApp}
          onSaveSpec={async () => {}}
          onAttachEvidence={async () => {}}
          onEnsureWorktree={async () => {}}
          onRollbackWorktree={async () => ({ ok: true, message: '' })}
          onRestoreCheckpoint={async () => ({ ok: true, message: '' })}
          onCreatePr={async () => ({ ok: true, message: '' })}
          onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: '' })}
          onExportSpec={async () => ({ saved: false })}
          onExportReport={async () => ({ saved: false })}
          onFetchDiff={async () => 'diff --git a/x b/x'}
          externalTab="diff"
        />
      );
    });

    const qoderBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Qoder')
    );
    expect(qoderBtn).toBeDefined();

    await act(async () => {
      qoderBtn!.click();
    });
    expect(onOpenInApp).toHaveBeenCalledWith('qoder');
  });
});
