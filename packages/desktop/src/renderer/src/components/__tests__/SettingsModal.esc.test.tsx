import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings, Project, Requirement } from '@relay-space/core/shared';
import { SettingsModal } from '../Modals';
import { CommandPalette } from '../CommandPalette';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settings: AppSettings = {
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
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe('SettingsModal 按 ESC 关闭', () => {
  it('弹窗打开时按 ESC 触发 onClose', () => {
    const onClose = vi.fn();
    render(<SettingsModal open settings={settings} onClose={onClose} onSave={async () => {}} />);

    pressEsc();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('弹窗关闭状态下不响应 ESC', () => {
    const onClose = vi.fn();
    render(
      <SettingsModal open={false} settings={settings} onClose={onClose} onSave={async () => {}} />
    );

    pressEsc();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('关闭后卸载监听，不再响应 ESC', () => {
    const onClose = vi.fn();
    render(<SettingsModal open settings={settings} onClose={onClose} onSave={async () => {}} />);
    render(
      <SettingsModal open={false} settings={settings} onClose={onClose} onSave={async () => {}} />
    );

    pressEsc();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('输入框聚焦（事件目标为 input）时 ESC 仍能关闭', () => {
    const onClose = vi.fn();
    render(<SettingsModal open settings={settings} onClose={onClose} onSave={async () => {}} />);

    const input = container.querySelector('input');
    expect(input).not.toBeNull();
    pressEsc(input as HTMLInputElement);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('输入法组合态（isComposing）按 ESC 不关闭弹窗', () => {
    const onClose = vi.fn();
    render(<SettingsModal open settings={settings} onClose={onClose} onSave={async () => {}} />);

    pressEsc(window, { isComposing: true });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('其他按键不会关闭弹窗', () => {
    const onClose = vi.fn();
    render(<SettingsModal open settings={settings} onClose={onClose} onSave={async () => {}} />);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('不阻断 ESC 的默认行为（不调用 preventDefault）', () => {
    const onClose = vi.fn();
    render(<SettingsModal open settings={settings} onClose={onClose} onSave={async () => {}} />);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('弹窗打开时父级重渲染（onClose 引用变化）仍调用最新回调，且只触发一次', () => {
    const first = vi.fn();
    const second = vi.fn();
    render(<SettingsModal open settings={settings} onClose={first} onSave={async () => {}} />);
    render(<SettingsModal open settings={settings} onClose={second} onSave={async () => {}} />);

    pressEsc();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('SettingsModal 与 CommandPalette 同开时的 ESC 行为', () => {
  const projects: Project[] = [];
  const requirements: Requirement[] = [];

  it('在命令面板输入框按 ESC 只关闭命令面板，不连带关闭设置弹窗', () => {
    const closeSettings = vi.fn();
    const closePalette = vi.fn();

    render(
      <>
        <SettingsModal
          open
          settings={settings}
          onClose={closeSettings}
          onSave={async () => {}}
        />
        <CommandPalette
          open
          onClose={closePalette}
          projects={projects}
          requirements={requirements}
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

    const paletteInput = container.querySelector(
      'input[placeholder^="搜索需求"]'
    ) as HTMLInputElement | null;
    expect(paletteInput).not.toBeNull();

    pressEsc(paletteInput as HTMLInputElement);

    expect(closePalette).toHaveBeenCalledTimes(1);
    expect(closeSettings).not.toHaveBeenCalled();
  });

  it('命令面板已处理的 ESC（defaultPrevented）不会再关闭设置弹窗', () => {
    const closeSettings = vi.fn();
    render(
      <SettingsModal open settings={settings} onClose={closeSettings} onSave={async () => {}} />
    );

    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handled.preventDefault();
    act(() => {
      window.dispatchEvent(handled);
    });

    expect(closeSettings).not.toHaveBeenCalled();
  });
});
