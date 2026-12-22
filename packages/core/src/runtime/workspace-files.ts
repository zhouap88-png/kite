import fs from 'node:fs';
import path from 'node:path';

const IGNORED_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-release',
  'out',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.vite',
  '.cache',
  '.relay-worktrees',
  '__pycache__',
  'target',
  'vendor',
]);

export interface ListWorkspaceFilesOptions {
  maxFiles?: number;
  maxDepth?: number;
}

/**
 * Safely indexes workspace files as sorted POSIX relative paths without following symlinks
 * or descending into build/dependency/trace folders.
 */
export function listWorkspaceFiles(
  rootDir: string,
  options: ListWorkspaceFilesOptions = {}
): string[] {
  const maxFiles = options.maxFiles ?? 2000;
  const maxDepth = options.maxDepth ?? 8;
  if (!rootDir || !fs.existsSync(rootDir)) return [];

  const resolvedRoot = path.resolve(rootDir);
  const results: string[] = [];

  const walk = (currentDir: string, relPrefix: string, depth: number) => {
    if (depth > maxDepth || results.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (entry.isSymbolicLink()) continue;
      if (entry.name === '.DS_Store') continue;

      const relPosix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (IGNORED_DIR_NAMES.has(entry.name)) continue;
        if (relPosix === '.kite/traces') continue;
        walk(path.join(currentDir, entry.name), relPosix, depth + 1);
      } else if (entry.isFile()) {
        results.push(relPosix);
      }
    }
  };

  walk(resolvedRoot, '', 0);
  return results;
}

function expandBracePatterns(pattern: string): string[] {
  const braceMatch = /\{([^{}]+)\}/.exec(pattern);
  if (!braceMatch) return [pattern];
  const prefix = pattern.slice(0, braceMatch.index);
  const suffix = pattern.slice(braceMatch.index + braceMatch[0].length);
  return braceMatch[1]
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => expandBracePatterns(`${prefix}${part}${suffix}`));
}

function compileGlobRegex(rawPattern: string): RegExp {
  const normalized = rawPattern.replace(/\\/g, '/').replace(/^\.\//, '');
  const hasSlash = normalized.includes('/');
  const escaped = normalized
    .replace(/[.+^$()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '::GLOBSTAR_SLASH::')
    .replace(/\*\*/g, '::GLOBSTAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/::GLOBSTAR_SLASH::/g, '(?:.+/)?')
    .replace(/::GLOBSTAR::/g, '.*');
  return hasSlash ? new RegExp(`^${escaped}$`) : new RegExp(`(^|/)${escaped}$`);
}

export function globWorkspaceFiles(
  rootDir: string,
  pattern: string,
  options?: { subdir?: string; maxResults?: number }
): { matches: string[]; truncated: boolean } {
  const maxResults = Math.min(Math.max(options?.maxResults ?? 120, 1), 500);
  const subdir = (options?.subdir ?? '.').replace(/\\/g, '/').replace(/^\.\/+|\/+$/g, '');
  const scanRoot =
    subdir && subdir !== '.' ? path.resolve(rootDir, subdir) : path.resolve(rootDir);
  if (!scanRoot.startsWith(path.resolve(rootDir)) || !fs.existsSync(scanRoot)) {
    return { matches: [], truncated: false };
  }

  const allFiles = listWorkspaceFiles(scanRoot, { maxFiles: 8000, maxDepth: 12 });
  const regexes = expandBracePatterns(pattern.trim() || '**/*').map(compileGlobRegex);
  const matches: string[] = [];
  let truncated = false;

  for (const rel of allFiles) {
    const fullRel = subdir && subdir !== '.' ? `${subdir}/${rel}` : rel;
    if (regexes.some((re) => re.test(rel) || re.test(fullRel))) {
      if (matches.length >= maxResults) {
        truncated = true;
        break;
      }
      matches.push(fullRel);
    }
  }

  return { matches, truncated };
}
