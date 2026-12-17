import fs from 'node:fs';
import path from 'node:path';
import { listWorkspaceFiles } from './workspace-files.js';

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rs',
]);

const MAX_READ_BYTES_PER_FILE = 24 * 1024;
const MAX_SCANNED_CODE_FILES = 120;
const MAX_SYMBOLS_PER_FILE = 8;

export interface RepoMapOptions {
  maxChars?: number;
  maxFiles?: number;
}

function extractQueryTokens(queryText: string): string[] {
  if (!queryText) return [];
  const raw = queryText
    .toLowerCase()
    .match(/[a-z0-9_.-]{2,}|[\u4e00-\u9fa5]{2,}/g);
  if (!raw) return [];
  return Array.from(new Set(raw)).slice(0, 24);
}

function extractSymbols(filePath: string, source: string): string[] {
  const ext = path.extname(filePath).toLowerCase();
  const found: string[] = [];
  const add = (name: string | undefined) => {
    if (!name || name.length < 2) return;
    if (!found.includes(name) && found.length < MAX_SYMBOLS_PER_FILE) {
      found.push(name);
    }
  };

  const lines = source.split(/\r?\n/);
  for (const line of lines) {
    if (found.length >= MAX_SYMBOLS_PER_FILE) break;
    if (ext === '.py') {
      const m = /^(?:async\s+)?def\s+([A-Za-z_]\w*)|^class\s+([A-Za-z_]\w*)/.exec(line);
      add(m?.[1] ?? m?.[2]);
    } else if (ext === '.go') {
      const m =
        /^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)|^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/.exec(
          line
        );
      add(m?.[1] ?? m?.[2]);
    } else if (ext === '.rs') {
      const m = /^pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type)\s+([A-Za-z_]\w*)/.exec(line);
      add(m?.[1]);
    } else {
      const m =
        /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|const|enum)\s+([A-Za-z_$][\w$]*)/.exec(
          line
        );
      add(m?.[1]);
    }
  }
  return found;
}

/**
 * Builds a compact, relevance-ranked structural skeleton of workspace source files and
 * their exported symbols within a strict character budget.
 */
export function buildRepoMap(
  rootDir: string,
  queryText = '',
  options: RepoMapOptions = {}
): string {
  const maxChars = options.maxChars ?? 2200;
  const header = '## 仓库符号地图 (Repo Map)';
  if (maxChars <= header.length + 12) return '';

  const allFiles = listWorkspaceFiles(rootDir, {
    maxFiles: options.maxFiles ?? 400,
    maxDepth: 6,
  });
  const codeFiles = allFiles.filter((rel) => CODE_EXTENSIONS.has(path.extname(rel).toLowerCase()));
  if (codeFiles.length === 0) return '';

  const tokens = extractQueryTokens(queryText);

  // Pre-sort candidate files so relevant paths get symbol-scanned first on large monorepos
  const preScored = codeFiles.map((rel) => {
    const lower = rel.toLowerCase();
    const isTest = /(?:^|\/)(?:__tests__|tests?)\/|\.(?:test|spec)\.[^.]+$/i.test(rel);
    let pathScore = isTest ? -2 : 2;
    if (/(?:^|\/)(?:index|orchestrator|app|main|server|types)\.[^.]+$/i.test(rel)) {
      pathScore += 2;
    }
    for (const tok of tokens) {
      if (lower.includes(tok)) pathScore += 8;
    }
    return { rel, pathScore };
  });
  preScored.sort((a, b) => b.pathScore - a.pathScore || a.rel.localeCompare(b.rel));

  const resolvedRoot = path.resolve(rootDir);
  const ranked: Array<{ line: string; score: number; rel: string }> = [];

  for (const item of preScored.slice(0, MAX_SCANNED_CODE_FILES)) {
    const absPath = path.join(resolvedRoot, item.rel);
    let symbols: string[] = [];
    try {
      const fd = fs.openSync(absPath, 'r');
      try {
        const buf = Buffer.alloc(MAX_READ_BYTES_PER_FILE);
        const bytesRead = fs.readSync(fd, buf, 0, MAX_READ_BYTES_PER_FILE, 0);
        const snippet = buf.subarray(0, bytesRead).toString('utf-8');
        symbols = extractSymbols(item.rel, snippet);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      continue;
    }

    let score = item.pathScore + (symbols.length > 0 ? 1 : 0);
    const symLower = symbols.map((s) => s.toLowerCase());
    for (const tok of tokens) {
      if (symLower.some((s) => s === tok)) score += 15;
      else if (symLower.some((s) => s.includes(tok))) score += 7;
    }

    const line =
      symbols.length > 0 ? `- \`${item.rel}\`: ${symbols.join(', ')}` : `- \`${item.rel}\``;
    ranked.push({ line, score, rel: item.rel });
  }

  ranked.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));

  const chosenLines: string[] = [header];
  let usedChars = header.length;

  for (const entry of ranked) {
    const nextLen = usedChars + 1 + entry.line.length;
    if (nextLen > maxChars) continue;
    chosenLines.push(entry.line);
    usedChars = nextLen;
  }

  if (chosenLines.length <= 1) return '';
  return chosenLines.join('\n');
}
