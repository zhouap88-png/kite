import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, ForkMode, Message } from '@relay-space/core/shared';
import { ForkModeMenu, MessageItem } from '../MessageCards';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

describe('Conversation Fork UI (MessageItem & ForkModeMenu)', () => {
  it('opens two-mode fork menu on a message and dispatches context_only or new_worktree with messageId', async () => {
    const devActor: Actor = {
      id: 'actor_dev',
      name: '研发',
      kind: 'agent',
      roleKey: 'dev',
      avatar: 'code',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: '',
      allowedTools: [],
      skillsPaths: [],
      externalId: null,
    };
    const msg: Message = {
      id: 'msg_turn_2',
      requirementId: 'REQ-103',
      actorId: 'actor_dev',
      msgType: 'text',
      content: '已完成方案核查，可在此处分叉实验两个方向。',
      payload: null,
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: Date.now(),
    };
    const onFork = vi.fn(async (_messageId: string, _mode: ForkMode) => {});

    act(() => {
      root.render(
        <MessageItem
          message={msg}
          actor={devActor}
          currentActorId="actor_human_local"
          onSubmitClarification={async () => {}}
          onResolveGate={async () => {}}
          onForkFromMessage={onFork}
        />
      );
    });

    const forkBtn = container.querySelector('[data-testid="fork-message-btn"]') as HTMLButtonElement | null;
    expect(forkBtn).not.toBeNull();
    expect(forkBtn!.textContent).toContain('从此处分叉');

    act(() => {
      forkBtn!.click();
    });

    // Menu renders via createPortal directly into document.body (outside message transform stacking context)
    expect(container.querySelector('[data-testid="fork-mode-menu"]')).toBeNull();
    const menu = document.body.querySelector('[data-testid="fork-mode-menu"]') as HTMLElement | null;
    expect(menu).not.toBeNull();
    expect(menu!.style.position).toBe('fixed');
    expect(menu!.className).toContain('z-[90]');
    expect(menu!.textContent).toContain('在此目录分叉对话');
    expect(menu!.textContent).toContain('分叉到新建隔离 Worktree');

    const wtBtn = document.body.querySelector('[data-testid="fork-mode-worktree"]') as HTMLButtonElement;
    await act(async () => {
      wtBtn.click();
    });
    expect(onFork).toHaveBeenCalledWith('msg_turn_2', 'new_worktree');
    expect(document.body.querySelector('[data-testid="fork-mode-menu"]')).toBeNull();
  });

  it('flips upward when near the bottom of the viewport and closes cleanly on Escape', () => {
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
    act(() => {
      root.render(<ForkModeMenu align="right" onSelect={async () => {}} />);
    });

    const trigger = container.querySelector('[data-testid="header-fork-btn"]') as HTMLButtonElement;
    trigger.getBoundingClientRect = () =>
      ({
        top: 540,
        bottom: 564,
        left: 200,
        right: 260,
        width: 60,
        height: 24,
        x: 200,
        y: 540,
        toJSON: () => ({}),
      }) as DOMRect;

    act(() => {
      trigger.click();
    });
    const menu = document.body.querySelector('[data-testid="fork-mode-menu"]') as HTMLElement | null;
    expect(menu).not.toBeNull();
    // Near bottom (spaceBelow = 36 < 176), flips upward using `bottom` instead of `top`
    expect(menu!.style.bottom).not.toBe('');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[data-testid="fork-mode-menu"]')).toBeNull();
  });
});
