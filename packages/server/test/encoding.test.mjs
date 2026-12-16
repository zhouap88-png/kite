import assert from 'node:assert/strict';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

const post = (url, body) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

test('W-04 malformed percent-encoding in a requirement id is a client error, not a 500', async () => {
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    const base = `http://127.0.0.1:${hub.port}`;

    for (const id of ['%', '%E0%A4%A', 'REQ-1%zz', '%C0%80']) {
      const detail = await fetch(`${base}/api/requirements/${id}`);
      assert.equal(detail.status, 400, `GET detail ${id}`);
      const detailError = (await detail.json()).error;
      assert.doesNotMatch(detailError, /URI malformed/, 'must not leak the Node internal message');

      const message = await post(`${base}/api/requirements/${id}/messages`, JSON.stringify({ content: 'hi' }));
      assert.equal(message.status, 400, `POST messages ${id}`);

      const spec = await post(`${base}/api/requirements/${id}/spec`, JSON.stringify({ contentMd: '#', acChecklist: [] }));
      assert.equal(spec.status, 400, `POST spec ${id}`);
    }

    // A well-formed but unknown id must still be 404, not 400.
    assert.equal((await fetch(`${base}/api/requirements/REQ-NOPE`)).status, 404);
    assert.equal((await fetch(`${base}/api/requirements/REQ%2DNOPE`)).status, 404);
  } finally {
    await hub.close();
  }
});
