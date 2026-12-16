import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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

function injectRuntime(orch: RelayOrchestrator, runtime: AgentRuntime): void {
  (orch as unknown as { runtimes: Map<string, AgentRuntime> }).runtimes.set('native', runtime);
}

describe('workflow upgrade & handoff guards (K-06)', () => {
  it('upgradeToFullWorkflow interrupts an in-flight lite run so its late handoff cannot corrupt the flow', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-upgrade-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    let started = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runtime: AgentRuntime = {
      type: 'native',
      async *run(_ctx, callbacks, signal): AsyncGenerator<InternalRuntimeChunk> {
        started += 1;
        await Promise.race([
          gate,
          new Promise<void>((resolve) => {
            if (signal.aborted) resolve();
            else signal.addEventListener('abort', () => resolve(), { once: true });
          }),
        ]);
        if (signal.aborted) return;
        await callbacks.handoffBaton({
          toRole: 'reviewer',
          toStage: 'verify',
          summary: 'done coding',
          artifacts: [],
          openRisks: [],
        });
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    };
    injectRuntime(orch, runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'upgrade-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调首页按钮文案错别字',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 修一下' });
      await waitFor(() => started === 1);

      const upgraded = orch.upgradeToFullWorkflow(req.id);
      expect(upgraded.workflowTier).toBe('full');
      expect(upgraded.stage).toBe('clarify');
      expect(upgraded.batonActorId).toBe('actor_clarifier');

      release();
      await new Promise((r) => setTimeout(r, 40));

      const after = db.getRequirement(req.id)!;
      expect(after.stage).toBe('clarify');
      expect(after.batonActorId).toBe('actor_clarifier');
      expect(after.status).toBe('idle');
      const runs = db.listAgentRuns(req.id);
      expect(runs.length).toBe(1);
      expect(runs[0].status).toBe('interrupted');
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('ignores handoff requests whose stage transition is not allowed instead of waking a mismatched next role', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-handoff-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    let started = 0;
    const runtime: AgentRuntime = {
      type: 'native',
      async *run(_ctx, callbacks, signal): AsyncGenerator<InternalRuntimeChunk> {
        started += 1;
        if (started > 3) return;
        // clarify -> verify is not a legal transition.
        await callbacks.handoffBaton({
          toRole: 'reviewer',
          toStage: 'verify',
          summary: 'jump straight to verify',
          artifacts: [],
          openRisks: [],
        });
        if (!signal.aborted) yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    };
    injectRuntime(orch, runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'handoff-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '重构支付回调状态机',
        workflowTier: 'full',
        autoStartClarify: false,
      });
      await orch.triggerBatonRun(req.id, 'actor_clarifier');
      await new Promise((r) => setTimeout(r, 30));

      const after = db.getRequirement(req.id)!;
      expect(after.stage).toBe('clarify');
      expect(after.batonActorId).toBe('actor_clarifier');
      expect(started).toBe(1);
      expect(db.listAgentRuns(req.id).length).toBe(1);
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
