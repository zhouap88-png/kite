import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

test('Q-07 closing the hub with an in-flight agent run does not crash the process', async () => {
  const failures = [];
  const record = (err) => failures.push(err instanceof Error ? err.message : String(err));
  process.on('unhandledRejection', record);
  process.on('uncaughtException', record);
  try {
    for (let i = 0; i < 3; i += 1) {
      const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
      const base = `http://127.0.0.1:${hub.port}`;
      const ws = await hub.orchestrator.createWorkspace({ name: 'repo', repoPath: os.tmpdir() });
      const created = await fetch(`${base}/api/requirements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: ws.id, title: '微调按钮颜色', autoStartClarify: false }),
      });
      const { id } = await created.json();
      const sent = await fetch(`${base}/api/requirements/${id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: '@研发 开始吧' }),
      });
      assert.equal(sent.status, 201);
      await hub.close();
    }
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(failures, []);
  } finally {
    process.off('unhandledRejection', record);
    process.off('uncaughtException', record);
  }
});
