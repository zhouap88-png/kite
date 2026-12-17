import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveSafePath } from '../worktree/worktree-manager.js';

export interface LoadedSkill {
  name: string;
  description: string;
  filePath: string;
  content: string;
  baseDir: string;
  sourceDir: string;
  resources: string[];
}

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
      } else if (entry.isFile() && childRel !== 'SKILL.md') {
        out.push(childRel);
      }
    }
  };
  walk(dir, '', 0);
  return out;
}

/**
 * Loads workspace-level skills (`.kite/skills`, `.claude/skills`, `.agents/skills`)
 * and user-level global skills (`~/.kite/skills`, `~/.claude/skills`, `~/.agents/skills`).
 * Workspace skills take precedence over global skills when names collide.
 */
export function loadWorkspaceSkills(
  repoRoot: string,
  maxCharsPerSkill = 3000,
  options?: { includeGlobal?: boolean; homeDir?: string }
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
      results.push({
        name,
        description: (attrs.description || deriveDescription(body)).slice(0, 200),
        filePath: skillFilePath,
        content: raw.slice(0, maxCharsPerSkill),
        baseDir,
        sourceDir: label,
        resources: isDirSkill ? listSkillResources(baseDir) : [],
      });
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

/**
 * Appends a verified engineering lesson / convention into `.kite/memory.md`.
 */
export function appendProjectMemory(
  repoRoot: string,
  entry: { title: string; detail: string; author: string }
): string {
  const memPath = path.join(repoRoot, MEMORY_REL_PATH);
  fs.mkdirSync(path.dirname(memPath), { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const block = `\n## [${date}] ${entry.title} (by ${entry.author})\n${entry.detail.trim()}\n`;
  if (!fs.existsSync(memPath)) {
    fs.writeFileSync(memPath, `# Kite Project Memory (经验账本)\n${block}`, 'utf-8');
  } else {
    fs.appendFileSync(memPath, block, 'utf-8');
  }
  return memPath;
}

export interface LoadedMcpServer {
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  url?: string;
  envKeys: string[];
  sourceFile: string;
}

export interface McpServerConfig extends LoadedMcpServer {
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

const MCP_CONFIG_FILES = ['.kite/mcp.json', '.mcp.json'];

function toStringRecord(input: unknown): Record<string, string> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (value !== undefined && value !== null) out[key] = String(value);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Loads raw workspace MCP configs including env/header values for the runtime client.
 * Never inject this return value into prompts; use loadWorkspaceMcpServers() for display.
 */
export function loadWorkspaceMcpConfigs(repoRoot: string): McpServerConfig[] {
  const results: McpServerConfig[] = [];
  const seen = new Set<string>();

  for (const relPath of MCP_CONFIG_FILES) {
    const absPath = path.join(repoRoot, relPath);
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
        if (typeof cfg.url === 'string' && cfg.url.trim()) {
          results.push({
            name,
            transport: 'http',
            url: cfg.url.trim(),
            envKeys,
            sourceFile: relPath,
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
            sourceFile: relPath,
            ...(env ? { env } : {}),
            ...(headers ? { headers } : {}),
          });
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return results.slice(0, 16);
}

/**
 * Auto-detects workspace MCP server configs from `.kite/mcp.json` (priority)
 * and `.mcp.json` (fallback). Never exposes raw env secret values.
 */
export function loadWorkspaceMcpServers(repoRoot: string): LoadedMcpServer[] {
  return loadWorkspaceMcpConfigs(repoRoot).map((cfg) => ({
    name: cfg.name,
    transport: cfg.transport,
    command: cfg.command,
    args: cfg.args,
    url: cfg.url,
    envKeys: cfg.envKeys,
    sourceFile: cfg.sourceFile,
  }));
}
