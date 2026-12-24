import os from 'node:os';
import { describe, expect, it } from 'vitest';
import {
  RelayDatabase,
  RelayOrchestrator,
  type AgentRuntime,
  type InternalRuntimeChunk,
  type RuntimeEvent,
} from '../index.js';

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('v0.3.4 Chronological Multi-Segment Turn Ordering (Reply -> Process -> Conclusion)', () => {
  it('flushes pre-tool opening text BEFORE tool_trace in local executeBatonRun and saves conclusion text AFTER', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const events: RuntimeEvent[] = [];
    orch.onEvent((ev) => events.push(ev));

    const fakeRuntime: AgentRuntime = {
      type: 'native',
      async *run(): AsyncGenerator<InternalRuntimeChunk> {
        yield { type: 'text_delta', text: '我先查一下 registry 里与飞书相关的 Skill。' };
        yield {
          type: 'tool_call',
          callId: 'c_1',
          toolName: 'run_command',
          args: { command: 'skillhub search feishu' },
        };
        yield {
          type: 'tool_result',
          callId: 'c_1',
          toolName: 'run_command',
          result: { ok: true, exitCode: 0, stdout: 'feishu-sync' },
        };
        yield { type: 'text_delta', text: '已为你安装好 `feishu-sync` 技能。' };
      },
    };
    orch.registerRuntime(fakeRuntime);

    try {
      const ws = db.createWorkspace({
        name: 'demo',
        repoPath: os.tmpdir(),
        defaultBranch: 'main',
      });
      const chat = await orch.createRequirement({
        workspaceId: ws.id,
        kind: 'chat',
        title: '安装技能',
        initialPrompt: '',
        autoStartClarify: false,
      });

      await orch.sendHumanMessage({
        requirementId: chat.id,
        content: '安装一个飞书的',
      });
      await waitFor(() => db.getRequirement(chat.id)?.status === 'idle');

      const msgs = db.listMessages(chat.id);
      expect(msgs.map((m) => ({ type: m.msgType, text: m.content }))).toEqual([
        { type: 'text', text: '安装一个飞书的' },
        { type: 'text', text: '我先查一下 registry 里与飞书相关的 Skill。' },
        { type: 'tool_trace', text: '调用工具 run_command' },
        { type: 'text', text: '已为你安装好 `feishu-sync` 技能。' },
      ]);

      // Live event stream must emit message_created(pre-tool text) strictly before tool_call
      const preMsgIdx = events.findIndex(
        (e) =>
          e.type === 'message_created' &&
          e.message.content === '我先查一下 registry 里与飞书相关的 Skill。'
      );
      const toolCallIdx = events.findIndex((e) => e.type === 'tool_call' && e.callId === 'c_1');
      expect(preMsgIdx).toBeGreaterThan(-1);
      expect(toolCallIdx).toBeGreaterThan(preMsgIdx);
    } finally {
      db.close();
    }
  });

  it('preserves chronological Reply -> Process -> Conclusion in Hub Remote Dispatch without duplicating pre-tool text', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    orch.setExecutionLocation('hub');

    try {
      const owner = db.upsertActor({
        id: 'actor_emp_arch_1',
        name: 'AI架构师',
        kind: 'human_feishu',
        roleKey: null,
        avatar: 'arch',
        runtimeType: 'native',
        modelConfig: null,
        systemPrompt: null,
        allowedTools: [],
        skillsPaths: [],
        externalId: 'arch@fosun.com',
      });
      db.createHubUser({
        email: 'arch@fosun.com',
        name: 'AI架构师',
        roleTitle: '架构师',
        passwordHash: 'x',
        actorId: owner.id,
      });
      orch.setActorPresence(owner.id, 'online');

      const ws = db.createWorkspace({
        name: 'hub-ws',
        repoPath: os.tmpdir(),
        defaultBranch: 'main',
      });
      const chat = await orch.createRequirement({
        workspaceId: ws.id,
        kind: 'chat',
        title: '飞书技能',
        initialPrompt: '',
        autoStartClarify: false,
      });

      await orch.sendHumanMessage({
        requirementId: chat.id,
        actorId: owner.id,
        content: '安装一个飞书的',
      });
      await waitFor(
        () => db.listRemoteDispatches({ requirementId: chat.id })[0]?.status === 'running'
      );

      const dispatch = db.listRemoteDispatches({ requirementId: chat.id })[0]!;

      // Stream remote events: opening text -> tool_call -> tool_result -> conclusion text
      orch.recordRemoteRunEvents(dispatch.id, [
        { type: 'text_delta', text: '我先查一下 registry 里与飞书相关的 Skill。' },
        {
          type: 'tool_call',
          callId: 'rc_1',
          toolName: 'run_command',
          args: { command: 'skillhub search feishu' },
        },
        {
          type: 'tool_result',
          callId: 'rc_1',
          toolName: 'run_command',
          result: { ok: true, exitCode: 0, stdout: 'feishu-sync' },
        },
        { type: 'text_delta', text: '已成功安装 `feishu-sync`。' },
      ]);

      // Even if a legacy runner sends full concatenated text, Hub strips the already-flushed prefix!
      orch.recordRemoteRunnerResult(chat.id, {
        actorId: owner.id,
        dispatchId: dispatch.id,
        content: '我先查一下 registry 里与飞书相关的 Skill。已成功安装 `feishu-sync`。',
        twinPayload: {
          isTwin: false,
          twinOwnerName: 'AI架构师',
          twinMode: 'autopilot',
          twinIntent: 'quick_reply',
          suggestedWorkflow: 'chat_reply',
          intentReason: '自由对话在发起人本机直接执行',
        },
      });

      const msgs = db.listMessages(chat.id);
      expect(msgs.map((m) => ({ type: m.msgType, text: m.content }))).toEqual([
        { type: 'text', text: '安装一个飞书的' },
        { type: 'text', text: '我先查一下 registry 里与飞书相关的 Skill。' },
        { type: 'tool_trace', text: '调用工具 run_command' },
        { type: 'text', text: '已成功安装 `feishu-sync`。' },
      ]);
    } finally {
      db.close();
    }
  });
});
