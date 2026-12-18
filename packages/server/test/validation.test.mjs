import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

const post = (url, body) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

test('Q-06 maps client mistakes to 4xx instead of leaking 500s', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    const base = `http://127.0.0.1:${hub.port}`;
    const ws = await hub.orchestrator.createWorkspace({ name: 'repo', repoPath: os.tmpdir() });

    const malformed = await post(`${base}/api/projects`, '{bad');
    assert.equal(malformed.status, 400);
    assert.match((await malformed.json()).error, /JSON/);

    const notObject = await post(`${base}/api/projects`, '[1,2]');
    assert.equal(notObject.status, 400);

    const emptyReq = await post(`${base}/api/requirements`, '{}');
    assert.equal(emptyReq.status, 400);
    const emptyReqError = (await emptyReq.json()).error;
    assert.match(emptyReqError, /workspaceId/);
    assert.match(emptyReqError, /title/);
    assert.doesNotMatch(emptyReqError, /bind a value/);

    const emptyRunner = await post(`${base}/api/runners/register`, '{}');
    assert.equal(emptyRunner.status, 400);
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.runners.length, 0);

    const emptyProject = await post(`${base}/api/projects`, JSON.stringify({ workspaceId: ws.id }));
    assert.equal(emptyProject.status, 400);

    const unknownWs = await post(`${base}/api/requirements`, JSON.stringify({ workspaceId: 'WS-NOPE', title: 'x', autoStartClarify: false }));
    assert.equal(unknownWs.status, 404);

    assert.equal((await fetch(`${base}/api/requirements/NOPE`)).status, 404);
    assert.equal((await post(`${base}/api/requirements/NOPE/messages`, JSON.stringify({ content: 'hi' }))).status, 404);
    assert.equal((await post(`${base}/api/requirements/NOPE/spec`, JSON.stringify({ contentMd: '#', acChecklist: [] }))).status, 404);

    const created = await post(`${base}/api/requirements`, JSON.stringify({ workspaceId: ws.id, title: 'ok', autoStartClarify: false }));
    assert.equal(created.status, 201);
    const { id } = await created.json();
    assert.equal((await post(`${base}/api/requirements/${id}/messages`, JSON.stringify({}))).status, 400);
    assert.equal((await post(`${base}/api/requirements/${id}/messages`, JSON.stringify({ content: '   ' }))).status, 400);
    // U-11: image-only screenshot paste in Hub mode (blank content + valid attachment) must succeed with 201
    const imgOnly = await post(
      `${base}/api/requirements/${id}/messages`,
      JSON.stringify({
        content: '',
        attachments: [
          {
            name: 'shot.png',
            mimeType: 'image/png',
            dataUrl:
              'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          },
        ],
      })
    );
    assert.equal(imgOnly.status, 201);
    assert.equal((await post(`${base}/api/requirements/${id}/spec`, JSON.stringify({ contentMd: '#' }))).status, 400);
  } finally {
    await hub.close();
  }
});

test('K-11 malformed percent-encoding in requirement routes maps to 400', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    const res = await fetch(`http://127.0.0.1:${hub.port}/api/requirements/%E0%A4%A`);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /encoding/i);
  } finally {
    await hub.close();
  }
});
