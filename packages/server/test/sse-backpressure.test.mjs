import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createKiteSyncServer } from '../dist/index.js';

// A runtime that streams like a real model: thousands of token deltas per run.
const floodRuntime = (chunks) => ({
  type: 'native',
  async *run(_ctx, _callbacks, signal) {
    for (let i = 0; i < chunks && !signal.aborted; i++) {
      yield { type: 'text_delta', text: 'tok'.repeat(60) };
    }
    yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
  },
});

async function readUntilEnd(reader, maxMs) {
  const deadline = Date.now() + maxMs;
  let bytes = 0;
  while (Date.now() < deadline) {
    const { done, value } = await Promise.race([
      reader.read(),
      new Promise((resolve) => setTimeout(() => resolve({ done: false, value: undefined, stalled: true }), 1000)),
    ]);
    if (done) return { ended: true, bytes };
    if (value) bytes += value.length;
    if (value === undefined && !done) {
      // no data for a full second; keep waiting until the deadline
      continue;
    }
  }
  return { ended: false, bytes };
}

test('W-06 a stalled SSE subscriber cannot make the hub buffer without bound', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sse-bp-'));
  const hub = await createKiteSyncServer({ dbPath: null, port: 0 });
  try {
    const base = `http://127.0.0.1:${hub.port}`;
    const ws = await hub.orchestrator.createWorkspace({ name: 'bp', repoPath: repo });
    hub.orchestrator.runtimes.set('native', floodRuntime(20000));

    const req = await hub.orchestrator.createRequirement({
      workspaceId: ws.id,
      title: 'flood',
      autoStartClarify: false,
    });

    // A subscriber that never reads: a backgrounded tab, a stalled proxy, a slow laptop.
    const stalledCtl = new AbortController();
    const stalledRes = await fetch(`${base}/api/events`, { signal: stalledCtl.signal });
    const stalledReader = stalledRes.body.getReader();

    // A healthy subscriber that keeps up, proving the capability is not removed.
    const healthyCtl = new AbortController();
    const healthyRes = await fetch(`${base}/api/events`, { signal: healthyCtl.signal });
    const healthyReader = healthyRes.body.getReader();
    let healthyDeltas = 0;
    const healthyPump = (async () => {
      const dec = new TextDecoder();
      let buf = '';
      try {
        while (true) {
          const { done, value } = await healthyReader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop() ?? '';
          for (const p of parts) {
            if (p.startsWith('data: ') && JSON.parse(p.slice(6)).type === 'text_delta') healthyDeltas++;
          }
        }
      } catch {
        /* aborted */
      }
    })();

    await new Promise((r) => setTimeout(r, 150));
    // A read-only mode: the Hub hands code-writing modes to the owner's machine instead of running them.
    await hub.orchestrator.sendHumanMessage({ requirementId: req.id, content: '@架构师 写一大段' });
    await new Promise((r) => setTimeout(r, 5000));

    // The server must have given up on the stalled subscriber instead of queueing forever.
    const stalled = await readUntilEnd(stalledReader, 5000);
    assert.equal(stalled.ended, true, 'stalled subscriber should be dropped by the server');

    healthyCtl.abort();
    await healthyPump;
    assert.ok(healthyDeltas > 0, 'a subscriber that keeps up must still receive text_delta');
    stalledCtl.abort();
  } finally {
    await hub.close();
  }
});
