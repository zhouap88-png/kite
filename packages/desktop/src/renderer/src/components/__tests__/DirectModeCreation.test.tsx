import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewRequirementModal } from '../Modals';
import { CommandPalette } from '../CommandPalette';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const render = (node: React.ReactElement) => {
  act(() => {
    root.render(node);
  });
};

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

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

describe('U-02 Direct Mode (lite) default & 1-step Cmd+K task launch', () => {
  it('NewRequirementModal defaults to lite (极速直出) and falls back initialPrompt to title when blank', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <NewRequirementModal
        open
        projects={[]}
        milestones={[]}
        defaultProjectId={null}
        onClose={onClose}
        onCreate={onCreate}
      />
    );

    const input = container.querySelector('input[required]') as HTMLInputElement;
    expect(input).not.toBeNull();
    act(() => {
      setNativeInputValue(input, '修复登录页按钮错位');
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '修复登录页按钮错位',
        workflowTier: 'lite',
        initialPrompt: '修复登录页按钮错位',
      })
    );
  });

  it('NewRequirementModal allows explicitly opting into full (规格接力) workflow', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(
      <NewRequirementModal
        open
        projects={[]}
        milestones={[]}
        defaultProjectId={null}
        onClose={() => {}}
        onCreate={onCreate}
      />
    );

    const fullBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('规格接力')
    );
    expect(fullBtn).toBeDefined();
    act(() => {
      fullBtn!.click();
    });

    const input = container.querySelector('input[required]') as HTMLInputElement;
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      setNativeInputValue(input, '重构多租户权限系统');
      setNativeInputValue(textarea, '需要支持 RBAC 与审计日志');
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '重构多租户权限系统',
        workflowTier: 'full',
        initialPrompt: '需要支持 RBAC 与审计日志',
      })
    );
  });

  it('CommandPalette offers 1-step 极速直出 creation on typed query and executes on Enter', () => {
    const onQuickCreate = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open
        onClose={onClose}
        projects={[]}
        requirements={[]}
        activeReqId={null}
        onSelectRequirement={() => {}}
        onSelectProject={() => {}}
        onNewRequirement={() => {}}
        onQuickCreateRequirement={onQuickCreate}
        onNewProject={() => {}}
        onExportReport={() => {}}
        onOpenRoles={() => {}}
        onOpenSettings={() => {}}
      />
    );

    const input = container.querySelector('input') as HTMLInputElement;
    act(() => {
      setNativeInputValue(input, '给健康检查路由增加版本字段');
    });

    expect(container.textContent).toContain('极速直出');
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(onQuickCreate).toHaveBeenCalledWith('给健康检查路由增加版本字段');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
