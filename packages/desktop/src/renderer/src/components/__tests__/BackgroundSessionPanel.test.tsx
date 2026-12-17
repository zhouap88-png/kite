import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Requirement } from '@relay-space/core/shared';
import { SpecRightPanel } from '../SpecRightPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const mockReq: Requirement = {
  id: 'REQ-412',
  workspaceId: 'ws_1',
  projectId: null,
  milestoneId: null,
  parentRequirementId: null,
  kind: 'feature',
  defectCode: null,
  defectSource: null,
  title: '后台预览面板测试',
  priority: 'p1',
  workflowTier: 'lite',
  dueDate: null,
  stage: 'build',
  batonActorId: 'actor_dev',
  status: 'idle',
  worktreePath: '/tmp/repo/.relay-worktrees/req-412',
  branchName: 'req/req-412-preview',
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

describe('U-12 SpecRightPanel background preview session controls', () => {
  it('renders running background session, detected preview URL button, and stop button', async () => {
    const onStopBgSession = vi.fn().mockResolvedValue(undefined);
    const onOpenPreviewUrl = vi.fn().mockResolvedValue(undefined);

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
          bgSessions={[
            {
              sessionId: 'bg_1',
              requirementId: 'REQ-412',
              command: 'pnpm dev',
              cwd: '/tmp/repo',
              pid: 12345,
              status: 'running',
              exitCode: null,
              startedAt: Date.now(),
              endedAt: null,
              previewUrls: ['http://localhost:5173/'],
            },
          ]}
          defaultDevCommand="pnpm dev"
          onStartBgSession={async () => {}}
          onStopBgSession={onStopBgSession}
          onReadBgSession={async () => ({ output: 'ready at http://localhost:5173/' })}
          onOpenPreviewUrl={onOpenPreviewUrl}
          onSaveSpec={async () => {}}
          onAttachEvidence={async () => {}}
          onEnsureWorktree={async () => {}}
          onRollbackWorktree={async () => ({ ok: true, message: '' })}
          onRestoreCheckpoint={async () => ({ ok: true, message: '' })}
          onCreatePr={async () => ({ ok: true, message: '' })}
          onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: '' })}
          onExportSpec={async () => ({ saved: false })}
          onExportReport={async () => ({ saved: false })}
          onFetchDiff={async () => 'diff'}
          externalTab="diff"
        />
      );
    });

    expect(container.textContent).toContain('pnpm dev');
    expect(container.textContent).toContain('http://localhost:5173/');

    const urlBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('http://localhost:5173/')
    );
    expect(urlBtn).toBeDefined();
    await act(async () => {
      urlBtn!.click();
    });
    expect(onOpenPreviewUrl).toHaveBeenCalledWith('http://localhost:5173/');

    const stopBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('停止')
    );
    expect(stopBtn).toBeDefined();
    await act(async () => {
      stopBtn!.click();
    });
    expect(onStopBgSession).toHaveBeenCalledWith('bg_1');
  });
});
