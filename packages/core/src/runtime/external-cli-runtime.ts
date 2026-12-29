import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildAugmentedCliPath, resolveAcpBinary, whichBin as whichBinary } from './acp-runtime.js';
import { stopWindowsTree } from './windows-process.js';
import { windowsInvocation } from './windows-cli.js';
import { buildSystemPrompt } from './context-compiler.js';
import { resolveEffectivePermissionMode } from './tools.js';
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

async function resolveQoderBinary(): Promise<string | null> {
  for (const name of ['qodercli', 'qoderclicn']) {
    const found = await whichBinary(name);
    if (found) return found;
  }
  if (process.platform === 'win32') return null;
  const home = os.homedir();
  const candidates = [
    path.join(home, '.qoderwake-cn', 'bin', 'qodercli-cn-wake'),
    path.join(home, '.qoderwake-cn', 'qodercli', 'qodercli-cn-wake'),
    path.join(home, '.qoderwake', 'bin', 'qodercli-wake'),
    '/Applications/QoderWake CN.app/Contents/Resources/payload/qodercli/qodercli-cn-wake',
    path.join(home, 'Applications', 'QoderWake CN.app', 'Contents', 'Resources', 'payload', 'qodercli', 'qodercli-cn-wake'),
  ];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // continue checking next path
    }
  }
  return null;
}

function resolveQoderConfigDir(): string | null {
  const cnDir = path.join(os.homedir(), '.qoder-cn');
  return fs.existsSync(cnDir) ? cnDir : null;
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
  type: 'claude_code' | 'codex' | 'qoder' | 'qwen_code',
  prompt: string,
  options: { canWrite: boolean; isGitRepo: boolean; canRunShell?: boolean; workingDir?: string }
): string[] {
  if (type === 'claude_code') {
    const base = ['-p', prompt, '--permission-mode', options.canWrite ? 'acceptEdits' : 'plan'];
    if (options.canRunShell) {
      base.push('--allowedTools', ...SAFE_CLI_BASH_PATTERNS);
    }
    return base;
  }
  if (type === 'qwen_code') {
    return [
      '-p',
      prompt,
      '--approval-mode',
      options.canWrite || options.canRunShell ? 'auto-edit' : 'plan',
    ];
  }
  if (type === 'qoder') {
    const configDir = resolveQoderConfigDir();
    return [
      '-p',
      prompt,
      ...(options.workingDir ? ['-w', options.workingDir] : []),
      ...(configDir ? ['--config-dir', configDir] : []),
      '--permission-mode',
      options.canWrite || options.canRunShell ? 'accept_edits' : 'default',
    ];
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
  const [claudePath, codexPath, qoderPath, qwenPath, workbuddySpec, codebuddySpec, acpSpec] =
    await Promise.all([
      whichBinary('claude'),
      whichBinary('codex'),
      resolveQoderBinary(),
      whichBinary('qwen'),
      resolveAcpBinary('workbuddy'),
      resolveAcpBinary('codebuddy'),
      resolveAcpBinary('acp'),
    ]);

  return [
    {
      type: 'native',
      label: 'Kite 内置原生 Runtime（推荐）',
      available: true,
    },
    {
      type: 'workbuddy',
      label: 'WorkBuddy (ACP 协议)',
      available: Boolean(workbuddySpec),
      binaryPath: workbuddySpec?.displayPath ?? workbuddySpec?.command,
    },
    {
      type: 'codebuddy',
      label: 'CodeBuddy CLI (ACP 协议)',
      available: Boolean(codebuddySpec),
      binaryPath: codebuddySpec?.displayPath ?? codebuddySpec?.command,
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
    {
      type: 'qoder',
      label: 'Qoder CN CLI',
      available: Boolean(qoderPath),
      binaryPath: qoderPath ?? undefined,
    },
    {
      type: 'qwen_code',
      label: 'Qwen Code CLI',
      available: Boolean(qwenPath),
      binaryPath: qwenPath ?? undefined,
    },
    {
      type: 'acp',
      label: '通用 ACP 引擎 (FreeHand / OpenCode)',
      available: Boolean(acpSpec),
      binaryPath: acpSpec?.displayPath ?? acpSpec?.command,
    },
  ];
}

/**
 * Pluggable External CLI Runtime Adapter for Claude Code, Codex CLI, and Qoder CN CLI.
 * Runs in the requirement's isolated Git Worktree, streams stdout live,
 * and respects AbortSignal interruption.
 */
export class ExternalCliRuntime implements AgentRuntime {
  readonly type: 'claude_code' | 'codex' | 'qoder' | 'qwen_code';

  constructor(type: 'claude_code' | 'codex' | 'qoder' | 'qwen_code') {
    this.type = type;
  }

  async *run(
    ctx: CompiledRunContext,
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk> {
    if (signal.aborted) return;
    const bin =
      this.type === 'claude_code'
        ? 'claude'
        : this.type === 'qoder'
          ? 'qodercli'
          : this.type === 'qwen_code'
            ? 'qwen'
            : 'codex';
    const resolved =
      this.type === 'qoder' ? await resolveQoderBinary() : await whichBinary(bin);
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

    const effectiveAllowed = ctx.effectiveAllowedTools ?? ctx.actor.allowedTools;
    const args = buildExternalCliArgs(this.type, fullPrompt, {
      canWrite: effectiveAllowed.some((t) => WRITE_TOOLS.includes(t)),
      canRunShell: effectiveAllowed.includes('run_command'),
      isGitRepo: await isGitRepo(workingDir),
      workingDir,
    });

    if (signal.aborted) return;

    const permissionMode = resolveEffectivePermissionMode(ctx.settings);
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

    const windows = process.platform === 'win32';
    const search = buildAugmentedCliPath(process.env.PATH);
    const invocation = windows ? windowsInvocation(resolved, args, search) : { command: resolved, args };
    const child = spawn(invocation.command, invocation.args, {
      cwd: workingDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH: search },
      // On Windows taskkill must see the parent alive to stop its descendants.
      detached: !windows,
      windowsHide: true,
      signal: windows ? undefined : signal,
    });

    // `child.kill()` only reaches the direct child: the grandchildren a headless CLI starts
    // (shell tools, sub-agents) would keep running, and keep editing the worktree, after the
    // human pressed pause. Signalling the process group stops the whole tree.
    const killGroup = (sig: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, sig);
      } catch {
        // process group already gone
      }
    };

    let escalation: NodeJS.Timeout | undefined;
    const onAbort = () => {
      if (windows) return stopWindowsTree(child);
      killGroup('SIGTERM');
      // SIGTERM is advisory; a CLI that ignores it must not outlive a pause.
      escalation = setTimeout(() => killGroup('SIGKILL'), 3000);
      escalation.unref?.();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    // A listener added after the abort never fires, so an already-aborted signal is handled here.
    if (signal.aborted) child.once('spawn', onAbort);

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
      // Aborting through the spawn `signal` option surfaces as AbortError: that is a pause, not a failure.
      if ((err as NodeJS.ErrnoException).name !== 'AbortError') exitError = err;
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
      // After an abort we stop forwarding output but still wait for the process tree to die,
      // so "paused" never resolves while a tool subprocess is still writing to the worktree.
      while (!ended || (queue.length > 0 && !signal.aborted)) {
        if (signal.aborted) queue.length = 0;
        if (queue.length === 0) {
          if (ended) break;
          await new Promise<void>((resolve) => {
            notify = resolve;
          });
          continue;
        }
        while (queue.length > 0 && !signal.aborted) {
          const text = queue.shift()!;
          yield { type: 'text_delta', text };
        }
      }
      if (exitError) {
        throw exitError;
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (escalation) clearTimeout(escalation);
    }
  }
}
