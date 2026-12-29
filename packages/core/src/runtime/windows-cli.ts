import fs from 'node:fs';
import path from 'node:path';

const win = path.win32;

interface FileAccess {
  isFile(file: string): boolean;
  read(file: string): string;
}

const disk: FileAccess = {
  isFile(file) {
    try { return fs.statSync(file).isFile(); } catch { return false; }
  },
  read(file) {
    if (fs.statSync(file).size > 128 * 1024) throw new Error('Unsupported CLI wrapper');
    return fs.readFileSync(file, 'utf8');
  },
};

function searchDirs(search: string): string[] {
  // Empty entries, "." and drive-relative directories could execute a binary in
  // the repository just opened by the user. Resolve only explicit directories.
  return search.split(';').map((part) => part.trim().replace(/^"(.*)"$/, '$1'))
    .filter((part) => /^(?:[a-z]:[\\/]|\\\\)/i.test(part));
}

export function windowsCliPath(base: string, home: string, env: NodeJS.ProcessEnv = process.env): string {
  const extra = [
    win.join(home, '.local', 'bin'),
    win.join(env.APPDATA || win.join(home, 'AppData', 'Roaming'), 'npm'),
    win.join(home, '.cargo', 'bin'),
    win.join(home, '.workbuddy', 'bin'),
    win.join(home, '.codebuddy', 'bin'),
    win.join(env.ProgramFiles || 'C:\\Program Files', 'nodejs'),
  ];
  const unique = new Map<string, string>();
  for (const dir of [...searchDirs(base), ...extra]) {
    const key = win.normalize(dir).toLowerCase();
    if (!unique.has(key)) unique.set(key, dir);
  }
  return Array.from(unique.values()).join(';');
}

interface Invocation {
  command: string;
  args: string[];
}

// npm shims are batch files. Read the package entry point instead of running a
// shell with model-generated prompts, embedded quotes or workspace paths.
function npmInvocation(file: string, dirs: string[], io: FileAccess): Invocation | null {
  const dir = win.dirname(file);
  const node = [dir, ...dirs].map((item) => win.join(item, 'node.exe')).find((item) => io.isFile(item));
  if (!node) return null;
  const name = win.basename(file).toLowerCase();
  let text: string;
  try { text = io.read(file); } catch { return null; }
  const entries = /(?:%~dp0|%dp0%)[\\/]*(node_modules[\\/][^"\r\n%]+?\.(?:[cm]?js|exe))"/gi;
  for (const match of text.matchAll(entries)) {
    if (/^np[mx]\.cmd$/.test(name) && win.basename(match[1]) !== name.slice(0, 3) + '-cli.js') continue;
    if (match[1].split(/[\\/]/).includes('..') || match[1].includes(':')) continue;
    const entry = win.join(dir, match[1]);
    if (!io.isFile(entry)) continue;
    return /\.exe$/i.test(entry) ? { command: entry, args: [] } : { command: node, args: [entry] };
  }
  return null;
}

function resolveWindowsCli(bin: string, search: string, io: FileAccess) {
  const dirs = searchDirs(search);
  const bases = win.isAbsolute(bin) ? [bin] :
    win.basename(bin) === bin ? dirs.map((dir) => win.join(dir, bin)) : [];
  for (const base of bases) {
    const names = /\.(?:exe|com|cmd)$/i.test(base) ? [base] : [base + '.exe', base + '.com', base + '.cmd'];
    for (const file of names) {
      if (!io.isFile(file)) continue;
      const invocation = /\.cmd$/i.test(file) ? npmInvocation(file, dirs, io) : { command: file, args: [] };
      if (invocation) return { file, ...invocation };
    }
  }
  return null;
}

export function findWindowsCli(bin: string, search: string, io = disk): string | null {
  return resolveWindowsCli(bin, search, io)?.file ?? null;
}

export function windowsInvocation(bin: string, args: string[], search: string, io = disk): Invocation {
  const result = resolveWindowsCli(bin, search, io);
  if (!result) throw new Error('无法启动 ' + bin + '。请检查 PATH、原生程序或 npm 启动脚本及 Node.js。');
  return { command: result.command, args: [...result.args, ...args] };
}
