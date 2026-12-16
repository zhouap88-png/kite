import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

const withHub = async (options, fn) => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0, ...options });
  try {
    const ws = await hub.orchestrator.createWorkspace({ name: 'victim', repoPath: os.tmpdir() });
    await fn(hub, `http://127.0.0.1:${hub.port}`, ws);
  } finally {
    await hub.close();
  }
};

const createBody = (ws) => JSON.stringify({ workspaceId: ws.id, title: 'csrf-created', autoStartClarify: false });

test('Q-04 binds to loopback by default', async () => {
  await withHub({}, async (hub) => {
    assert.equal(hub.server.address().address, '127.0.0.1');
  });
});

test('Q-04 rejects cross-site simple requests that would skip CORS preflight', async () => {
  await withHub({}, async (hub, base, ws) => {
    const res = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: createBody(ws),
    });
    assert.equal(res.status, 415);
    assert.equal(hub.orchestrator.listRequirements(ws.id).length, 0);
  });
});

test('Q-04 rejects unknown Origins and never answers with a wildcard CORS header', async () => {
  await withHub({}, async (hub, base, ws) => {
    const res = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: createBody(ws),
    });
    assert.equal(res.status, 403);
    assert.notEqual(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(hub.orchestrator.listRequirements(ws.id).length, 0);

    const sse = await fetch(`${base}/api/events`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(sse.status, 403);
  });
});

test('Q-04 rejects DNS-rebinding requests carrying a foreign Host header', async () => {
  await withHub({}, async (_hub, base) => {
    const http = await import('node:http');
    const status = await new Promise((resolve, reject) => {
      const url = new URL(`${base}/api/requirements`);
      http
        .get({ host: url.hostname, port: url.port, path: url.pathname, headers: { Host: `rebind.evil.example:${url.port}` } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        })
        .on('error', reject);
    });
    assert.equal(status, 403);
  });
});

test('Q-04 still serves allow-listed browser origins and non-browser clients', async () => {
  await withHub({ allowedOrigins: ['http://localhost:5173'] }, async (hub, base, ws) => {
    const res = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: createBody(ws),
    });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const cli = await fetch(`${base}/api/requirements?workspaceId=${ws.id}`);
    assert.equal(cli.status, 200);
    assert.equal((await cli.json()).length, 1);
  });
});

test('Q-05 requires a bearer token on every API route once one is configured', async () => {
  await withHub({ authToken: 's3cret-token' }, async (hub, base, ws) => {
    const anon = await fetch(`${base}/api/requirements?workspaceId=${ws.id}`);
    assert.equal(anon.status, 401);
    assert.match(anon.headers.get('www-authenticate') ?? '', /Bearer/);

    const wrong = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' },
      body: createBody(ws),
    });
    assert.equal(wrong.status, 401);
    assert.equal(hub.orchestrator.listRequirements(ws.id).length, 0);

    const ok = await fetch(`${base}/api/requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer s3cret-token' },
      body: createBody(ws),
    });
    assert.equal(ok.status, 201);

    const anonSse = await fetch(`${base}/api/events`);
    assert.equal(anonSse.status, 401);
    const controller = new AbortController();
    const sse = await fetch(`${base}/api/events?token=s3cret-token`, { signal: controller.signal });
    assert.equal(sse.status, 200);
    controller.abort();

    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.runners, undefined, 'anonymous health must not leak runner hostnames / repo paths');
  });
});

test('Q-05 keeps the zero-config local experience when no token is set', async () => {
  await withHub({ authToken: '' }, async (_hub, base, ws) => {
    assert.equal((await fetch(`${base}/api/requirements?workspaceId=${ws.id}`)).status, 200);
  });
});
