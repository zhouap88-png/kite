import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildOpenInAppArgs,
  deriveQuickChatTitle,
  RelayDatabase,
  RelayOrchestrator,
} from '../index.js';

describe('v0.3.0 core polish: Quick Chat auto-title & IDE file:line jump', () => {
  it('derives a clean semantic title from the first prompt in untitled Quick Chat', async () => {
    expect(
      deriveQuickChatTitle('@小六子 /product-agent 请帮我安装全局飞书 MCP 服务并验证连通性')
    ).toBe('请帮我安装全局飞书 MCP 服务并验证连通性');

    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const ws = db.createWorkspace({
      name: 'demo',
      repoPath: os.tmpdir(),
      defaultBranch: 'main',
    });

    const chat = await orch.createRequirement({
      workspaceId: ws.id,
      kind: 'chat',
      title: '自由对话 02:27 PM',
      initialPrompt: '',
      autoStartClarify: false,
    });
    expect(chat.title).toBe('自由对话 02:27 PM');

    await orch.sendHumanMessage({
      requirementId: chat.id,
      content: '@研发 排查一下为什么设置弹窗按 ESC 没反应',
    });

    const updated = db.getRequirement(chat.id)!;
    expect(updated.title).toBe('排查一下为什么设置弹窗按 ESC 没反应');
    await orch.interruptAllRunsAndWait();
    db.close();
  });

  it('builds IDE --reuse-window -g file:line arguments when IDE CLI binary exists inside macOS app bundle', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-ide-goto-'));
    try {
      const fakeAppsDir = path.join(tmpRoot, 'Apps');
      const cliPath = path.join(
        fakeAppsDir,
        'Cursor.app',
        'Contents',
        'Resources',
        'app',
        'bin',
        'cursor'
      );
      fs.mkdirSync(path.dirname(cliPath), { recursive: true });
      fs.writeFileSync(cliPath, '#!/bin/sh\n', { mode: 0o755 });

      const repoDir = path.join(tmpRoot, 'repo');
      const srcFile = path.join(repoDir, 'src', 'index.ts');
      fs.mkdirSync(path.dirname(srcFile), { recursive: true });
      fs.writeFileSync(srcFile, 'export const x = 1;\n', 'utf-8');

      const res = buildOpenInAppArgs('cursor', repoDir, [fakeAppsDir], 'darwin', {
        filePath: 'src/index.ts',
        line: 42,
      });
      expect(res.command).toBe(cliPath);
      expect(res.args).toEqual(['--reuse-window', '-g', `${srcFile}:42`, repoDir]);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
