import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from './skills-memory.js';

export interface CustomAgentProfile {
  name: string;
  description: string;
  tools: string[] | null;
  systemPrompt: string;
  filePath: string;
  sourceDir: string;
}

const AGENT_DIRS = ['.kite/agents', '.claude/agents'];
const MAX_AGENTS = 20;

function parseToolList(raw: string | undefined): string[] | null {
  if (!raw) return null;
  const tools = raw
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  return tools.length > 0 ? tools : null;
}

/**
 * Loads custom subagent profiles from `.kite/agents/*.md` (priority) and
 * `.claude/agents/*.md`. Frontmatter supports name/description/tools; the body
 * is the subagent system prompt.
 */
export function loadCustomAgents(repoRoot: string): CustomAgentProfile[] {
  const results: CustomAgentProfile[] = [];
  const seen = new Set<string>();

  for (const relDir of AGENT_DIRS) {
    const absDir = path.join(repoRoot, relDir);
    if (!fs.existsSync(absDir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const filePath = path.join(absDir, entry.name);
      let raw: string;
      try {
        raw = fs.readFileSync(filePath, 'utf-8');
      } catch {
        continue;
      }
      const { attrs, body } = parseFrontmatter(raw);
      const name = (attrs.name || entry.name.replace(/\.md$/, '')).trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      const description = (attrs.description || '').trim().slice(0, 200);
      results.push({
        name,
        description,
        tools: parseToolList(attrs.tools),
        systemPrompt: body.trim(),
        filePath,
        sourceDir: relDir,
      });
    }
  }

  return results.slice(0, MAX_AGENTS);
}

export function resolveCustomAgent(repoRoot: string, roleName: string): CustomAgentProfile | null {
  const target = roleName.trim().toLowerCase();
  if (!target) return null;
  return loadCustomAgents(repoRoot).find((a) => a.name.toLowerCase() === target) ?? null;
}
