import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MergePreflightResult, Requirement } from '@relay-space/core/shared';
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

async function renderPanel(options: Partial<React.ComponentProps<typeof SpecRightPanel>> = {}) {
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
        onMergeToMain={async () => ({ ok: true, message: '' })}
        onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: '' })}
        onExportSpec={async () => ({ saved: false })}
        onExportReport={async () => ({ saved: false })}
        onFetchDiff={async () => 'diff'}
        externalTab="diff"
        {...options}
      />
    );
  });
}

function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const ready: MergePreflightResult = {
  ok: true, clean: true, alreadyMerged: true, conflictingFiles: [], message: '无未合入变更',
};

async function focus() {
  await act(async () => { window.dispatchEvent(new Event('focus')); });
}

const refresh = async () => {
  const button = [...container.querySelectorAll('button')].find((el) => el.textContent === '刷新');
  expect(button).toBeDefined();
  await act(async () => { button!.click(); });
};

describe('Worktree changes and merge preflight', () => {
  it('keeps the local change actions grouped, in order, and the full worktree path accessible', async () => {
    const worktreePath = String.raw`C:\测试项目\long folder & source\.relay-worktrees\req-101`;
    await renderPanel({
      requirement: { ...mockReq, worktreePath },
      onRunVerificationGate: vi.fn(),
    });
    const group = container.querySelector('[role="group"][aria-label="工作区操作"]');
    expect(group).not.toBeNull();
    expect([...group!.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '一键提 PR / MR', '合并主分支', '拉取 PR 评论', '运行宿主门禁',
    ]);
    expect([...container.querySelectorAll('[title]')].some((el) =>
      el.getAttribute('title') === worktreePath && el.textContent === worktreePath)).toBe(true);
    await renderPanel({ onMergeToMain: undefined, onRunVerificationGate: vi.fn() });
    expect(group!.querySelectorAll('button')).toHaveLength(3);
    expect(group!.lastElementChild?.textContent).toBe('运行宿主门禁');
  });

  it('explains the branch push, title and check summary before creating a PR', async () => {
    await renderPanel();
    const action = [...container.querySelectorAll('button')].find((el) => el.textContent === '一键提 PR / MR');
    expect(action?.title).toContain('推送');
    expect(action?.title).toContain('任务标题');
    expect(action?.title).toContain('交接检查摘要');
    expect(action?.title).toContain('本地下载');
  });

  it('renders conflicts on the changes tab', async () => {
    await renderPanel({
      onCheckMerge: async () => ({ ok: true, clean: false, conflictingFiles: ['src/shared.ts'] }),
    });
    expect(container.textContent).toContain('冲突');
    expect(container.textContent).toContain('src/shared.ts');
  });

  it('rereads both when returning from an editor or pressing refresh, without running checks', async () => {
    const onCheckMerge = vi.fn().mockResolvedValueOnce(ready).mockResolvedValueOnce({
      ...ready, alreadyMerged: false, uncommittedFiles: 1, message: '1 个未提交文件',
    }).mockResolvedValue(ready);
    const onFetchDiff = vi.fn().mockResolvedValueOnce('').mockResolvedValueOnce('编辑器里的修改').mockResolvedValue('');
    const onRunVerificationGate = vi.fn();
    await renderPanel({ onCheckMerge, onFetchDiff, onRunVerificationGate });
    expect(container.textContent).toContain('无未合入变更');
    await focus();
    expect(container.textContent).toContain('1 个未提交文件');
    expect(container.textContent).toContain('编辑器里的修改');
    expect(container.textContent).not.toContain('无未合入变更');
    await refresh();
    expect(container.textContent).toContain('无未合入变更');
    expect(container.textContent).not.toContain('编辑器里的修改');
    expect(onCheckMerge).toHaveBeenCalledTimes(3);
    expect(onFetchDiff).toHaveBeenCalledTimes(3);
    expect(onRunVerificationGate).not.toHaveBeenCalled();
  });

  it('drops older replies after two reads complete in reverse order', async () => {
    const pendingDiff = deferred<string>();
    const pendingMerge = deferred<MergePreflightResult>();
    await renderPanel({
      onFetchDiff: vi.fn().mockReturnValueOnce(pendingDiff.promise).mockResolvedValue('第二版代码'),
      onCheckMerge: vi.fn().mockReturnValueOnce(pendingMerge.promise).mockResolvedValue({
        ...ready, message: '第二次预检',
      }),
    });
    await refresh();
    await act(async () => {
      pendingDiff.resolve('第一版代码');
      pendingMerge.resolve({ ...ready, message: '第一次预检' });
    });
    expect(container.textContent).not.toContain('第一版代码');
    expect(container.textContent).not.toContain('第一次预检');
    expect(container.textContent).toContain('第二版代码');
    expect(container.textContent).toContain('第二次预检');
  });

  it.each([
    { ...mockReq, id: 'REQ-311' },
    { ...mockReq, worktreePath: '/tmp/other-task' },
    { ...mockReq, branchName: 'req/other-branch' },
  ])('never displays the previous worktree while reading $id / $worktreePath / $branchName', async (requirement) => {
    const slow = deferred<string>();
    const merge = deferred<MergePreflightResult>();
    await renderPanel({ onFetchDiff: async () => '旧文件', onCheckMerge: async () => ready });
    await renderPanel({ requirement, onFetchDiff: () => slow.promise, onCheckMerge: () => merge.promise });
    expect(container.textContent).not.toContain('旧文件');
    expect(container.textContent).not.toContain('无未合入变更');
    expect(container.textContent).not.toContain('暂无未提交变更');
    await act(async () => {
      slow.resolve('新文件');
      merge.resolve({ ...ready, message: '当前预检' });
    });
    expect(container.textContent).toContain('新文件');
    expect(container.textContent).toContain('当前预检');
  });

  it('ignores old task replies even if a new task has already loaded', async () => {
    const slow = deferred<string>();
    await renderPanel({ onFetchDiff: () => slow.promise });
    await renderPanel({ requirement: { ...mockReq, id: 'REQ-312' }, onFetchDiff: async () => '本次修改' });
    await act(async () => { slow.resolve('上次修改'); });
    expect(container.textContent).toContain('本次修改');
    expect(container.textContent).not.toContain('上次修改');
  });

  it('does not retain a clean message or the previous diff if the next read fails', async () => {
    const onFetchDiff = vi.fn().mockResolvedValueOnce('此前的修改').mockRejectedValue(new Error('private path'));
    const onCheckMerge = vi.fn().mockResolvedValueOnce(ready).mockRejectedValue(new Error('private info'));
    await renderPanel({ onCheckMerge, onFetchDiff });
    await focus();
    expect(container.textContent).not.toMatch(/无未合入变更|此前的修改|暂无未提交变更|private/);
    expect(container.textContent).toContain('无法读取变更');
    expect(container.textContent).toContain('无法完成合并预检');
  });

  it('can show a failed preflight with a successful diff', async () => {
    await renderPanel({
      onFetchDiff: async () => '查看这些改动',
      onCheckMerge: async () => ({ ok: false, clean: false, conflictingFiles: [], message: '分支已切换' }),
    });
    expect(container.textContent).toContain('查看这些改动');
    expect(container.textContent).toContain('分支已切换');
    expect(container.textContent).not.toContain('合并冲突');
  });

  it('does no local work in remote mode, on a hidden tab or after unmount', async () => {
    const readers = { onCheckMerge: vi.fn(async () => ready), onFetchDiff: vi.fn(async () => '文件变更') };
    await renderPanel({ ...readers, externalTab: 'overview' });
    await focus();
    await renderPanel({ ...readers, codeIsRemote: true });
    await focus();
    expect(readers.onFetchDiff).not.toHaveBeenCalled();
    expect(readers.onCheckMerge).not.toHaveBeenCalled();
    await renderPanel(readers);
    await renderPanel({ ...readers, codeIsRemote: true });
    await focus();
    await act(async () => { root.render(null); });
    await focus();
    expect(readers.onFetchDiff).toHaveBeenCalledTimes(1);
    expect(readers.onCheckMerge).toHaveBeenCalledTimes(1);
  });
});
