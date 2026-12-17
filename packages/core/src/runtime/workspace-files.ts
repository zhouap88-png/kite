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
