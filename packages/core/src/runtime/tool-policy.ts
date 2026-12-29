import type { Actor, AppSettings, Message } from '../types.js';

export type CommandRiskLevel = 'safe' | 'caution' | 'dangerous';

/**
 * Safe read-only tool ceiling applied when a turn is triggered by a non-owner in a shared group
 * (e.g. Feishu group chat with `feishuGroupOwnerToolsOnly !== false`, or untrusted sender metadata).
 */
export const READ_ONLY_GROUP_TOOL_CEILING = [
  'list_dir',
  'glob_files',
  'read_file',
  'grep_search',
  'git_diff',
  'read_skill',
  'tool_search',
  'web_fetch',
  'web_search',
  'search_memory',
] as const;

export interface GroupSenderSecurityMeta {
  isOwner?: boolean;
  untrustedSender?: boolean;
  feishuChatType?: 'p2p' | 'group';
  feishuOpenId?: string;
  allowedToolsCeiling?: string[];
}

/**
 * Per-invocation tool ceiling with Merged-Message Intersection (`M3`, inspired by `octop-gateway`):
 * Inspects all trailing human messages since the last agent response. If ANY message comes from
 * an untrusted / non-owner group source, the entire invocation's `effectiveAllowedTools` is
 * clamped to the set intersection across all trailing messages so an untrusted group message
 * can never piggyback on an owner's turn to execute `write_file`, `edit_file`, or `run_command`.
 */
export function computeEffectiveAllowedTools(params: {
  actorAllowedTools: string[];
  allMessages: Message[];
  actorsById: Map<string, Actor>;
  settings: Partial<AppSettings>;
}): string[] | undefined {
  const { actorAllowedTools, allMessages, actorsById, settings } = params;
  const trailingHumanMessages: Message[] = [];
  for (let i = allMessages.length - 1; i >= 0; i--) {
    const m = allMessages[i];
    if (m.msgType === 'tool_trace') continue;
    const sender = actorsById.get(m.actorId);
    if (sender?.kind === 'agent') break;
    if (m.msgType === 'text') {
      trailingHumanMessages.push(m);
    }
  }
  if (trailingHumanMessages.length === 0) return undefined;

  const groupOwnerOnly = settings.feishuGroupOwnerToolsOnly !== false;
  const ceilings: Set<string>[] = [];

  for (const m of trailingHumanMessages) {
    const meta =
      m.payload && typeof m.payload === 'object'
        ? (m.payload as GroupSenderSecurityMeta)
        : null;

    if (meta && Array.isArray(meta.allowedToolsCeiling)) {
      ceilings.push(new Set(meta.allowedToolsCeiling));
      continue;
    }
    if (meta?.untrustedSender === true) {
      ceilings.push(new Set(READ_ONLY_GROUP_TOOL_CEILING));
      continue;
    }
    if (
      m.sourceChannel === 'feishu' &&
      groupOwnerOnly &&
      meta?.isOwner !== true &&
      meta?.feishuChatType !== 'p2p'
    ) {
      ceilings.push(new Set(READ_ONLY_GROUP_TOOL_CEILING));
    }
  }

  if (ceilings.length === 0) return undefined;

  // Base actor capabilities (including implicit read-only helpers `read_skill` / `tool_search`)
  const baseCandidates = Array.from(
    new Set([...actorAllowedTools, 'read_skill', 'tool_search'])
  );
  return baseCandidates.filter((toolName) => ceilings.every((c) => c.has(toolName)));
}

export interface CommandPolicyResult {
  level: CommandRiskLevel;
  allowed: boolean;
  reason?: string;
}

const DANGEROUS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bsudo\b/, reason: '提权执行 (sudo)' },
  { pattern: /\bgit\s+reset\s+--hard\b/, reason: '硬重置工作区丢弃改动 (git reset --hard)' },
  {
    pattern: /\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(sh|bash|zsh|python[0-9.]*|node|perl|ruby)\b/,
    reason: '管道执行远程脚本 (curl | sh)',
  },
  { pattern: /\b(mkfs|dd\s+if=|shutdown|reboot|killall)\b/, reason: '高危系统级命令' },
  { pattern: />\s*\/(etc|usr|System|bin)\//, reason: '尝试写入系统受保护目录' },
];

const SAFE_PREFIXES = [
  'ls',
  'pwd',
  'cat',
  'head',
  'tail',
  'wc',
  'find',
  'rg',
  'grep',
  'git status',
  'git diff',
  'git log',
  'git branch',
  'node -v',
  'pnpm test',
  'pnpm typecheck',
  'pnpm build',
  'npm test',
  'vitest',
  'pytest',
  'tsc',
];

const SEGMENT_SEPARATOR = /&&|\|\||\$\(|[;|&\n`()]/;
const WRAPPERS = new Set(['timeout', 'nice', 'nohup', 'command', 'builtin', 'exec', 'env', 'xargs', 'time', 'stdbuf', 'noglob']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'eval']);
const FIND_EXEC_FLAGS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
// Paths that make checkout/restore throw away *every* uncommitted change, not just one file.
const WHOLE_TREE_PATHSPECS = new Set(['.', ':', ':/', '*', './*', './', ':(top)']);

const hasShortFlag = (args: string[], letters: RegExp) =>
  args.some((a) => /^-[a-zA-Z]+$/.test(a) && letters.test(a.slice(1)));
const hasLongFlag = (args: string[], name: string) =>
  args.some((a) => a === `--${name}` || a.startsWith(`--${name}=`));
const touchesWholeTree = (args: string[]) => args.some((a) => WHOLE_TREE_PATHSPECS.has(a));

function stripWrappers(tokens: string[]): string[] {
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    const base = tok.split('/').pop() ?? tok;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok) || /^-/.test(tok) || /^\d+[smhd]?$/.test(tok)) {
      i += 1;
    } else if (WRAPPERS.has(base)) {
      i += 1;
    } else {
      break;
    }
  }
  return tokens.slice(i);
}

function gitSubcommand(args: string[]): { sub: string; rest: string[] } {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    i += args[i] === '-C' || args[i] === '-c' ? 2 : 1;
  }
  return { sub: args[i] ?? '', rest: args.slice(i + 1) };
}

function evaluateSegment(segment: string, depth = 0): string | null {
  const tokens = stripWrappers(segment.replace(/["']/g, ' ').split(/\s+/).filter(Boolean));
  if (tokens.length === 0) return null;
  const cmd = tokens[0].split('/').pop() ?? tokens[0];
  const args = tokens.slice(1);

  if (SHELLS.has(cmd) && depth < 3) {
    const payload = cmd === 'eval' ? args : args.slice(args.indexOf('-c') + 1);
    if (cmd === 'eval' || args.includes('-c')) return evaluateSegment(payload.join(' '), depth + 1);
  }
  if (cmd === 'sudo' || cmd === 'su' || cmd === 'doas') return '提权执行 (sudo)';
  if (cmd === 'rm') {
    const recursive = args.includes('--recursive') || hasShortFlag(args, /[rR]/);
    const force = args.includes('--force') || hasShortFlag(args, /f/);
    if (recursive && force) return '递归强制删除文件 (rm -rf)';
  }
  if (cmd === 'git') {
    const { sub, rest } = gitSubcommand(args);
    if (sub === 'push' && rest.some((a) => a.startsWith('--force') || a === '--mirror' || a.startsWith('+') || (/^-[a-zA-Z]+$/.test(a) && a.includes('f')))) {
      return '强制推送远程分支 (git push --force)';
    }
    if (sub === 'clean' && (rest.includes('--force') || hasShortFlag(rest, /f/))) {
      return '清除未跟踪文件 (git clean -f)';
    }
    if (sub === 'reset' && rest.includes('--hard')) return '硬重置工作区丢弃改动 (git reset --hard)';
    // Discarding uncommitted work is as irreversible as `reset --hard`, and the product reserves
    // exactly these commands for its human-initiated rollback (`WorktreeManager.rollbackWorktree`).
    if (sub === 'checkout') {
      if (hasShortFlag(rest, /f/) || hasLongFlag(rest, 'force')) {
        return '强制切换并丢弃未提交改动 (git checkout -f)';
      }
      if (touchesWholeTree(rest)) return '丢弃工作区全部未提交改动 (git checkout -- .)';
    }
    if (sub === 'restore') {
      const stagedOnly = hasLongFlag(rest, 'staged') || hasShortFlag(rest, /S/);
      const worktree = hasLongFlag(rest, 'worktree') || hasShortFlag(rest, /W/);
      if (touchesWholeTree(rest) && (worktree || !stagedOnly)) {
        return '丢弃工作区全部未提交改动 (git restore .)';
      }
    }
    if (sub === 'switch' && hasLongFlag(rest, 'discard-changes')) {
      return '丢弃工作区未提交改动 (git switch --discard-changes)';
    }
    // Stashes are shared by every worktree of the repository, so an agent clearing them
    // destroys the human's stashes in the main checkout too.
    if (sub === 'stash') {
      const action = rest.find((a) => !a.startsWith('-'));
      if (action === 'drop' || action === 'clear') return '丢弃 stash 条目 (git stash drop/clear)';
    }
    if (sub === 'branch') {
      const deletes = hasShortFlag(rest, /d/) || hasLongFlag(rest, 'delete');
      const forces = hasShortFlag(rest, /f/) || hasLongFlag(rest, 'force');
      // `-D` and `-d -f` bypass the "refuse to delete unmerged work" guard of plain `-d`.
      if (hasShortFlag(rest, /D/) || (deletes && forces)) return '强制删除分支 (git branch -D)';
      if (hasShortFlag(rest, /M/) || (hasLongFlag(rest, 'move') && forces)) {
        return '强制移动并覆盖已有分支 (git branch -M)';
      }
    }
    // Worktrees are a shared per-requirement resource: a plain `remove` refuses to delete a
    // dirty worktree, but `--force` throws away whatever the other requirement had in progress.
    if (sub === 'worktree' && rest[0] === 'remove' && (hasShortFlag(rest, /f/) || hasLongFlag(rest, 'force'))) {
      return '强制删除工作区并丢弃其中未提交改动 (git worktree remove --force)';
    }
  }
  if (cmd === 'find') {
    if (args.includes('-delete')) return '批量删除文件 (find -delete)';
    const execIdx = args.findIndex((a) => FIND_EXEC_FLAGS.has(a));
    if (execIdx >= 0) {
      const execCmd = (args[execIdx + 1] ?? '').split('/').pop();
      if (execCmd === 'rm' || execCmd === 'shred' || execCmd === 'unlink') return '批量删除文件 (find -exec rm)';
      const inner = evaluateSegment(args.slice(execIdx + 1).join(' '), depth + 1);
      if (inner) return inner;
    }
  }
  if ((cmd === 'chmod' || cmd === 'chown') && hasShortFlag(args, /R/)) {
    if (args.some((a) => ['/', '/*', '~', '~/', '777', 'a+rwx'].includes(a))) return '递归修改系统级权限 (chmod -R)';
  }
  return null;
}

function isSafeReadOnly(trimmed: string): boolean {
  if (/[;&|<>`\n]|\$\(/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (!SAFE_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix} `))) return false;
  if (lower.startsWith('find ') && /\s-(exec|execdir|ok|okdir|delete|fprint\w*|fls)\b/.test(lower)) return false;
  return true;
}

/**
 * Classifies a shell command into safe / caution / dangerous.
 * Dangerous commands are blocked by default to protect the host machine.
 */
export function evaluateCommandPolicy(
  command: string, platform: NodeJS.Platform = process.platform
): CommandPolicyResult {
  const trimmed = command.trim();
  if (!trimmed) {
    return { level: 'dangerous', allowed: false, reason: '空命令' };
  }

  const block = (reason: string): CommandPolicyResult => ({
    level: 'dangerous',
    allowed: false,
    reason: `已拦截高危命令：${reason}。如确需执行，请由人类在终端确认。`,
  });

  for (const rule of DANGEROUS_PATTERNS) {
    if (rule.pattern.test(trimmed)) return block(rule.reason);
  }

  const windows = platform === 'win32';
  for (const segment of trimmed.split(SEGMENT_SEPARATOR)) {
    // cmd.exe is case-insensitive, supports carets and accepts .exe suffixes.
    // Strip the shell prefix before checking the same git rules used on POSIX.
    const normalized = windows
      ? segment.replace(/\^/g, '').replace(/\\/g, '/').replace(/\.exe\b/gi, '')
          .replace(/^\s*["']?(?:[^\s"']*\/)?cmd["']?\s+(?:\/\w+\s+)*?\/[ck]\s+/i, '')
      : segment;
    if (windows && (
      /^\s*["']?(?:[^\s"']*\/)?(?:del|erase|rd|rmdir|format|diskpart|runas|shutdown|takeown|bcdedit)\b/i.test(normalized) ||
      /(?:^|[\s"'])(?:Remove-Item|Clear-Disk|Format-Volume|Stop-Computer)\b/i.test(normalized)
    )) return block('Windows 删除、提权或系统级命令');
    const reason = evaluateSegment(normalized);
    if (reason) return block(reason);
  }

  if (windows && /[%!^\r]/.test(trimmed)) return { level: 'caution', allowed: true };
  if (isSafeReadOnly(trimmed)) {
    return { level: 'safe', allowed: true };
  }

  return { level: 'caution', allowed: true };
}
