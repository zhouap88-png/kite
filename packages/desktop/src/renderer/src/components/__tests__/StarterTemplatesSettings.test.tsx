import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsView } from '../SettingsView';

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

describe('U-15 SettingsView Workspace .kite/ Starter Templates', () => {
  it('loads starter templates in Workspace tab and triggers applyStarterTemplate on click', async () => {
    const listStarterTemplates = vi.fn().mockResolvedValue([
      {
        id: 'fullstack-ts',
        name: 'TypeScript / React 全栈规范套件',
        badge: 'TS / Node',
        description: '自动配置类型检查与单测宿主门禁、TDD 修复技能与只读安全审计子智能体。',
        files: ['.kite/verify.json', '.kite/skills/tdd-bugfix/SKILL.md', '.kite/agents/security-auditor.md'],
      },
    ]);
    const applyStarterTemplate = vi.fn().mockResolvedValue({
      ok: true,
      templateId: 'fullstack-ts',
      writtenFiles: ['.kite/verify.json', '.kite/skills/tdd-bugfix/SKILL.md'],
      skippedFiles: [],
      message: '已初始化 2 个 .kite/ 工程规范文件',
    });

    (window as unknown as { relayApi: Record<string, unknown> }).relayApi = {
      listStarterTemplates,
      applyStarterTemplate,
      listWorkspaceSkills: vi.fn().mockResolvedValue([]),
      listWorkspaceMcpConfigs: vi.fn().mockResolvedValue([]),
    };

    await act(async () => {
      root.render(
        <SettingsView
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
          actors={[]}
          activeWorkspace={{
            id: 'ws_1',
            name: 'kite-app',
            repoPath: '/tmp/kite-app',
            defaultBranch: 'main',
            remoteUrl: null,
            createdAt: Date.now(),
          }}
          initialTab="workspace"
          onSave={async () => {}}
          onOpenRolesModal={() => {}}
          onBack={() => {}}
        />
      );
    });

    expect(container.textContent).toContain('TypeScript / React 全栈规范套件');

    const applyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('一键写入当前仓库')
    );
    expect(applyBtn).toBeDefined();

    await act(async () => {
      applyBtn!.click();
    });

    expect(applyStarterTemplate).toHaveBeenCalledWith({
      workspaceId: 'ws_1',
      templateId: 'fullstack-ts',
    });
  });
});
