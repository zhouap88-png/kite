import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

test('U-14 serves zero-install Web Workbench at GET / and allows same-origin API calls while blocking foreign Origins', async () => {
  const hub = await createKiteSyncServer({
    dbPath: null,
    port: 0,
    companyName: 'Fosun Web Hub',
  });
  const base = `http://127.0.0.1:${hub.port}`;
  try {
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get('content-type') ?? '', /text\/html/);
    const html = await htmlRes.text();
    assert.ok(html.includes('Fosun Web Hub'));
    assert.ok(html.includes('/api/events'));
    assert.ok(html.includes('/api/requirements'));

    const appRes = await fetch(`${base}/app`);
    assert.equal(appRes.status, 200);

    const ws = await hub.orchestrator.createWorkspace({ name: 'web-ws', repoPath: os.tmpdir() });

    // Same-origin browser POST from GET / workbench succeeds
    const sameOriginRes = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
      },
      body: JSON.stringify({
        workspaceId: ws.id,
        title: '来自网页工作台的需求',
        workflowTier: 'lite',
        autoStartClarify: false,
      }),
    });
    assert.equal(sameOriginRes.status, 201);

    // Foreign Origin is still strictly rejected with 403
    const foreignRes = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://attacker.example',
      },
      body: JSON.stringify({
        workspaceId: ws.id,
        title: '跨站伪造需求',
        autoStartClarify: false,
      }),
    });
    assert.equal(foreignRes.status, 403);
    assert.equal(hub.orchestrator.listRequirements(ws.id).length, 1);
  } finally {
    await hub.close();
  }
});

test('U-14 (GAP-04) prunes expired Runner registrations past runnerTtlMs while keeping fresh heartbeats', async () => {
  const hub = await createKiteSyncServer({
    dbPath: null,
    port: 0,
    runnerTtlMs: 80,
  });
  const base = `http://127.0.0.1:${hub.port}`;
  try {
    const r1 = await fetch(`${base}/api/runners/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runnerId: 'runner-stale',
        hostname: 'mac-mini-01',
        runtimes: ['native', 'claude_code'],
      }),
    });
    assert.equal(r1.status, 200);

    const health1 = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health1.runners.length, 1);
    assert.equal(health1.runners[0].runnerId, 'runner-stale');

    await new Promise((r) => setTimeout(r, 110));

    // Register a fresh runner after the first one expired
    await fetch(`${base}/api/runners/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runnerId: 'runner-fresh',
        hostname: 'mac-studio-02',
        runtimes: ['native'],
      }),
    });

    const health2 = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health2.runners.length, 1);
    assert.equal(health2.runners[0].runnerId, 'runner-fresh');

    const runnersList = await (await fetch(`${base}/api/runners`)).json();
    assert.equal(runnersList.length, 1);
    assert.equal(runnersList[0].runnerId, 'runner-fresh');
  } finally {
    await hub.close();
  }
});
