import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';

const waitFor = async (predicate: () => boolean, timeoutMs = 4000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('H1-1 MCP connection errors are surfaced in workflow logs', () => {
  it('writes a [MCP] log entry instead of silently swallowing connection failures', async () => {
    let requests = 0;
    const server = http.createServer((req, res) => {
      requests += 1;
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        const chunk = (choices: unknown, usage?: unknown) =>
          `data: ${JSON.stringify({
            id: 'chatcmpl-1',
            object: 'chat.completion.chunk',
            created: 1700000000,
            model: 'gpt-4o-mini',
            choices,
            ...(usage ? { usage } : {}),
          })}\n\n`;
        res.write(
          chunk([{ index: 0, delta: { role: 'assistant', content: '完成' }, finish_reason: null }])
        );
        res.write(
          chunk([{ index: 0, delta: {}, finish_reason: 'stop' }], {
            prompt_tokens: 10,
            completion_tokens: 5,
            total_tokens: 15,
          })
        );
        res.write('data: [DONE]\n\n');
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-notice-'));
    fs.mkdirSync(path.join(tmpDir, '.kite'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, '.kite', 'mcp.json'),
      JSON.stringify({
        mcpServers: { broken: { command: '/definitely/not/existing/kite-mcp-server' } },
      }),
      'utf-8'
    );
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      orch.saveSettings({
        provider: 'openai_compatible',
        apiKey: 'sk-test',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        defaultModel: 'gpt-4o-mini',
      });
      const ws = await orch.createWorkspace({ name: 'mcp-notice-repo', repoPath: tmpDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调首页按钮文案错别字',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      await orch.sendHumanMessage({ requirementId: req.id, content: '@研发 改一下' });
      await waitFor(() => {
        const runs = db.listAgentRuns(req.id);
        return runs.length > 0 && runs.every((r) => r.status !== 'running');
      });
      const detail = orch.getRequirementDetail(req.id);
      const mcpLog = detail.logs.find((l) => l.tag === '[MCP]');
      expect(mcpLog).toBeDefined();
      expect(mcpLog!.text).toContain('broken');
      expect(mcpLog!.text).toContain('未启用');
      expect(requests).toBeGreaterThanOrEqual(1);
    } finally {
      await orch.interruptAllRunsAndWait();
      db.close();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
