import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, AppSettings } from '@relay-space/core/shared';
import { OnboardingGuideCard, isDemoModeUnconfigured } from '../OnboardingGuideCard';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const baseSettings: AppSettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: '',
  defaultModel: 'demo-fast',
  feishuAppId: '',
  feishuAppSecret: '',
  feishuEnabled: false,
  syncServerUrl: '',
  userDisplayName: 'Gavin',
};

const devActor: Actor = {
  id: 'actor_dev',
  kind: 'agent',
  name: '研发',
  roleKey: 'dev',
  avatar: 'DV',
  runtimeType: 'native',
  modelConfig: null,
  systemPrompt: null,
  allowedTools: ['read_file', 'write_file', 'edit_file'],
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

describe('P-03 First-run 10-second OnboardingGuideCard', () => {
  it('detects unconfigured demo mode accurately and clears once API key or CLI is set', () => {
    expect(isDemoModeUnconfigured(baseSettings, [devActor], false)).toBe(true);
    expect(
      isDemoModeUnconfigured(
        { ...baseSettings, provider: 'anthropic', apiKey: 'sk-ant-123' },
        [devActor],
        false
      )
    ).toBe(false);
    expect(
      isDemoModeUnconfigured(baseSettings, [{ ...devActor, runtimeType: 'claude_code' }], false)
    ).toBe(false);
    expect(isDemoModeUnconfigured(baseSettings, [devActor], true)).toBe(false);
  });

  it('offers 1-click binding of detected local CLI and model settings navigation', async () => {
    const onBindCliToDev = vi.fn().mockResolvedValue(undefined);
    const onOpenModelSettings = vi.fn();
    const onOpenHubModal = vi.fn();
    const onPickWorkspace = vi.fn();

    await act(async () => {
      root.render(
        <OnboardingGuideCard
          activeWorkspace={{
            id: 'ws_1',
            name: 'kite-repo',
            repoPath: '/tmp/kite-repo',
            defaultBranch: 'main',
            remoteUrl: null,
            createdAt: 1,
          }}
          detectedRuntimes={[
            { type: 'native', label: '内置多模型', available: true },
            { type: 'claude_code', label: 'Claude Code CLI', available: true },
            { type: 'qoder', label: 'Qoder CN CLI', available: false },
          ]}
          onPickWorkspace={onPickWorkspace}
          onBindCliToDev={onBindCliToDev}
          onOpenModelSettings={onOpenModelSettings}
          onOpenHubModal={onOpenHubModal}
          onOpenWorkspaceSettings={() => {}}
        />
      );
    });

    expect(container.textContent).toContain('kite-repo');
    expect(container.textContent).toContain('Claude Code CLI');
    expect(container.textContent).not.toContain('Qoder CN CLI');

    const cliBtn = container.querySelector(
      '[data-testid="bind-cli-claude_code"]'
    ) as HTMLButtonElement | null;
    expect(cliBtn).not.toBeNull();
    await act(async () => {
      cliBtn!.click();
    });
    expect(onBindCliToDev).toHaveBeenCalledWith('claude_code');

    const modelBtn = container.querySelector(
      '[data-testid="open-model-settings"]'
    ) as HTMLButtonElement | null;
    expect(modelBtn).not.toBeNull();
    await act(async () => {
      modelBtn!.click();
    });
    expect(onOpenModelSettings).toHaveBeenCalled();
  });
});
