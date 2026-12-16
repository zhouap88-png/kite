import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import type { AgentRuntime, InternalRuntimeChunk } from '../types.js';

function injectRuntime(orch: RelayOrchestrator, runtime: AgentRuntime): void {
  (orch as unknown as { runtimes: Map<string, AgentRuntime> }).runtimes.set('native', runtime);
}

function controllersOf(orch: RelayOrchestrator): Map<string, AbortController> {
  return (orch as unknown as { activeControllers: Map<string, AbortController> })
    .activeControllers;
}

const waitFor = async (predicate: () => boolean, timeoutMs = 2000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe('run ownership across interrupt + restart (K-02)', () => {
  it('an interrupted run must not clear the controller or status of the run that replaced it', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-own-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    let started = 0;
    let releaseOld: () => void = () => {};
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    const runtime: AgentRuntime = {
      type: 'native',
      async *run(_ctx, _callbacks, signal): AsyncGenerator<InternalRuntimeChunk> {
        started += 1;
        if (started === 1) {
          await Promise.race([oldGate, new Promise((r) => setTimeout(r, 500))]);
          if (signal.aborted) return;
          yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
        } else {
          await new Promise<void>((resolve) => {
            if (signal.aborted) return resolve();
            const timer = setTimeout(resolve, 500);
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true }
            );
          });
          return;
        }
      },
    };
    injectRuntime(orch, runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'own-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调首页按钮文案错别字',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 第一轮' });
      await waitFor(() => started === 1);
      await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 第二轮' });
      await waitFor(() => started === 2);

      // The old (interrupted) run now unwinds after its replacement has already started.
      releaseOld();
      await new Promise((r) => setTimeout(r, 30));

      const lockKey = `${req.id}:actor_dev`;
      expect(controllersOf(orch).has(lockKey)).toBe(true);
      expect(db.getRequirement(req.id)?.status).toBe('running');
      expect(orch.interruptRun(req.id)).toBe(true);
      await orch.interruptAllRunsAndWait();
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('escalation gate waiting_human is not overwritten when the interrupted run unwinds', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-own-esc-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    let started = 0;
    let releaseOld: () => void = () => {};
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    const runtime: AgentRuntime = {
      type: 'native',
      async *run(_ctx, _callbacks, signal): AsyncGenerator<InternalRuntimeChunk> {
        started += 1;
        await Promise.race([oldGate, new Promise((r) => setTimeout(r, 500))]);
        if (signal.aborted) return;
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    };
    injectRuntime(orch, runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'esc-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '高复杂度状态机重构',
        autoStartClarify: false,
      });
      const sub = db.createSubtask({
        requirementId: req.id,
        prefix: 'BE',
        type: 'dev',
        title: '核心状态转移逻辑',
      });
      orch.transitionSubtaskWithGuard(req.id, sub.id, 'in_review', 'r1');
      orch.transitionSubtaskWithGuard(req.id, sub.id, 'rework', 'fix 1');
      orch.transitionSubtaskWithGuard(req.id, sub.id, 'in_review', 'r2');
      orch.transitionSubtaskWithGuard(req.id, sub.id, 'rework', 'fix 2');
      orch.transitionSubtaskWithGuard(req.id, sub.id, 'in_review', 'r3');

      await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 再修一版' });
      await waitFor(() => started === 1);

      const res = orch.transitionSubtaskWithGuard(req.id, sub.id, 'rework', 'still failing');
      expect(res.escalated).toBe(true);
      releaseOld();
      await new Promise((r) => setTimeout(r, 30));

      expect(db.getRequirement(req.id)?.status).toBe('waiting_human');
      await orch.interruptAllRunsAndWait();
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
