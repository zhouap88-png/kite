import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings, Actor } from '@relay-space/core/shared';
import { ComposerControls } from '../ComposerControls';
import { CommandPalette } from '../CommandPalette';
import { NewRequirementModal, RolesManagerModal } from '../Modals';
import { OnboardingGuideCard, isDemoModeUnconfigured } from '../OnboardingGuideCard';
import { SettingsView } from '../SettingsView';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const defaults: AppSettings = {
  provider: 'demo', apiKey: '', baseUrl: '', defaultModel: 'demo-fast',
  feishuAppId: '', feishuAppSecret: '', feishuEnabled: false, syncServerUrl: '',
  userDisplayName: 'Demo',
};
const dev: Actor = {
  id: 'actor_dev', kind: 'agent', name: '研发', roleKey: 'dev', avatar: 'DV',
  runtimeType: 'codex', modelConfig: null, systemPrompt: null, allowedTools: [],
  skillsPaths: [], externalId: null,
};
const native: Actor = { ...dev, runtimeType: 'native' };
const custom: Actor = {
  ...native, name: '评审', roleKey: 'reviewer', id: 'review',
  modelConfig: { provider: 'anthropic', model: 'private-model', apiKey: 'private-key' },
};

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  vi.stubGlobal('relayApi', {});
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

const show = (ui: React.ReactElement) => act(() => root.render(ui));
const notice = () => el.querySelector<HTMLElement>('[data-testid="role-runtime-notice"]');
const controls = (actors: Actor[], settings = defaults, open = vi.fn()) => (
  <ComposerControls settings={settings} actors={actors} onOpenRoles={open}
    onUpdateSettings={vi.fn()} onOpenFullSettings={vi.fn()} />
);

describe('Role engine visibility before starting work', () => {
  it('shows the assigned CLI and potential cost next to the composer even with Demo selected', () => {
    const open = vi.fn();
    show(controls([dev], defaults, open));
    expect(notice()?.textContent).toContain('研发 → Codex CLI');
    expect(notice()?.textContent).toContain('消耗额度');
    expect(el.textContent).toContain('内置 Demo');
    act(() => notice()!.querySelector('button')!.click());
    expect(open).toHaveBeenCalledOnce();
    show(controls([{ ...dev, runtimeType: 'claude_code' }]));
    expect(notice()?.textContent).toContain('研发 → Claude Code CLI');
    expect(el.textContent).not.toContain('Codex CLI');
    show(controls([native]));
    expect(notice()).toBeNull();
    expect(el.textContent).toContain('Demo 模式');
  });

  it('shows independent model overrides and ACP clients without exposing secrets or listing humans', () => {
    expect(isDemoModeUnconfigured(defaults, [custom], false)).toBe(false);
    show(controls([{ ...dev, kind: 'human_local' }, { ...dev, runtimeType: 'acp' }, custom]));
    expect(notice()?.textContent).toContain('研发 → ACP');
    expect(notice()?.getAttribute('title')).toContain('评审 → 角色模型');
    expect(el.innerHTML).not.toMatch(/private-(?:key|model)|Codex CLI/);
    show(controls([{ ...custom, modelConfig: { provider: 'demo', model: 'demo-fast' } }]));
    expect(notice()).toBeNull();
  });

  it('respects the active profile used by the native runtime even if demo is the fallback', () => {
    const settings: AppSettings = {
      ...defaults, activeModelProfileId: 'chosen',
      modelProfiles: [{ id: 'chosen', name: 'Testing', provider: 'openai',
        modelId: 'test', apiKey: 'private-key', baseUrl: '' }],
    };
    show(controls([dev], settings));
    expect(el.textContent).toContain('Testing');
    expect(el.textContent).not.toContain('Demo');
    expect(el.innerHTML).not.toContain('private-key');
    expect(notice()?.textContent).toContain('Codex CLI');
  });

  it('displays the binding before both quick creation and submitting a new task', () => {
    show(<CommandPalette open projects={[]} requirements={[]} actors={[dev]} activeReqId={null}
      onSelectRequirement={vi.fn()} onSelectProject={vi.fn()} onNewRequirement={vi.fn()}
      onQuickCreateRequirement={vi.fn()} onClose={vi.fn()} onNewProject={vi.fn()}
      onExportReport={vi.fn()} onOpenRoles={vi.fn()} onOpenSettings={vi.fn()} />);
    const input = el.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'fix');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(notice()?.textContent).toContain('研发 → Codex CLI');
    show(<NewRequirementModal open projects={[]} actors={[dev]} milestones={[]}
      defaultProjectId={null} onClose={vi.fn()} onCreate={vi.fn()} />);
    expect(notice()?.textContent).toContain('研发 → Codex CLI');
    expect(notice()?.textContent).toContain('发送');
  });

  it('explains the scope of Demo in settings and the impact of binding a CLI during onboarding', () => {
    show(<SettingsView settings={defaults} actors={[dev]} activeWorkspace={null}
      initialTab="models" onSave={vi.fn()} onOpenRolesModal={vi.fn()} onBack={vi.fn()} />);
    expect(el.textContent).not.toContain('不消耗任何 API 额度');
    expect(notice()?.textContent).toContain('研发 → Codex CLI');
    expect(el.textContent).toContain('单独绑定');
    show(<OnboardingGuideCard activeWorkspace={null}
      detectedRuntimes={[{ type: 'codex', available: true, label: 'Codex CLI' }]}
      onPickWorkspace={vi.fn()} onBindCliToDev={vi.fn()} onOpenModelSettings={vi.fn()}
      onOpenHubModal={vi.fn()} onOpenWorkspaceSettings={vi.fn()} />);
    expect(el.textContent).toContain('所有任务');
    expect(el.textContent).toContain('消耗额度');
  });
});

it('lets a role revoke installation tools separately from calling an existing MCP service', async () => {
  vi.stubGlobal('relayApi', {
    detectRuntimes: async () => [{ type: 'native', label: 'Kite 内置原生 Runtime', available: true }],
  });
  const onUpdate = vi.fn(async () => {});
  const actor = { ...native, allowedTools: ['read_file', 'upsert_skill', 'upsert_mcp_server', 'mcp'] };
  await act(async () => {
    root.render(<RolesManagerModal open actors={[actor]} onClose={vi.fn()} onUpdate={onUpdate}
      onCreate={vi.fn()} onDelete={vi.fn()} />);
  });
  const button = (label: string) => {
    const item = Array.from(el.querySelectorAll('button')).find(b => b.textContent?.trim() === label);
    expect(item, label).toBeDefined();
    return item!;
  };
  for (const label of ['配置 Skill', '配置 MCP 服务']) {
    const control = button(label);
    expect(control.getAttribute('aria-pressed')).toBe('true');
    act(() => control.click());
    expect(control.getAttribute('aria-pressed')).toBe('false');
  }
  expect(button('外部 MCP 工具').getAttribute('aria-pressed')).toBe('true');
  await act(async () => button('保存角色').click());
  expect(onUpdate).toHaveBeenCalledWith('actor_dev', expect.objectContaining({ allowedTools: ['read_file', 'mcp'] }));
});
