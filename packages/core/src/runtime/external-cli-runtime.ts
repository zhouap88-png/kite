import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { buildSystemPrompt } from './context-compiler.js';
import type {
  AgentRuntime,
  CompiledRunContext,
  InternalRuntimeChunk,
  RuntimeToolCallbacks,
  RuntimeType,
} from '../types.js';

const execFileAsync = promisify(execFile);

export interface DetectedRuntimeInfo {
  type: RuntimeType;
  label: string;
  available: boolean;
  binaryPath?: string;
}

async function whichBinary(bin: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', [bin]);
    const resolved = stdout.trim();
    return resolved || null;
  } catch {
    return null;
  }
}

const WRITE_TOOLS = ['write_file', 'edit_file'];
const SAFE_CLI_BASH_PATTERNS = [
  'Bash(pnpm test:*)',
  'Bash(pnpm typecheck:*)',
  'Bash(pnpm build:*)',
  'Bash(npm test:*)',
  'Bash(vitest:*)',
  'Bash(pytest:*)',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
];

// Headless CLIs deny anything that would need a prompt, so the role's intent must be passed explicitly.
export function buildExternalCliArgs(
  type: 'claude_code' | 'codex',
  prompt: string,
  options: { canWrite: boolean; isGitRepo: boolean; canRunShell?: boolean }
): string[] {
  if (type === 'claude_code') {
    const base = ['-p', prompt, '--permission-mode', options.canWrite ? 'acceptEdits' : 'plan'];
    if (options.canRunShell) {
      base.push('--allowedTools', ...SAFE_CLI_BASH_PATTERNS);
    }
    return base;
  }
  return [
    'exec',
    '--sandbox',
    options.canWrite || options.canRunShell ? 'workspace-write' : 'read-only',
    ...(options.isGitRepo ? [] : ['--skip-git-repo-check']),
    prompt,
  ];
}

async function isGitRepo(dir: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: dir });
    return true;
  } catch {
    return false;
  }
}

export async function detectInstalledRuntimes(): Promise<DetectedRuntimeInfo[]> {
  const [claudePath, codexPath] = await Promise.all([
    whichBinary('claude'),
    whichBinary('codex'),
  ]);

  return [
    {
      type: 'native',
      label: 'Kite 内置原生 Runtime（推荐）',
      available: true,
    },
    {
      type: 'claude_code',
      label: 'Claude Code CLI',
      available: Boolean(claudePath),
      binaryPath: claudePath ?? undefined,
    },
    {
      type: 'codex',
      label: 'Codex CLI',
      available: Boolean(codexPath),
      binaryPath: codexPath ?? undefined,
    },
  ];
}

/**
 * Pluggable External CLI Runtime Adapter for Claude Code and Codex CLI.
 * Runs in the requirement's isolated Git Worktree, streams stdout live,
 * and respects AbortSignal interruption.
 */
export class ExternalCliRuntime implements AgentRuntime {
  readonly type: 'claude_code' | 'codex';

  constructor(type: 'claude_code' | 'codex') {
    this.type = type;
  }

  async *run(
    ctx: CompiledRunContext,
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk> {
    if (signal.aborted) return;
    const bin = this.type === 'claude_code' ? 'claude' : 'codex';
    const resolved = await whichBinary(bin);
    if (!resolved) {
      throw new Error(
        `本机未检测到 ${bin} CLI。请先安装 ${bin}，或在「自定义角色」中将该角色的运行引擎切回「Kite 内置原生 Runtime」。`
      );
    }

    const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
    const systemContext = buildSystemPrompt(ctx);
    const lastUserLine =
      ctx.recentMessages.length > 0
        ? ctx.recentMessages[ctx.recentMessages.length - 1].content
        : `请开始处理需求 ${ctx.requirement.id}「${ctx.requirement.title}」`;

    const fullPrompt = `${systemContext}\n\n## 当前指令\n${lastUserLine}`;

    const args = buildExternalCliArgs(this.type, fullPrompt, {
      canWrite: ctx.actor.allowedTools.some((t) => WRITE_TOOLS.includes(t)),
      canRunShell: ctx.actor.allowedTools.includes('run_command'),
      isGitRepo: await isGitRepo(workingDir),
    });

    if (signal.aborted) return;

    const permissionMode = ctx.settings?.permissionMode ?? 'auto_approve';
    if (permissionMode === 'ask_every_time' && callbacks.requestToolApproval) {
      const cliFlags = args.slice(0, -1).join(' ');
      const approved = await callbacks.requestToolApproval({
        toolName: `${bin}_cli`,
        title: `启动外部 CLI 引擎 (${bin})`,
        detail: `工作目录: ${workingDir}\n执行命令: ${bin} ${cliFlags}`,
        riskLevel: 'caution',
      });
      if (!approved) {
        yield { type: 'text_delta', text: `已按你的选择取消启动外部 ${bin} CLI。` };
        return;
      }
      if (signal.aborted) return;
    }

    const child = spawn(resolved, args, {
      cwd: workingDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    const onAbort = () => {
      child.kill('SIGTERM');
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();

    const queue: string[] = [];
    const stderrChunks: string[] = [];
    let ended = false;
    let exitError: Error | null = null;
    let notify: (() => void) | null = null;

    const pushChunk = (text: string) => {
      queue.push(text);
      notify?.();
      notify = null;
    };

    child.stdout.on('data', (buf: Buffer) => pushChunk(buf.toString('utf-8')));
    child.stderr.on('data', (buf: Buffer) => {
      const s = buf.toString('utf-8').trim();
      if (s) stderrChunks.push(s);
    });
    child.on('error', (err) => {
      exitError = err;
      ended = true;
      notify?.();
      notify = null;
    });
    child.on('close', (code) => {
      if (code !== 0 && !signal.aborted) {
        const tail = stderrChunks.join('\n').slice(-400);
        exitError = new Error(tail ? `${bin} CLI 退出码 ${code}: ${tail}` : `${bin} CLI 退出码 ${code}`);
      }
      ended = true;
      notify?.();
      notify = null;
    });

    try {
      while (!ended || queue.length > 0) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => {
            notify = resolve;
          });
        }
        while (queue.length > 0) {
          const text = queue.shift()!;
          yield { type: 'text_delta', text };
        }
      }
      if (exitError) {
        throw exitError;
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }
}
