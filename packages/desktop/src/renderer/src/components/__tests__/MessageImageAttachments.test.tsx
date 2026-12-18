import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor, Message } from '@relay-space/core/shared';
import { MessageItem } from '../MessageCards';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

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

describe('U-04 MessageItem pasted screenshot rendering', () => {
  const humanActor: Actor = {
    id: 'actor_human_local',
    kind: 'human_local',
    name: '我',
    roleKey: null,
    avatar: '🧑',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: null,
    allowedTools: [],
    skillsPaths: [],
    externalId: null,
  };

  it('renders valid data:image/* attachments in human bubble and ignores unsafe URLs', () => {
    const msg: Message = {
      id: 'msg_1',
      requirementId: 'REQ-1',
      actorId: 'actor_human_local',
      msgType: 'text',
      content: '这个弹窗按钮错位了',
      payload: {
        attachments: [
          { name: 'screen-1.png', mimeType: 'image/png', dataUrl: TINY_PNG },
          { name: 'evil.png', mimeType: 'image/png', dataUrl: 'data:text/html;base64,AAAA' },
        ],
      },
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: Date.now(),
    };

    act(() => {
      root.render(
        <MessageItem
          message={msg}
          actor={humanActor}
          onSubmitClarification={async () => {}}
          onResolveGate={async () => {}}
        />
      );
    });

    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.getAttribute('alt')).toBe('screen-1.png');
  });
});
