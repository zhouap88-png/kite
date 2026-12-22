import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Message, Requirement, RequirementSpec, VerificationEvidence } from '@relay-space/core/shared';
import { SpecRightPanel } from '../SpecRightPanel';
import { AgentTraceCard } from '../AgentTraceCard';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('v0.3.3 Visual Screenshot Evidence & New Trace Verbs UI', () => {
  let container: HTMLDivElement;
  let root: Root;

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

  it('renders screenshot VerificationEvidence as an inline preview image with console error audit badge', async () => {
    const req: Requirement = {
      id: 'REQ-SHOT-1',
      workspaceId: 'ws_1',
      projectId: null,
      milestoneId: null,
      kind: 'feature',
      parentRequirementId: null,
      defectCode: null,
      defectSource: null,
      title: '验证首页视觉截图实证',
      priority: 'p1',
      workflowTier: 'full',
      dueDate: null,
      stage: 'verify',
      batonActorId: 'actor_reviewer',
      status: 'idle',
      worktreePath: '/tmp/wt',
      branchName: 'req/shot-1',
      prUrl: null,
      feishuChatId: null,
      createdAt: 1,
      updatedAt: 1,
    };

    const spec: RequirementSpec = {
      id: 'spec_1',
      requirementId: req.id,
      version: 1,
      contentMd: '# Spec\n',
      acChecklist: [{ id: 'AC-1', text: '首页正常渲染且无控制台报错', status: 'passed' }],
      authorActorId: 'actor_dev',
      isLocked: false,
      changeSummary: 'init',
      createdAt: 1,
    };

    const evidences: VerificationEvidence[] = [
      {
        id: 'ev_shot_1',
        requirementId: req.id,
        acId: 'AC-1',
        kind: 'screenshot',
        title: '[无头浏览器实测截图 200] Kite Dashboard',
        content: JSON.stringify({
          url: 'http://localhost:5173/',
          status: 200,
          title: 'Kite Dashboard',
          consoleErrors: [],
          pageErrors: [],
          dataUrl: TINY_PNG_DATA_URL,
        }),
        createdBy: 'Kite Browser Harness',
        createdAt: 1,
      },
    ];

    await act(async () => {
      root.render(
        <SpecRightPanel
          requirement={req}
          specs={[spec]}
          runs={[]}
          subtasks={[]}
          logs={[]}
          evidences={evidences}
          checkpoints={[]}
          actorsById={new Map()}
          onSaveSpec={async () => {}}
          onAttachEvidence={async () => {}}
          onEnsureWorktree={async () => {}}
          onRollbackWorktree={async () => ({ ok: true, message: '' })}
          onRestoreCheckpoint={async () => ({ ok: true, message: '' })}
          onCreatePr={async () => ({ ok: true, message: '' })}
          onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: '' })}
          onExportSpec={async () => ({ saved: false })}
          onExportReport={async () => ({ saved: false })}
          onFetchDiff={async () => ''}
          externalTab="spec"
        />
      );
    });

    const img = container.querySelector(
      '[data-testid="evidence-screenshot-img"]'
    ) as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(img!.getAttribute('src')).toBe(TINY_PNG_DATA_URL);
    expect(container.textContent).toContain('0 Console 异常');
    expect(container.textContent).toContain('http://localhost:5173/');

    const traceMessages: Message[] = [
      {
        id: 'm_glob',
        requirementId: req.id,
        actorId: 'actor_dev',
        msgType: 'tool_trace',
        content: 'glob_files',
        payload: {
          callId: 'c1',
          toolName: 'glob_files',
          args: { pattern: '**/*.tsx' },
          result: { ok: true, files: ['src/App.tsx'] },
        },
        sourceChannel: 'desktop',
        externalMsgId: null,
        syncToIm: false,
        createdAt: 1,
      },
      {
        id: 'm_inspect',
        requirementId: req.id,
        actorId: 'actor_dev',
        msgType: 'tool_trace',
        content: 'browser_inspect',
        payload: {
          callId: 'c2',
          toolName: 'browser_inspect',
          args: { url: 'http://localhost:5173/' },
          result: { ok: true, finalUrl: 'http://localhost:5173/', consoleErrors: [], pageErrors: [] },
        },
        sourceChannel: 'desktop',
        externalMsgId: null,
        syncToIm: false,
        createdAt: 2,
      },
    ];

    await act(async () => {
      root.render(<AgentTraceCard messages={traceMessages} />);
    });
    const headerBtn = container.querySelector('button');
    if (headerBtn && !container.textContent?.includes('Globbed')) {
      act(() => {
        headerBtn.click();
      });
    }
    expect(container.textContent).toContain('Globbed');
    expect(container.textContent).toContain('Inspected');
    expect(container.textContent).toContain('0 errors · screenshot');
  });
});
