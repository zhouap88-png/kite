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

test('dbPath: null stays isolated in-memory even when KITE_DATABASE_URL is set, and POST /api/workspaces deduplicates same Git remote across colleagues', async () => {
  const prevDbUrl = process.env.KITE_DATABASE_URL;
  process.env.KITE_DATABASE_URL = 'postgres://invalid-host-do-not-connect:5432/pollute';
  let hub;
  try {
    hub = await createKiteSyncServer({
      dbPath: null,
      port: 0,
      companyName: 'Fosun AI Studio',
    });
    assert.equal(hub.storageEngine, 'sqlite');
    const base = `http://127.0.0.1:${hub.port}`;

    const ws1Res = await fetch(`${base}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Fosun AI Studio',
        repoPath: '/Users/gavin/Documents/Fosun-AI/kite',
        remoteUrl: 'https://github.com/zhouap88-png/kite.git',
      }),
    });
    assert.equal(ws1Res.status, 201);
    const ws1 = await ws1Res.json();

    const ws2Res = await fetch(`${base}/api/workspaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'kite',
        repoPath: '/Users/xiaoliu/Code/kite',
        remoteUrl: 'git@github.com:zhouap88-png/kite.git',
      }),
    });
    assert.equal(ws2Res.status, 200);
    const ws2 = await ws2Res.json();
    assert.equal(ws2.id, ws1.id);
    // Auto-seeded company placeholder name upgrades cleanly to the real repository folder name
    assert.equal(ws2.name, 'kite');
  } finally {
    if (prevDbUrl === undefined) delete process.env.KITE_DATABASE_URL;
    else process.env.KITE_DATABASE_URL = prevDbUrl;
    if (hub) await hub.close();
  }
});

test('POST /api/requirements/:id/fork clones conversation up to upToMessageId and preserves Spec', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    const base = `http://127.0.0.1:${hub.port}`;
    const ws = await hub.orchestrator.createWorkspace({ name: 'fork-repo', repoPath: os.tmpdir() });
    const src = await hub.orchestrator.createRequirement({
      workspaceId: ws.id,
      title: '自由对话 04:13 PM',
      kind: 'chat',
      autoStartClarify: false,
    });
    // Switch to non-demo without key or insert via orchestrator.db so sendHumanMessage doesn't auto-run demo
    const m1 = hub.orchestrator.db.createMessage({
      requirementId: src.id,
      actorId: 'actor_human_local',
      msgType: 'text',
      content: 'Turn 1',
      createdAt: 100,
    });
    const m2 = hub.orchestrator.db.createMessage({
      requirementId: src.id,
      actorId: 'actor_arch',
      msgType: 'text',
      content: 'Turn 2',
      createdAt: 200,
    });
    hub.orchestrator.db.createMessage({
      requirementId: src.id,
      actorId: 'actor_dev',
      msgType: 'text',
      content: 'Turn 3 (discarded after fork)',
      createdAt: 300,
    });
    await fetch(`${base}/api/requirements/${src.id}/spec`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contentMd: '# Forked Spec',
        acChecklist: [{ id: 'AC-1', text: 'Keep spec', status: 'todo' }],
      }),
    });

    const badRes = await fetch(`${base}/api/requirements/${src.id}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upToMessageId: 'msg_nonexistent', mode: 'context_only' }),
    });
    assert.equal(badRes.status, 400);

    const forkRes = await fetch(`${base}/api/requirements/${src.id}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upToMessageId: m2.id, mode: 'context_only' }),
    });
    assert.equal(forkRes.status, 201);
    const forked = await forkRes.json();
    assert.equal(forked.forkedFromId, src.id);
    assert.equal(forked.forkedFromMessageId, m2.id);

    const detail = await (await fetch(`${base}/api/requirements/${forked.id}`)).json();
    assert.deepEqual(
      detail.messages.map((m) => m.content),
      [m1.content, m2.content]
    );
    assert.equal(detail.specs[0].contentMd, '# Forked Spec');
  } finally {
    await hub.close();
  }
});
