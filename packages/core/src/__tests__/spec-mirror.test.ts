import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import type { AgentRuntime, InternalRuntimeChunk } from '../types.js';

describe('Living Spec disk mirror on AC updates (K-04)', () => {
  it('rewrites .kite/specs/<REQ>.md when an agent checks an AC item', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mirror-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    const runtime: AgentRuntime = {
      type: 'native',
      async *run(_ctx, callbacks): AsyncGenerator<InternalRuntimeChunk> {
        await callbacks.checkAcItem({ acId: 'AC-1', status: 'passed', evidence: '12 passed' });
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    };
    (orch as unknown as { runtimes: Map<string, AgentRuntime> }).runtimes.set('native', runtime);
    try {
      const ws = await orch.createWorkspace({ name: 'mirror-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '重构支付回调状态机',
        autoStartClarify: false,
      });
      orch.saveHumanSpecEdit({
        requirementId: req.id,
        contentMd: '# 镜像测试',
        acChecklist: [{ id: 'AC-1', text: '接口幂等', status: 'todo' }],
      });
      const diskFile = path.join(tmpDir, '.kite', 'specs', `${req.id}.md`);
      expect(fs.readFileSync(diskFile, 'utf-8')).toContain('- [ ] **AC-1**');

      await orch.triggerBatonRun(req.id, 'actor_reviewer');

      const disk = fs.readFileSync(diskFile, 'utf-8');
      expect(db.getLatestSpec(req.id)?.acChecklist[0]).toMatchObject({
        status: 'passed',
        evidence: '12 passed',
      });
      expect(disk).toContain('- [x] **AC-1**');
      expect(disk).toContain('12 passed');
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
