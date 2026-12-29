import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveSafePath } from '../worktree/worktree-manager.js';
import { windowsSystemBinary } from './windows-process.js';

const execFileAsync = promisify(execFile);

export interface LoadedSkill {
  name: string;
  description: string;
  filePath: string;
  content: string;
  baseDir: string;
  sourceDir: string;
  resources: string[];
  originUrl?: string;
  canRefresh?: boolean;
  /** Optional role loadout filter from SKILL.md frontmatter (`roles: pm, arch, dev, reviewer`). Empty = all roles. */
  roles?: string[];
}

const SKILL_SOURCE_META_FILE = '.kite-source.json';

const SKILL_DIRS = ['.kite/skills', '.claude/skills', '.agents/skills'];
const MEMORY_REL_PATH = '.kite/memory.md';

export function parseFrontmatter(raw: string): { attrs: Record<string, string>; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return { attrs: {}, body: raw };
  const lines = normalized.split('\n');
  let closing = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      closing = i;
      break;
    }
  }
  if (closing === -1) return { attrs: {}, body: raw };
  const attrs: Record<string, string> = {};
  for (const line of lines.slice(1, closing)) {
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    attrs[match[1].toLowerCase()] = value;
  }
  return { attrs, body: lines.slice(closing + 1).join('\n').trim() };
}

function deriveDescription(body: string): string {
  const line = body
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#') && !l.startsWith('```'));
  return (line ?? '').slice(0, 120);
}

function listSkillResources(dir: string, maxDepth = 2, maxCount = 20): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string, depth: number) => {
    if (out.length >= maxCount || depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (out.length >= maxCount) return;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(abs, entry.name), childRel, depth + 1);
      } else if (
        entry.isFile() &&
        childRel !== 'SKILL.md' &&
        entry.name !== SKILL_SOURCE_META_FILE &&
        entry.name !== '.DS_Store'
      ) {
        out.push(childRel);
      }
    }
  };
  walk(dir, '', 0);
  return out;
}

const ROLE_SYNONYMS: Record<string, string> = {
  pm: 'clarifier',
  product: 'clarifier',
  clarifier: 'clarifier',
  产品: 'clarifier',
  产品经理: 'clarifier',
  arch: 'arch',
  architect: 'arch',
  架构: 'arch',
  架构师: 'arch',
  dev: 'dev',
  developer: 'dev',
  coder: 'dev',
  研发: 'dev',
  开发: 'dev',
  reviewer: 'reviewer',
  review: 'reviewer',
  qa: 'reviewer',
  评审: 'reviewer',
  测试: 'reviewer',
};

export function normalizeSkillRoleTag(raw: string): string {
  const key = raw.trim().toLowerCase();
  return ROLE_SYNONYMS[key] ?? key;
}

export function parseSkillRolesAttr(rawRoles?: string): string[] | undefined {
  if (!rawRoles || !rawRoles.trim()) return undefined;
  const cleaned = rawRoles.trim().replace(/^\[|\]$/g, '');
  const list = cleaned
    .split(/[,，\s]+/)
    .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
    .map(normalizeSkillRoleTag);
  return list.length > 0 ? Array.from(new Set(list)) : undefined;
}

export function isSkillEquippedForRole(skill: LoadedSkill, roleKey?: string | null): boolean {
  if (!skill.roles || skill.roles.length === 0) return true;
  if (!roleKey) return true;
  const normalizedTarget = normalizeSkillRoleTag(roleKey);
  return skill.roles.includes(normalizedTarget);
}

/**
 * Loads workspace-level skills (`.kite/skills`, `.claude/skills`, `.agents/skills`)
 * and user-level global skills (`~/.kite/skills`, `~/.claude/skills`, `~/.agents/skills`).
 * Workspace skills take precedence over global skills when names collide.
 */
export function loadWorkspaceSkills(
  repoRoot: string,
  maxCharsPerSkill = 3000,
  options?: { includeGlobal?: boolean; homeDir?: string; roleKey?: string | null }
): LoadedSkill[] {
  const results: LoadedSkill[] = [];
  const seen = new Set<string>();
  const includeGlobal = options?.includeGlobal ?? !process.env.VITEST;
  const homeDir = options?.homeDir ?? os.homedir();

  const searchRoots: Array<{ absDir: string; label: string }> = SKILL_DIRS.map((relDir) => ({
    absDir: path.join(repoRoot, relDir),
    label: relDir,
  }));

  if (includeGlobal && homeDir) {
    for (const relDir of SKILL_DIRS) {
      const absGlobal = path.join(homeDir, relDir);
      if (path.resolve(absGlobal) !== path.resolve(repoRoot, relDir)) {
        searchRoots.push({ absDir: absGlobal, label: `~/${relDir}` });
      }
    }
  }

  for (const { absDir, label } of searchRoots) {
    if (!fs.existsSync(absDir)) continue;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      let skillFilePath: string | null = null;
      let defaultName = '';
      let isDirSkill = false;
      if (entry.isFile() && entry.name.endsWith('.md')) {
        skillFilePath = path.join(absDir, entry.name);
        defaultName = entry.name.replace(/\.md$/, '');
      } else if (entry.isDirectory()) {
        const skillMd = path.join(absDir, entry.name, 'SKILL.md');
        if (fs.existsSync(skillMd)) {
          skillFilePath = skillMd;
          defaultName = entry.name;
          isDirSkill = true;
        }
      }
      if (!skillFilePath) continue;

      let raw: string;
      try {
        raw = fs.readFileSync(skillFilePath, 'utf-8');
      } catch {
        continue;
      }
      const { attrs, body } = parseFrontmatter(raw);
      const name = (attrs.name || defaultName).trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());

      const baseDir = isDirSkill ? path.dirname(skillFilePath) : absDir;
      let originUrl: string | undefined;
      if (isDirSkill) {
        const metaPath = path.join(baseDir, SKILL_SOURCE_META_FILE);
        if (fs.existsSync(metaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as {
              kind?: string;
              source?: string;
            };
            if (meta.kind === 'url' && typeof meta.source === 'string' && meta.source.trim()) {
              originUrl = meta.source.trim();
            }
          } catch {
            // ignore malformed source metadata
          }
        }
      }
      const roles = parseSkillRolesAttr(attrs.roles);
      const loaded: LoadedSkill = {
        name,
        description: (attrs.description || deriveDescription(body)).slice(0, 200),
        filePath: skillFilePath,
        content: raw.slice(0, maxCharsPerSkill),
        baseDir,
        sourceDir: label,
        resources: isDirSkill ? listSkillResources(baseDir) : [],
        ...(originUrl ? { originUrl, canRefresh: true } : {}),
        ...(roles ? { roles } : {}),
      };
      if (options?.roleKey && !isSkillEquippedForRole(loaded, options.roleKey)) {
        continue;
      }
      results.push(loaded);
    }
  }

  return results.slice(0, 20);
}

export function findWorkspaceSkill(repoRoot: string, name: string): LoadedSkill | null {
  const target = name.trim().replace(/^@/, '').toLowerCase();
  if (!target) return null;
  return loadWorkspaceSkills(repoRoot).find((s) => s.name.toLowerCase() === target) ?? null;
}

export function readSkillFile(skill: LoadedSkill, resource?: string, maxChars = 8000): string {
  if (!resource || !resource.trim()) {
    return fs.readFileSync(skill.filePath, 'utf-8').slice(0, maxChars);
  }
  const rel = resource.trim();
  if (path.isAbsolute(rel)) throw new Error(`Skill resource must be relative: ${rel}`);
  const target = resolveSafePath(skill.baseDir, rel);
  if (!fs.existsSync(target)) throw new Error(`Skill resource not found: ${rel}`);
  if (!fs.statSync(target).isFile()) throw new Error(`Skill resource is not a file: ${rel}`);
  return fs.readFileSync(target, 'utf-8').slice(0, maxChars);
}

/**
 * Loads the repository-level Experience Ledger (`.kite/memory.md`) for prompt injection.
 *
 * Entries are appended, so the newest lessons are at the end. When the ledger outgrows the
 * budget we keep the newest entries but cut on an entry boundary, so the agent never receives
 * a fragment that starts in the middle of a line, and we say how much was left out.
 */
export function loadProjectMemory(repoRoot: string, maxChars = 4000): string {
  const memPath = path.join(repoRoot, MEMORY_REL_PATH);
  if (!fs.existsSync(memPath)) return '';
  try {
    const content = fs.readFileSync(memPath, 'utf-8').trim();
    if (content.length <= maxChars) return content;

    const tail = content.slice(-maxChars);
    const entryStart = tail.indexOf('\n## ');
    // No entry boundary inside the window means a single entry is larger than the budget:
    // fall back to the nearest line boundary rather than a mid-line cut.
    const whole = entryStart >= 0 ? tail.slice(entryStart + 1) : tail.slice(tail.indexOf('\n') + 1);
    const omitted = content.length - whole.length;
    return `（经验账本共 ${content.length} 字符，已省略较早的 ${omitted} 字符；完整内容见 .kite/memory.md）\n${whole}`;
  } catch {
    return '';
  }
}

/**
 * Every lesson heading in `.kite/memory.md`, read from the whole file.
 *
 * Recall must not be limited by the prompt injection budget: an old lesson that no longer
 * fits the injected window still has to be findable when a new requirement mentions it.
 */
export function listProjectMemoryHeaders(repoRoot: string, limit = 500): string[] {
  const memPath = path.join(repoRoot, MEMORY_REL_PATH);
  if (!fs.existsSync(memPath)) return [];
  try {
    const headers = fs
      .readFileSync(memPath, 'utf-8')
      .split('\n')
      .filter((line) => line.startsWith('## '))
      .map((line) => line.replace(/^##\s+/, '').trim())
      .filter(Boolean);
    return headers.slice(-limit);
  } catch {
    return [];
  }
}

const TRANSIENT_RUNTIME_ERROR_PATTERNS: RegExp[] = [
  /\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|SOCKS|502 Bad Gateway|503 Service Unavailable|504 Gateway Timeout|429 Too Many Requests|Rate limit reached)\b/i,
  /^\s*Error:\s*(Request timed out|Connection error|fetch failed|socket hang up)\s*$/im,
];

const REUSABLE_RULE_SIGNAL_REGEX =
  /(约定|规范|禁止|必须|不要|务必|根因|规避|策略|配置|使用|改为|避免|must|never|always|should|convention|workaround|rule)/i;

/**
 * Memory Hygiene Guard (`M4`, inspired by `octop-memory`):
 * Rejects saving raw transient network/rate-limit error dumps into persistent `.kite/memory.md`
 * unless the entry also states an actionable engineering convention or workaround.
 */
export function isTransientRuntimeErrorNoise(title: string, detail: string): boolean {
  const combined = `${title}\n${detail}`.trim();
  const matchesTransient = TRANSIENT_RUNTIME_ERROR_PATTERNS.some((re) => re.test(combined));
  if (!matchesTransient) return false;
  // Allow genuine postmortems that explicitly articulate a reusable rule/convention
  if (REUSABLE_RULE_SIGNAL_REGEX.test(combined)) return false;
  return true;
}

/**
 * Appends a verified engineering lesson / convention into `.kite/memory.md`.
 */
export function appendProjectMemory(
  repoRoot: string,
  entry: { title: string; detail: string; author: string; roleTag?: string | null }
): string {
  const memPath = path.join(repoRoot, MEMORY_REL_PATH);
  fs.mkdirSync(path.dirname(memPath), { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const roleBadge = entry.roleTag ? ` [role:${normalizeSkillRoleTag(entry.roleTag)}]` : '';
  const block = `\n## [${date}]${roleBadge} ${entry.title} (by ${entry.author})\n${entry.detail.trim()}\n`;
  if (!fs.existsSync(memPath)) {
    fs.writeFileSync(memPath, `# Kite Project Memory (经验账本)\n${block}`, 'utf-8');
  } else {
    fs.appendFileSync(memPath, block, 'utf-8');
  }
  return memPath;
}

export interface ParsedMemoryRecord {
  scope: 'workspace' | 'global';
  filePath: string;
  date: string;
  roleTag: string | null;
  title: string;
  author: string;
  detail: string;
  rawBlock: string;
}

function resolveMemoryFilePath(
  repoRoot: string,
  scope: 'workspace' | 'global',
  homeDir: string = os.homedir()
): string {
  return scope === 'global'
    ? path.join(homeDir, '.kite', 'memory.md')
    : path.join(repoRoot, MEMORY_REL_PATH);
}

function parseMemoryFile(filePath: string, scope: 'workspace' | 'global'): ParsedMemoryRecord[] {
  if (!fs.existsSync(filePath)) return [];
  let raw = '';
  try {
    raw = fs.readFileSync(filePath, 'utf-8').trim();
  } catch {
    return [];
  }
  if (!raw) return [];
  const chunks = raw
    .split(/\n(?=## )/)
    .map((c) => c.trim())
    .filter((c) => c.startsWith('## '));

  return chunks.map((chunk) => {
    const lines = chunk.split('\n');
    const header = lines[0] ?? '';
    const detail = lines.slice(1).join('\n').trim();
    const m = /^##\s*(?:\[([^\]]+)\])?\s*(?:\[role:([^\]]+)\])?\s*(.*?)(?:\s*\(by\s+([^)]+)\))?\s*$/i.exec(
      header
    );
    return {
      scope,
      filePath,
      date: m?.[1]?.trim() ?? '',
      roleTag: m?.[2] ? normalizeSkillRoleTag(m[2]) : null,
      title: (m?.[3] ?? header.replace(/^##\s*/, '')).trim(),
      author: m?.[4]?.trim() ?? 'Kite',
      detail,
      rawBlock: chunk,
    };
  });
}

function writeMemoryRecords(
  filePath: string,
  scope: 'workspace' | 'global',
  records: Array<{ date: string; roleTag: string | null; title: string; author: string; detail: string }>
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const heading =
    scope === 'global' ? '# Kite Global Memory (用户级长期记忆)' : '# Kite Project Memory (经验账本)';
  const body = records
    .map((r) => {
      const roleBadge = r.roleTag ? ` [role:${normalizeSkillRoleTag(r.roleTag)}]` : '';
      return `## [${r.date}]${roleBadge} ${r.title} (by ${r.author})\n${r.detail.trim()}`;
    })
    .join('\n\n');
  fs.writeFileSync(filePath, body ? `${heading}\n\n${body}\n` : `${heading}\n`, 'utf-8');
}

/**
 * Structured memory CRUD (`remember` creates or updates matching title in-place;
 * `forget` deletes matching entries) across workspace `.kite/memory.md` or `~/.kite/memory.md`.
 */
export function manageMemoryEntry(
  repoRoot: string,
  input: {
    action: 'remember' | 'forget';
    scope?: 'workspace' | 'global';
    title?: string;
    detail?: string;
    query?: string;
    author?: string;
    roleTag?: string | null;
    homeDir?: string;
  }
): {
  ok: boolean;
  action: 'remember' | 'forget';
  scope: 'workspace' | 'global';
  filePath: string;
  updatedExisting?: boolean;
  removedCount?: number;
  removedTitles?: string[];
  error?: string;
} {
  const scope = input.scope ?? 'workspace';
  const filePath = resolveMemoryFilePath(repoRoot, scope, input.homeDir);
  const existing = parseMemoryFile(filePath, scope);

  if (input.action === 'remember') {
    const title = (input.title ?? '').trim();
    const detail = (input.detail ?? '').trim();
    if (!title || !detail) {
      return {
        ok: false,
        action: 'remember',
        scope,
        filePath,
        error: 'remember 操作必须同时提供非空的 title 与 detail',
      };
    }
    if (isTransientRuntimeErrorNoise(title, detail)) {
      return {
        ok: false,
        action: 'remember',
        scope,
        filePath,
        error: '已拦截瞬态网络/限流原始报错写入长期记忆，请提炼为明确的工程约定后重试。',
      };
    }
    const date = new Date().toISOString().slice(0, 10);
    const normTitle = title.toLowerCase();
    const matchIdx = existing.findIndex((r) => r.title.toLowerCase() === normTitle);
    const nextRecord = {
      date,
      roleTag: input.roleTag ?? null,
      title,
      author: input.author ?? 'Kite',
      detail,
    };
    let updatedExisting = false;
    if (matchIdx >= 0) {
      existing[matchIdx] = { ...existing[matchIdx], ...nextRecord };
      updatedExisting = true;
    } else {
      existing.push({ ...nextRecord, scope, filePath, rawBlock: '' });
    }
    writeMemoryRecords(filePath, scope, existing);
    return {
      ok: true,
      action: 'remember',
      scope,
      filePath,
      updatedExisting,
    };
  }

  const targetQuery = (input.query ?? input.title ?? '').trim().toLowerCase();
  if (!targetQuery) {
    return {
      ok: false,
      action: 'forget',
      scope,
      filePath,
      error: 'forget 操作必须提供要删除的记忆标题或关键词 (query / title)',
    };
  }
  const kept: ParsedMemoryRecord[] = [];
  const removedTitles: string[] = [];
  for (const rec of existing) {
    if (
      rec.title.toLowerCase().includes(targetQuery) ||
      rec.detail.toLowerCase().includes(targetQuery)
    ) {
      removedTitles.push(rec.title);
    } else {
      kept.push(rec);
    }
  }
  if (removedTitles.length > 0) {
    writeMemoryRecords(filePath, scope, kept);
  }
  return {
    ok: true,
    action: 'forget',
    scope,
    filePath,
    removedCount: removedTitles.length,
    removedTitles,
  };
}

export function searchMemoryEntries(
  repoRoot: string,
  options?: {
    query?: string;
    scope?: 'workspace' | 'global' | 'all';
    limit?: number;
    includeGlobal?: boolean;
    homeDir?: string;
  }
): Array<{
  scope: 'workspace' | 'global';
  date: string;
  title: string;
  roleTag: string | null;
  detail: string;
}> {
  const scope = options?.scope ?? 'all';
  const limit = Math.min(Math.max(options?.limit ?? 12, 1), 50);
  const homeDir = options?.homeDir ?? os.homedir();
  const allowGlobal = options?.includeGlobal ?? !process.env.VITEST;

  const records: ParsedMemoryRecord[] = [];
  if (scope === 'workspace' || scope === 'all') {
    records.push(...parseMemoryFile(resolveMemoryFilePath(repoRoot, 'workspace', homeDir), 'workspace'));
  }
  if ((scope === 'global' || (scope === 'all' && allowGlobal)) && homeDir) {
    const globalPath = resolveMemoryFilePath(repoRoot, 'global', homeDir);
    if (path.resolve(globalPath) !== path.resolve(repoRoot, MEMORY_REL_PATH)) {
      records.push(...parseMemoryFile(globalPath, 'global'));
    }
  }

  const q = (options?.query ?? '').trim().toLowerCase();
  const tokens = q
    .split(/[\s,.;:!?()[\]{}"'`/\\|<>+-]+/)
    .filter((t) => t.length >= 1);

  const scored = records
    .map((rec, idx) => {
      if (tokens.length === 0) return { rec, idx, score: 1 };
      const hay = `${rec.title}\n${rec.detail}`.toLowerCase();
      let score = 0;
      if (hay.includes(q)) score += 5;
      for (const tok of tokens) {
        if (rec.title.toLowerCase().includes(tok)) score += 3;
        else if (hay.includes(tok)) score += 1;
      }
      return { rec, idx, score };
    })
    .filter((item) => item.score > 0);

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.idx - a.idx));
  return scored.slice(0, limit).map(({ rec }) => ({
    scope: rec.scope,
    date: rec.date,
    title: rec.title,
    roleTag: rec.roleTag,
    detail: rec.detail,
  }));
}

/**
 * Recalls relevant full entries from `.kite/memory.md` filtered by optional `roleKey` and ranked
 * by query keyword overlap + recency, bounded by `maxChars` for user-tail `<recalled_memory>` injection.
 */
export function recallProjectMemoryEntries(
  repoRoot: string,
  options: { queryHint?: string; roleKey?: string | null; maxChars?: number } = {}
): string {
  const maxChars = options.maxChars ?? 4000;
  const memPath = path.join(repoRoot, MEMORY_REL_PATH);
  if (!fs.existsSync(memPath)) return '';
  let raw: string;
  try {
    raw = fs.readFileSync(memPath, 'utf-8').trim();
  } catch {
    return '';
  }
  if (!raw) return '';

  const chunks = raw
    .split(/\n(?=## )/)
    .map((c) => c.trim())
    .filter((c) => c.startsWith('## '));
  if (chunks.length === 0) return loadProjectMemory(repoRoot, maxChars);

  const normalizedRole = options.roleKey ? normalizeSkillRoleTag(options.roleKey) : null;
  const roleFiltered = chunks.filter((chunk) => {
    const firstLine = chunk.split('\n')[0] ?? '';
    const roleMatch = /\[role:([a-z0-9_-]+)\]/i.exec(firstLine);
    if (!roleMatch || !normalizedRole) return true;
    return normalizeSkillRoleTag(roleMatch[1]) === normalizedRole;
  });

  if (roleFiltered.length === 0) return '';

  const tokens = (options.queryHint ?? '')
    .toLowerCase()
    .split(/[\s,.;:!?()[\]{}"'`/\\|<>+-]+/)
    .filter((t) => t.length >= 2)
    .slice(0, 24);

  const scored = roleFiltered.map((chunk, idx) => {
    const lower = chunk.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 1;
    }
    return { chunk, idx, score };
  });

  // Sort highest relevance first, breaking ties by newest (largest index) first
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.idx - a.idx));

  const selected: string[] = [];
  let usedChars = 0;
  for (const item of scored) {
    if (usedChars + item.chunk.length + 2 > maxChars) {
      if (selected.length === 0) {
        selected.push(item.chunk.slice(0, maxChars));
      }
      break;
    }
    selected.push(item.chunk);
    usedChars += item.chunk.length + 2;
  }
  return selected.join('\n\n');
}

export interface LoadedMcpServer {
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  envKeys: string[];
  sourceFile: string;
  deferTools?: boolean;
}

export interface McpServerConfig extends LoadedMcpServer {
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

const MCP_CONFIG_FILES = ['.kite/mcp.json', '.mcp.json'];
export const GLOBAL_MCP_SOURCE_FILE = '~/.kite/mcp.json';
const TRUSTED_MCP_SOURCE_FILES = new Set(['.kite/mcp.json', GLOBAL_MCP_SOURCE_FILE]);

export function isTrustedMcpSourceFile(sourceFile: string): boolean {
  return TRUSTED_MCP_SOURCE_FILES.has(sourceFile);
}

export function normalizeSkillMarkdown(input: {
  name: string;
  description?: string;
  content: string;
}): {
  slug: string;
  finalMarkdown: string;
  resolvedName: string;
  resolvedDescription: string;
} {
  const rawContent = input.content.replace(/\r\n/g, '\n').trim();
  let resolvedName = input.name.trim();
  let resolvedDescription = (input.description ?? '').trim().replace(/\r?\n/g, ' ');
  let finalMarkdown: string;

  // 1) Standard multi-line YAML frontmatter (`---\n...\n---`) — preserve verbatim!
  if (rawContent.startsWith('---\n')) {
    const parsed = parseFrontmatter(rawContent);
    if (Object.keys(parsed.attrs).length > 0 || rawContent.includes('\n---')) {
      resolvedName = parsed.attrs.name || resolvedName;
      resolvedDescription =
        parsed.attrs.description || resolvedDescription || deriveDescription(parsed.body);
      finalMarkdown = `${rawContent}\n`;
    } else {
      finalMarkdown = [
        '---',
        `name: ${resolvedName}`,
        `description: ${resolvedDescription || deriveDescription(rawContent)}`,
        '---',
        '',
        rawContent,
        '',
      ].join('\n');
    }
  } else {
    // 2) Single-line compressed frontmatter (`--- name: xxx description: yyy --- body`)
    const inlineMatch = /^---\s+([\s\S]*?)\s+---\s*([\s\S]*)$/.exec(rawContent);
    const nameMatch = inlineMatch ? /(?:^|\s)name:\s*(\S+)/.exec(inlineMatch[1]) : null;
    if (inlineMatch && nameMatch) {
      const descMatch = /(?:^|\s)description:\s*([\s\S]*)$/.exec(
        inlineMatch[1].replace(/(?:^|\s)name:\s*\S+/, '').trim()
      );
      resolvedName = nameMatch[1].trim() || resolvedName;
      const body = inlineMatch[2].trim();
      resolvedDescription =
        (descMatch ? descMatch[1].trim().replace(/\r?\n/g, ' ') : '') ||
        resolvedDescription ||
        deriveDescription(body);
      finalMarkdown = [
        '---',
        `name: ${resolvedName}`,
        `description: ${resolvedDescription}`,
        '---',
        '',
        body,
        '',
      ].join('\n');
    } else {
      // 3) Plain Markdown body — wrap with clean YAML frontmatter
      resolvedDescription = resolvedDescription || deriveDescription(rawContent);
      finalMarkdown = [
        '---',
        `name: ${resolvedName}`,
        `description: ${resolvedDescription}`,
        '---',
        '',
        rawContent,
        '',
      ].join('\n');
    }
  }

  const slugSource = (input.name.trim() || resolvedName)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!slugSource) {
    throw new Error('技能名称不能为空，且仅支持字母、数字、中文、连字符或下划线');
  }

  return {
    slug: slugSource,
    finalMarkdown,
    resolvedName: resolvedName || slugSource,
    resolvedDescription,
  };
}

export function upsertSkillFile(params: {
  repoRoot: string;
  scope: 'global' | 'workspace';
  name: string;
  description?: string;
  content: string;
  homeDir?: string;
}): {
  filePath: string;
  sourceDir: string;
  name: string;
  description: string;
} {
  const { slug, finalMarkdown, resolvedName, resolvedDescription } = normalizeSkillMarkdown({
    name: params.name,
    description: params.description,
    content: params.content,
  });
  const home = params.homeDir ?? os.homedir();
  const baseRoot = params.scope === 'global' ? home : params.repoRoot;
  if (!baseRoot) throw new Error('无法解析目标根目录');
  const target = resolveSafePath(baseRoot, path.join('.kite', 'skills', slug, 'SKILL.md'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, finalMarkdown, 'utf-8');
  return {
    filePath: target,
    sourceDir: params.scope === 'global' ? '~/.kite/skills' : '.kite/skills',
    name: resolvedName,
    description: resolvedDescription,
  };
}

const MAX_IMPORTED_SKILL_FILES = 128;
const MAX_SINGLE_SKILL_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_SKILL_BYTES = 4 * 1024 * 1024;
const IGNORED_IMPORT_NAMES = new Set(['.git', 'node_modules', '__MACOSX', '.DS_Store']);

function locateSkillRootInDir(inputDir: string): { skillRoot: string; skillMdPath: string } {
  const findDirectSkillMd = (dir: string): string | null => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    const found = entries.find((e) => e.isFile() && e.name.toLowerCase() === 'skill.md');
    return found ? path.join(dir, found.name) : null;
  };

  const direct = findDirectSkillMd(inputDir);
  if (direct) return { skillRoot: inputDir, skillMdPath: direct };

  // Support archives/clones that wrap the skill inside one top-level folder
  const subdirs = fs
    .readdirSync(inputDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !IGNORED_IMPORT_NAMES.has(e.name) && !e.name.startsWith('.'));
  for (const sub of subdirs) {
    const candidateDir = path.join(inputDir, sub.name);
    const nested = findDirectSkillMd(candidateDir);
    if (nested) return { skillRoot: candidateDir, skillMdPath: nested };
  }

  throw new Error('所选目录中未找到 SKILL.md 文件');
}

export function importSkillFromDirectory(params: {
  sourceDir: string;
  repoRoot: string;
  scope: 'global' | 'workspace';
  overwrite?: boolean;
  originUrl?: string;
  homeDir?: string;
}): {
  filePath: string;
  sourceDir: string;
  name: string;
  description: string;
} {
  if (!fs.existsSync(params.sourceDir) || !fs.statSync(params.sourceDir).isDirectory()) {
    throw new Error(`导入源目录不存在：${params.sourceDir}`);
  }
  const { skillRoot, skillMdPath } = locateSkillRootInDir(params.sourceDir);
  const rawSkillMd = fs.readFileSync(skillMdPath, 'utf-8');
  const fallbackName = path.basename(skillRoot);
  const { slug, finalMarkdown, resolvedName, resolvedDescription } = normalizeSkillMarkdown({
    name: parseFrontmatter(rawSkillMd).attrs.name || fallbackName,
    content: rawSkillMd,
  });

  const home = params.homeDir ?? os.homedir();
  const baseRoot = params.scope === 'global' ? home : params.repoRoot;
  const targetDir = resolveSafePath(baseRoot, path.join('.kite', 'skills', slug));
  if (fs.existsSync(targetDir) && params.overwrite === false) {
    throw new Error(`目标已存在同名技能「${slug}」，如需替换请允许覆盖`);
  }

  // Validate supporting files before replacing targetDir
  const filesToCopy: Array<{ srcAbs: string; relPath: string }> = [];
  let totalBytes = Buffer.byteLength(finalMarkdown, 'utf-8');

  const walk = (absDir: string, relPrefix: string) => {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_IMPORT_NAMES.has(entry.name) || entry.name === SKILL_SOURCE_META_FILE) continue;
      if (entry.isSymbolicLink()) continue;
      const absChild = path.join(absDir, entry.name);
      const relChild = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (!relPrefix && entry.name.toLowerCase() === 'skill.md') continue;
      if (entry.isDirectory()) {
        walk(absChild, relChild);
      } else if (entry.isFile()) {
        if (filesToCopy.length >= MAX_IMPORTED_SKILL_FILES) {
          throw new Error(`技能附属文件超过上限（最多 ${MAX_IMPORTED_SKILL_FILES} 个文件）`);
        }
        const st = fs.statSync(absChild);
        if (st.size > MAX_SINGLE_SKILL_FILE_BYTES) {
          throw new Error(`附属文件 ${relChild} 超过 1 MiB 大小限制`);
        }
        totalBytes += st.size;
        if (totalBytes > MAX_TOTAL_SKILL_BYTES) {
          throw new Error('技能包总大小超过 4 MiB 限制');
        }
        filesToCopy.push({ srcAbs: absChild, relPath: relChild });
      }
    }
  };
  walk(skillRoot, '');

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  const targetSkillMd = path.join(targetDir, 'SKILL.md');
  fs.writeFileSync(targetSkillMd, finalMarkdown, 'utf-8');

  for (const item of filesToCopy) {
    const dest = resolveSafePath(targetDir, item.relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(item.srcAbs, dest);
  }

  if (params.originUrl && params.originUrl.trim()) {
    fs.writeFileSync(
      path.join(targetDir, SKILL_SOURCE_META_FILE),
      `${JSON.stringify({ kind: 'url', source: params.originUrl.trim(), updatedAt: Date.now() }, null, 2)}\n`,
      'utf-8'
    );
  }

  return {
    filePath: targetSkillMd,
    sourceDir: params.scope === 'global' ? '~/.kite/skills' : '.kite/skills',
    name: resolvedName,
    description: resolvedDescription,
  };
}

export async function importSkillFromArchive(params: {
  archivePath: string;
  repoRoot: string;
  scope: 'global' | 'workspace';
  overwrite?: boolean;
  homeDir?: string;
}): Promise<{
  filePath: string;
  sourceDir: string;
  name: string;
  description: string;
}> {
  if (!fs.existsSync(params.archivePath)) {
    throw new Error(`压缩包不存在：${params.archivePath}`);
  }
  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-skill-zip-'));
  try {
    const windows = process.platform === 'win32';
    const program = windows ? windowsSystemBinary('tar.exe') : 'unzip';
    const list = windows ? ['-tf', params.archivePath] : ['-Z1', params.archivePath];
    const { stdout: listOut } = await execFileAsync(program, list, {
      windowsHide: true,
      timeout: 15_000,
    });
    for (const rawEntry of listOut.split(/\r?\n/)) {
      const entry = rawEntry.trim();
      if (!entry) continue;
      if (path.isAbsolute(entry) || (windows && entry.includes(':')) || entry.split(/[\\/]/).includes('..')) {
        throw new Error(`拒绝解压包含越界路径的压缩包条目：${entry}`);
      }
    }
    const extract = windows
      ? ['-xf', params.archivePath, '-C', extractDir]
      : ['-oq', params.archivePath, '-d', extractDir];
    await execFileAsync(program, extract, {
      windowsHide: true,
      timeout: 30_000,
    });
    return importSkillFromDirectory({
      sourceDir: extractDir,
      repoRoot: params.repoRoot,
      scope: params.scope,
      overwrite: params.overwrite ?? true,
      homeDir: params.homeDir,
    });
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

function toRawMarkdownUrlIfBlob(parsed: URL): string {
  // Convert `https://github.com/<org>/<repo>/blob/<ref>/<path>` -> `https://raw.githubusercontent.com/<org>/<repo>/<ref>/<path>`
  if (parsed.hostname.toLowerCase() === 'github.com') {
    const m = /^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(parsed.pathname);
    if (m) {
      return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
    }
  }
  return parsed.toString();
}

export async function importSkillFromUrl(params: {
  url: string;
  repoRoot: string;
  scope: 'global' | 'workspace';
  overwrite?: boolean;
  homeDir?: string;
}): Promise<{
  filePath: string;
  sourceDir: string;
  name: string;
  description: string;
}> {
  const rawUrl = params.url.trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`技能导入 URL 格式无效：${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`技能导入 URL 仅支持 http/https 协议：${rawUrl}`);
  }

  // 1) GitHub / GitLab `/tree/<branch>/<subpath>` directory URL or `.git` repository URL
  const treeMatch = /^\/([^/]+)\/([^/]+?)(?:\.git)?\/(?:-\/)?tree\/([^/]+)(?:\/(.*))?$/.exec(
    parsed.pathname
  );
  const isBareGithubRepo =
    parsed.hostname.toLowerCase() === 'github.com' &&
    /^\/[^/]+\/[^/]+\/?$/.test(parsed.pathname) &&
    !parsed.pathname.toLowerCase().endsWith('.md');

  if (treeMatch || parsed.pathname.endsWith('.git') || isBareGithubRepo) {
    const cloneTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-skill-git-'));
    try {
      const repoCloneUrl = treeMatch
        ? `${parsed.origin}/${treeMatch[1]}/${treeMatch[2]}.git`
        : parsed.pathname.endsWith('.git')
          ? parsed.toString()
          : `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}.git`;
      const cloneArgs = ['clone', '--depth', '1'];
      if (treeMatch?.[3]) {
        cloneArgs.push('--branch', treeMatch[3]);
      }
      cloneArgs.push(repoCloneUrl, cloneTmp);
      await execFileAsync('git', cloneArgs, { timeout: 45_000 });
      const subDir = treeMatch?.[4] ? resolveSafePath(cloneTmp, treeMatch[4]) : cloneTmp;
      return importSkillFromDirectory({
        sourceDir: subDir,
        repoRoot: params.repoRoot,
        scope: params.scope,
        overwrite: params.overwrite ?? true,
        originUrl: rawUrl,
        homeDir: params.homeDir,
      });
    } finally {
      fs.rmSync(cloneTmp, { recursive: true, force: true });
    }
  }

  // 2) Direct HTTP/HTTPS `SKILL.md` (or GitHub `/blob/` URL)
  const fetchUrl = toRawMarkdownUrlIfBlob(parsed);
  const res = await fetch(fetchUrl, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    throw new Error(`拉取远程技能失败（HTTP ${res.status}）：${fetchUrl}`);
  }
  const text = await res.text();
  if (!text.trim()) {
    throw new Error('远程技能文件内容为空');
  }
  if (Buffer.byteLength(text, 'utf-8') > MAX_SINGLE_SKILL_FILE_BYTES) {
    throw new Error('远程技能文件超过 1 MiB 限制');
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  const lastSeg = segments[segments.length - 1] ?? 'imported-skill';
  const parentSeg = segments[segments.length - 2] ?? 'imported-skill';
  const fallbackName =
    lastSeg.toLowerCase() === 'skill.md'
      ? parentSeg
      : lastSeg.replace(/\.md$/i, '') || 'imported-skill';
  const saved = upsertSkillFile({
    repoRoot: params.repoRoot,
    scope: params.scope,
    name: parseFrontmatter(text).attrs.name || fallbackName,
    content: text,
    homeDir: params.homeDir,
  });
  fs.writeFileSync(
    path.join(path.dirname(saved.filePath), SKILL_SOURCE_META_FILE),
    `${JSON.stringify({ kind: 'url', source: rawUrl, updatedAt: Date.now() }, null, 2)}\n`,
    'utf-8'
  );
  return saved;
}

export async function refreshImportedSkill(params: {
  filePath: string;
  repoRoot: string;
  homeDir?: string;
}): Promise<{
  filePath: string;
  sourceDir: string;
  name: string;
  description: string;
}> {
  const home = params.homeDir ?? os.homedir();
  const repoSkillsRoot = path.resolve(params.repoRoot, '.kite', 'skills');
  const globalSkillsRoot = path.resolve(home, '.kite', 'skills');
  const resolved = path.resolve(params.filePath);
  const inRepo = resolved.startsWith(`${repoSkillsRoot}${path.sep}`);
  const inGlobal = resolved.startsWith(`${globalSkillsRoot}${path.sep}`);
  if (!inRepo && !inGlobal) {
    throw new Error('仅支持刷新 .kite/skills 或 ~/.kite/skills 下从远程导入的技能');
  }
  const skillDir = path.dirname(resolved);
  const metaPath = path.join(skillDir, SKILL_SOURCE_META_FILE);
  if (!fs.existsSync(metaPath)) {
    throw new Error('该技能未记录远程导入来源，无法自动同步更新');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as {
    kind?: string;
    source?: string;
  };
  if (meta.kind !== 'url' || !meta.source) {
    throw new Error('该技能来源元数据无效');
  }
  return importSkillFromUrl({
    url: meta.source,
    repoRoot: params.repoRoot,
    scope: inGlobal ? 'global' : 'workspace',
    overwrite: true,
    homeDir: home,
  });
}

export function upsertMcpServerConfig(params: {
  repoRoot: string;
  scope: 'global' | 'workspace';
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  homeDir?: string;
}): {
  filePath: string;
  sourceFile: string;
  name: string;
  transport: 'stdio' | 'http';
} {
  const serverName = params.name.trim();
  if (!serverName || serverName.length > 64 || /[\r\n\0]/.test(serverName)) {
    throw new Error('MCP 服务名称无效（需为 1-64 字符且不含控制字符）');
  }
  const home = params.homeDir ?? os.homedir();
  const baseRoot = params.scope === 'global' ? home : params.repoRoot;
  if (!baseRoot) throw new Error('无法解析 MCP 配置目标目录');
  const mcpPath = resolveSafePath(baseRoot, path.join('.kite', 'mcp.json'));

  let existing: { mcpServers?: Record<string, unknown> } = { mcpServers: {} };
  if (fs.existsSync(mcpPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(mcpPath, 'utf-8')) as {
        mcpServers?: Record<string, unknown>;
      };
    } catch {
      existing = { mcpServers: {} };
    }
  }
  const servers = { ...(existing.mcpServers ?? {}) };
  if (params.transport === 'http') {
    const rawUrl = (params.url ?? '').trim();
    if (!rawUrl) throw new Error('HTTP/SSE MCP 服务必须提供 url');
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      throw new Error(`MCP 服务 URL 格式无效：${rawUrl}`);
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error(`MCP 服务 URL 仅支持 http/https 协议：${rawUrl}`);
    }
    servers[serverName] = {
      url: rawUrl,
      ...(params.headers && Object.keys(params.headers).length > 0
        ? { headers: params.headers }
        : {}),
    };
  } else {
    const cmd = (params.command ?? '').trim();
    if (!cmd) throw new Error('stdio MCP 服务必须提供 command');
    servers[serverName] = {
      command: cmd,
      ...(params.args && params.args.length > 0 ? { args: params.args } : {}),
      ...(params.env && Object.keys(params.env).length > 0 ? { env: params.env } : {}),
    };
  }

  fs.mkdirSync(path.dirname(mcpPath), { recursive: true });
  fs.writeFileSync(
    mcpPath,
    `${JSON.stringify({ ...existing, mcpServers: servers }, null, 2)}\n`,
    'utf-8'
  );
  return {
    filePath: mcpPath,
    sourceFile: params.scope === 'global' ? GLOBAL_MCP_SOURCE_FILE : '.kite/mcp.json',
    name: serverName,
    transport: params.transport,
  };
}

export function deleteMcpServerConfig(params: {
  repoRoot: string;
  scope?: 'global' | 'workspace';
  name: string;
  homeDir?: string;
}): void {
  const home = params.homeDir ?? os.homedir();
  const baseRoot = params.scope === 'global' ? home : params.repoRoot;
  const mcpPath = resolveSafePath(baseRoot, path.join('.kite', 'mcp.json'));
  if (!fs.existsSync(mcpPath)) return;
  try {
    const existing = JSON.parse(fs.readFileSync(mcpPath, 'utf-8')) as {
      mcpServers?: Record<string, unknown>;
    };
    if (existing.mcpServers && params.name in existing.mcpServers) {
      delete existing.mcpServers[params.name];
      fs.writeFileSync(mcpPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf-8');
    }
  } catch {
    // ignore malformed json on delete
  }
}

function toStringRecord(input: unknown): Record<string, string> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (value !== undefined && value !== null) out[key] = String(value);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Loads raw workspace + user-level global MCP configs including env/header values for the runtime client.
 * Workspace configs take precedence over `~/.kite/mcp.json` when server names collide.
 * Never inject this return value into prompts; use loadWorkspaceMcpServers() for display.
 */
export function loadWorkspaceMcpConfigs(
  repoRoot: string,
  options?: { includeGlobal?: boolean; homeDir?: string }
): McpServerConfig[] {
  const results: McpServerConfig[] = [];
  const seen = new Set<string>();
  const includeGlobal = options?.includeGlobal ?? !process.env.VITEST;
  const homeDir = options?.homeDir ?? os.homedir();

  const sources: Array<{ absPath: string; sourceFile: string }> = MCP_CONFIG_FILES.map(
    (relPath) => ({
      absPath: path.join(repoRoot, relPath),
      sourceFile: relPath,
    })
  );

  if (includeGlobal && homeDir) {
    const absGlobal = path.join(homeDir, '.kite', 'mcp.json');
    if (path.resolve(absGlobal) !== path.resolve(repoRoot, '.kite', 'mcp.json')) {
      sources.push({ absPath: absGlobal, sourceFile: GLOBAL_MCP_SOURCE_FILE });
    }
  }

  for (const { absPath, sourceFile } of sources) {
    if (!fs.existsSync(absPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(absPath, 'utf-8')) as {
        mcpServers?: Record<
          string,
          {
            command?: string;
            args?: unknown[];
            url?: string;
            env?: Record<string, unknown>;
            headers?: Record<string, unknown>;
            deferTools?: boolean;
            defer_tools?: boolean;
          }
        >;
      };
      const servers = parsed?.mcpServers;
      if (!servers || typeof servers !== 'object') continue;

      for (const [name, cfg] of Object.entries(servers)) {
        if (!name || seen.has(name) || !cfg || typeof cfg !== 'object') continue;
        seen.add(name);
        const envKeys =
          cfg.env && typeof cfg.env === 'object' ? Object.keys(cfg.env).sort() : [];
        const env = toStringRecord(cfg.env);
        const headers = toStringRecord(cfg.headers);
        const deferTools =
          typeof cfg.deferTools === 'boolean'
            ? cfg.deferTools
            : typeof cfg.defer_tools === 'boolean'
              ? cfg.defer_tools
              : undefined;
        if (typeof cfg.url === 'string' && cfg.url.trim()) {
          results.push({
            name,
            transport: 'http',
            url: cfg.url.trim(),
            envKeys,
            sourceFile,
            ...(deferTools !== undefined ? { deferTools } : {}),
            ...(env ? { env } : {}),
            ...(headers ? { headers } : {}),
          });
        } else if (typeof cfg.command === 'string' && cfg.command.trim()) {
          results.push({
            name,
            transport: 'stdio',
            command: cfg.command.trim(),
            args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
            envKeys,
            sourceFile,
            ...(deferTools !== undefined ? { deferTools } : {}),
            ...(env ? { env } : {}),
            ...(headers ? { headers } : {}),
          });
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return results.slice(0, 24);
}

/**
 * Auto-detects workspace & global MCP server configs from `.kite/mcp.json`, `.mcp.json`,
 * and `~/.kite/mcp.json`. Never exposes raw env secret values.
 */
export function loadWorkspaceMcpServers(
  repoRoot: string,
  options?: { includeGlobal?: boolean; homeDir?: string }
): LoadedMcpServer[] {
  return loadWorkspaceMcpConfigs(repoRoot, options).map((cfg) => ({
    name: cfg.name,
    transport: cfg.transport,
    command: cfg.command,
    args: cfg.args,
    url: cfg.url,
    envKeys: cfg.envKeys,
    sourceFile: cfg.sourceFile,
    ...(cfg.deferTools !== undefined ? { deferTools: cfg.deferTools } : {}),
  }));
}
