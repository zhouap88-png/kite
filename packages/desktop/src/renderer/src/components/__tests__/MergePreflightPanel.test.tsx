import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Requirement } from '@relay-space/core/shared';
import { SpecRightPanel } from '../SpecRightPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const mockReq: Requirement = {
  id: 'REQ-310',
  workspaceId: 'ws_1',
  projectId: null,
  milestoneId: null,
  parentRequirementId: null,
  kind: 'feature',
  defectCode: null,
  defectSource: null,
  title: '合并冲突预检',
  priority: 'p1',
  workflowTier: 'lite',
  dueDate: null,
  stage: 'verify',
  batonActorId: 'actor_reviewer',
  status: 'idle',
  worktreePath: '/tmp/repo/.relay-worktrees/req-310',
  branchName: 'req/req-310-merge-check',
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

describe('U-10 SpecRightPanel merge conflict preflight indicator', () => {
  it('renders clean merge preflight and conflicting file warnings on diff tab', async () => {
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
          mergePreflight={{ ok: true, clean: false, conflictingFiles: ['src/shared.ts'] }}
          onSaveSpec={async () => {}}
          onAttachEvidence={async () => {}}
          onEnsureWorktree={async () => {}}
          onRollbackWorktree={async () => ({ ok: true, message: '' })}
          onRestoreCheckpoint={async () => ({ ok: true, message: '' })}
          onCreatePr={async () => ({ ok: true, message: '' })}
          onMergeToMain={async () => ({ ok: true, message: '' })}
          onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: '' })}
          onExportSpec={async () => ({ saved: false })}
          onExportReport={async () => ({ saved: false })}
          onFetchDiff={async () => 'diff'}
          externalTab="diff"
        />
      );
    });

    expect(container.textContent).toContain('冲突');
    expect(container.textContent).toContain('src/shared.ts');
  });
});
