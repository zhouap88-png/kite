import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BranchReport, Requirement } from '@relay-space/core/shared';
import { BranchStatusBoard } from '../SpecRightPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const requirement = { id: 'REQ-1', branchName: 'req/req-1-export', prUrl: null } as unknown as Requirement;

const report: BranchReport = {
  requirementId: 'REQ-1',
  ownerActorId: 'actor_xl',
  ownerName: '小六子',
  host: 'xl-mac',
  branchName: 'req/req-1-export',
  baseCommit: 'base0000',
  localHead: 'bbbbbbbbbbbb',
  remoteHead: 'aaaaaaaaaaaa',
  unpushedCount: 1,
  dirtyCount: 2,
  merged: false,
  diffStat: '',
  diff: '',
  updatedAt: Date.now(),
};

const render = (node: React.ReactElement) => act(() => root.render(node));

describe('需求分支状态板', () => {
  it('shows unpushed work on the holder machine and where holder-only actions happen', () => {
    render(<BranchStatusBoard requirement={requirement} report={report} myActorId="someone_else" />);
    const text = container.textContent ?? '';
    expect(text).toContain('小六子本机开发中 · 1 个提交未推送 · 2 个文件未提交');
    expect(text).toContain('本机 HEAD：bbbbbbbb');
    expect(text).toContain('远程 HEAD：aaaaaaaa');
    expect(text).toContain('都在小六子 本机（xl-mac）进行');
  });

  it('tells the holder it is their own machine', () => {
    render(<BranchStatusBoard requirement={requirement} report={report} myActorId="actor_xl" />);
    expect(container.textContent).toContain('都在你本机（xl-mac）进行');
    expect(container.textContent).toContain('持棒人：你');
  });

  it('marks a clean pushed branch as pushed and a missing report as not yet reported', () => {
    render(
      <BranchStatusBoard
        requirement={requirement}
        report={{ ...report, localHead: 'aaaaaaaaaaaa', unpushedCount: 0, dirtyCount: 0 }}
        myActorId={null}
      />
    );
    expect(container.querySelector('.bg-accent-soft')?.textContent).toBe('已推送');
    expect(container.textContent).not.toContain('个提交未推送');
    render(<BranchStatusBoard requirement={requirement} report={null} myActorId={null} />);
    expect(container.textContent).toContain('持棒人本机还没有上报分支状态');
  });
});
