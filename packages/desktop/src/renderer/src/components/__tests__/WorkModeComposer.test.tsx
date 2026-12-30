import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComposerControls } from '../ComposerControls';
import { buildComposerSuggestions, detectComposerTrigger } from '../ComposerAutocomplete';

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

describe('P-05 Composer Work Mode selector & slash mode suggestions', () => {
  it('keeps the full model name and permission status available in compact task controls', () => {
    const model = '本地 qwen3:1.7b · parallel offline project model';
    act(() => {
      root.render(
        <ComposerControls
          settings={{
            provider: 'openai_compatible',
            apiKey: '', baseUrl: '', defaultModel: model, permissionMode: 'full_access',
            feishuAppId: '', feishuAppSecret: '', feishuEnabled: false,
            syncServerUrl: '', userDisplayName: 'Demo',
          }}
          workMode="dev"
          onSelectWorkMode={() => {}}
          planModeActive
          onTogglePlanMode={async () => {}}
          onUpdateSettings={async () => {}}
          onOpenFullSettings={() => {}}
        />
      );
    });
    const group = container.querySelector('[role="group"][aria-label="对话设置"]');
    expect(group).not.toBeNull();
    const buttons = Array.from(group!.querySelectorAll('button'));
    expect(buttons.map(b => b.textContent)).toEqual([model, '编码直出', '完全访问', '规划只读']);
    expect(buttons[0].querySelector('span')?.title).toBe(model);
  });

  it('renders active Work Mode pill in ComposerControls and switches mode via popover', async () => {
    const onSelectWorkMode = vi.fn();

    await act(async () => {
      root.render(
        <ComposerControls
          settings={{
            provider: 'demo',
            apiKey: '',
            baseUrl: '',
            defaultModel: 'demo-fast',
            feishuAppId: '',
            feishuAppSecret: '',
            feishuEnabled: false,
            syncServerUrl: '',
            userDisplayName: 'Gavin',
          }}
          workMode="dev"
          onSelectWorkMode={onSelectWorkMode}
          onUpdateSettings={async () => {}}
          onOpenFullSettings={() => {}}
        />
      );
    });

    const trigger = container.querySelector(
      '[data-testid="work-mode-trigger"]'
    ) as HTMLButtonElement | null;
    expect(trigger).not.toBeNull();
    expect(trigger!.textContent).toContain('编码直出');
    // Both side panels can leave just 246px for all four controls.
    expect(trigger!.parentElement!.classList).toContain('flex-wrap');
    expect(trigger!.parentElement!.classList).toContain('max-w-full');
    expect(trigger!.classList).toContain('whitespace-nowrap');

    await act(async () => {
      trigger!.click();
    });

    const archOpt = container.querySelector(
      '[data-testid="work-mode-option-arch"]'
    ) as HTMLButtonElement | null;
    expect(archOpt).not.toBeNull();
    await act(async () => {
      archOpt!.click();
    });

    expect(onSelectWorkMode).toHaveBeenCalledWith('arch');
  });

  it('includes built-in /编码 /方案 /澄清 /评审 mode commands in slash autocomplete', () => {
    const trigger = detectComposerTrigger('/评', 2);
    const items = buildComposerSuggestions(trigger, [], [], [
      { name: 'tdd-bugfix', description: 'TDD 技能' },
    ]);
    expect(items.some((i) => i.label === '/评审')).toBe(true);
  });
});
