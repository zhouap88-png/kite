import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RelayDatabase,
  RelayOrchestrator,
  parseSlashModeCommand,
  type AgentRuntime,
  type InternalRuntimeChunk,
} from '../index.js';

const waitFor = async (predicate: () => boolean, timeoutMs = 2000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('P-05 Work Mode routing & zero-@mention natural follow-up', () => {
  it('parses leading slash mode commands (/编码, /方案, /澄清, /评审)', () => {
    expect(parseSlashModeCommand('/编码 把按钮改成圆角')).toEqual({
      mode: 'dev',
      strippedText: '把按钮改成圆角',
    });
    expect(parseSlashModeCommand('/评审 检查是否有 SQL 注入')).toEqual({
      mode: 'reviewer',
      strippedText: '检查是否有 SQL 注入',
    });
    expect(parseSlashModeCommand('/my-custom-skill foo')).toBeNull();
  });

  it('auto-routes plain messages without @mention even when batonActorId is human or stage is done, and honors preferredMode', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-workmode-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const executedActorIds: string[] = [];

    const mockRuntime: AgentRuntime = {
      type: 'native',
      async *run(ctx): AsyncGenerator<InternalRuntimeChunk> {
        executedActorIds.push(ctx.actor.id);
        yield { type: 'text_delta', text: `mode=${ctx.actor.id}` };
        yield { type: 'usage', inputTokens: 10, outputTokens: 5 };
      },
    };
    orch.registerRuntime(mockRuntime);

    try {
      const ws = await orch.createWorkspace({ name: 'mode-ws', repoPath: dir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '免艾特自然对话路由测试',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      // Simulate requirement stuck with human baton (or after gate / done)
      db.updateRequirement(req.id, {
        batonActorId: 'actor_human_local',
        status: 'waiting_human',
      });

      // Plain message WITHOUT @研发 must still wake actor_dev!
      await orch.sendHumanMessage({
        requirementId: req.id,
        content: '把顶部间距调小 4px',
      });
      await waitFor(
        () => executedActorIds.length === 1 && db.listAgentRuns(req.id).every((r) => r.status !== 'running')
      );
      expect(executedActorIds).toEqual(['actor_dev']);

      // Explicit preferredMode from Composer Work Mode selector routes to reviewer without @评审
      await orch.sendHumanMessage({
        requirementId: req.id,
        content: '帮我审查一下刚才的改动',
        preferredMode: 'reviewer',
      });
      await waitFor(
        () => executedActorIds.length === 2 && db.listAgentRuns(req.id).every((r) => r.status !== 'running')
      );
      expect(executedActorIds).toEqual(['actor_dev', 'actor_reviewer']);
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
