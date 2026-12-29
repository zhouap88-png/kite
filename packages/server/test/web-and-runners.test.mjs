import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { renderWebWorkbenchHtml } from '../dist/web-ui.js';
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

test('the compiled Web Workbench checks handoff records and escapes command and diff text', async () => {
  const run = { command: 'test <input>', exitCode: 0, durationMs: 7 };
  const good = { verifiedByHarness: true, verificationRuns: [run], diffStat: 'file <one>' };
  const card = (harnessAttestation, fromStage = 'build', toStage = 'verify') => ({
    msgType: 'handoff_card', actorId: 'actor_dev', createdAt: 1,
    payload: { fromStage, toStage, harnessAttestation, summary: 'Review' },
  });
  const messages = [
    card(good),
    card({ ...good, verificationRuns: [] }),
    card({ ...good, verificationStatus: 'invalid_config', verificationRuns: [] }),
    card({ ...good, verificationRuns: [run, { ...run, exitCode: 3 }] }),
    card({ ...good, verifiedByHarness: false }),
    card({ ...good, verificationRuns: [null] }),
    card(undefined, 'clarify', 'build'),
    card(good, 'verify', 'done'),
  ];

  // Execute the shipped inline script against a small read-only DOM and API fixture.
  const requirement = { id: 'REQ-1', stage: 'verify', title: 'Review' };
  const apiData = {
    '/api/auth/info': {},
    '/api/auth/me': {},
    '/api/requirements': [requirement],
    '/api/requirements/REQ-1': { requirement, messages },
  };
  const nodes = new Map();
  const document = {
    querySelectorAll: () => [],
    getElementById(id) {
      if (!nodes.has(id)) {
        nodes.set(id, {
          classList: { add() {}, remove() {}, toggle() {} },
          querySelectorAll: () => [],
        });
      }
      return nodes.get(id);
    },
  };
  const html = renderWebWorkbenchHtml('Kite');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  runInNewContext(script, {
    document,
    localStorage: { getItem: () => null },
    EventSource: class {},
    fetch: async (url) => ({ ok: true, json: async () => apiData[url] ?? [] }),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const cards = document.getElementById('msg-stream').innerHTML.split('<div class="msg-card">').slice(1);
  assert.equal(cards.length, messages.length);
  assert.match(cards[0], /宿主实测通过/);
  assert.match(cards[1], /未验证/);
  assert.match(cards[0], /test &lt;input&gt;/);
  assert.match(cards[0], /exit 0/);
  assert.match(cards[1], /file &lt;one&gt;/);
  assert.match(cards[2], /配置错误/);
  assert.match(cards[2], /\.kite\/verify\.json/);
  assert.match(cards[3], /校验失败/);
  assert.match(cards[3], /exit 3/);
  assert.match(cards[4], /未验证/);
  assert.match(cards[5], /未验证/);
  assert.doesNotMatch(cards.slice(1).join(''), /宿主实测通过|pill-emerald/);
  assert.doesNotMatch(cards.slice(6).join(''), /未验证|配置错误|校验失败/);
  assert.doesNotMatch(cards.join(''), /<input>|<one>/);
});
