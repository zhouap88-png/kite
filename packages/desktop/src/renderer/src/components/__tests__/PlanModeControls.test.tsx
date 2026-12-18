import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '@relay-space/core/shared';
import { ComposerControls } from '../ComposerControls';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockSettings: AppSettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: '',
  defaultModel: 'claude-sonnet-4-20250514',
  feishuAppId: '',
  feishuAppSecret: '',
  feishuEnabled: false,
  syncServerUrl: '',
  userDisplayName: '',
};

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

describe('U-05 ComposerControls Plan-First read-only lock toggle', () => {
  it('renders 规划锁 toggle pill and triggers onTogglePlanMode with inverted boolean', async () => {
    const onTogglePlanMode = vi.fn().mockResolvedValue(undefined);
    act(() => {
      root.render(
        <ComposerControls
          settings={mockSettings}
          onUpdateSettings={async () => {}}
          onOpenFullSettings={() => {}}
          planModeActive={false}
          onTogglePlanMode={onTogglePlanMode}
        />
      );
    });

    const btn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('规划锁')
    );
    expect(btn).toBeDefined();

    await act(async () => {
      btn!.click();
    });
    expect(onTogglePlanMode).toHaveBeenCalledWith(true);

    act(() => {
      root.render(
        <ComposerControls
          settings={mockSettings}
          onUpdateSettings={async () => {}}
          onOpenFullSettings={() => {}}
          planModeActive
          onTogglePlanMode={onTogglePlanMode}
        />
      );
    });
    expect(container.textContent).toContain('规划只读');
  });
});
