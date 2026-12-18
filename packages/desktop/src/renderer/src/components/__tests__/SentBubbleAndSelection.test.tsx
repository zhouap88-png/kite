import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor, Message } from '@relay-space/core/shared';
import { MessageItem } from '../MessageCards';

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

describe('Sent human message bubble light theme & copyable text selection', () => {
  it('renders my sent message with a light high-contrast bubble (no pitch-black bg-ink/text-white) and explicit text selection support', () => {
    const meActor: Actor = {
      id: 'actor_human_local',
      name: 'AI架构师',
      kind: 'human_local',
      roleKey: null,
      avatar: 'AI',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: [],
      skillsPaths: [],
      externalId: null,
    };

    const myMsg: Message = {
      id: 'msg_1',
      requirementId: 'REQ-110',
      actorId: 'actor_human_local',
      msgType: 'text',
      content: '@小六子 你在干嘛',
      payload: null,
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: Date.now(),
    };

    act(() => {
      root.render(
        <MessageItem
          message={myMsg}
          actor={meActor}
          currentActorId="actor_human_local"
          onSubmitClarification={async () => {}}
          onResolveGate={async () => {}}
        />
      );
    });

    const bubble = container.querySelector('[data-testid="my-message-bubble"]') as HTMLElement | null;
    expect(bubble).not.toBeNull();
    expect(bubble!.className).not.toContain('bg-ink');
    expect(bubble!.className).not.toContain('text-white');
    expect(bubble!.className).toContain('select-text');
    expect(bubble!.textContent).toContain('@小六子 你在干嘛');
  });
});
