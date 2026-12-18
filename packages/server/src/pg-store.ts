import fs from 'node:fs';
import { Pool } from 'pg';
import { RelayDatabase } from '@relay-space/core';

const PG_TABLES = [
  'workspaces',
  'projects',
  'cycles',
  'milestones',
  'evidences',
  'git_checkpoints',
  'requirements',
  'subtasks',
  'workflow_logs',
  'requirement_specs',
  'actors',
  'messages',
  'agent_runs',
  'app_settings',
  'hub_users',
  'hub_sessions',
  'remote_dispatches',
  'branch_reports',
] as const;

const TABLE_PK: Record<string, string> = {
  workspaces: 'id',
  projects: 'id',
  cycles: 'id',
  milestones: 'id',
  evidences: 'id',
  git_checkpoints: 'id',
  requirements: 'id',
  subtasks: 'requirement_id, id',
  workflow_logs: 'id',
  requirement_specs: 'id',
  actors: 'id',
  messages: 'id',
  agent_runs: 'id',
  app_settings: 'key',
  hub_users: 'id',
  hub_sessions: 'token_hash',
  remote_dispatches: 'id',
  branch_reports: 'requirement_id',
};

const BIGINT_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'started_at',
  'finished_at',
  'expires_at',
  'version',
  'is_locked',
  'sync_to_im',
  'review_rounds',
  'input_tokens',
  'output_tokens',
  'unpushed_count',
  'dirty_count',
  'merged',
]);

const PG_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  repo_path TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  remote_url TEXT,
  created_at BIGINT NOT NULL
);
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS remote_url TEXT;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  key_prefix TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  goal_md TEXT NOT NULL DEFAULT '',
  lead_actor_id TEXT,
  health TEXT NOT NULL DEFAULT 'on_track',
  start_date TEXT,
  target_date TEXT,
  budget_usd DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'active',
  created_at BIGINT NOT NULL
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS key_prefix TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS goal_md TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS lead_actor_id TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS health TEXT NOT NULL DEFAULT 'on_track';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS start_date TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS budget_usd DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS cycles (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  project_id TEXT,
  name TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'upcoming',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  target_date TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidences (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  ac_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS git_checkpoints (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  run_id TEXT,
  actor_id TEXT,
  commit_sha TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS requirements (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  project_id TEXT,
  milestone_id TEXT,
  cycle_id TEXT,
  kind TEXT NOT NULL DEFAULT 'feature',
  parent_requirement_id TEXT,
  forked_from_id TEXT,
  forked_from_message_id TEXT,
  defect_code TEXT,
  defect_source TEXT,
  title TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'p2',
  workflow_tier TEXT NOT NULL DEFAULT 'full',
  estimate_points INTEGER,
  triage_status TEXT NOT NULL DEFAULT 'accepted',
  blocked_by_ids TEXT NOT NULL DEFAULT '[]',
  due_date TEXT,
  stage TEXT NOT NULL,
  baton_actor_id TEXT,
  status TEXT NOT NULL,
  worktree_path TEXT,
  branch_name TEXT,
  pr_url TEXT,
  feishu_chat_id TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS cycle_id TEXT;
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS estimate_points INTEGER;
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS triage_status TEXT NOT NULL DEFAULT 'accepted';
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS blocked_by_ids TEXT NOT NULL DEFAULT '[]';
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS forked_from_id TEXT;
ALTER TABLE requirements ADD COLUMN IF NOT EXISTS forked_from_message_id TEXT;

CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT NOT NULL,
  requirement_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo',
  owner_actor_id TEXT,
  ac_ids TEXT NOT NULL DEFAULT '[]',
  review_rounds INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (requirement_id, id)
);

CREATE TABLE IF NOT EXISTS workflow_logs (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS requirement_specs (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  content_md TEXT NOT NULL,
  ac_checklist TEXT NOT NULL,
  is_locked INTEGER NOT NULL DEFAULT 0,
  author_actor_id TEXT NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS actors (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  role_key TEXT,
  avatar TEXT NOT NULL,
  runtime_type TEXT NOT NULL DEFAULT 'native',
  model_config TEXT,
  system_prompt TEXT,
  allowed_tools TEXT NOT NULL DEFAULT '[]',
  skills_paths TEXT NOT NULL DEFAULT '[]',
  external_id TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  msg_type TEXT NOT NULL,
  content TEXT NOT NULL,
  payload_json TEXT,
  source_channel TEXT NOT NULL DEFAULT 'desktop',
  external_msg_id TEXT,
  sync_to_im INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at BIGINT NOT NULL,
  finished_at BIGINT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hub_users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role_title TEXT NOT NULL DEFAULT '成员',
  password_hash TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'local',
  twin_mode TEXT NOT NULL DEFAULT 'copilot',
  twin_prompt TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS hub_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT '',
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS remote_dispatches (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  owner_actor_id TEXT NOT NULL,
  mode_actor_id TEXT NOT NULL,
  status TEXT NOT NULL,
  run_id TEXT,
  baseline_branch TEXT,
  baseline_commit TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS branch_reports (
  requirement_id TEXT PRIMARY KEY,
  owner_actor_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  host TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  base_commit TEXT,
  local_head TEXT,
  remote_head TEXT,
  unpushed_count INTEGER NOT NULL DEFAULT 0,
  dirty_count INTEGER NOT NULL DEFAULT 0,
  merged INTEGER NOT NULL DEFAULT 0,
  diff_stat TEXT NOT NULL DEFAULT '',
  diff TEXT NOT NULL DEFAULT '',
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_requirements_workspace ON requirements(workspace_id);
CREATE INDEX IF NOT EXISTS idx_specs_requirement ON requirement_specs(requirement_id, version);
CREATE INDEX IF NOT EXISTS idx_messages_requirement ON messages(requirement_id, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_requirement ON agent_runs(requirement_id, started_at);
CREATE INDEX IF NOT EXISTS idx_hub_sessions_user ON hub_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_dispatches_requirement ON remote_dispatches(requirement_id, created_at);
`;

export function translateSqliteToPg(sql: string): string {
  let trimmed = sql.trim();

  // Rewrite `INSERT OR REPLACE INTO <table> (<cols>) VALUES (...)` to Postgres UPSERT
  const upsertMatch = trimmed.match(
    /^INSERT\s+OR\s+REPLACE\s+INTO\s+([a-z_]+)\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)$/i
  );
  if (upsertMatch) {
    const table = upsertMatch[1].toLowerCase();
    const cols = upsertMatch[2]
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    const pk = TABLE_PK[table] ?? 'id';
    const pkCols = new Set(pk.split(',').map((c) => c.trim()));
    const updates = cols
      .filter((c) => !pkCols.has(c))
      .map((c) => `${c} = EXCLUDED.${c}`)
      .join(', ');
    trimmed = updates
      ? `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${upsertMatch[3]}) ON CONFLICT (${pk}) DO UPDATE SET ${updates}`
      : `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${upsertMatch[3]}) ON CONFLICT (${pk}) DO NOTHING`;
  }

  // Replace positional `?` placeholders with `$1, $2, ...`
  let idx = 0;
  return trimmed.replace(/\?/g, () => `$${++idx}`);
}

export class PgHubStore {
  readonly pool: Pool;
  private writeChain: Promise<void> = Promise.resolve();
  private lastWriteError: Error | null = null;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  async initSchema(): Promise<void> {
    await this.pool.query(PG_SCHEMA_SQL);
  }

  async hydrateInto(db: RelayDatabase): Promise<{ totalRows: number }> {
    let totalRows = 0;
    for (const table of PG_TABLES) {
      const orderCol =
        table === 'messages' ||
        table === 'workflow_logs' ||
        table === 'requirements' ||
        table === 'remote_dispatches'
          ? ' ORDER BY created_at ASC'
          : table === 'agent_runs'
            ? ' ORDER BY started_at ASC'
            : '';
      const res = await this.pool.query(`SELECT * FROM ${table}${orderCol}`);
      if (res.rows.length > 0) {
        const normalized = res.rows.map((row) => {
          const out: Record<string, string | number | null> = {};
          for (const [k, v] of Object.entries(row)) {
            if (v === null || v === undefined) {
              out[k] = null;
            } else if (BIGINT_COLUMNS.has(k)) {
              out[k] = Number(v);
            } else {
              out[k] = v as string | number;
            }
          }
          return out;
        });
        db.loadHydratedRows(table, normalized);
        totalRows += normalized.length;
      }
    }
    return { totalRows };
  }

  async migrateFromSqliteIfEmpty(sqlitePath: string): Promise<number> {
    if (!fs.existsSync(sqlitePath)) return 0;
    const userCount = Number((await this.pool.query('SELECT COUNT(*) AS cnt FROM hub_users')).rows[0]?.cnt ?? 0);
    const reqCount = Number((await this.pool.query('SELECT COUNT(*) AS cnt FROM requirements')).rows[0]?.cnt ?? 0);
    if (userCount > 0 || reqCount > 0) return 0;

    const legacyDb = await RelayDatabase.open(sqlitePath);
    let migrated = 0;
    try {
      for (const table of PG_TABLES) {
        const rows = legacyDb.exportTableRows(table);
        for (const row of rows) {
          const cols = Object.keys(row);
          if (cols.length === 0) continue;
          const pk = TABLE_PK[table] ?? 'id';
          const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
          const values = cols.map((c) => row[c] ?? null);
          await this.pool.query(
            `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT (${pk}) DO NOTHING`,
            values
          );
          migrated += 1;
        }
      }
    } finally {
      legacyDb.close();
    }
    return migrated;
  }

  attachWriteThrough(db: RelayDatabase): void {
    db.setMutationListener((sql, params) => {
      const pgSql = translateSqliteToPg(sql);
      const pgParams = [...params];
      this.writeChain = this.writeChain
        .then(async () => {
          await this.pool.query(pgSql, pgParams);
        })
        .catch((err) => {
          this.lastWriteError = err instanceof Error ? err : new Error(String(err));
          console.error('[kite-pg] write-through error:', this.lastWriteError.message, pgSql);
        });
    });
  }

  async flush(): Promise<void> {
    await this.writeChain;
    if (this.lastWriteError) {
      const err = this.lastWriteError;
      this.lastWriteError = null;
      throw err;
    }
  }

  async close(): Promise<void> {
    await this.writeChain.catch(() => {});
    await this.pool.end();
  }
}
