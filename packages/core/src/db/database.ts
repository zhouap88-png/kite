import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { nanoid } from 'nanoid';
import { DEFAULT_AGENT_ACTORS, LOCAL_HUMAN_ACTOR } from '../presets/roles.js';
import type {
  AcItem,
  Actor,
  AgentRun,
  AppSettings,
  BranchReport,
  Cycle,
  CycleStatus,
  DefectSource,
  EvidenceKind,
  GitCheckpoint,
  HubSessionRecord,
  HubUser,
  Message,
  RemoteDispatch,
  RemoteDispatchStatus,
  TriageStatus,
  TwinMode,
  MessageType,
  Milestone,
  Project,
  ProjectHealth,
  Requirement,
  RequirementPriority,
  RequirementSpec,
  RequirementStage,
  RequirementStatus,
  RoleKey,
  SourceChannel,
  Subtask,
  SubtaskStatus,
  SubtaskType,
  VerificationEvidence,
  WorkflowLogEntry,
  WorkflowTier,
  WorkItemKind,
  Workspace,
} from '../types.js';

const DEFAULT_SETTINGS: AppSettings = {
  provider: 'demo',
  apiKey: '',
  baseUrl: '',
  defaultModel: 'claude-sonnet-4-20250514',
  modelProfiles: [],
  activeModelProfileId: '',
  permissionMode: 'auto_approve',
  orgSecurityPosture: 'auto',
  piiRedactionEnabled: true,
  sendKey: 'enter',
  notifyOnTurnComplete: true,
  notifyOnHumanWait: true,
  feishuAppId: '',
  feishuAppSecret: '',
  feishuWebhookUrl: '',
  feishuSignSecret: '',
  feishuVerificationToken: '',
  feishuConnectionMode: 'websocket',
  feishuGroupOwnerToolsOnly: true,
  feishuEnabled: false,
  syncServerUrl: '',
  userDisplayName: '我',
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  repo_path TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  remote_url TEXT,
  created_at INTEGER NOT NULL
);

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
  budget_usd REAL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cycles (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  project_id TEXT,
  name TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'upcoming',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  target_date TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS evidences (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  ac_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS git_checkpoints (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  run_id TEXT,
  actor_id TEXT,
  commit_sha TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL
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
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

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
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (requirement_id, id)
);

CREATE TABLE IF NOT EXISTS workflow_logs (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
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
  created_at INTEGER NOT NULL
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
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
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
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hub_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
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
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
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
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_requirements_workspace ON requirements(workspace_id);
CREATE INDEX IF NOT EXISTS idx_specs_requirement ON requirement_specs(requirement_id, version);
CREATE INDEX IF NOT EXISTS idx_messages_requirement ON messages(requirement_id, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_requirement ON agent_runs(requirement_id, started_at);
CREATE INDEX IF NOT EXISTS idx_hub_sessions_user ON hub_sessions(user_id);
`;

// Titles are rendered as single Markdown list items / headings everywhere.
function singleLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

// A single hand-edited or truncated row must not stop the whole database from opening.
function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    const value = JSON.parse(String(raw));
    return Array.isArray(fallback) && !Array.isArray(value) ? fallback : (value as T);
  } catch {
    return fallback;
  }
}

export class RelayDatabase {
  private db: Database;
  private filePath: string | null;
  private mutationListener: ((sql: string, params: SqlValue[]) => void) | null = null;

  private constructor(db: Database, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
  }

  static async open(filePath: string | null = null): Promise<RelayDatabase> {
    const SQL = await initSqlJs();
    let db: Database;
    if (filePath && fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
    }
    const instance = new RelayDatabase(db, filePath);
    instance.initSchema();
    instance.seedDefaults();
    return instance;
  }

  private initSchema(): void {
    this.db.run(SCHEMA_SQL);
    // Safe additive column migrations for existing v0.1 SQLite files
    const cols = this.queryAll<{ name: string }>('PRAGMA table_info(requirements)').map((c) =>
      String(c.name)
    );
    if (!cols.includes('project_id')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN project_id TEXT');
    }
    if (!cols.includes('priority')) {
      this.db.run("ALTER TABLE requirements ADD COLUMN priority TEXT NOT NULL DEFAULT 'p2'");
    }
    if (!cols.includes('due_date')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN due_date TEXT');
    }
    if (!cols.includes('workflow_tier')) {
      this.db.run("ALTER TABLE requirements ADD COLUMN workflow_tier TEXT NOT NULL DEFAULT 'full'");
    }
    if (!cols.includes('milestone_id')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN milestone_id TEXT');
    }
    if (!cols.includes('kind')) {
      this.db.run("ALTER TABLE requirements ADD COLUMN kind TEXT NOT NULL DEFAULT 'feature'");
    }
    if (!cols.includes('parent_requirement_id')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN parent_requirement_id TEXT');
    }
    if (!cols.includes('defect_code')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN defect_code TEXT');
    }
    if (!cols.includes('defect_source')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN defect_source TEXT');
    }
    if (!cols.includes('pr_url')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN pr_url TEXT');
    }
    if (!cols.includes('cycle_id')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN cycle_id TEXT');
    }
    if (!cols.includes('estimate_points')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN estimate_points INTEGER');
    }
    if (!cols.includes('triage_status')) {
      this.db.run("ALTER TABLE requirements ADD COLUMN triage_status TEXT NOT NULL DEFAULT 'accepted'");
    }
    if (!cols.includes('blocked_by_ids')) {
      this.db.run("ALTER TABLE requirements ADD COLUMN blocked_by_ids TEXT NOT NULL DEFAULT '[]'");
    }
    if (!cols.includes('forked_from_id')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN forked_from_id TEXT');
    }
    if (!cols.includes('forked_from_message_id')) {
      this.db.run('ALTER TABLE requirements ADD COLUMN forked_from_message_id TEXT');
    }
    const projectCols = this.queryAll<{ name: string }>('PRAGMA table_info(projects)').map((c) =>
      String(c.name)
    );
    if (!projectCols.includes('key_prefix')) {
      this.db.run("ALTER TABLE projects ADD COLUMN key_prefix TEXT NOT NULL DEFAULT ''");
    }
    if (!projectCols.includes('goal_md')) {
      this.db.run("ALTER TABLE projects ADD COLUMN goal_md TEXT NOT NULL DEFAULT ''");
    }
    if (!projectCols.includes('lead_actor_id')) {
      this.db.run('ALTER TABLE projects ADD COLUMN lead_actor_id TEXT');
    }
    if (!projectCols.includes('health')) {
      this.db.run("ALTER TABLE projects ADD COLUMN health TEXT NOT NULL DEFAULT 'on_track'");
    }
    if (!projectCols.includes('start_date')) {
      this.db.run('ALTER TABLE projects ADD COLUMN start_date TEXT');
    }
    if (!projectCols.includes('budget_usd')) {
      this.db.run('ALTER TABLE projects ADD COLUMN budget_usd REAL');
    }
    const workspaceCols = this.queryAll<{ name: string }>('PRAGMA table_info(workspaces)').map((c) =>
      String(c.name)
    );
    if (!workspaceCols.includes('remote_url')) {
      this.db.run('ALTER TABLE workspaces ADD COLUMN remote_url TEXT');
    }
    const hubUserCols = this.queryAll<{ name: string }>('PRAGMA table_info(hub_users)').map((c) =>
      String(c.name)
    );
    if (!hubUserCols.includes('twin_mode')) {
      this.db.run("ALTER TABLE hub_users ADD COLUMN twin_mode TEXT NOT NULL DEFAULT 'copilot'");
    }
    if (!hubUserCols.includes('twin_prompt')) {
      this.db.run("ALTER TABLE hub_users ADD COLUMN twin_prompt TEXT NOT NULL DEFAULT ''");
    }
    this.persist();
  }

  private seedDefaults(): void {
    const existingActors = this.listActors();
    if (existingActors.length === 0) {
      this.upsertActor(LOCAL_HUMAN_ACTOR);
      for (const actor of DEFAULT_AGENT_ACTORS) {
        this.upsertActor(actor);
      }
      return;
    }
    // Migrate legacy v0.1 English actor display names to clean Chinese defaults
    const legacyRenames: Record<string, { name: string; avatar?: string }> = {
      actor_human_local: { name: '我', avatar: '我' },
      actor_clarifier: { name: '产品经理' },
      actor_arch: { name: '架构师' },
      actor_dev: { name: '研发' },
      actor_reviewer: { name: '评审' },
    };
    for (const actor of existingActors) {
      const target = legacyRenames[actor.id];
      if (target && (actor.name.startsWith('@') || actor.name === '你 (Owner)')) {
        this.upsertActor({
          ...actor,
          name: target.name,
          avatar: target.avatar ?? actor.avatar,
        });
      }
    }
    this.upgradeBuiltinActorCapabilities();
  }

  /**
   * Ensures built-in agent roles (`actor_clarifier`, `actor_arch`, `actor_dev`, `actor_reviewer`)
   * in existing SQLite / PostgreSQL databases receive newly added core capabilities
   * (`mcp`, `upsert_skill`, `upsert_mcp_server`) without clobbering custom prompts or models.
   */
  upgradeBuiltinActorCapabilities(): void {
    const requiredCapabilities = ['mcp', 'upsert_skill', 'upsert_mcp_server'];
    const builtinIds = new Set(DEFAULT_AGENT_ACTORS.map((a) => a.id));
    for (const actor of this.listActors()) {
      if (!builtinIds.has(actor.id) || actor.kind !== 'agent') continue;
      // Skip intentionally empty or corrupted-fallback tool lists (`[]`)
      if (actor.allowedTools.length === 0) continue;
      const missing = requiredCapabilities.filter((t) => !actor.allowedTools.includes(t));
      if (missing.length > 0) {
        this.upsertActor({
          ...actor,
          allowedTools: [...actor.allowedTools, ...missing],
        });
      }
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.filePath);
  }

  private queryAll<T extends Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T extends Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows[0] ?? null;
  }

  private exec(sql: string, params: SqlValue[] = []): void {
    this.db.run(sql, params);
    this.persist();
    this.mutationListener?.(sql, params);
  }

  /** Attaches an external durable write-through listener (e.g. PostgreSQL store for Enterprise Hub). */
  setMutationListener(listener: ((sql: string, params: SqlValue[]) => void) | null): void {
    this.mutationListener = listener;
  }

  /** Hydrates rows from an external database (e.g. PostgreSQL) into memory without firing mutation listeners. */
  loadHydratedRows(tableName: string, rows: Array<Record<string, SqlValue>>): void {
    if (rows.length === 0) return;
    if (!/^[a-z_]+$/.test(tableName)) {
      throw new Error(`Invalid table name: ${tableName}`);
    }
    for (const row of rows) {
      const cols = Object.keys(row);
      const placeholders = cols.map(() => '?').join(', ');
      const values = cols.map((c) => row[c] ?? null);
      this.db.run(
        `INSERT OR REPLACE INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders})`,
        values
      );
    }
  }

  /** Exports all rows from a table (used for one-time migration to PostgreSQL). */
  exportTableRows(tableName: string): Array<Record<string, SqlValue>> {
    if (!/^[a-z_]+$/.test(tableName)) {
      throw new Error(`Invalid table name: ${tableName}`);
    }
    return this.queryAll(`SELECT * FROM ${tableName}`);
  }

  close(): void {
    this.persist();
    this.db.close();
  }

  // --- Settings ---

  getSettings(): AppSettings {
    const row = this.queryOne<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      ['app_settings']
    );
    if (!row) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveSettings(partial: Partial<AppSettings>): AppSettings {
    const merged = { ...this.getSettings(), ...partial };
    this.exec(
      'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
      ['app_settings', JSON.stringify(merged)]
    );
    return merged;
  }

  // --- Workspaces ---

  listWorkspaces(): Workspace[] {
    return this.queryAll(
      'SELECT * FROM workspaces ORDER BY created_at DESC'
    ).map((r) => this.mapWorkspace(r));
  }

  getWorkspace(id: string): Workspace | null {
    const r = this.queryOne('SELECT * FROM workspaces WHERE id = ?', [id]);
    return r ? this.mapWorkspace(r) : null;
  }

  private mapWorkspace(r: Record<string, SqlValue>): Workspace {
    return {
      id: String(r.id),
      name: String(r.name),
      repoPath: String(r.repo_path),
      defaultBranch: String(r.default_branch),
      remoteUrl: r.remote_url ? String(r.remote_url) : null,
      createdAt: Number(r.created_at),
    };
  }

  createWorkspace(input: {
    name: string;
    repoPath: string;
    defaultBranch?: string;
    remoteUrl?: string | null;
  }): Workspace {
    const ws: Workspace = {
      id: `ws_${nanoid(8)}`,
      name: input.name,
      repoPath: input.repoPath,
      defaultBranch: input.defaultBranch ?? 'main',
      remoteUrl: input.remoteUrl ?? null,
      createdAt: Date.now(),
    };
    this.exec(
      'INSERT INTO workspaces (id, name, repo_path, default_branch, remote_url, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [ws.id, ws.name, ws.repoPath, ws.defaultBranch, ws.remoteUrl, ws.createdAt]
    );
    return ws;
  }

  updateWorkspaceName(id: string, name: string): Workspace | null {
    const current = this.getWorkspace(id);
    if (!current) return null;
    this.exec('UPDATE workspaces SET name = ? WHERE id = ?', [name, id]);
    return { ...current, name };
  }

  setWorkspaceRemoteUrl(id: string, remoteUrl: string | null): Workspace | null {
    this.exec('UPDATE workspaces SET remote_url = ? WHERE id = ?', [remoteUrl, id]);
    return this.getWorkspace(id);
  }

  // --- Actors ---

  listActors(): Actor[] {
    return this.queryAll('SELECT * FROM actors').map((r) => this.mapActor(r));
  }

  getActor(id: string): Actor | null {
    const r = this.queryOne('SELECT * FROM actors WHERE id = ?', [id]);
    return r ? this.mapActor(r) : null;
  }

  getActorByRole(roleKey: RoleKey): Actor | null {
    const r = this.queryOne('SELECT * FROM actors WHERE role_key = ?', [roleKey]);
    return r ? this.mapActor(r) : null;
  }

  upsertActor(actor: Actor): Actor {
    this.exec(
      `INSERT OR REPLACE INTO actors
       (id, kind, name, role_key, avatar, runtime_type, model_config, system_prompt, allowed_tools, skills_paths, external_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actor.id,
        actor.kind,
        actor.name,
        actor.roleKey,
        actor.avatar,
        actor.runtimeType,
        actor.modelConfig ? JSON.stringify(actor.modelConfig) : null,
        actor.systemPrompt,
        JSON.stringify(actor.allowedTools),
        JSON.stringify(actor.skillsPaths),
        actor.externalId,
      ]
    );
    return actor;
  }

  createCustomAgentActor(input: {
    name: string;
    kind?: Actor['kind'];
    avatar: string;
    systemPrompt: string;
    allowedTools: string[];
    runtimeType?: Actor['runtimeType'];
    roleKey?: RoleKey | null;
  }): Actor {
    const actor: Actor = {
      id: `actor_custom_${nanoid(8)}`,
      kind: input.kind ?? 'agent',
      name: input.name.trim(),
      roleKey: input.roleKey ?? null,
      avatar: input.avatar || 'sparkle',
      runtimeType: input.runtimeType ?? 'native',
      modelConfig: null,
      systemPrompt: input.systemPrompt,
      allowedTools: input.allowedTools,
      skillsPaths: [],
      externalId: null,
    };
    return this.upsertActor(actor);
  }

  updateActor(
    id: string,
    patch: Partial<{
      name: string;
      kind: Actor['kind'];
      avatar: string;
      systemPrompt: string;
      allowedTools: string[];
      runtimeType: Actor['runtimeType'];
    }>
  ): Actor {
    const current = this.getActor(id);
    if (!current) throw new Error(`Actor not found: ${id}`);
    return this.upsertActor({
      ...current,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() : current.name,
    });
  }

  deleteActor(id: string): boolean {
    const current = this.getActor(id);
    if (!current || current.id === 'actor_human_local') return false;
    this.exec('DELETE FROM actors WHERE id = ?', [id]);
    return true;
  }

  private mapActor(r: Record<string, SqlValue>): Actor {
    return {
      id: String(r.id),
      kind: String(r.kind) as Actor['kind'],
      name: String(r.name),
      roleKey: r.role_key ? (String(r.role_key) as RoleKey) : null,
      avatar: String(r.avatar),
      runtimeType: String(r.runtime_type) as Actor['runtimeType'],
      modelConfig: safeJsonParse(r.model_config, null),
      systemPrompt: r.system_prompt ? String(r.system_prompt) : null,
      allowedTools: safeJsonParse<string[]>(r.allowed_tools, []),
      skillsPaths: safeJsonParse<string[]>(r.skills_paths, []),
      externalId: r.external_id ? String(r.external_id) : null,
    };
  }

  // --- Projects & Cycles ---

  private aggregateProjectSpend(): Map<string, { costUsd: number; tokens: number }> {
    const rows = this.queryAll<{ pid: string; cost_usd: number; tokens: number }>(
      `SELECT r.project_id AS pid,
              COALESCE(SUM(ar.cost_usd), 0) AS cost_usd,
              COALESCE(SUM(ar.input_tokens + ar.output_tokens), 0) AS tokens
       FROM requirements r
       LEFT JOIN agent_runs ar ON ar.requirement_id = r.id
       WHERE r.project_id IS NOT NULL
       GROUP BY r.project_id`
    );
    const map = new Map<string, { costUsd: number; tokens: number }>();
    for (const row of rows) {
      if (row.pid) {
        map.set(String(row.pid), {
          costUsd: Number(row.cost_usd || 0),
          tokens: Number(row.tokens || 0),
        });
      }
    }
    return map;
  }

  private mapProject(
    r: Record<string, SqlValue>,
    spend?: { costUsd: number; tokens: number }
  ): Project {
    const rawHealth = r.health ? String(r.health) : 'on_track';
    const health: ProjectHealth =
      rawHealth === 'at_risk' || rawHealth === 'off_track' ? rawHealth : 'on_track';
    return {
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      keyPrefix: String(r.key_prefix || ''),
      name: String(r.name),
      description: String(r.description || ''),
      goalMd: String(r.goal_md || ''),
      leadActorId: r.lead_actor_id ? String(r.lead_actor_id) : null,
      health,
      startDate: r.start_date ? String(r.start_date) : null,
      targetDate: r.target_date ? String(r.target_date) : null,
      budgetUsd:
        r.budget_usd !== null && r.budget_usd !== undefined ? Number(r.budget_usd) : null,
      spentUsd: spend?.costUsd ?? 0,
      spentTokens: spend?.tokens ?? 0,
      status: String(r.status) as Project['status'],
      createdAt: Number(r.created_at),
    };
  }

  getProject(id: string): Project | null {
    const r = this.queryOne('SELECT * FROM projects WHERE id = ?', [id]);
    if (!r) return null;
    const spend = this.aggregateProjectSpend().get(id);
    return this.mapProject(r, spend);
  }

  listProjects(workspaceId?: string): Project[] {
    const rows = workspaceId
      ? this.queryAll('SELECT * FROM projects WHERE workspace_id = ? ORDER BY created_at DESC', [
          workspaceId,
        ])
      : this.queryAll('SELECT * FROM projects ORDER BY created_at DESC');
    const spendByProject = this.aggregateProjectSpend();
    return rows.map((r) => this.mapProject(r, spendByProject.get(String(r.id))));
  }

  createProject(input: {
    workspaceId: string;
    keyPrefix?: string;
    name: string;
    description?: string;
    goalMd?: string;
    leadActorId?: string | null;
    health?: ProjectHealth;
    startDate?: string | null;
    targetDate?: string | null;
    budgetUsd?: number | null;
  }): Project {
    const cleanName = singleLine(input.name);
    const derivedKey = (
      input.keyPrefix?.trim() ||
      cleanName
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase()
        .slice(0, 5) ||
      `P${this.listProjects(input.workspaceId).length + 1}`
    ).toUpperCase();
    const health: ProjectHealth =
      input.health === 'at_risk' || input.health === 'off_track' ? input.health : 'on_track';
    const proj: Project = {
      id: `proj_${nanoid(8)}`,
      workspaceId: input.workspaceId,
      keyPrefix: derivedKey,
      name: cleanName,
      description: input.description?.trim() ?? '',
      goalMd: input.goalMd?.trim() ?? '',
      leadActorId: input.leadActorId ?? null,
      health,
      startDate: input.startDate ?? null,
      targetDate: input.targetDate ?? null,
      budgetUsd:
        input.budgetUsd !== null && input.budgetUsd !== undefined && Number.isFinite(input.budgetUsd)
          ? Number(input.budgetUsd)
          : null,
      spentUsd: 0,
      spentTokens: 0,
      status: 'active',
      createdAt: Date.now(),
    };
    this.exec(
      `INSERT INTO projects
       (id, workspace_id, key_prefix, name, description, goal_md, lead_actor_id, health, start_date, target_date, budget_usd, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        proj.id,
        proj.workspaceId,
        proj.keyPrefix ?? '',
        proj.name,
        proj.description,
        proj.goalMd ?? '',
        proj.leadActorId ?? null,
        proj.health ?? 'on_track',
        proj.startDate ?? null,
        proj.targetDate,
        proj.budgetUsd ?? null,
        proj.status,
        proj.createdAt,
      ]
    );
    return proj;
  }

  updateProject(
    id: string,
    patch: Partial<{
      keyPrefix: string;
      name: string;
      description: string;
      goalMd: string;
      leadActorId: string | null;
      health: ProjectHealth;
      startDate: string | null;
      targetDate: string | null;
      budgetUsd: number | null;
      status: Project['status'];
    }>
  ): Project {
    const current = this.getProject(id);
    if (!current) throw new Error(`Project not found: ${id}`);
    const next: Project = {
      ...current,
      ...patch,
      name: patch.name !== undefined ? singleLine(patch.name) : current.name,
      keyPrefix:
        patch.keyPrefix !== undefined
          ? patch.keyPrefix.trim().toUpperCase()
          : (current.keyPrefix ?? ''),
      description:
        patch.description !== undefined ? patch.description.trim() : current.description,
      goalMd: patch.goalMd !== undefined ? patch.goalMd.trim() : (current.goalMd ?? ''),
      budgetUsd:
        patch.budgetUsd !== undefined
          ? patch.budgetUsd !== null && Number.isFinite(patch.budgetUsd)
            ? Number(patch.budgetUsd)
            : null
          : (current.budgetUsd ?? null),
    };
    this.exec(
      `UPDATE projects
       SET key_prefix = ?, name = ?, description = ?, goal_md = ?, lead_actor_id = ?, health = ?, start_date = ?, target_date = ?, budget_usd = ?, status = ?
       WHERE id = ?`,
      [
        next.keyPrefix ?? '',
        next.name,
        next.description,
        next.goalMd ?? '',
        next.leadActorId ?? null,
        next.health ?? 'on_track',
        next.startDate ?? null,
        next.targetDate ?? null,
        next.budgetUsd ?? null,
        next.status,
        next.id,
      ]
    );
    return next;
  }

  deleteProject(id: string): boolean {
    const current = this.getProject(id);
    if (!current) return false;
    this.exec('UPDATE requirements SET project_id = NULL WHERE project_id = ?', [id]);
    this.exec('UPDATE cycles SET project_id = NULL WHERE project_id = ?', [id]);
    this.exec('DELETE FROM milestones WHERE project_id = ?', [id]);
    this.exec('DELETE FROM projects WHERE id = ?', [id]);
    return true;
  }

  private aggregateCycleSpend(): Map<string, { costUsd: number; tokens: number }> {
    const rows = this.queryAll<{ cid: string; cost_usd: number; tokens: number }>(
      `SELECT r.cycle_id AS cid,
              COALESCE(SUM(ar.cost_usd), 0) AS cost_usd,
              COALESCE(SUM(ar.input_tokens + ar.output_tokens), 0) AS tokens
       FROM requirements r
       LEFT JOIN agent_runs ar ON ar.requirement_id = r.id
       WHERE r.cycle_id IS NOT NULL
       GROUP BY r.cycle_id`
    );
    const map = new Map<string, { costUsd: number; tokens: number }>();
    for (const row of rows) {
      if (row.cid) {
        map.set(String(row.cid), {
          costUsd: Number(row.cost_usd || 0),
          tokens: Number(row.tokens || 0),
        });
      }
    }
    return map;
  }

  private mapCycle(
    r: Record<string, SqlValue>,
    spend?: { costUsd: number; tokens: number }
  ): Cycle {
    const rawStatus = r.status ? String(r.status) : 'upcoming';
    const status: CycleStatus =
      rawStatus === 'active' || rawStatus === 'completed' ? rawStatus : 'upcoming';
    return {
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      projectId: r.project_id ? String(r.project_id) : null,
      name: String(r.name),
      goal: String(r.goal || ''),
      startDate: r.start_date ? String(r.start_date) : null,
      endDate: r.end_date ? String(r.end_date) : null,
      status,
      createdAt: Number(r.created_at),
      spentUsd: spend?.costUsd ?? 0,
      spentTokens: spend?.tokens ?? 0,
    };
  }

  getCycle(id: string): Cycle | null {
    const r = this.queryOne('SELECT * FROM cycles WHERE id = ?', [id]);
    if (!r) return null;
    return this.mapCycle(r, this.aggregateCycleSpend().get(id));
  }

  listCycles(workspaceId?: string, projectId?: string): Cycle[] {
    let rows: Array<Record<string, SqlValue>>;
    if (workspaceId && projectId) {
      rows = this.queryAll(
        'SELECT * FROM cycles WHERE workspace_id = ? AND (project_id = ? OR project_id IS NULL) ORDER BY created_at DESC',
        [workspaceId, projectId]
      );
    } else if (workspaceId) {
      rows = this.queryAll(
        'SELECT * FROM cycles WHERE workspace_id = ? ORDER BY created_at DESC',
        [workspaceId]
      );
    } else if (projectId) {
      rows = this.queryAll('SELECT * FROM cycles WHERE project_id = ? ORDER BY created_at DESC', [
        projectId,
      ]);
    } else {
      rows = this.queryAll('SELECT * FROM cycles ORDER BY created_at DESC');
    }
    const spendByCycle = this.aggregateCycleSpend();
    return rows.map((r) => this.mapCycle(r, spendByCycle.get(String(r.id))));
  }

  createCycle(input: {
    workspaceId: string;
    projectId?: string | null;
    name: string;
    goal?: string;
    startDate?: string | null;
    endDate?: string | null;
    status?: CycleStatus;
  }): Cycle {
    const status: CycleStatus =
      input.status === 'active' || input.status === 'completed' ? input.status : 'upcoming';
    const cyc: Cycle = {
      id: `cyc_${nanoid(8)}`,
      workspaceId: input.workspaceId,
      projectId: input.projectId ?? null,
      name: singleLine(input.name),
      goal: input.goal?.trim() ?? '',
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      status,
      createdAt: Date.now(),
      spentUsd: 0,
      spentTokens: 0,
    };
    this.exec(
      `INSERT INTO cycles (id, workspace_id, project_id, name, goal, start_date, end_date, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cyc.id,
        cyc.workspaceId,
        cyc.projectId,
        cyc.name,
        cyc.goal,
        cyc.startDate,
        cyc.endDate,
        cyc.status,
        cyc.createdAt,
      ]
    );
    return cyc;
  }

  updateCycle(
    id: string,
    patch: Partial<{
      projectId: string | null;
      name: string;
      goal: string;
      startDate: string | null;
      endDate: string | null;
      status: CycleStatus;
    }>
  ): Cycle {
    const current = this.getCycle(id);
    if (!current) throw new Error(`Cycle not found: ${id}`);
    const next: Cycle = {
      ...current,
      ...patch,
      name: patch.name !== undefined ? singleLine(patch.name) : current.name,
      goal: patch.goal !== undefined ? patch.goal.trim() : current.goal,
    };
    this.exec(
      `UPDATE cycles SET project_id = ?, name = ?, goal = ?, start_date = ?, end_date = ?, status = ? WHERE id = ?`,
      [
        next.projectId,
        next.name,
        next.goal,
        next.startDate,
        next.endDate,
        next.status,
        next.id,
      ]
    );
    return next;
  }

  deleteCycle(id: string): boolean {
    const current = this.getCycle(id);
    if (!current) return false;
    this.exec('UPDATE requirements SET cycle_id = NULL WHERE cycle_id = ?', [id]);
    this.exec('DELETE FROM cycles WHERE id = ?', [id]);
    return true;
  }

  // --- Milestones ---

  listMilestones(projectId?: string): Milestone[] {
    const rows = projectId
      ? this.queryAll('SELECT * FROM milestones WHERE project_id = ? ORDER BY created_at DESC', [
          projectId,
        ])
      : this.queryAll('SELECT * FROM milestones ORDER BY created_at DESC');
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      name: String(r.name),
      targetDate: r.target_date ? String(r.target_date) : null,
      status: String(r.status) as Milestone['status'],
      createdAt: Number(r.created_at),
    }));
  }

  createMilestone(input: {
    projectId: string;
    name: string;
    targetDate?: string | null;
  }): Milestone {
    const ms: Milestone = {
      id: `ms_${nanoid(8)}`,
      projectId: input.projectId,
      name: input.name.trim(),
      targetDate: input.targetDate ?? null,
      status: 'open',
      createdAt: Date.now(),
    };
    this.exec(
      'INSERT INTO milestones (id, project_id, name, target_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [ms.id, ms.projectId, ms.name, ms.targetDate, ms.status, ms.createdAt]
    );
    return ms;
  }

  // --- Verification Evidences (First-Class Proof) ---

  listEvidences(requirementId: string): VerificationEvidence[] {
    return this.queryAll(
      'SELECT * FROM evidences WHERE requirement_id = ? ORDER BY created_at DESC, rowid DESC',
      [requirementId]
    ).map((r) => ({
      id: String(r.id),
      requirementId: String(r.requirement_id),
      acId: String(r.ac_id),
      kind: String(r.kind) as EvidenceKind,
      title: String(r.title),
      content: String(r.content),
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
    }));
  }

  createEvidence(input: {
    requirementId: string;
    acId: string;
    kind: EvidenceKind;
    title: string;
    content: string;
    createdBy: string;
  }): VerificationEvidence {
    const ev: VerificationEvidence = {
      id: `ev_${nanoid(8)}`,
      requirementId: input.requirementId,
      acId: input.acId,
      kind: input.kind,
      title: input.title,
      content: input.content,
      createdBy: input.createdBy,
      createdAt: Date.now(),
    };
    this.exec(
      `INSERT INTO evidences (id, requirement_id, ac_id, kind, title, content, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ev.id, ev.requirementId, ev.acId, ev.kind, ev.title, ev.content, ev.createdBy, ev.createdAt]
    );
    this.appendWorkflowLog(input.requirementId, `[证据:${ev.acId}]`, `${ev.title} (${ev.kind})`);
    return ev;
  }

  // --- Git Checkpoints (Time-Travel Snapshots) ---

  listCheckpoints(requirementId: string): GitCheckpoint[] {
    return this.queryAll(
      'SELECT * FROM git_checkpoints WHERE requirement_id = ? ORDER BY created_at DESC, rowid DESC',
      [requirementId]
    ).map((r) => ({
      id: String(r.id),
      requirementId: String(r.requirement_id),
      runId: r.run_id ? String(r.run_id) : null,
      actorId: r.actor_id ? String(r.actor_id) : null,
      commitSha: String(r.commit_sha),
      label: String(r.label),
      createdAt: Number(r.created_at),
    }));
  }

  createCheckpoint(input: {
    requirementId: string;
    runId?: string | null;
    actorId?: string | null;
    commitSha: string;
    label: string;
  }): GitCheckpoint {
    const cp: GitCheckpoint = {
      id: `cp_${nanoid(8)}`,
      requirementId: input.requirementId,
      runId: input.runId ?? null,
      actorId: input.actorId ?? null,
      commitSha: input.commitSha,
      label: input.label,
      createdAt: Date.now(),
    };
    this.exec(
      `INSERT INTO git_checkpoints (id, requirement_id, run_id, actor_id, commit_sha, label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [cp.id, cp.requirementId, cp.runId, cp.actorId, cp.commitSha, cp.label, cp.createdAt]
    );
    return cp;
  }

  // --- Subtasks & Append-only Workflow Logs (Brigade pattern) ---

  listSubtasks(requirementId: string): Subtask[] {
    return this.queryAll(
      'SELECT * FROM subtasks WHERE requirement_id = ? ORDER BY created_at ASC, rowid ASC',
      [requirementId]
    ).map((r) => this.mapSubtask(r));
  }

  createSubtask(input: {
    requirementId: string;
    prefix: 'BE' | 'FE' | 'QA' | 'OP';
    type: SubtaskType;
    title: string;
    ownerActorId?: string | null;
    acIds?: string[];
  }): Subtask {
    const existing = this.listSubtasks(input.requirementId);
    const maxNum = existing.reduce((max, s) => {
      const m = s.id.match(new RegExp(`^${input.prefix}-(\\d+)$`));
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const id = `${input.prefix}-${maxNum + 1}`;
    const now = Date.now();
    const sub: Subtask = {
      id,
      requirementId: input.requirementId,
      type: input.type,
      title: singleLine(input.title),
      status: 'todo',
      ownerActorId: input.ownerActorId ?? null,
      acIds: input.acIds ?? [],
      reviewRounds: 0,
      note: '',
      createdAt: now,
      updatedAt: now,
    };
    this.exec(
      `INSERT INTO subtasks
       (id, requirement_id, type, title, status, owner_actor_id, ac_ids, review_rounds, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sub.id,
        sub.requirementId,
        sub.type,
        sub.title,
        sub.status,
        sub.ownerActorId,
        JSON.stringify(sub.acIds),
        sub.reviewRounds,
        sub.note,
        sub.createdAt,
        sub.updatedAt,
      ]
    );
    this.appendWorkflowLog(input.requirementId, `[${sub.id}]`, `创建子任务：${sub.title}`);
    return sub;
  }

  updateSubtask(
    requirementId: string,
    subtaskId: string,
    patch: Partial<{ status: SubtaskStatus; note: string; ownerActorId: string | null }>
  ): Subtask | null {
    const r = this.queryOne('SELECT * FROM subtasks WHERE requirement_id = ? AND id = ?', [
      requirementId,
      subtaskId,
    ]);
    if (!r) return null;
    const current = this.mapSubtask(r);
    const nextRounds =
      patch.status === 'in_review' && current.status !== 'in_review'
        ? current.reviewRounds + 1
        : current.reviewRounds;
    const next: Subtask = {
      ...current,
      ...patch,
      status: patch.status ?? current.status,
      note: patch.note ?? current.note,
      ownerActorId: patch.ownerActorId === undefined ? current.ownerActorId : patch.ownerActorId,
      reviewRounds: nextRounds,
      updatedAt: Date.now(),
    };
    this.exec(
      `UPDATE subtasks
       SET status = ?, note = ?, owner_actor_id = ?, review_rounds = ?, updated_at = ?
       WHERE requirement_id = ? AND id = ?`,
      [
        next.status,
        next.note,
        next.ownerActorId,
        next.reviewRounds,
        next.updatedAt,
        requirementId,
        subtaskId,
      ]
    );
    if (patch.status && patch.status !== current.status) {
      this.appendWorkflowLog(
        requirementId,
        `[${subtaskId}]`,
        `${current.status} → ${patch.status}${patch.note ? `（${patch.note}）` : ''}`
      );
    }
    return next;
  }

  private mapSubtask(r: Record<string, SqlValue>): Subtask {
    return {
      id: String(r.id),
      requirementId: String(r.requirement_id),
      type: String(r.type) as SubtaskType,
      title: String(r.title),
      status: String(r.status) as SubtaskStatus,
      ownerActorId: r.owner_actor_id ? String(r.owner_actor_id) : null,
      acIds: safeJsonParse<string[]>(r.ac_ids, []),
      reviewRounds: Number(r.review_rounds || 0),
      note: String(r.note || ''),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  listWorkflowLogs(requirementId: string): WorkflowLogEntry[] {
    return this.queryAll(
      'SELECT * FROM workflow_logs WHERE requirement_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 80',
      [requirementId]
    ).map((r) => ({
      id: String(r.id),
      requirementId: String(r.requirement_id),
      tag: String(r.tag),
      text: String(r.text),
      createdAt: Number(r.created_at),
    }));
  }

  appendWorkflowLog(requirementId: string, tag: string, text: string): WorkflowLogEntry {
    const entry: WorkflowLogEntry = {
      id: `log_${nanoid(8)}`,
      requirementId,
      tag,
      text,
      createdAt: Date.now(),
    };
    this.exec(
      'INSERT INTO workflow_logs (id, requirement_id, tag, text, created_at) VALUES (?, ?, ?, ?, ?)',
      [entry.id, entry.requirementId, entry.tag, entry.text, entry.createdAt]
    );
    return entry;
  }

  // --- Requirements ---

  listRequirements(workspaceId?: string): Requirement[] {
    const rows = workspaceId
      ? this.queryAll('SELECT * FROM requirements WHERE workspace_id = ? ORDER BY updated_at DESC', [workspaceId])
      : this.queryAll('SELECT * FROM requirements ORDER BY updated_at DESC');
    return rows.map((r) => this.mapRequirement(r));
  }

  getRequirement(id: string): Requirement | null {
    const r = this.queryOne('SELECT * FROM requirements WHERE id = ?', [id]);
    return r ? this.mapRequirement(r) : null;
  }

  createRequirement(input: {
    workspaceId: string;
    projectId?: string | null;
    milestoneId?: string | null;
    cycleId?: string | null;
    kind?: WorkItemKind;
    parentRequirementId?: string | null;
    forkedFromId?: string | null;
    forkedFromMessageId?: string | null;
    defectCode?: string | null;
    defectSource?: DefectSource | null;
    title: string;
    priority?: RequirementPriority;
    workflowTier?: WorkflowTier;
    estimatePoints?: number | null;
    triageStatus?: TriageStatus;
    blockedByIds?: string[];
    initialStage?: RequirementStage;
    dueDate?: string | null;
    initialBatonActorId?: string | null;
    feishuChatId?: string | null;
  }): Requirement {
    const existingIds = this.queryAll<{ id: string }>('SELECT id FROM requirements');
    let maxExistingNum = 100;
    for (const row of existingIds) {
      const m = String(row.id).match(/^(?:REQ|BUG)-(\d+)$/i);
      if (m) {
        maxExistingNum = Math.max(maxExistingNum, Number(m[1]));
      }
    }
    const seq = Math.max(101 + existingIds.length, maxExistingNum + 1);
    const now = Date.now();
    const kind: WorkItemKind = input.kind ?? 'feature';
    const tier: WorkflowTier = input.workflowTier ?? (kind === 'bug' ? 'lite' : 'full');
    const stage: RequirementStage = input.initialStage ?? (tier === 'lite' ? 'build' : 'clarify');
    const defaultBaton = tier === 'lite' ? 'actor_dev' : 'actor_clarifier';
    const triageStatus: TriageStatus =
      input.triageStatus === 'triage' || input.triageStatus === 'declined'
        ? input.triageStatus
        : 'accepted';
    const blockedByIds = Array.isArray(input.blockedByIds)
      ? input.blockedByIds.map((x) => String(x).trim()).filter(Boolean)
      : [];
    const req: Requirement = {
      id: kind === 'bug' ? `BUG-${seq}` : `REQ-${seq}`,
      workspaceId: input.workspaceId,
      projectId: input.projectId ?? null,
      milestoneId: input.milestoneId ?? null,
      cycleId: input.cycleId ?? null,
      kind,
      parentRequirementId: input.parentRequirementId ?? null,
      forkedFromId: input.forkedFromId ?? null,
      forkedFromMessageId: input.forkedFromMessageId ?? null,
      defectCode: input.defectCode ?? null,
      defectSource: input.defectSource ?? null,
      title: singleLine(input.title),
      priority: input.priority ?? (kind === 'bug' ? 'p0' : 'p2'),
      workflowTier: tier,
      estimatePoints:
        input.estimatePoints !== null &&
        input.estimatePoints !== undefined &&
        Number.isFinite(input.estimatePoints)
          ? Math.max(0, Math.round(Number(input.estimatePoints)))
          : null,
      triageStatus,
      blockedByIds,
      dueDate: input.dueDate ?? null,
      stage,
      batonActorId: input.initialBatonActorId ?? defaultBaton,
      status: 'idle',
      worktreePath: null,
      branchName: null,
      prUrl: null,
      feishuChatId: input.feishuChatId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.exec(
      `INSERT INTO requirements
       (id, workspace_id, project_id, milestone_id, cycle_id, kind, parent_requirement_id, forked_from_id, forked_from_message_id, defect_code, defect_source, title, priority, workflow_tier, estimate_points, triage_status, blocked_by_ids, due_date, stage, baton_actor_id, status, worktree_path, branch_name, pr_url, feishu_chat_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.id,
        req.workspaceId,
        req.projectId,
        req.milestoneId,
        req.cycleId ?? null,
        req.kind,
        req.parentRequirementId,
        req.forkedFromId ?? null,
        req.forkedFromMessageId ?? null,
        req.defectCode,
        req.defectSource,
        req.title,
        req.priority,
        req.workflowTier,
        req.estimatePoints ?? null,
        req.triageStatus ?? 'accepted',
        JSON.stringify(req.blockedByIds ?? []),
        req.dueDate,
        req.stage,
        req.batonActorId,
        req.status,
        req.worktreePath,
        req.branchName,
        req.prUrl,
        req.feishuChatId,
        req.createdAt,
        req.updatedAt,
      ]
    );
    this.appendWorkflowLog(
      req.id,
      kind === 'bug' ? `[缺陷${req.defectCode ? ':' + req.defectCode : ''}]` : '[需求]',
      `创建「${req.title}」（${tier === 'lite' ? '轻量直通' : '标准全流程'}）`
    );
    return req;
  }

  updateRequirement(
    id: string,
    patch: Partial<{
      projectId: string | null;
      milestoneId: string | null;
      cycleId: string | null;
      kind: WorkItemKind;
      title: string;
      priority: RequirementPriority;
      workflowTier: WorkflowTier;
      estimatePoints: number | null;
      triageStatus: TriageStatus;
      blockedByIds: string[];
      dueDate: string | null;
      stage: RequirementStage;
      batonActorId: string | null;
      status: RequirementStatus;
      worktreePath: string | null;
      branchName: string | null;
      prUrl: string | null;
      feishuChatId: string | null;
    }>
  ): Requirement {
    const current = this.getRequirement(id);
    if (!current) {
      throw new Error(`Requirement not found: ${id}`);
    }
    const next: Requirement = {
      ...current,
      ...patch,
      updatedAt: Date.now(),
      title: singleLine(patch.title ?? current.title),
      estimatePoints:
        patch.estimatePoints !== undefined
          ? patch.estimatePoints !== null && Number.isFinite(patch.estimatePoints)
            ? Math.max(0, Math.round(Number(patch.estimatePoints)))
            : null
          : (current.estimatePoints ?? null),
      blockedByIds:
        patch.blockedByIds !== undefined
          ? patch.blockedByIds.map((x) => String(x).trim()).filter((x) => Boolean(x) && x !== id)
          : (current.blockedByIds ?? []),
    };
    this.exec(
      `UPDATE requirements
       SET project_id = ?, milestone_id = ?, cycle_id = ?, kind = ?, title = ?, priority = ?, workflow_tier = ?, estimate_points = ?, triage_status = ?, blocked_by_ids = ?, due_date = ?, stage = ?, baton_actor_id = ?, status = ?, worktree_path = ?, branch_name = ?, pr_url = ?, feishu_chat_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.projectId,
        next.milestoneId,
        next.cycleId ?? null,
        next.kind,
        next.title,
        next.priority,
        next.workflowTier,
        next.estimatePoints ?? null,
        next.triageStatus ?? 'accepted',
        JSON.stringify(next.blockedByIds ?? []),
        next.dueDate,
        next.stage,
        next.batonActorId,
        next.status,
        next.worktreePath,
        next.branchName,
        next.prUrl,
        next.feishuChatId,
        next.updatedAt,
        next.id,
      ]
    );
    if (patch.stage && patch.stage !== current.stage) {
      this.appendWorkflowLog(id, '[阶段]', `${current.stage} → ${patch.stage}`);
    }
    return next;
  }

  private mapRequirement(r: Record<string, SqlValue>): Requirement {
    const rawTriage = r.triage_status ? String(r.triage_status) : 'accepted';
    const triageStatus: TriageStatus =
      rawTriage === 'triage' || rawTriage === 'declined' ? rawTriage : 'accepted';
    return {
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      projectId: r.project_id ? String(r.project_id) : null,
      milestoneId: r.milestone_id ? String(r.milestone_id) : null,
      cycleId: r.cycle_id ? String(r.cycle_id) : null,
      kind: (r.kind ? String(r.kind) : 'feature') as WorkItemKind,
      parentRequirementId: r.parent_requirement_id ? String(r.parent_requirement_id) : null,
      forkedFromId: r.forked_from_id ? String(r.forked_from_id) : null,
      forkedFromMessageId: r.forked_from_message_id ? String(r.forked_from_message_id) : null,
      defectCode: r.defect_code ? String(r.defect_code) : null,
      defectSource: r.defect_source ? (String(r.defect_source) as DefectSource) : null,
      title: String(r.title),
      priority: (r.priority ? String(r.priority) : 'p2') as RequirementPriority,
      workflowTier: (r.workflow_tier ? String(r.workflow_tier) : 'full') as WorkflowTier,
      estimatePoints:
        r.estimate_points !== null && r.estimate_points !== undefined
          ? Number(r.estimate_points)
          : null,
      triageStatus,
      blockedByIds: safeJsonParse<string[]>(r.blocked_by_ids, []),
      dueDate: r.due_date ? String(r.due_date) : null,
      stage: String(r.stage) as RequirementStage,
      batonActorId: r.baton_actor_id ? String(r.baton_actor_id) : null,
      status: String(r.status) as RequirementStatus,
      worktreePath: r.worktree_path ? String(r.worktree_path) : null,
      branchName: r.branch_name ? String(r.branch_name) : null,
      prUrl: r.pr_url ? String(r.pr_url) : null,
      feishuChatId: r.feishu_chat_id ? String(r.feishu_chat_id) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  // --- Living Specs ---

  listSpecs(requirementId: string): RequirementSpec[] {
    return this.queryAll(
      'SELECT * FROM requirement_specs WHERE requirement_id = ? ORDER BY version DESC',
      [requirementId]
    ).map((r) => this.mapSpec(r));
  }

  getLatestSpec(requirementId: string): RequirementSpec | null {
    const r = this.queryOne(
      'SELECT * FROM requirement_specs WHERE requirement_id = ? ORDER BY version DESC LIMIT 1',
      [requirementId]
    );
    return r ? this.mapSpec(r) : null;
  }

  createSpecVersion(input: {
    requirementId: string;
    contentMd: string;
    acChecklist: AcItem[];
    authorActorId: string;
    changeSummary: string;
    isLocked?: boolean;
  }): RequirementSpec {
    const latest = this.getLatestSpec(input.requirementId);
    const spec: RequirementSpec = {
      id: `spec_${nanoid(8)}`,
      requirementId: input.requirementId,
      version: latest ? latest.version + 1 : 1,
      contentMd: input.contentMd,
      acChecklist: input.acChecklist,
      isLocked: input.isLocked ?? false,
      authorActorId: input.authorActorId,
      changeSummary: input.changeSummary,
      createdAt: Date.now(),
    };
    this.exec(
      `INSERT INTO requirement_specs
       (id, requirement_id, version, content_md, ac_checklist, is_locked, author_actor_id, change_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        spec.id,
        spec.requirementId,
        spec.version,
        spec.contentMd,
        JSON.stringify(spec.acChecklist),
        spec.isLocked ? 1 : 0,
        spec.authorActorId,
        spec.changeSummary,
        spec.createdAt,
      ]
    );
    return spec;
  }

  lockLatestSpec(requirementId: string): RequirementSpec | null {
    const latest = this.getLatestSpec(requirementId);
    if (!latest) return null;
    this.exec('UPDATE requirement_specs SET is_locked = 1 WHERE id = ?', [latest.id]);
    return { ...latest, isLocked: true };
  }

  private mapSpec(r: Record<string, SqlValue>): RequirementSpec {
    return {
      id: String(r.id),
      requirementId: String(r.requirement_id),
      version: Number(r.version),
      contentMd: String(r.content_md),
      acChecklist: safeJsonParse<AcItem[]>(r.ac_checklist, []),
      isLocked: Number(r.is_locked) === 1,
      authorActorId: String(r.author_actor_id),
      changeSummary: String(r.change_summary || ''),
      createdAt: Number(r.created_at),
    };
  }

  // --- Messages ---

  listMessages(requirementId: string): Message[] {
    return this.queryAll(
      'SELECT * FROM messages WHERE requirement_id = ? ORDER BY created_at ASC, rowid ASC',
      [requirementId]
    ).map((r) => this.mapMessage(r));
  }

  getMessage(id: string): Message | null {
    const r = this.queryOne('SELECT * FROM messages WHERE id = ?', [id]);
    return r ? this.mapMessage(r) : null;
  }

  createMessage(input: {
    requirementId: string;
    actorId: string;
    msgType: MessageType;
    content: string;
    payload?: unknown | null;
    sourceChannel?: SourceChannel;
    externalMsgId?: string | null;
    syncToIm?: boolean;
    createdAt?: number;
  }): Message {
    const msg: Message = {
      id: `msg_${nanoid(10)}`,
      requirementId: input.requirementId,
      actorId: input.actorId,
      msgType: input.msgType,
      content: input.content,
      payload: input.payload ?? null,
      sourceChannel: input.sourceChannel ?? 'desktop',
      externalMsgId: input.externalMsgId ?? null,
      syncToIm: input.syncToIm ?? input.msgType !== 'tool_trace',
      createdAt: input.createdAt ?? Date.now(),
    };
    this.exec(
      `INSERT INTO messages
       (id, requirement_id, actor_id, msg_type, content, payload_json, source_channel, external_msg_id, sync_to_im, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        msg.id,
        msg.requirementId,
        msg.actorId,
        msg.msgType,
        msg.content,
        msg.payload !== null ? JSON.stringify(msg.payload) : null,
        msg.sourceChannel,
        msg.externalMsgId,
        msg.syncToIm ? 1 : 0,
        msg.createdAt,
      ]
    );
    return msg;
  }

  updateMessagePayload(id: string, payload: unknown): Message | null {
    const current = this.getMessage(id);
    if (!current) return null;
    this.exec('UPDATE messages SET payload_json = ? WHERE id = ?', [JSON.stringify(payload), id]);
    return { ...current, payload };
  }

  private mapMessage(r: Record<string, SqlValue>): Message {
    return {
      id: String(r.id),
      requirementId: String(r.requirement_id),
      actorId: String(r.actor_id),
      msgType: String(r.msg_type) as MessageType,
      content: String(r.content),
      payload: safeJsonParse(r.payload_json, null),
      sourceChannel: String(r.source_channel) as SourceChannel,
      externalMsgId: r.external_msg_id ? String(r.external_msg_id) : null,
      syncToIm: Number(r.sync_to_im) === 1,
      createdAt: Number(r.created_at),
    };
  }

  // --- Agent Runs ---

  listAgentRuns(requirementId: string): AgentRun[] {
    return this.queryAll(
      'SELECT * FROM agent_runs WHERE requirement_id = ? ORDER BY started_at DESC, rowid DESC',
      [requirementId]
    ).map((r) => this.mapRun(r));
  }

  createAgentRun(input: {
    requirementId: string;
    actorId: string;
    stage: RequirementStage;
  }): AgentRun {
    const run: AgentRun = {
      id: `run_${nanoid(8)}`,
      requirementId: input.requirementId,
      actorId: input.actorId,
      stage: input.stage,
      status: 'running',
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      startedAt: Date.now(),
      finishedAt: null,
    };
    this.exec(
      `INSERT INTO agent_runs
       (id, requirement_id, actor_id, stage, status, input_tokens, output_tokens, cost_usd, error_message, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        run.id,
        run.requirementId,
        run.actorId,
        run.stage,
        run.status,
        run.inputTokens,
        run.outputTokens,
        run.costUsd,
        null,
        run.startedAt,
        null,
      ]
    );
    return run;
  }

  finishAgentRun(
    id: string,
    patch: {
      status: AgentRun['status'];
      inputTokens?: number;
      outputTokens?: number;
      costUsd?: number;
      errorMessage?: string;
    }
  ): AgentRun | null {
    const r = this.queryOne('SELECT * FROM agent_runs WHERE id = ?', [id]);
    if (!r) return null;
    const current = this.mapRun(r);
    const next: AgentRun = {
      ...current,
      ...patch,
      finishedAt: Date.now(),
    };
    this.exec(
      `UPDATE agent_runs
       SET status = ?, input_tokens = ?, output_tokens = ?, cost_usd = ?, error_message = ?, finished_at = ?
       WHERE id = ?`,
      [
        next.status,
        next.inputTokens,
        next.outputTokens,
        next.costUsd,
        next.errorMessage ?? null,
        next.finishedAt,
        next.id,
      ]
    );
    return next;
  }

  private mapRun(r: Record<string, SqlValue>): AgentRun {
    return {
      id: String(r.id),
      requirementId: String(r.requirement_id),
      actorId: String(r.actor_id),
      stage: String(r.stage) as RequirementStage,
      status: String(r.status) as AgentRun['status'],
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      costUsd: Number(r.cost_usd),
      errorMessage: r.error_message ? String(r.error_message) : undefined,
      startedAt: Number(r.started_at),
      finishedAt: r.finished_at ? Number(r.finished_at) : null,
    };
  }

  // --- Enterprise Hub Users & Sessions ---

  createHubUser(input: {
    email: string;
    name: string;
    roleTitle?: string;
    passwordHash: string;
    actorId: string;
    authProvider?: 'local' | 'feishu' | 'oidc';
    twinMode?: TwinMode;
    twinPrompt?: string;
  }): HubUser {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user: HubUser = {
      id: `usr_${nanoid(10)}`,
      email: normalizedEmail,
      name: singleLine(input.name),
      roleTitle: singleLine(input.roleTitle || '成员'),
      actorId: input.actorId,
      authProvider: input.authProvider ?? 'local',
      twinMode: input.twinMode ?? 'copilot',
      twinPrompt: input.twinPrompt ?? '',
      createdAt: Date.now(),
    };
    this.exec(
      `INSERT INTO hub_users (id, email, name, role_title, password_hash, actor_id, auth_provider, twin_mode, twin_prompt, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user.id,
        user.email,
        user.name,
        user.roleTitle,
        input.passwordHash,
        user.actorId,
        user.authProvider,
        user.twinMode,
        user.twinPrompt,
        user.createdAt,
      ]
    );
    return user;
  }

  getHubUserWithHashByEmail(email: string): { user: HubUser; passwordHash: string } | null {
    const r = this.queryOne('SELECT * FROM hub_users WHERE email = ?', [email.trim().toLowerCase()]);
    if (!r) return null;
    return { user: this.mapHubUser(r), passwordHash: String(r.password_hash) };
  }

  getHubUserById(id: string): HubUser | null {
    const r = this.queryOne('SELECT * FROM hub_users WHERE id = ?', [id]);
    return r ? this.mapHubUser(r) : null;
  }

  getHubUserByActorId(actorId: string): HubUser | null {
    const r = this.queryOne('SELECT * FROM hub_users WHERE actor_id = ?', [actorId]);
    return r ? this.mapHubUser(r) : null;
  }

  updateHubUserTwin(
    userId: string,
    patch: { twinMode?: TwinMode; twinPrompt?: string }
  ): HubUser | null {
    const current = this.getHubUserById(userId);
    if (!current) return null;
    const nextMode = patch.twinMode ?? current.twinMode;
    const nextPrompt = patch.twinPrompt !== undefined ? patch.twinPrompt : current.twinPrompt;
    this.exec('UPDATE hub_users SET twin_mode = ?, twin_prompt = ? WHERE id = ?', [
      nextMode,
      nextPrompt,
      userId,
    ]);
    return { ...current, twinMode: nextMode, twinPrompt: nextPrompt };
  }

  listHubUsers(): HubUser[] {
    return this.queryAll('SELECT * FROM hub_users ORDER BY created_at ASC').map((r) =>
      this.mapHubUser(r)
    );
  }

  countHubUsers(): number {
    const r = this.queryOne('SELECT COUNT(*) as cnt FROM hub_users');
    return r ? Number(r.cnt) : 0;
  }

  createHubSession(input: {
    tokenHash: string;
    userId: string;
    deviceName?: string;
    expiresAt: number;
  }): HubSessionRecord {
    const rec: HubSessionRecord = {
      tokenHash: input.tokenHash,
      userId: input.userId,
      deviceName: input.deviceName ?? '',
      expiresAt: input.expiresAt,
      createdAt: Date.now(),
    };
    this.exec(
      `INSERT INTO hub_sessions (token_hash, user_id, device_name, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [rec.tokenHash, rec.userId, rec.deviceName, rec.expiresAt, rec.createdAt]
    );
    return rec;
  }

  getHubSessionByTokenHash(tokenHash: string): HubSessionRecord | null {
    const r = this.queryOne('SELECT * FROM hub_sessions WHERE token_hash = ?', [tokenHash]);
    if (!r) return null;
    return {
      tokenHash: String(r.token_hash),
      userId: String(r.user_id),
      deviceName: String(r.device_name ?? ''),
      expiresAt: Number(r.expires_at),
      createdAt: Number(r.created_at),
    };
  }

  deleteHubSession(tokenHash: string): void {
    this.exec('DELETE FROM hub_sessions WHERE token_hash = ?', [tokenHash]);
  }

  deleteHubSessionsForUser(userId: string): void {
    this.exec('DELETE FROM hub_sessions WHERE user_id = ?', [userId]);
  }

  // --- Remote dispatches (work handed to an employee's own machine) ---

  createRemoteDispatch(input: {
    requirementId: string;
    ownerActorId: string;
    modeActorId: string;
    status: RemoteDispatchStatus;
    runId?: string | null;
    baselineBranch?: string | null;
    baselineCommit?: string | null;
  }): RemoteDispatch {
    const now = Date.now();
    const row: RemoteDispatch = {
      id: `disp_${nanoid(10)}`,
      requirementId: input.requirementId,
      ownerActorId: input.ownerActorId,
      modeActorId: input.modeActorId,
      status: input.status,
      runId: input.runId ?? null,
      baselineBranch: input.baselineBranch ?? null,
      baselineCommit: input.baselineCommit ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.exec(
      `INSERT INTO remote_dispatches
       (id, requirement_id, owner_actor_id, mode_actor_id, status, run_id, baseline_branch, baseline_commit, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.requirementId,
        row.ownerActorId,
        row.modeActorId,
        row.status,
        row.runId,
        row.baselineBranch,
        row.baselineCommit,
        row.createdAt,
        row.updatedAt,
      ]
    );
    return row;
  }

  updateRemoteDispatch(id: string, patch: { status?: RemoteDispatchStatus; runId?: string | null }): RemoteDispatch | null {
    const current = this.getRemoteDispatch(id);
    if (!current) return null;
    const next: RemoteDispatch = { ...current, ...patch, updatedAt: Date.now() };
    this.exec('UPDATE remote_dispatches SET status = ?, run_id = ?, updated_at = ? WHERE id = ?', [
      next.status,
      next.runId,
      next.updatedAt,
      id,
    ]);
    return next;
  }

  getRemoteDispatch(id: string): RemoteDispatch | null {
    const r = this.queryOne('SELECT * FROM remote_dispatches WHERE id = ?', [id]);
    return r ? this.mapRemoteDispatch(r) : null;
  }

  listRemoteDispatches(filter: {
    requirementId?: string;
    ownerActorId?: string;
    status?: RemoteDispatchStatus;
  }): RemoteDispatch[] {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.requirementId) {
      where.push('requirement_id = ?');
      params.push(filter.requirementId);
    }
    if (filter.ownerActorId) {
      where.push('owner_actor_id = ?');
      params.push(filter.ownerActorId);
    }
    if (filter.status) {
      where.push('status = ?');
      params.push(filter.status);
    }
    const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    return this.queryAll(`SELECT * FROM remote_dispatches${clause} ORDER BY created_at ASC, rowid ASC`, params).map(
      (r) => this.mapRemoteDispatch(r)
    );
  }

  private mapRemoteDispatch(r: Record<string, SqlValue>): RemoteDispatch {
    return {
      id: String(r.id),
      requirementId: String(r.requirement_id),
      ownerActorId: String(r.owner_actor_id),
      modeActorId: String(r.mode_actor_id),
      status: String(r.status) as RemoteDispatchStatus,
      runId: r.run_id ? String(r.run_id) : null,
      baselineBranch: r.baseline_branch ? String(r.baseline_branch) : null,
      baselineCommit: r.baseline_commit ? String(r.baseline_commit) : null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  // --- Branch reports (requirement branch status from the baton holder's machine) ---

  upsertBranchReport(report: BranchReport): BranchReport {
    this.exec(
      `INSERT OR REPLACE INTO branch_reports (requirement_id, owner_actor_id, owner_name, host, branch_name, base_commit, local_head, remote_head, unpushed_count, dirty_count, merged, diff_stat, diff, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        report.requirementId,
        report.ownerActorId,
        report.ownerName,
        report.host,
        report.branchName,
        report.baseCommit,
        report.localHead,
        report.remoteHead,
        report.unpushedCount,
        report.dirtyCount,
        report.merged ? 1 : 0,
        report.diffStat,
        report.diff,
        report.updatedAt,
      ]
    );
    return report;
  }

  getBranchReport(requirementId: string): BranchReport | null {
    const r = this.queryOne('SELECT * FROM branch_reports WHERE requirement_id = ?', [requirementId]);
    if (!r) return null;
    return {
      requirementId: String(r.requirement_id),
      ownerActorId: String(r.owner_actor_id),
      ownerName: String(r.owner_name),
      host: String(r.host),
      branchName: String(r.branch_name),
      baseCommit: r.base_commit ? String(r.base_commit) : null,
      localHead: r.local_head ? String(r.local_head) : null,
      remoteHead: r.remote_head ? String(r.remote_head) : null,
      unpushedCount: Number(r.unpushed_count) || 0,
      dirtyCount: Number(r.dirty_count) || 0,
      merged: Number(r.merged) === 1,
      diffStat: String(r.diff_stat ?? ''),
      diff: String(r.diff ?? ''),
      updatedAt: Number(r.updated_at),
    };
  }

  private mapHubUser(r: Record<string, SqlValue>): HubUser {
    const rawMode = String(r.twin_mode || 'copilot');
    const twinMode: TwinMode =
      rawMode === 'off' || rawMode === 'autopilot' ? rawMode : 'copilot';
    return {
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      roleTitle: String(r.role_title || '成员'),
      actorId: String(r.actor_id),
      authProvider: String(r.auth_provider || 'local') as HubUser['authProvider'],
      twinMode,
      twinPrompt: String(r.twin_prompt || ''),
      createdAt: Number(r.created_at),
    };
  }
}
