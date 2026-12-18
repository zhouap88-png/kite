import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Workspace } from '@relay-space/core/shared';
import { WorkspaceSwitcher } from '../WorkspaceSwitcher';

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

const sampleWs: Workspace = {
  id: 'ws_kite',
  name: 'kite',
  repoPath: '/Users/gavin/Documents/Fosun-AI/kite',
  defaultBranch: 'main',
  remoteUrl: 'https://github.com/zhouap88-png/kite.git',
  createdAt: 1,
};

describe('WorkspaceSwitcher intuitive repository card & popover', () => {
  it('shows clear one-click bind prompt when empty (never blank KW) and opens upward repo popover with path & add button when populated', () => {
    const onPick = vi.fn();
    const onSelect = vi.fn();

    // 1) Empty state: clicking directly triggers folder picker and never shows blank or "KW"
    act(() => {
      root.render(
        <WorkspaceSwitcher
          workspaces={[]}
          activeWorkspaceId=""
          collapsed={false}
          onSelectWorkspace={onSelect}
          onPickWorkspace={onPick}
        />
      );
    });
    expect(container.textContent).toContain('选择本地代码仓库');
    expect(container.textContent).not.toContain('KW');

    const emptyTrigger = container.querySelector(
      '[data-testid="workspace-switcher-trigger"]'
    ) as HTMLButtonElement | null;
    expect(emptyTrigger).not.toBeNull();
    act(() => {
      emptyTrigger!.click();
    });
    expect(onPick).toHaveBeenCalledTimes(1);

    // 2) Populated state: shows repo name, branch, and ~/ shortened path; click opens popover
    act(() => {
      root.render(
        <WorkspaceSwitcher
          workspaces={[sampleWs, sampleWs]} // duplicate id must be deduplicated
          activeWorkspaceId="ws_kite"
          collapsed={false}
          onSelectWorkspace={onSelect}
          onPickWorkspace={onPick}
        />
      );
    });
    expect(container.textContent).toContain('kite');
    expect(container.textContent).toContain('~/Documents/Fosun-AI/kite');
    expect(container.querySelector('select')).toBeNull();

    const trigger = container.querySelector(
      '[data-testid="workspace-switcher-trigger"]'
    ) as HTMLButtonElement | null;
    act(() => {
      trigger!.click();
    });

    const options = container.querySelectorAll('[data-testid^="workspace-option-"]');
    expect(options).toHaveLength(1);

    const addBtn = container.querySelector(
      '[data-testid="workspace-add-btn"]'
    ) as HTMLButtonElement | null;
    expect(addBtn).not.toBeNull();
    act(() => {
      addBtn!.click();
    });
    expect(onPick).toHaveBeenCalledTimes(2);
  });
});
