import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, Message } from '@relay-space/core/shared';
import { MarkdownView } from '../MarkdownView';
import { MessageItem } from '../MessageCards';
import { InFlightToolRow, parseFileReferenceToken } from '../AgentTraceCard';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const devActor: Actor = {
  id: 'actor_dev',
  kind: 'agent',
  name: '研发',
  roleKey: 'dev',
  avatar: 'dev',
  runtimeType: 'native',
  modelConfig: null,
  systemPrompt: '',
  allowedTools: [],
  skillsPaths: [],
  externalId: null,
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

describe('v0.3.0 UI Detail Polish', () => {
  it('parses file:// links, #L ranges, and :line tokens and makes inline file references clickable in MarkdownView', async () => {
    expect(
      parseFileReferenceToken(
        'file:///Users/demo/repo/packages/core/src/tools.ts#L12-L30'
      )
    ).toEqual({
      filePath: '/Users/demo/repo/packages/core/src/tools.ts',
      basename: 'tools.ts',
      highlightRange: { start: 12, end: 30 },
    });

    const onOpenFile = vi.fn();
    const longCode = Array.from({ length: 40 }, (_, i) => `const line_${i + 1} = ${i};`).join('\n');
    const md = [
      '请查看 `packages/core/src/orchestrator.ts:128` 与 [ROADMAP.md](docs/ROADMAP.md#L10-L20)：',
      '```ts',
      longCode,
      '```',
    ].join('\n');

    await act(async () => {
      root.render(<MarkdownView content={md} onOpenFile={onOpenFile} />);
    });

    // Inline code path is clickable
    const codeRefBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('packages/core/src/orchestrator.ts:128')
    );
    expect(codeRefBtn).toBeTruthy();
    await act(async () => {
      codeRefBtn!.click();
    });
    expect(onOpenFile).toHaveBeenCalledWith('packages/core/src/orchestrator.ts', 128, 128);

    // Markdown file link is clickable
    const linkRefBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'ROADMAP.md'
    );
    expect(linkRefBtn).toBeTruthy();
    await act(async () => {
      linkRefBtn!.click();
    });
    expect(onOpenFile).toHaveBeenCalledWith('docs/ROADMAP.md', 10, 20);

    // Long fenced code block (> 32 lines) has Copy button and Collapse/Expand toggle
    expect(container.querySelector('button[aria-label="复制代码块"]')).toBeTruthy();
    const expandBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('展开全部 (40 行)')
    );
    expect(expandBtn).toBeTruthy();
    await act(async () => {
      expandBtn!.click();
    });
    expect(container.textContent).toContain('收起长代码');
  });

  it('hides "+ 转为 AC" in Quick Chat mode while keeping Copy & Save Memory, and renders live InFlightToolRow', async () => {
    const msg: Message = {
      id: 'm_chat_1',
      requirementId: 'REQ-CHAT',
      actorId: 'actor_dev',
      msgType: 'text',
      content: '已完成配置更新。',
      payload: null,
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: false,
      createdAt: Date.now(),
    };

    await act(async () => {
      root.render(
        <div>
          <MessageItem
            message={msg}
            actor={devActor}
            isChatMode={true}
            onSubmitClarification={async () => {}}
            onResolveGate={async () => {}}
            onPromoteToAc={async () => {}}
            onPromoteToMemory={async () => {}}
          />
          <InFlightToolRow
            step={{
              callId: 'c_live_1',
              actorId: 'actor_dev',
              toolName: 'run_command',
              args: { command: 'cd "$(pwd)" && pnpm test' },
              startedAt: Date.now() - 1200,
            }}
          />
        </div>
      );
    });

    expect(container.textContent).toContain('复制');
    expect(container.textContent).not.toContain('+ 转为 AC');
    expect(container.textContent).toContain('AI 助手');
    expect(container.textContent).toContain('Running');
    expect(container.textContent).toContain('pnpm test');
  });

  it('does not render legacy self-dispatched Free Chat messages (REQ-112 style) as purple Digital Twin cards', async () => {
    const legacySelfChatMsg: Message = {
      id: 'msg_req112',
      requirementId: 'REQ-112',
      actorId: 'actor_dev',
      msgType: 'text',
      content: '现在一切正常 ✅',
      payload: {
        isTwin: true,
        twinOwnerName: 'AI架构师',
        twinMode: 'autopilot',
        twinIntent: 'quick_reply',
        suggestedWorkflow: 'chat_reply',
        intentReason: '自由对话在发起人本机直接执行',
      },
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: Date.now(),
    };

    await act(async () => {
      root.render(
        <MessageItem
          message={legacySelfChatMsg}
          actor={devActor}
          isChatMode={true}
          onSubmitClarification={async () => {}}
          onResolveGate={async () => {}}
        />
      );
    });

    expect(container.textContent).not.toContain('AI架构师 · AI分身');
    expect(container.textContent).not.toContain('意图：轻咨询代答');
    expect(container.textContent).toContain('AI 助手');
    expect(container.textContent).toContain('现在一切正常');
  });
});
