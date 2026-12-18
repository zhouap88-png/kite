import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AppSettings,
  Project,
  Requirement,
  RequirementSpec,
} from '@relay-space/core/shared';
import { CommandPalette } from '../CommandPalette';
import { NewProjectModal, NewRequirementModal, SettingsModal } from '../Modals';
import { ProjectBoardView } from '../ProjectBoardView';
import { SettingsView } from '../SettingsView';
import { SpecRightPanel } from '../SpecRightPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const baseSettings: AppSettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: '',
  defaultModel: 'claude-sonnet-4-20250514',
  feishuAppId: '',
  feishuAppSecret: '',
  feishuEnabled: false,
  syncServerUrl: '',
  userDisplayName: '我',
};

const sampleReq: Requirement = {
  id: 'REQ-301',
  workspaceId: 'ws_1',
  projectId: null,
  milestoneId: null,
  kind: 'feature',
  parentRequirementId: null,
  defectCode: null,
  defectSource: null,
  title: '优化设置弹窗与看板点击交互',
  priority: 'p1',
  workflowTier: 'lite',
  dueDate: null,
  stage: 'build',
  batonActorId: 'actor_dev',
  status: 'idle',
  worktreePath: '/tmp/wt-301',
  branchName: 'req/req-301',
  prUrl: null,
  feishuChatId: null,
  createdAt: 1,
  updatedAt: 1,
};

let container: HTMLDivElement;
let root: Root;

const render = (node: React.ReactElement) => {
  act(() => {
    root.render(node);
  });
};

const pressEsc = (target: EventTarget = window, init: KeyboardEventInit = {}) => {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init })
    );
  });
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  (window as unknown as { relayApi: Record<string, unknown> }).relayApi = {
    listStarterTemplates: vi.fn(async () => []),
    listWorkspaceSkills: vi.fn(async () => []),
    listWorkspaceMcpConfigs: vi.fn(async () => []),
    detectRuntimes: vi.fn(async () => []),
  };
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe('I-02 ~ I-05 Interaction Polish Verification Suite', () => {
  it('I-02: clicking modal backdrop or pressing ESC closes NewRequirementModal & NewProjectModal', () => {
    const closeReq = vi.fn();
    render(
      <NewRequirementModal
        open
        projects={[]}
        milestones={[]}
        defaultProjectId={null}
        onClose={closeReq}
        onCreate={async () => {}}
      />
    );

    // 1) Backdrop click closes modal
    const backdrop = container.querySelector('.fixed.inset-0') as HTMLElement | null;
    expect(backdrop).not.toBeNull();
    act(() => {
      backdrop!.click();
    });
    expect(closeReq).toHaveBeenCalledTimes(1);

    // 2) ESC closes NewProjectModal
    const closeProj = vi.fn();
    render(<NewProjectModal open onClose={closeProj} onCreate={async () => {}} />);
    pressEsc();
    expect(closeProj).toHaveBeenCalledTimes(1);
  });

  it('I-02: pressing ESC inside fullscreen SettingsView calls onBack when not in sub-form', async () => {
    const onBack = vi.fn();
    await act(async () => {
      root.render(
        <SettingsView
          settings={baseSettings}
          actors={[]}
          activeWorkspace={null}
          onSave={async () => {}}
          onOpenRolesModal={() => {}}
          onBack={onBack}
        />
      );
    });
    pressEsc();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('I-03: CommandPalette uses higher z-index than modals and ESC on Tab-focused item button closes ONLY CommandPalette without leaking to SettingsModal', () => {
    const closeSettings = vi.fn();
    const closePalette = vi.fn();
    const projects: Project[] = [];

    render(
      <>
        <SettingsModal
          open
          settings={baseSettings}
          onClose={closeSettings}
          onSave={async () => {}}
        />
        <CommandPalette
          open
          onClose={closePalette}
          projects={projects}
          requirements={[sampleReq]}
          activeReqId={null}
          onSelectRequirement={() => {}}
          onSelectProject={() => {}}
          onNewRequirement={() => {}}
          onNewProject={() => {}}
          onExportReport={() => {}}
          onOpenRoles={() => {}}
          onOpenSettings={() => {}}
        />
      </>
    );

    const paletteBackdrop = container.querySelector('[data-testid="command-palette-backdrop"]');
    expect(paletteBackdrop).not.toBeNull();
    expect(paletteBackdrop!.className).toContain('z-[70]');

    // Simulate user pressing Tab to focus a result button inside CommandPalette, then pressing ESC
    const itemBtn = container.querySelector('button[data-idx="0"]') as HTMLButtonElement | null;
    expect(itemBtn).not.toBeNull();
    itemBtn!.focus();
    pressEsc(itemBtn!);

    expect(closePalette).toHaveBeenCalledTimes(1);
    expect(closeSettings).not.toHaveBeenCalled();
  });

  it('I-05: Kanban PriorityPill cycles priority without opening requirement detail, and AC toggle in SpecRightPanel preview mode persists immediately without forcing raw source mode', async () => {
    const onOpenReq = vi.fn();
    const onUpdateReq = vi.fn(async () => {});

    render(
      <ProjectBoardView
        workspaceId="ws_1"
        project={null}
        projects={[]}
        milestones={[]}
        requirements={[sampleReq]}
        actors={[]}
        actorsById={new Map()}
        onOpenRequirement={onOpenReq}
        onNewRequirement={() => {}}
        onCreateMilestone={async () => {}}
        onExportReleaseNotes={async () => {}}
        onGenerateStandup={async () => ({
          generatedAt: Date.now(),
          totalActive: 0,
          waitingHuman: [],
          openBugs: [],
          recentlyCompleted: [],
          markdown: '',
        })}
        onUpdateRequirement={onUpdateReq}
      />
    );

    // Switch to Stage Kanban tab
    const kanbanTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('阶段看板')
    );
    expect(kanbanTabBtn).toBeDefined();
    act(() => {
      kanbanTabBtn!.click();
    });

    // Click PriorityPill inside Kanban card -> should call onUpdateRequirement with next priority and NOT open requirement
    const prioBtn = Array.from(container.querySelectorAll('button, span')).find(
      (el) => el.textContent?.trim() === 'P1'
    ) as HTMLElement | undefined;
    expect(prioBtn).toBeDefined();
    await act(async () => {
      prioBtn!.click();
    });
    expect(onUpdateReq).toHaveBeenCalledWith('REQ-301', { priority: 'p2' });
    expect(onOpenReq).not.toHaveBeenCalled();

    // SpecRightPanel preview AC click persists directly via onSaveSpec without flipping into raw source textarea
    const onSaveSpec = vi.fn<
      (input: { contentMd: string; acChecklist: RequirementSpec['acChecklist']; changeSummary?: string }) => Promise<void>
    >(async () => {});
    const spec: RequirementSpec = {
      id: 'spec_1',
      requirementId: 'REQ-301',
      version: 1,
      contentMd: '# Spec\n\nBody',
      acChecklist: [{ id: 'AC-1', text: 'ESC 关闭弹窗', status: 'todo' }],
      authorActorId: 'actor_clarifier',
      changeSummary: 'init',
      isLocked: false,
      createdAt: 1,
    };

    render(
      <SpecRightPanel
        requirement={sampleReq}
        specs={[spec]}
        runs={[]}
        subtasks={[]}
        logs={[]}
        evidences={[]}
        checkpoints={[]}
        actorsById={new Map()}
        externalTab="spec"
        onSaveSpec={onSaveSpec}
        onAttachEvidence={async () => {}}
        onEnsureWorktree={async () => {}}
        onRollbackWorktree={async () => ({ ok: true, message: 'ok' })}
        onRestoreCheckpoint={async () => ({ ok: true, message: 'ok' })}
        onCreatePr={async () => ({ ok: true, message: 'ok' })}
        onSyncPrComments={async () => ({ ok: true, syncedCount: 0, message: 'ok' })}
        onExportSpec={async () => ({ saved: false })}
        onExportReport={async () => ({ saved: false })}
        onFetchDiff={async () => ''}
      />
    );

    const acToggle = container.querySelector('button[title="点击切换验收状态"]') as HTMLButtonElement | null;
    expect(acToggle).not.toBeNull();
    await act(async () => {
      acToggle!.click();
    });
    expect(onSaveSpec).toHaveBeenCalledTimes(1);
    const savedArg = onSaveSpec.mock.calls[0]?.[0];
    expect(savedArg?.acChecklist[0]?.status).toBe('passed');
    // Must stay in rendered preview mode (no raw markdown textarea forced open)
    expect(container.querySelector('textarea[placeholder*="Markdown 源文件"]')).toBeNull();
  });
});
