import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

describe('NativeRuntime stream failure handling (K-01)', () => {
  it('marks the run failed and surfaces the provider error when fullStream emits an error part', async () => {
    let requests = 0;
    const server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        requests += 1;
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: { message: 'Incorrect API key provided', type: 'invalid_request_error' },
          })
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-stream-err-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      orch.saveSettings({
        provider: 'openai',
        apiKey: 'sk-invalid',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        defaultModel: 'gpt-4o-mini',
      });
      const ws = await orch.createWorkspace({ name: 'err-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '修复登录按钮文案错别字',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      const run = await orch.triggerBatonRun(req.id, 'actor_dev');
      const detail = orch.getRequirementDetail(req.id);

      expect(requests).toBeGreaterThanOrEqual(1);
      expect(run?.status).toBe('failed');
      expect(run?.errorMessage).toContain('Incorrect API key');
      expect(detail.requirement.status).toBe('blocked');
      expect(
        detail.messages.some(
          (m) =>
            m.msgType === 'text' && m.content.includes('执行出错') && m.content.includes('Incorrect API key')
        )
      ).toBe(true);
    } finally {
      db.close();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
