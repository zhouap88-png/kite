import test from 'node:test';
import assert from 'node:assert/strict';
import { translateSqliteToPg } from '../dist/index.js';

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
