import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StructuredDiffViewer } from '../StructuredDiffViewer';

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

const SAMPLE_DIFF = [
  'diff --git a/src/auth.ts b/src/auth.ts',
  'index 1234567..89abcdef 100644',
  '--- a/src/auth.ts',
  '+++ b/src/auth.ts',
  '@@ -10,3 +10,4 @@ export function verifyToken(token: string) {',
  '   if (!token) return false;',
  '-  return token === "dev";',
  '+  return token.startsWith("kite_");',
  '+  // verified',
  ' }',
  'diff --git a/src/new-helper.ts b/src/new-helper.ts',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/src/new-helper.ts',
  '@@ -0,0 +1,2 @@',
  '+export const HELPER = true;',
  '+export const VERSION = 2;',
].join('\n');

describe('P-02b StructuredDiffViewer interactive code review', () => {
  it('respects a pending or remote fallback before any diff has arrived', async () => {
    await act(async () => {
      root.render(<StructuredDiffViewer rawDiff="" emptyFallback="正在读取变更…" />);
    });
    expect(container.textContent).toBe('正在读取变更…');
  });

  it('renders file summary, supports click-to-quote @file#L, collapse toggle, and single-file revert', async () => {
    const onQuoteRef = vi.fn();
    const onDiscardFile = vi.fn().mockResolvedValue({ ok: true, message: '已回滚' });

    await act(async () => {
      root.render(
        <StructuredDiffViewer
          rawDiff={SAMPLE_DIFF}
          onQuoteRef={onQuoteRef}
          onDiscardFile={onDiscardFile}
        />
      );
    });

    expect(container.textContent).toContain('2 个文件变更');
    expect(container.textContent).toContain('+4');
    expect(container.textContent).toContain('-1');
    expect(container.textContent).toContain('src/auth.ts');
    expect(container.textContent).toContain('src/new-helper.ts');

    // Click line 11 addition in src/auth.ts to quote @src/auth.ts#L11
    const lineQuoteBtn = container.querySelector(
      '[data-testid="quote-line-src/auth.ts-11"]'
    ) as HTMLButtonElement | null;
    expect(lineQuoteBtn).not.toBeNull();
    await act(async () => {
      lineQuoteBtn!.click();
    });
    expect(onQuoteRef).toHaveBeenCalledWith('@src/auth.ts#L11');

    // Click single-file revert on src/auth.ts
    const discardBtn = container.querySelector(
      '[data-testid="discard-file-src/auth.ts"]'
    ) as HTMLButtonElement | null;
    expect(discardBtn).not.toBeNull();
    await act(async () => {
      discardBtn!.click();
    });
    expect(onDiscardFile).toHaveBeenCalledWith('src/auth.ts');

    // Collapse src/new-helper.ts
    const toggleBtn = container.querySelector(
      '[data-testid="toggle-file-src/new-helper.ts"]'
    ) as HTMLButtonElement | null;
    expect(toggleBtn).not.toBeNull();
    expect(container.textContent).toContain('export const HELPER = true;');
    await act(async () => {
      toggleBtn!.click();
    });
    expect(container.textContent).not.toContain('export const HELPER = true;');
  });
});
