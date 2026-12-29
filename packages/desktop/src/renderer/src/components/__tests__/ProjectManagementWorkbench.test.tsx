import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cycle, Project, Requirement } from '@relay-space/core/shared';
import { NewProjectModal } from '../Modals';
import { ProjectBoardView } from '../ProjectBoardView';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const render = (node: React.ReactElement) => {
  act(() => {
    root.render(node);
  });
};

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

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

const sampleProject: Project = {
  id: 'proj_1',
  workspaceId: 'ws_1',
  keyPrefix: 'KITE',
  name: 'Kite 协同内核',
  description: '企业级 AI 研发管理',
  goalMd: '所有交接必须经过宿主门禁验证',
  leadActorId: 'actor_arch',
  health: 'on_track',
  startDate: '2026-12-01',
  targetDate: '2026-12-31',
  budgetUsd: 50,
  spentUsd: 1.25,
  status: 'active',
  createdAt: 1,
};

const sampleCycle: Cycle = {
  id: 'cyc_1',
  workspaceId: 'ws_1',
  projectId: 'proj_1',
  name: 'Sprint 12',
  goal: '完成项目集与分诊池升级',
  startDate: '2026-12-15',
  endDate: '2026-12-29',
  status: 'active',
  createdAt: 1,
  spentUsd: 0.6,
};

const sampleAcceptedReq: Requirement = {
  id: 'REQ-101',
  workspaceId: 'ws_1',
  projectId: 'proj_1',
  milestoneId: null,
  cycleId: 'cyc_1',
  kind: 'feature',
  parentRequirementId: null,
  defectCode: null,
  defectSource: null,
  title: '支持列表台账行内编辑',
  priority: 'p1',
  workflowTier: 'lite',
  estimatePoints: 5,
  triageStatus: 'accepted',
  blockedByIds: [],
  dueDate: '2026-12-25',
  stage: 'build',
  batonActorId: 'actor_dev',
  status: 'idle',
  worktreePath: null,
  branchName: null,
  prUrl: null,
  feishuChatId: null,
  createdAt: 1,
  updatedAt: 1,
};

const sampleTriageReq: Requirement = {
  ...sampleAcceptedReq,
  id: 'REQ-102',
  title: '支持导出周报 PDF',
  cycleId: null,
  triageStatus: 'triage',
};

describe('Project Management System UI (NewProjectModal Error Guard + 6-View Workbench)', () => {
  it('NewProjectModal surfaces backend/Hub errors instead of failing silently', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('Workspace not synced on Hub'));
    const onClose = vi.fn();

    render(<NewProjectModal open onClose={onClose} onCreate={onCreate} />);

    const nameInput = container.querySelector('input[required]') as HTMLInputElement;
    act(() => {
      setNativeInputValue(nameInput, '支付网关重构');
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Workspace not synced on Hub');
  });

  it('ProjectBoardView renders Portfolio cards, Table inline edits, Triage accept into active Cycle, and Sprint progress', async () => {
    const onUpdateReq = vi.fn().mockResolvedValue(undefined);
    const onSelectProject = vi.fn();

    render(
      <ProjectBoardView
        workspaceId="ws_1"
        project={null}
        projects={[sampleProject]}
        cycles={[sampleCycle]}
        milestones={[]}
        requirements={[sampleAcceptedReq, sampleTriageReq]}
        actors={[]}
        actorsById={new Map()}
        onSelectProject={onSelectProject}
        onNewProject={() => {}}
        onOpenRequirement={() => {}}
        onNewRequirement={() => {}}
        onCreateMilestone={async () => {}}
        onExportReleaseNotes={async () => {}}
        onGenerateStandup={async () => ({
          generatedAt: Date.now(),
          totalActive: 1,
          waitingHuman: [],
          openBugs: [],
          recentlyCompleted: [],
          markdown: '',
        })}
        onUpdateRequirement={onUpdateReq}
      />
    );

    // 1) Portfolio card shows keyPrefix, health, and AI spend/budget
    expect(container.textContent).toContain('KITE');
    expect(container.textContent).toContain('Kite 协同内核');
    expect(container.textContent).toContain('$1.25/$50');

    // 2) Switch to Table view and verify dense ledger rendering
    const tableBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('列表台账')
    );
    expect(tableBtn).toBeDefined();
    act(() => {
      tableBtn!.click();
    });
    expect(container.textContent).toContain('支持列表台账行内编辑');
    expect(container.textContent).toContain('合计 5 pts');

    // 3) Switch to Intake Triage view and 1-click accept into active Sprint 12
    const triageBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('分诊池 (1)')
    );
    expect(triageBtn).toBeDefined();
    act(() => {
      triageBtn!.click();
    });
    expect(container.textContent).toContain('支持导出周报 PDF');

    const acceptBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('纳入「Sprint 12」')
    );
    expect(acceptBtn).toBeDefined();
    await act(async () => {
      acceptBtn!.click();
    });
    expect(onUpdateReq).toHaveBeenCalledWith('REQ-102', {
      triageStatus: 'accepted',
      cycleId: 'cyc_1',
    });

    // 4) Switch to Cycles view and verify Sprint 12 burn-up summary
    const cyclesBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('迭代 (1)')
    );
    expect(cyclesBtn).toBeDefined();
    act(() => {
      cyclesBtn!.click();
    });
    expect(container.textContent).toContain('Sprint 12');
    expect(container.textContent).toContain('完成项目集与分诊池升级');
  });
});

describe('Empty personal playground', () => {
  const board = {
    workspaceId: 'playground', project: null, projects: [], milestones: [], requirements: [],
    actors: [], actorsById: new Map(),
    onOpenRequirement: vi.fn(), onNewRequirement: vi.fn(), onCreateMilestone: vi.fn(),
    onExportReleaseNotes: vi.fn(), onGenerateStandup: vi.fn(), onUpdateRequirement: vi.fn(),
  };

  function click(text: string) {
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.trim() === text);
    expect(button, text).toBeDefined();
    act(() => button!.click());
  }

  it('replays a recorded handoff without opening a repository or launching a task', () => {
    const open = vi.fn();
    render(<ProjectBoardView {...board} onChooseRepository={open} />);
    const replay = container.querySelector('[aria-label="交接示例回放"]');
    expect(replay).toBeTruthy();
    expect(replay?.textContent).toContain('不执行命令');
    expect(replay?.textContent).toContain('node check.mjs');
    expect(replay?.textContent).toContain('exit 1');
    expect(replay?.textContent).toContain('暂停交接');
    click('查看修复后');
    expect(replay?.textContent).toContain('exit 0');
    expect(replay?.textContent).toContain('交给评审');
    click('再看一次');
    expect(replay?.textContent).toContain('exit 1');
    expect(open).not.toHaveBeenCalled();
    expect(board.onNewRequirement).not.toHaveBeenCalled();
    click('选择 Git 仓库');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('preserves the board for other workspaces, existing items and empty filters', () => {
    const local = { ...board, onChooseRepository: vi.fn() };
    for (const props of [board, { ...local, projects: [sampleProject] }, { ...local, requirements: [sampleAcceptedReq] }]) {
      render(<ProjectBoardView {...props} />);
      expect(container.textContent).not.toContain('选择 Git 仓库');
    }
    render(<ProjectBoardView {...local} />);
    expect(container.textContent).toContain('选择 Git 仓库');
    click('缺陷');
    expect(container.textContent).not.toContain('选择 Git 仓库');
    expect(container.textContent).toContain('当前筛选下暂无工作项');
  });
});
