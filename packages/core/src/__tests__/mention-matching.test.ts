import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { matchMentionedActors } from '../state-machine/relay-rules.js';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import type { AgentRuntime, InternalRuntimeChunk } from '../types.js';

const waitFor = async (predicate: () => boolean, timeoutMs = 2000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe('explicit @actor matching (K-05)', () => {
  const actors = [
    { id: 'q', name: '前端' },
    { id: 'z', name: '前端助手' },
    { id: 'd', name: 'dev' },
    { id: 'ops', name: 'devops' },
  ];

  it('prefers the longest actor name and consumes its span', () => {
    expect(matchMentionedActors('@前端助手 请检查样式', actors).map((a) => a.id)).toEqual(['z']);
    expect(matchMentionedActors('@前端 请写样式', actors).map((a) => a.id)).toEqual(['q']);
    expect(matchMentionedActors('@前端 @前端助手 都看下', actors).map((a) => a.id)).toEqual(['q', 'z']);
  });

  it('ignores e-mail addresses and partial ASCII words', () => {
    expect(matchMentionedActors('邮件是 zhou@前端.example.com 发来的', actors)).toEqual([]);
    expect(matchMentionedActors('zhou@devops.example.com 看下', actors)).toEqual([]);
    expect(matchMentionedActors('@devops 看下', actors).map((a) => a.id)).toEqual(['ops']);
    expect(matchMentionedActors('@dev 看下', actors).map((a) => a.id)).toEqual(['d']);
  });

  it('sendHumanMessage only wakes the explicitly mentioned actor', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mention-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const started: string[] = [];
    const runtime: AgentRuntime = {
      type: 'native',
      async *run(ctx): AsyncGenerator<InternalRuntimeChunk> {
        started.push(ctx.actor.id);
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    };
    (orch as unknown as { runtimes: Map<string, AgentRuntime> }).runtimes.set('native', runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'mention-repo', repoPath: tmpDir });
      orch.createCustomAgentActor({
        name: '前端',
        avatar: 'sparkle',
        systemPrompt: 'x',
        allowedTools: ['read_file'],
      });
      const assistant = orch.createCustomAgentActor({
        name: '前端助手',
        avatar: 'sparkle',
        systemPrompt: 'x',
        allowedTools: ['read_file'],
      });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '路由升级到 2.0 架构',
        workflowTier: 'full',
        autoStartClarify: false,
      });

      await orch.sendHumanMessage({ requirementId: req.id, content: '@前端助手 请检查样式' });
      await waitFor(() => started.length > 0 && db.listAgentRuns(req.id).every((r) => r.status !== 'running'));
      expect(started).toEqual([assistant.id]);
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
