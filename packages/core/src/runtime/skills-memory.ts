import fs from 'node:fs';
import path from 'node:path';

export interface LoadedSkill {
  name: string;
  filePath: string;
  content: string;
}

const SKILL_DIRS = ['.kite/skills', '.claude/skills'];
const MEMORY_REL_PATH = '.kite/memory.md';

/**
 * Loads workspace-level Markdown skills from `.kite/skills/*.md` (with `.claude/skills` fallback).
 */
export function loadWorkspaceSkills(repoRoot: string, maxCharsPerSkill = 3000): LoadedSkill[] {
  const results: LoadedSkill[] = [];
  const seen = new Set<string>();

  for (const relDir of SKILL_DIRS) {
    const absDir = path.join(repoRoot, relDir);
    if (!fs.existsSync(absDir)) continue;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        const name = entry.name.replace(/\.md$/, '');
        if (seen.has(name)) continue;
        seen.add(name);
        try {
          const fullPath = path.join(absDir, entry.name);
          const content = fs.readFileSync(fullPath, 'utf-8').slice(0, maxCharsPerSkill);
          results.push({ name, filePath: fullPath, content });
        } catch {
          // ignore unreadable files
        }
      } else if (entry.isDirectory()) {
        const skillMd = path.join(absDir, entry.name, 'SKILL.md');
        if (fs.existsSync(skillMd) && !seen.has(entry.name)) {
          seen.add(entry.name);
          try {
            const content = fs.readFileSync(skillMd, 'utf-8').slice(0, maxCharsPerSkill);
            results.push({ name: entry.name, filePath: skillMd, content });
          } catch {
            // ignore
          }
        }
      }
    }
  }

  return results.slice(0, 8);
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

const MCP_CONFIG_FILES = ['.kite/mcp.json', '.mcp.json'];

/**
 * Auto-detects workspace MCP server configurations from `.kite/mcp.json` (priority)
 * and `.mcp.json` (fallback). Never exposes raw env secret values.
 */
export function loadWorkspaceMcpServers(repoRoot: string): LoadedMcpServer[] {
  const results: LoadedMcpServer[] = [];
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
        if (typeof cfg.url === 'string' && cfg.url.trim()) {
          results.push({
            name,
            transport: 'http',
            url: cfg.url.trim(),
            envKeys,
            sourceFile: relPath,
          });
        } else if (typeof cfg.command === 'string' && cfg.command.trim()) {
          results.push({
            name,
            transport: 'stdio',
            command: cfg.command.trim(),
            args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
            envKeys,
            sourceFile: relPath,
          });
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return results.slice(0, 16);
}
