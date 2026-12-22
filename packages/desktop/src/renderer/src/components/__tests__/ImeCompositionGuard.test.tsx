import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, AppSettings, Requirement, Workspace } from '@relay-space/core/shared';
import App from '../../App';
import { CommandPalette } from '../CommandPalette';
import { NewRequirementModal } from '../Modals';
import { resetImeTrackerForTests } from '../../utils/ime';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function dispatchKeyDown(
  target: EventTarget,
  key: string,
  extra: KeyboardEventInit & { keyCode?: number } = {}
): KeyboardEvent {
  const { keyCode, ...init } = extra;
  const ev = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  if (typeof keyCode === 'number') {
    Object.defineProperty(ev, 'keyCode', { get: () => keyCode });
    Object.defineProperty(ev, 'which', { get: () => keyCode });
  }
  target.dispatchEvent(ev);
  return ev;
}

const sampleWorkspace: Workspace = {
  id: 'ws_ime',
  name: 'kite',
  repoPath: '/Users/gavin/Documents/Code/kite',
  defaultBranch: 'main',
  remoteUrl: null,
  createdAt: 1,
};

const sampleActors: Actor[] = [
  {
    id: 'actor_human_local',
    name: '我',
    kind: 'human_local',
    roleKey: null,
    avatar: 'user',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: '',
    allowedTools: [],
    skillsPaths: [],
    externalId: null,
  },
  {
    id: 'actor_dev',
    name: '研发',
    kind: 'agent',
    roleKey: 'dev',
    avatar: 'dev',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: '',
    allowedTools: [],
    skillsPaths: [],
    externalId: null,
  },
];

const sampleChatReq: Requirement = {
  id: 'CHAT-IME-1',
  workspaceId: 'ws_ime',
  projectId: null,
  milestoneId: null,
  kind: 'chat',
  parentRequirementId: null,
  defectCode: null,
  defectSource: null,
  title: '自由对话',
  priority: 'p2',
  workflowTier: 'lite',
  dueDate: null,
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
  sendKey: 'enter',
};

describe('IME Composition Guard (macOS / Electron Chinese IME premature-send fix)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetImeTrackerForTests();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    resetImeTrackerForTests();
  });

  async function mountAppInChatRoom() {
    let focusListener: ((reqId: string) => void) | null = null;
    const sendHumanMessage = vi.fn(async () => undefined);

    (window as unknown as { relayApi: Record<string, unknown> }).relayApi = {
      listWorkspaces: vi.fn(async () => [sampleWorkspace]),
      listActors: vi.fn(async () => sampleActors),
      getSettings: vi.fn(async () => baseSettings),
      getActorsPresence: vi.fn(async () => []),
      getHubStatus: vi.fn(async () => ({ mode: 'local', connected: false })),
      getUpdateState: vi.fn(async () => ({ status: 'idle', currentVersion: '0.3.1' })),
      listExternalApps: vi.fn(async () => []),
      detectRuntimes: vi.fn(async () => []),
      listProjects: vi.fn(async () => []),
      listCycles: vi.fn(async () => []),
      listMilestones: vi.fn(async () => []),
      listRequirements: vi.fn(async () => [sampleChatReq]),
      listInboxItems: vi.fn(async () => []),
      listWorkspaceFiles: vi.fn(async () => ['src/App.tsx']),
      listWorkspaceSkills: vi.fn(async () => []),
      getRequirementDetail: vi.fn(async () => ({
        requirement: sampleChatReq,
        specs: [],
        messages: [],
        runs: [],
        actors: sampleActors,
        subtasks: [],
        logs: [],
        evidences: [],
        checkpoints: [],
        branchReport: null,
        planModeActive: false,
      })),
      getContextBudget: vi.fn(async () => ({ pinnedChars: 0 })),
      sendHumanMessage,
      onHubStatusChanged: vi.fn(() => () => {}),
      onUpdateStateChanged: vi.fn(() => () => {}),
      onFocusRequirement: vi.fn((cb: (reqId: string) => void) => {
        focusListener = cb;
        return () => {};
      }),
      onEvent: vi.fn(() => () => {}),
      onMentionReceived: vi.fn(() => () => {}),
      onDispatchReceived: vi.fn(() => () => {}),
    };

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      focusListener?.(sampleChatReq.id);
    });

    const textarea = container.querySelector(
      '[data-testid="chat-composer-textarea"]'
    ) as HTMLTextAreaElement | null;
    expect(textarea).not.toBeNull();
    return { textarea: textarea!, sendHumanMessage };
  }

  it('blocks premature send across all 3 IME Enter cases, then sends cleanly on real Enter', async () => {
    const { textarea, sendHumanMessage } = await mountAppInChatRoom();

    // Case 1: Standard W3C isComposing=true Enter (committing raw English "kite" in Chinese IME)
    act(() => {
      textarea.focus();
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      setNativeValue(textarea, 'kite');
      dispatchKeyDown(textarea, 'Enter', { isComposing: true, keyCode: 229 });
      textarea.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true, data: 'kite' })
      );
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });
    expect(sendHumanMessage).not.toHaveBeenCalled();
    expect(textarea.value).toBe('kite');

    // Case 2: macOS Electron/Chromium quirk — compositionend fires BEFORE keydown(Enter, isComposing=false, keyCode=13)
    act(() => {
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      setNativeValue(textarea, 'kite的mcp');
      textarea.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true, data: 'mcp' })
      );
      dispatchKeyDown(textarea, 'Enter', { isComposing: false, keyCode: 13 });
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });
    expect(sendHumanMessage).not.toHaveBeenCalled();
    expect(textarea.value).toBe('kite的mcp');

    // Case 3: Windows/Chromium VK_PROCESSKEY (keyCode=229) even when isComposing=false
    act(() => {
      setNativeValue(textarea, 'kite的mcp输入法');
      dispatchKeyDown(textarea, 'Enter', { isComposing: false, keyCode: 229 });
    });
    expect(sendHumanMessage).not.toHaveBeenCalled();

    // Now user finishes sentence with Space candidate commit and immediately presses real Enter to send!
    await act(async () => {
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      setNativeValue(textarea, 'kite的mcp输入法修好了');
      textarea.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true, data: '修好了' })
      );
      dispatchKeyDown(textarea, ' ', { isComposing: false, keyCode: 32 });
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
      dispatchKeyDown(textarea, 'Enter', { isComposing: false, keyCode: 13 });
    });

    expect(sendHumanMessage).toHaveBeenCalledTimes(1);
    expect(sendHumanMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        requirementId: sampleChatReq.id,
        content: 'kite的mcp输入法修好了',
      })
    );
  });

  it('does not hijack @autocomplete Enter/ArrowDown during IME composition', async () => {
    const { textarea, sendHumanMessage } = await mountAppInChatRoom();

    act(() => {
      textarea.focus();
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      setNativeValue(textarea, '@src');
      textarea.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true, data: 'src' })
      );
      // Trailing Enter from macOS IME committing "src" must NOT auto-pick @src/App.tsx or send!
      dispatchKeyDown(textarea, 'Enter', { isComposing: false, keyCode: 13 });
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });

    expect(sendHumanMessage).not.toHaveBeenCalled();
    expect(textarea.value).toBe('@src');
  });

  it('guards CommandPalette (Cmd+K) Enter and Escape during IME composition', () => {
    const onQuickCreate = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <CommandPalette
          open
          onClose={onClose}
          projects={[]}
          requirements={[]}
          activeReqId={null}
          onSelectRequirement={() => {}}
          onSelectProject={() => {}}
          onNewRequirement={() => {}}
          onQuickCreateRequirement={onQuickCreate}
          onNewProject={() => {}}
          onExportReport={() => {}}
          onOpenRoles={() => {}}
          onOpenSettings={() => {}}
        />
      );
    });

    const input = container.querySelector('input') as HTMLInputElement;
    expect(input).not.toBeNull();

    // IME pre-edit + trailing Enter after compositionend must NOT close or create prematurely
    act(() => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      setNativeValue(input, 'bangwo');
      dispatchKeyDown(input, 'Escape', { isComposing: true, keyCode: 229 });
      input.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true, data: 'bangwo' })
      );
      dispatchKeyDown(input, 'Enter', { isComposing: false, keyCode: 13 });
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(onQuickCreate).not.toHaveBeenCalled();

    // Real Enter after finishing composition creates requirement
    act(() => {
      setNativeValue(input, '帮我检查一下登录态');
      dispatchKeyDown(input, 'Enter', { isComposing: false, keyCode: 13 });
    });

    expect(onQuickCreate).toHaveBeenCalledWith('帮我检查一下登录态');
  });

  it('blocks implicit <form> submit in NewRequirementModal when Enter only committed IME pre-edit', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);

    act(() => {
      root.render(
        <NewRequirementModal
          open
          projects={[]}
          milestones={[]}
          defaultProjectId={null}
          onClose={() => {}}
          onCreate={onCreate}
        />
      );
    });

    const input = container.querySelector('input[required]') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;
    expect(input).not.toBeNull();
    expect(form).not.toBeNull();

    // Simulate macOS IME committing "mcp" via Enter -> browser implicitly dispatches form submit
    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      setNativeValue(input, '安装mcp');
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'mcp' }));
      dispatchKeyDown(input, 'Enter', { isComposing: false, keyCode: 13 });
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });

    expect(onCreate).not.toHaveBeenCalled();

    // Subsequent intentional form submit succeeds
    await act(async () => {
      setNativeValue(input, '安装mcp并校验连接');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ title: '安装mcp并校验连接' })
    );
  });
});
