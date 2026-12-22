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

  it('keeps self-initiated Hub local Free Chat / Dev results as clean assistant messages instead of purple Twin cards', async () => {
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
      title: '连通性检查',
      initialPrompt: '',
      autoStartClarify: false,
    });

    const selfMsg = orch.recordRemoteRunnerResult(chat.id, {
      actorId: 'actor_dev',
      content: '可以，现在一切正常 ✅',
      executedBy: {
        ownerActorId: 'actor_emp_1',
        ownerName: 'AI架构师',
        mode: 'dev',
        location: 'host:macbook',
      },
      twinPayload: {
        isTwin: false,
        twinOwnerName: 'AI架构师',
        twinMode: 'autopilot',
        twinIntent: 'quick_reply',
        suggestedWorkflow: 'chat_reply',
        intentReason: '自由对话在发起人本机直接执行',
        executedOnHost: 'macbook',
      },
    });
    expect((selfMsg.payload as Record<string, unknown> | null)?.isTwin).toBeUndefined();
    expect((selfMsg.payload as { executedBy?: { ownerName: string } } | null)?.executedBy?.ownerName).toBe('AI架构师');

    const realTwinMsg = orch.recordRemoteRunnerResult(chat.id, {
      actorId: 'actor_emp_2',
      content: '收到委派，已在小六子本机处理。',
      twinPayload: {
        isTwin: true,
        twinOwnerName: '小六子',
        twinMode: 'autopilot',
        twinIntent: 'task_delegate',
        suggestedWorkflow: 'code_build',
        intentReason: '同事 @小六子 委派开发任务',
        executedOnHost: 'xiaoliuzi-mac',
      },
    });
    expect((realTwinMsg.payload as Record<string, unknown> | null)?.isTwin).toBe(true);
    db.close();
  });

  it('routes non-@mention messages in Free Chat (kind=chat) back to AI dev even after an earlier @colleague handoff', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const ws = db.createWorkspace({
      name: 'demo',
      repoPath: os.tmpdir(),
      defaultBranch: 'main',
    });
    const colleague = db.upsertActor({
      id: 'actor_emp_colleague',
      kind: 'human_feishu',
      name: '小六子',
      roleKey: null,
      avatar: 'user',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: '',
      allowedTools: [],
      skillsPaths: [],
      externalId: null,
    });
    const sender = db.upsertActor({
      id: 'actor_emp_sender',
      kind: 'human_feishu',
      name: 'AI架构师',
      roleKey: null,
      avatar: 'user',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: '',
      allowedTools: [],
      skillsPaths: [],
      externalId: null,
    });

    const chat = await orch.createRequirement({
      workspaceId: ws.id,
      kind: 'chat',
      title: '你能安装skill',
      initialPrompt: '',
      autoStartClarify: false,
    });

    // Step 1: @小六子 moves baton to colleague
    await orch.sendHumanMessage({
      requirementId: chat.id,
      actorId: sender.id,
      content: `@${colleague.name} hi`,
    });
    expect(db.getRequirement(chat.id)?.batonActorId).toBe(colleague.id);

    // Step 2: Plain follow-up without @mention in Free Chat must automatically route back to actor_dev!
    await orch.sendHumanMessage({
      requirementId: chat.id,
      actorId: sender.id,
      content: '对话框里面能够直接安装skill吗',
    });
    expect(db.getRequirement(chat.id)?.batonActorId).toBe('actor_dev');
    expect(db.getRequirement(chat.id)?.status).not.toBe('waiting_human');

    await orch.interruptAllRunsAndWait();
    db.close();
  });
});
