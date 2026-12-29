import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { parseFileReferenceToken } from '../AgentTraceCard';
import { desktopLabels } from '../../utils/platform';

it('uses Windows shortcuts, Explorer and a manual installer label', () => {
  const win = desktopLabels('win32');
  expect(win.search).toBe('Ctrl+K');
  expect(win.paste).toBe('Ctrl+V');
  expect(win.send).toBe('Ctrl+Enter');
  expect(win.fileManager).toBe('文件资源管理器');
  expect(win.install).toContain('Windows');
  expect(desktopLabels('darwin')).toMatchObject({ search: '⌘K', paste: '⌘V', fileManager: '访达' });
});

it('tells Windows users which shell runs their project checks', async () => {
  vi.stubGlobal('relayApi', { platform: 'win32' });
  try {
    vi.resetModules();
    const { PlaygroundWelcome } = await import('../PlaygroundWelcome');
    const markup = renderToStaticMarkup(<PlaygroundWelcome onChooseRepository={() => {}} />);
    expect(markup).toContain('cmd.exe');
    expect(markup).toContain('当前用户权限');
    const { OnboardingGuideCard } = await import('../OnboardingGuideCard');
    const guide = renderToStaticMarkup(<OnboardingGuideCard
      activeWorkspace={null} detectedRuntimes={[]} onPickWorkspace={() => {}}
      onBindCliToDev={async () => {}} onOpenModelSettings={() => {}}
      onOpenHubModal={() => {}} onOpenWorkspaceSettings={() => {}}
    />);
    expect(guide).toContain('当前用户权限');
    expect(guide).toContain('cmd.exe');
    expect(guide).not.toMatch(/Seatbelt|沙箱|10 秒/);
    expect(desktopLabels('darwin').projectCommandNotice).not.toContain('cmd.exe');
    expect(markup).not.toContain('Mac');
    // A 1024px Windows display leaves only 1008 CSS pixels inside native borders.
    expect(markup).toContain('min-[920px]:grid-cols-');
    expect(markup).toContain('min-w-0');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('preserves Windows drives, spaces and line numbers in clickable file references', () => {
  expect(parseFileReferenceToken('file:///C:/My%20Project/file.ts#L9')).toMatchObject({
    filePath: 'C:/My Project/file.ts', basename: 'file.ts', highlightRange: { start: 9, end: 9 },
  });
  expect(parseFileReferenceToken('D:\\我的 项目\\file.js:12')).toMatchObject({
    filePath: 'D:\\我的 项目\\file.js', basename: 'file.js', highlightRange: { start: 12, end: 12 },
  });
  expect(parseFileReferenceToken('ordinary sentence with test.ts')).toBeNull();
});
