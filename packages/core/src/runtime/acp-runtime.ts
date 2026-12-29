import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stopWindowsTree } from './windows-process.js';
import { findWindowsCli, windowsCliPath, windowsInvocation } from './windows-cli.js';
import { promisify } from 'node:util';
import { buildSystemPrompt } from './context-compiler.js';
import { isTrustedMcpSourceFile, loadWorkspaceMcpServers } from './skills-memory.js';
import {
  createPiiRedactionVault,
  redactPiiText,
  redactPiiValue,
} from './pii-redactor.js';
import { resolveEffectivePermissionMode } from './tools.js';
import { isProtectedWritePath, resolveSafePath } from '../worktree/worktree-manager.js';
import type {
  AgentRuntime,
  CompiledRunContext,
  InternalRuntimeChunk,
  RuntimeToolCallbacks,
} from '../types.js';

const execFileAsync = promisify(execFile);

export type AcpAgentFlavor = 'workbuddy' | 'codebuddy' | 'acp';

export interface AcpSpawnSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** Human-readable binary/script path shown in UI runtime detector when `command` is a Node wrapper. */
  displayPath?: string;
}

/**
 * Builds a GUI-safe `PATH` on macOS/Linux so `/Applications/Kite.app` launched via LaunchServices
 * (where default PATH is `/usr/bin:/bin:/usr/sbin:/sbin`) still discovers Homebrew, npm-global,
 * and user-local CLI tools (`claude`, `codex`, `node`, `codebuddy`).
 */
export function buildAugmentedCliPath(
  basePath = process.env.PATH ?? '',
  homeDir = os.homedir()
): string {
  if (process.platform === 'win32') return windowsCliPath(basePath, homeDir);
  const extras = [
    path.join(homeDir, '.local', 'bin'),
    path.join(homeDir, '.npm-global', 'bin'),
    path.join(homeDir, '.cargo', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  const parts = basePath.split(path.delimiter).filter(Boolean);
  const seen = new Set(parts);
  for (const dir of extras) {
    if (!seen.has(dir)) {
      seen.add(dir);
      parts.push(dir);
    }
  }
  return parts.join(path.delimiter);
}

interface JsonRpcPacket {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface AcpPermissionOption {
  optionId: string;
  name?: string;
  kind?: string;
}

export async function whichBin(bin: string, homeDir = os.homedir()): Promise<string | null> {
  const search = buildAugmentedCliPath(process.env.PATH, homeDir);
  if (process.platform === 'win32') return findWindowsCli(bin, search);
  try {
    const { stdout } = await execFileAsync('which', [bin], {
      env: { ...process.env, PATH: search },
    });
    const out = stdout.trim();
    return out || null;
  } catch {
    return null;
  }
}

function resolveWorkBuddyBundledNode(homeDir: string): string | null {
  const nodeVersionsRoot = path.join(homeDir, '.workbuddy', 'binaries', 'node', 'versions');
  try {
    if (!fs.existsSync(nodeVersionsRoot)) return null;
    const versions = fs
      .readdirSync(nodeVersionsRoot)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const ver of versions) {
      const candidate = path.join(nodeVersionsRoot, ver, 'bin', 'node');
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        // try next version
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function readFirstWorkBuddyCustomModelId(homeDir = os.homedir()): string | null {
  const modelsPath = path.join(homeDir, '.workbuddy', 'models.json');
  try {
    if (!fs.existsSync(modelsPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(modelsPath, 'utf-8')) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { models?: unknown[] }).models)
        ? (parsed as { models: unknown[] }).models
        : [];
    for (const item of list) {
      if (item && typeof item === 'object') {
        const id = String((item as { id?: unknown }).id ?? '').trim();
        if (id) return id.startsWith('custom-local:') ? id : `custom-local:${id}`;
      }
    }
  } catch {
    // ignore malformed models.json
  }
  return null;
}

async function resolveWorkBuddyDesktopAppSpec(
  homeDir = os.homedir(),
  appRoots?: string[]
): Promise<AcpSpawnSpec | null> {
  const roots = appRoots ?? [
    '/Applications/WorkBuddy.app',
    path.join(homeDir, 'Applications', 'WorkBuddy.app'),
  ];
  for (const appBundle of roots) {
    const cliScript = path.join(
      appBundle,
      'Contents',
      'Resources',
      'app.asar.unpacked',
      'cli',
      'bin',
      'codebuddy'
    );
    const liteBundle = path.join(
      appBundle,
      'Contents',
      'Resources',
      'app.asar.unpacked',
      'cli',
      'dist',
      'codebuddy-lite-wb.mjs'
    );
    if (!fs.existsSync(cliScript)) continue;
    const nodeBin =
      resolveWorkBuddyBundledNode(homeDir) ?? (await whichBin('node', homeDir));
    if (!nodeBin) continue;
    const wbConfigDir = path.join(homeDir, '.workbuddy');
    return {
      command: nodeBin,
      // WorkBuddy's `codebuddy-lite-wb.mjs` activates stdio ACP via `server_mode_strategy` (`--serve --acp`).
      args: [cliScript, '--serve', '--acp'],
      displayPath: cliScript,
      env: {
        ...(fs.existsSync(liteBundle) ? { CODEBUDDY_FORCE_LITE_WB_BUNDLE: '1' } : {}),
        ...(fs.existsSync(wbConfigDir) ? { CODEBUDDY_CONFIG_DIR: wbConfigDir } : {}),
        CODEBUDDY_HOST: 'workbuddy-desktop',
      },
    };
  }
  return null;
}

export async function resolveAcpBinary(
  flavor: AcpAgentFlavor,
  options?: { homeDir?: string; appRoots?: string[] }
): Promise<AcpSpawnSpec | null> {
  const home = options?.homeDir ?? os.homedir();
  if (flavor === 'workbuddy') {
    for (const name of ['workbuddy-acp', 'workbuddy']) {
      const found = await whichBin(name, home);
      if (found) {
        return {
          command: found,
          args: name.endsWith('-acp') ? [] : ['--acp'],
          displayPath: found,
        };
      }
    }
    if (process.platform === 'win32') {
      const cb = await whichBin('codebuddy', home);
      return cb ? { command: cb, args: ['--acp'], displayPath: cb } : null;
    }
    const candidates = [
      path.join(home, '.workbuddy', 'bin', 'workbuddy'),
      path.join(home, '.local', 'bin', 'workbuddy'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return { command: c, args: ['--acp'], displayPath: c };
    }
    // Native macOS WorkBuddy.app unpacked ACP CLI (`codebuddy-lite-wb.mjs`)
    const desktopAppSpec = await resolveWorkBuddyDesktopAppSpec(home, options?.appRoots);
    if (desktopAppSpec) return desktopAppSpec;
    // Fallback: Tencent WorkBuddy shares the CodeBuddy ACP engine (`@tencent-ai/codebuddy-code`)
    const cb = await whichBin('codebuddy', home);
    if (cb) return { command: cb, args: ['--acp'], displayPath: cb };
    return null;
  }

  if (flavor === 'codebuddy') {
    for (const name of ['codebuddy-acp', 'codebuddy']) {
      const found = await whichBin(name, home);
      if (found) {
        return {
          command: found,
          args: name.endsWith('-acp') ? [] : ['--acp'],
          displayPath: found,
        };
      }
    }
    if (process.platform === 'win32') return null;
    const candidates = [
      path.join(home, '.codebuddy', 'bin', 'codebuddy'),
      path.join(home, '.npm-global', 'bin', 'codebuddy'),
      path.join(home, '.local', 'bin', 'codebuddy'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return { command: c, args: ['--acp'], displayPath: c };
    }
    return null;
  }

  // Generic ACP adapter (`claude-code-acp`, `codex-acp`, `freehand acp`, `opencode acp`)
  for (const [bin, args] of [
    ['claude-code-acp', []],
    ['codex-acp', []],
    ['freehand', ['acp']],
    ['opencode', ['acp']],
  ] as Array<[string, string[]]>) {
    const found = await whichBin(bin, home);
    if (found) return { command: found, args, displayPath: found };
  }
  return null;
}

function selectPermissionOptionId(
  options: AcpPermissionOption[],
  approved: boolean
): string {
  if (approved) {
    const allow =
      options.find((o) => o.kind === 'allow_once') ??
      options.find((o) => o.kind === 'allow_always') ??
      options.find((o) => /allow|approve|yes/i.test(`${o.optionId} ${o.name ?? ''}`)) ??
      options[0];
    return allow?.optionId ?? 'allow-once';
  }
  const reject =
    options.find((o) => o.kind === 'reject_once') ??
    options.find((o) => o.kind === 'reject_always') ??
    options.find((o) => /reject|deny|cancel|no/i.test(`${o.optionId} ${o.name ?? ''}`)) ??
    options[options.length - 1];
  return reject?.optionId ?? 'reject-once';
}

/**
 * Standard Bidirectional ACP v1 (`Agent Client Protocol`) Runtime Adapter (`M5`).
 *
 * Replaces fragile stdout scraping with structured JSON-RPC 2.0 over stdio:
 * - Connects to WorkBuddy, CodeBuddy (`codebuddy --acp`), `claude-code-acp`, `codex-acp`, `freehand acp`
 * - Streams structured `tool_call` and `tool_call_update` cards live into Kite's execution trace
 * - Bridges `session/request_permission` directly to Kite's native interactive approval card (`ask_every_time`)
 * - Sandboxes `fs/read_text_file` & `fs/write_text_file` strictly inside the requirement's Git Worktree
 */
export class AcpRuntime implements AgentRuntime {
  readonly type: AcpAgentFlavor;
  private readonly customSpawnResolver?: (
    ctx: CompiledRunContext
  ) => Promise<AcpSpawnSpec | null> | AcpSpawnSpec | null;

  constructor(
    flavor: AcpAgentFlavor = 'acp',
    options?: {
      spawnResolver?: (
        ctx: CompiledRunContext
      ) => Promise<AcpSpawnSpec | null> | AcpSpawnSpec | null;
    }
  ) {
    this.type = flavor;
    this.customSpawnResolver = options?.spawnResolver;
  }

  async *run(
    ctx: CompiledRunContext,
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk> {
    if (signal.aborted) return;

    const spec = this.customSpawnResolver
      ? await this.customSpawnResolver(ctx)
      : await resolveAcpBinary(this.type);

    if (!spec) {
      const hint =
        this.type === 'workbuddy' || this.type === 'codebuddy'
          ? '请先安装腾讯 CodeBuddy / WorkBuddy CLI（`npm i -g @tencent-ai/codebuddy-code`），或切回「Kite 内置原生 Runtime」。'
          : '请先安装兼容 ACP 协议的 CLI（如 `claude-code-acp`、`codex-acp`、`codebuddy --acp` 或 `freehand acp`）。';
      throw new Error(`本机未检测到可用的 ${this.type} ACP 引擎。${hint}`);
    }

    const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
    const effectiveTools = new Set(ctx.effectiveAllowedTools ?? ctx.actor.allowedTools);
    const canWrite = effectiveTools.has('write_file') || effectiveTools.has('edit_file');
    const canExecute = effectiveTools.has('run_command');
    const permissionMode = resolveEffectivePermissionMode(ctx.settings);
    const shouldRedact = ctx.settings?.piiRedactionEnabled !== false;
    const piiVault = shouldRedact ? createPiiRedactionVault() : undefined;

    const windows = process.platform === 'win32';
    const search = buildAugmentedCliPath(spec.env?.PATH ?? process.env.PATH);
    const invocation = windows ? windowsInvocation(spec.command, spec.args, search) : spec;
    const child = spawn(invocation.command, invocation.args, {
      cwd: workingDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...(spec.env ?? {}),
        PATH: search,
      },
      detached: !windows,
      windowsHide: true,
    });

    const killGroup = (sig: NodeJS.Signals) => {
      if (!child.pid) return;
      if (windows) return stopWindowsTree(child);
      try {
        process.kill(-child.pid, sig);
      } catch {
        try {
          child.kill(sig);
        } catch {
          // already exited
        }
      }
    };

    let nextRpcId = 1;
    let activeSessionId: string | null = null;
    const pendingRequests = new Map<
      number,
      { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
    >();

    const sendPacket = (packet: Record<string, unknown>) => {
      if (child.stdin.writable) {
        child.stdin.write(`${JSON.stringify(packet)}\n`);
      }
    };

    const callRpc = (method: string, params: Record<string, unknown>, timeoutMs = 120_000) => {
      const id = nextRpcId++;
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingRequests.delete(id);
          reject(new Error(`ACP RPC timed out: ${method}`));
        }, timeoutMs);
        pendingRequests.set(id, { resolve, reject, timer });
        try {
          sendPacket({ jsonrpc: '2.0', id, method, params });
        } catch (err) {
          clearTimeout(timer);
          pendingRequests.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    };

    const chunkQueue: InternalRuntimeChunk[] = [];
    const knownToolTitles = new Map<string, string>();
    const stderrLines: string[] = [];
    let streamDone = false;
    let fatalError: Error | null = null;
    let wakeConsumer: (() => void) | null = null;

    const enqueueChunk = (chunk: InternalRuntimeChunk) => {
      chunkQueue.push(chunk);
      wakeConsumer?.();
      wakeConsumer = null;
    };

    const finishStream = (err?: Error) => {
      if (err && !fatalError) fatalError = err;
      streamDone = true;
      wakeConsumer?.();
      wakeConsumer = null;
    };

    let killEscalation: NodeJS.Timeout | undefined;
    const onAbort = () => {
      if (activeSessionId) {
        try {
          sendPacket({
            jsonrpc: '2.0',
            method: 'session/cancel',
            params: { sessionId: activeSessionId },
          });
        } catch {
          // ignore write after close
        }
      }
      killGroup('SIGTERM');
      killEscalation = setTimeout(() => killGroup('SIGKILL'), 2500);
      killEscalation.unref?.();
      for (const p of pendingRequests.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('ACP session aborted'));
      }
      pendingRequests.clear();
      finishStream();
    };
    signal.addEventListener('abort', onAbort, { once: true });

    const handleAgentRequest = async (pkt: JsonRpcPacket) => {
      const reqId = pkt.id;
      const method = pkt.method ?? '';
      const params = (pkt.params ?? {}) as Record<string, unknown>;

      try {
        if (method === 'session/request_permission') {
          const toolCall = (params.toolCall ?? {}) as {
            toolCallId?: string;
            title?: string;
            kind?: string;
            rawInput?: unknown;
          };
          const options = Array.isArray(params.options)
            ? (params.options as AcpPermissionOption[])
            : [
                { optionId: 'allow-once', kind: 'allow_once' },
                { optionId: 'reject-once', kind: 'reject_once' },
              ];
          const kind = String(toolCall.kind ?? 'other').toLowerCase();
          const title = String(toolCall.title ?? kind ?? 'ACP 工具操作');
          const needsWrite = ['edit', 'write', 'delete', 'move'].includes(kind);
          const needsExec = ['execute', 'bash', 'terminal', 'command'].includes(kind);

          // Enforce actor / group ceiling before consulting user approval
          if ((needsWrite && !canWrite) || (needsExec && !canExecute)) {
            sendPacket({
              jsonrpc: '2.0',
              id: reqId,
              result: {
                outcome: {
                  outcome: 'selected',
                  optionId: selectPermissionOptionId(options, false),
                },
              },
            });
            return;
          }

          let approved = true;
          if (permissionMode === 'ask_every_time') {
            if (callbacks.requestToolApproval) {
              approved = await callbacks.requestToolApproval({
                toolName: `${this.type}:${kind}`,
                title: `[ACP:${this.type}] ${title}`,
                detail:
                  toolCall.rawInput !== undefined
                    ? JSON.stringify(toolCall.rawInput, null, 2).slice(0, 1200)
                    : title,
                riskLevel: needsExec || kind === 'delete' ? 'caution' : 'normal',
              });
            } else {
              approved = false;
            }
          }

          sendPacket({
            jsonrpc: '2.0',
            id: reqId,
            result: {
              outcome: {
                outcome: 'selected',
                optionId: selectPermissionOptionId(options, approved),
              },
            },
          });
          return;
        }

        if (method === 'fs/read_text_file') {
          const reqPath = String(params.path ?? '');
          const safeAbs = resolveSafePath(workingDir, reqPath);
          const content = fs.readFileSync(safeAbs, 'utf-8');
          sendPacket({
            jsonrpc: '2.0',
            id: reqId,
            result: { content: shouldRedact ? redactPiiText(content) : content },
          });
          return;
        }

        if (method === 'fs/write_text_file') {
          if (!canWrite) {
            throw new Error('Current role or group ceiling forbids file writes');
          }
          const reqPath = String(params.path ?? '');
          const safeAbs = resolveSafePath(workingDir, reqPath);
          if (isProtectedWritePath(workingDir, safeAbs)) {
            throw new Error(`Protected write path blocked: ${reqPath}`);
          }
          fs.mkdirSync(path.dirname(safeAbs), { recursive: true });
          const rawWriteContent = String(params.content ?? '');
          fs.writeFileSync(
            safeAbs,
            piiVault ? piiVault.restoreText(rawWriteContent) : rawWriteContent,
            'utf-8'
          );
          sendPacket({ jsonrpc: '2.0', id: reqId, result: {} });
          return;
        }

        sendPacket({
          jsonrpc: '2.0',
          id: reqId,
          error: { code: -32601, message: `Unsupported ACP client method: ${method}` },
        });
      } catch (err) {
        sendPacket({
          jsonrpc: '2.0',
          id: reqId,
          error: {
            code: -32000,
            message: err instanceof Error ? err.message : String(err),
          },
        });
      }
    };

    const handleSessionUpdate = (params: Record<string, unknown>) => {
      const update = (params.update ?? params) as Record<string, unknown>;
      const kind = String(update.sessionUpdate ?? update.type ?? '');

      if (kind === 'agent_message_chunk') {
        const contentObj = update.content as { type?: string; text?: string } | string | undefined;
        const text =
          typeof contentObj === 'string'
            ? contentObj
            : contentObj && typeof contentObj.text === 'string'
              ? contentObj.text
              : typeof update.text === 'string'
                ? update.text
                : '';
        if (text) {
          enqueueChunk({ type: 'text_delta', text });
        }
        return;
      }

      if (kind === 'tool_call') {
        const callId = String(update.toolCallId ?? update.id ?? `acp_tc_${Date.now()}`);
        const toolName = String(update.title ?? update.toolName ?? update.kind ?? 'acp_tool');
        knownToolTitles.set(callId, toolName);
        const rawArgs = update.rawInput ?? update.args ?? update.locations ?? {};
        enqueueChunk({
          type: 'tool_call',
          callId,
          toolName,
          args: shouldRedact ? redactPiiValue(rawArgs) : rawArgs,
        });
        return;
      }

      if (kind === 'tool_call_update') {
        const status = String(update.status ?? '');
        if (status !== 'completed' && status !== 'failed') return;
        const callId = String(update.toolCallId ?? update.id ?? 'acp_tc');
        const toolName =
          knownToolTitles.get(callId) ?? String(update.title ?? update.toolName ?? 'acp_tool');
        const rawResult = update.rawOutput ?? update.content ?? { status };
        enqueueChunk({
          type: 'tool_result',
          callId,
          toolName,
          result: shouldRedact ? redactPiiValue(rawResult) : rawResult,
          isError: status === 'failed',
        });
      }
    };

    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf-8');
      let nl: number;
      while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (!line) continue;
        let pkt: JsonRpcPacket;
        try {
          pkt = JSON.parse(line) as JsonRpcPacket;
        } catch {
          continue;
        }

        // 1. Response to an outbound request from Kite
        if (typeof pkt.id === 'number' && !pkt.method) {
          const entry = pendingRequests.get(pkt.id);
          if (!entry) continue;
          pendingRequests.delete(pkt.id);
          clearTimeout(entry.timer);
          if (pkt.error) {
            entry.reject(new Error(pkt.error.message || `ACP error (${pkt.error.code ?? -1})`));
          } else {
            entry.resolve(pkt.result);
          }
          continue;
        }

        // 2. Notification from ACP agent (`session/update`)
        if (pkt.method === 'session/update' && pkt.params) {
          handleSessionUpdate(pkt.params);
          continue;
        }

        // 3. Server-to-Client RPC request (`session/request_permission`, `fs/*`)
        if (pkt.id !== undefined && pkt.id !== null && pkt.method) {
          void handleAgentRequest(pkt);
        }
      }
    });

    child.stderr.on('data', (buf: Buffer) => {
      const s = buf.toString('utf-8').trim();
      if (s) stderrLines.push(s);
    });

    child.on('error', (err) => {
      for (const p of pendingRequests.values()) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      pendingRequests.clear();
      finishStream(err);
    });

    child.on('close', (code) => {
      const exitErr =
        code && code !== 0 && !signal.aborted
          ? new Error(
              stderrLines.length > 0
                ? `${this.type} ACP 退出码 ${code}: ${stderrLines.join('\n').slice(-400)}`
                : `${this.type} ACP 退出码 ${code}`
            )
          : undefined;
      for (const p of pendingRequests.values()) {
        clearTimeout(p.timer);
        p.reject(exitErr ?? new Error(`${this.type} ACP exited unexpectedly`));
      }
      pendingRequests.clear();
      finishStream(exitErr);
    });

    // Run the ACP protocol driver asynchronously while yielding streamed chunks live!
    const protocolDriver = (async () => {
      try {
        await callRpc(
          'initialize',
          {
            protocolVersion: 1,
            clientCapabilities: {
              fs: { readTextFile: true, writeTextFile: canWrite },
              terminal: canExecute,
            },
            clientInfo: { name: 'kite', version: '0.2.6' },
          },
          15_000
        );

        const mcpServers = loadWorkspaceMcpServers(ctx.workspace.repoPath)
          .filter((s) => isTrustedMcpSourceFile(s.sourceFile))
          .map((s) =>
            s.transport === 'http'
              ? { name: s.name, transport: 'http', url: s.url }
              : { name: s.name, command: s.command, args: s.args ?? [] }
          );

        const newRes = (await callRpc(
          'session/new',
          {
            cwd: workingDir,
            mcpServers,
          },
          15_000
        )) as {
          sessionId?: string;
          models?: { availableModels?: Array<{ modelId?: string }> };
        };

        activeSessionId = String(newRes?.sessionId ?? `sess_${Date.now()}`);

        const systemContext = buildSystemPrompt(ctx);
        const lastUserText =
          ctx.recentMessages.length > 0
            ? ctx.recentMessages[ctx.recentMessages.length - 1].content
            : `请开始处理需求 ${ctx.requirement.id}「${ctx.requirement.title}」`;
        const fullPromptRaw = `${systemContext}\n\n## 当前指令\n${lastUserText}`;
        const fullPrompt = shouldRedact ? redactPiiText(fullPromptRaw, piiVault) : fullPromptRaw;

        const runPrompt = () =>
          callRpc(
            'session/prompt',
            {
              sessionId: activeSessionId,
              prompt: [{ type: 'text', text: fullPrompt }],
            },
            ctx.runBudget?.maxDurationMs ?? 300_000
          ) as Promise<{
            stopReason?: string;
            usage?: { inputTokens?: number; outputTokens?: number };
          }>;

        let promptRes: {
          stopReason?: string;
          usage?: { inputTokens?: number; outputTokens?: number };
        };
        try {
          promptRes = await runPrompt();
        } catch (promptErr) {
          const msg = promptErr instanceof Error ? promptErr.message : String(promptErr);
          const customFromSession = (newRes?.models?.availableModels ?? [])
            .map((m) => String(m.modelId ?? ''))
            .find((id) => id.startsWith('custom-local:'));
          const fallbackModelId =
            customFromSession ??
            (this.type === 'workbuddy' ? readFirstWorkBuddyCustomModelId() : null);
          if (
            fallbackModelId &&
            /authentication required|unauthorized|please use \/login/i.test(msg)
          ) {
            await callRpc(
              'session/set_model',
              { sessionId: activeSessionId, modelId: fallbackModelId },
              10_000
            );
            promptRes = await runPrompt();
          } else {
            throw promptErr;
          }
        }

        if (promptRes?.usage) {
          enqueueChunk({
            type: 'usage',
            inputTokens: promptRes.usage.inputTokens ?? 0,
            outputTokens: promptRes.usage.outputTokens ?? 0,
          });
        }
        finishStream();
      } catch (err) {
        if (!signal.aborted) {
          finishStream(err instanceof Error ? err : new Error(String(err)));
        } else {
          finishStream();
        }
      } finally {
        killGroup('SIGTERM');
      }
    })();

    try {
      while (!streamDone || chunkQueue.length > 0) {
        if (chunkQueue.length === 0) {
          if (streamDone) break;
          await new Promise<void>((resolve) => {
            wakeConsumer = resolve;
          });
          continue;
        }
        while (chunkQueue.length > 0 && !signal.aborted) {
          yield chunkQueue.shift()!;
        }
      }
      await protocolDriver;
      if (fatalError && !signal.aborted) {
        throw fatalError;
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
      if (killEscalation) clearTimeout(killEscalation);
      killGroup('SIGTERM');
    }
  }
}
