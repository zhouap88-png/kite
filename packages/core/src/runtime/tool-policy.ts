export type CommandRiskLevel = 'safe' | 'caution' | 'dangerous';

export interface CommandPolicyResult {
  level: CommandRiskLevel;
  allowed: boolean;
  reason?: string;
}

const DANGEROUS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f|\brm\s+-[a-zA-Z]*f[a-zA-Z]*r/, reason: '递归强制删除文件 (rm -rf)' },
  { pattern: /\bsudo\b/, reason: '提权执行 (sudo)' },
  { pattern: /\bgit\s+push\b.*(--force|-f\b)/, reason: '强制推送远程分支 (git push --force)' },
  { pattern: /\bgit\s+reset\s+--hard\b/, reason: '硬重置工作区丢弃改动 (git reset --hard)' },
  { pattern: /\b(curl|wget)\b.*\|\s*(sh|bash|zsh)\b/, reason: '管道执行远程脚本 (curl | sh)' },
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

/**
 * Classifies a shell command into safe / caution / dangerous.
 * Dangerous commands are blocked by default to protect the host machine.
 */
export function evaluateCommandPolicy(command: string): CommandPolicyResult {
  const trimmed = command.trim();
  if (!trimmed) {
    return { level: 'dangerous', allowed: false, reason: '空命令' };
  }

  for (const rule of DANGEROUS_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return {
        level: 'dangerous',
        allowed: false,
        reason: `已拦截高危命令：${rule.reason}。如确需执行，请由人类在终端确认。`,
      };
    }
  }

  const lower = trimmed.toLowerCase();
  if (SAFE_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix} `))) {
    return { level: 'safe', allowed: true };
  }

  return { level: 'caution', allowed: true };
}
