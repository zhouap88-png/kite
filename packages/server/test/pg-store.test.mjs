import test from 'node:test';
import assert from 'node:assert/strict';
import { createKiteSyncServer, PgHubStore, translateSqliteToPg } from '../dist/index.js';

test('translateSqliteToPg rewrites positional placeholders and INSERT OR REPLACE upserts', () => {
  const upsert = translateSqliteToPg(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)'
  );
  assert.equal(
    upsert,
    'INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value'
  );

  const actorUpsert = translateSqliteToPg(
    'INSERT OR REPLACE INTO actors (id, name, avatar) VALUES (?, ?, ?)'
  );
  assert.equal(
    actorUpsert,
    'INSERT INTO actors (id, name, avatar) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, avatar = EXCLUDED.avatar'
  );

  const insert = translateSqliteToPg(
    'INSERT INTO hub_users (id, email, name) VALUES (?, ?, ?)'
  );
  assert.equal(insert, 'INSERT INTO hub_users (id, email, name) VALUES ($1, $2, $3)');
});

test('starting with hydrated PostgreSQL roles keeps saved permissions and sends no actor upserts', async (t) => {
  const tools = ['read_file', 'edit_file'];
  const writes = [];
  t.mock.method(PgHubStore.prototype, 'initSchema', async () => {});
  t.mock.method(PgHubStore.prototype, 'hydrateInto', async (db) => {
    db.updateActor('actor_dev', { allowedTools: [...tools] });
    return { totalRows: 1 };
  });
  t.mock.method(PgHubStore.prototype, 'attachWriteThrough', (db) => {
    db.setMutationListener(sql => writes.push(sql));
  });
  const hub = await createKiteSyncServer({
    dbPath: null,
    databaseUrl: 'postgresql://localhost/unused',
    port: 0,
  });
  try {
    const dev = hub.orchestrator.listActors().find(a => a.id === 'actor_dev');
    assert.deepEqual(dev.allowedTools, tools);
    assert.equal(writes.some(sql => /\bactors\b/i.test(sql)), false);
  } finally {
    await hub.close();
  }
});
