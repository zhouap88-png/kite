import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

test('kite-server supports ephemeral port, REST sync, runner registration, and SSE presence', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    assert.ok(hub.port > 0, `expected ephemeral port > 0, got ${hub.port}`);
    const base = `http://127.0.0.1:${hub.port}`;

    // 1. Health & Runner registration
    const regRes = await fetch(`${base}/api/runners/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runnerId: 'runner-mac-1',
        hostname: 'gavin-mac',
        repoPaths: ['/tmp/demo'],
        runtimes: ['native', 'claude_code'],
      }),
    });
    assert.equal(regRes.status, 200);

    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.runners.length, 1);
    assert.equal(health.runners[0].runnerId, 'runner-mac-1');

    // 2. Workspace + Project + Requirement + Spec round-trip
    const ws = await hub.orchestrator.createWorkspace({ name: 'sync-repo', repoPath: os.tmpdir() });
    const projRes = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: ws.id, name: 'Team Sync Project' }),
    });
    assert.equal(projRes.status, 201);
    const proj = await projRes.json();

    const reqRes = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: ws.id,
        projectId: proj.id,
        title: '多端同步需求验证',
        autoStartClarify: false,
      }),
    });
    assert.equal(reqRes.status, 201);
    const createdReq = await reqRes.json();

    const specRes = await fetch(`${base}/api/requirements/${createdReq.id}/spec`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contentMd: '# Synced Spec',
        acChecklist: [{ id: 'AC-1', text: 'Synced', status: 'passed' }],
      }),
    });
    assert.equal(specRes.status, 201);

    const detail = await (await fetch(`${base}/api/requirements/${createdReq.id}`)).json();
    assert.equal(detail.specs.length, 1);
    assert.equal(detail.specs[0].contentMd, '# Synced Spec');

    // 3. SSE Presence check for a human teammate
    const pm = hub.orchestrator.createCustomAgentActor({
      name: '远程PM',
      kind: 'human_feishu',
      avatar: 'compass',
      systemPrompt: '',
      allowedTools: [],
    });
    const controller = new AbortController();
    const sseRes = await fetch(`${base}/api/events?actorId=${pm.id}`, {
      signal: controller.signal,
    });
    assert.equal(sseRes.status, 200);
    const presence = await (await fetch(`${base}/api/presence`)).json();
    const pmPresence = presence.find((p) => p.actorId === pm.id);
    assert.equal(pmPresence?.presence, 'online');
    controller.abort();
  } finally {
    await hub.close();
  }
});
