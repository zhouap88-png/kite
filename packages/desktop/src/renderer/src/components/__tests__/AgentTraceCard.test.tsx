import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@relay-space/core/shared';
import { AgentTraceCard, normalizeTraceStep } from '../AgentTraceCard';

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
  document.body.innerHTML = '';
  delete (window as unknown as { relayApi?: unknown }).relayApi;
});

describe('AgentTraceCard Antigravity-style clean trace & clickable file preview', () => {
  it('distinguishes a terminated command from a numeric exit in command traces', () => {
    const trace = (exitCode: number | null | undefined) => normalizeTraceStep({
      id: 'command', requirementId: 'REQ-1', actorId: 'actor_dev', msgType: 'tool_trace',
      content: '调用工具 run_command', sourceChannel: 'desktop', externalMsgId: null,
      syncToIm: false, createdAt: 0,
      payload: {
        callId: 'shell', toolName: 'run_command', args: { command: 'verify' },
        result: { ok: false, exitCode },
      },
    });
    expect(trace(1)).toMatchObject({ hasError: true, metaText: 'Exited with code 1' });
    for (const code of [null, undefined]) {
      expect(trace(code)).toMatchObject({
        hasError: true, metaText: '无退出码', commandDetail: { exitCode: null },
      });
    }
  });

  it('renders Edited / Created / Ran rows without fake waterfall bars, opens clickable file diff/source modal, and formats terminal output cleanly', async () => {
    const inspectTraceFile = vi.fn().mockResolvedValue({
      ok: true,
      displayPath: 'docs/ROADMAP.md',
      content: '# Roadmap\n\nUpdated milestone A\nUpdated milestone B\n',
      totalLines: 4,
    });
    const onQuoteFileRef = vi.fn();
    (window as unknown as { relayApi: unknown }).relayApi = { inspectTraceFile };

    const baseTime = Date.now() - 5100;
    const messages: Message[] = [
      {
        id: 'm1',
        requirementId: 'REQ-1',
        actorId: 'actor_dev',
        msgType: 'tool_trace',
        content: '调用工具 edit_file',
        payload: {
          callId: 'c1',
          toolName: 'edit_file',
          args: {
            filePath: 'docs/ROADMAP.md',
            target: '# Roadmap\n\nOld milestone\n',
            replacement: '# Roadmap\n\nUpdated milestone A\nUpdated milestone B\n',
          },
          result: {
            ok: true,
            filePath: 'docs/ROADMAP.md',
            addedLines: 2,
            removedLines: 1,
            hunkStartLines: [1],
          },
        },
        sourceChannel: 'desktop',
        externalMsgId: null,
        syncToIm: false,
        createdAt: baseTime,
      },
      {
        id: 'm2',
        requirementId: 'REQ-1',
        actorId: 'actor_dev',
        msgType: 'tool_trace',
        content: '调用工具 run_command',
        payload: {
          callId: 'c2',
          toolName: 'run_command',
          args: {
            command: 'cd "$(pwd)" && echo "== 代码文件统计 ==" && pnpm test',
          },
          result: {
            ok: true,
            sandboxed: true,
            riskLevel: 'caution',
            exitCode: 0,
            stdout: '== 代码文件统计 ==\n343 passed\n',
            stderr: '',
          },
        },
        sourceChannel: 'desktop',
        externalMsgId: null,
        syncToIm: false,
        createdAt: baseTime + 5100,
      },
    ];

    await act(async () => {
      root.render(
        <AgentTraceCard
          messages={messages}
          workspaceId="ws_1"
          requirementId="REQ-1"
          onQuoteFileRef={onQuoteFileRef}
        />
      );
    });

    // 1. Auto-expanded when file mutations exist, zero fake `.trace-span-bar`
    expect(container.querySelector('.trace-span-bar')).toBeNull();
    expect(container.textContent).toContain('Edited');
    expect(container.textContent).toContain('ROADMAP.md');
    expect(container.textContent).toContain('+2');
    expect(container.textContent).toContain('-1');
    expect(container.textContent).toContain('Ran');
    expect(container.textContent).toContain('Exited with code 0');

    // 2. Click `Ran` row -> shows formatted terminal output, NOT raw JSON `"sandboxed": true`
    const ranBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Exited with code 0')
    );
    expect(ranBtn).toBeTruthy();
    await act(async () => {
      ranBtn!.click();
    });
    expect(container.textContent).toContain('343 passed');
    expect(container.textContent).not.toContain('"sandboxed"');

    // 3. Click `ROADMAP.md` filename -> opens TraceFileInspectorModal with structured diff & full source tab
    const fileBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'ROADMAP.md'
    );
    expect(fileBtn).toBeTruthy();
    await act(async () => {
      fileBtn!.click();
    });

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(inspectTraceFile).toHaveBeenCalledWith({
      workspaceId: 'ws_1',
      requirementId: 'REQ-1',
      filePath: 'docs/ROADMAP.md',
    });
    expect(dialog!.textContent).toContain('本次修改');
    expect(dialog!.textContent).toContain('Updated milestone A');

    // Switch to `文件内容` tab
    const sourceTab = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('文件内容')
    );
    expect(sourceTab).toBeTruthy();
    await act(async () => {
      sourceTab!.click();
    });
    expect(dialog!.textContent).toContain('Updated milestone B');

    // Press Escape closes the modal
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});
