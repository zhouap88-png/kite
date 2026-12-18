import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { jsonSchema, tool, type CoreTool } from 'ai';
import {
  isTrustedMcpSourceFile,
  loadWorkspaceMcpConfigs,
  type McpServerConfig,
} from './skills-memory.js';
import type { CompiledRunContext } from '../types.js';

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpCallToolResult {
  content?: Array<{ type?: string; text?: string; [key: string]: unknown }>;
  isError?: boolean;
  [key: string]: unknown;
}

export interface McpClient {
  connect(): Promise<void>;
  listTools(): Promise<McpToolInfo[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpCallToolResult>;
  close(): Promise<void>;
  isHealthy?(): boolean;
}

const MCP_PROTOCOL_VERSION = '2024-11-05';
const MCP_CLIENT_INFO = { name: 'kite', version: '0.1.0' };
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_TOOL_RESULT_CHARS = 8000;
const MAX_STDIO_BUFFER_CHARS = 1024 * 1024;

export interface McpClientOptions {
  timeoutMs?: number;
  cwd?: string;
  onExit?: () => void;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

function rpcError(error: NonNullable<JsonRpcMessage['error']>): Error {
  return new Error(error.message || `MCP JSON-RPC error (${error.code ?? 'unknown'})`);
}

function unwrapResponse(msg: JsonRpcMessage): unknown {
  if (msg.error) throw rpcError(msg.error);
  return msg.result;
}

class RpcQueue {
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

  request(
    method: string,
    params: unknown,
    timeoutMs: number,
    send: (payload: string) => void
  ): Promise<unknown> {
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  handle(msg: JsonRpcMessage): void {
    if (typeof msg.id !== 'number') return;
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    this.pending.delete(msg.id);
    clearTimeout(entry.timer);
    try {
      entry.resolve(unwrapResponse(msg));
    } catch (err) {
      entry.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  rejectAll(err: Error): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }
}

export class McpStdioClient implements McpClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private readonly rpc = new RpcQueue();
  private readonly timeoutMs: number;
  private readonly cwd?: string;
  private readonly onExit?: () => void;

  constructor(
    private readonly config: McpServerConfig,
    options: McpClientOptions = {}
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cwd = options.cwd;
    this.onExit = options.onExit;
  }

  isHealthy(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed;
  }

  private send(payload: string): void {
    if (!this.child) throw new Error('MCP stdio server is not running');
    this.child.stdin.write(`${payload}\n`);
  }

  async connect(): Promise<void> {
    if (!this.config.command) throw new Error(`MCP stdio server missing command: ${this.config.name}`);
    const child = spawn(this.config.command, this.config.args ?? [], {
      cwd: this.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...(this.config.env ?? {}) },
    });
    this.child = child;
    child.on('error', (err) => {
      this.rpc.rejectAll(err instanceof Error ? err : new Error(String(err)));
    });
    child.on('exit', (code, signal) => {
      if (this.child === child) this.child = null;
      this.rpc.rejectAll(
        new Error(`MCP server ${this.config.name} exited (${code ?? signal ?? 'unknown'})`)
      );
      this.onExit?.();
    });
    child.stdout.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf-8');
      if (this.buffer.length > MAX_STDIO_BUFFER_CHARS) {
        this.buffer = this.buffer.slice(-MAX_STDIO_BUFFER_CHARS);
      }
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        try {
          this.rpc.handle(JSON.parse(line) as JsonRpcMessage);
        } catch {
          // ignore non-JSON log noise on stdout
        }
      }
    });
    child.stderr.on('data', () => {
      // drain stderr so the child never blocks on a full pipe
    });

    try {
      await this.rpc.request(
        'initialize',
        {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: MCP_CLIENT_INFO,
        },
        this.timeoutMs,
        (payload) => this.send(payload)
      );
      this.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    } catch (err) {
      await this.close();
      throw err;
    }
  }

  private request(method: string, params: unknown): Promise<unknown> {
    return this.rpc.request(method, params, this.timeoutMs, (payload) => this.send(payload));
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = (await this.request('tools/list', {})) as { tools?: unknown };
    if (!Array.isArray(result?.tools)) return [];
    return (result.tools as McpToolInfo[]).filter((t) => t && typeof t.name === 'string');
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallToolResult> {
    const result = await this.request('tools/call', { name, arguments: args });
    return (result ?? {}) as McpCallToolResult;
  }

  async close(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.rpc.rejectAll(new Error(`MCP client closed: ${this.config.name}`));
    if (!child) return;
    try {
      child.stdin.end();
    } catch {
      // ignore
    }
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          resolve();
        }, 500);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

export class McpHttpClient implements McpClient {
  private sessionId: string | null = null;
  private nextId = 1;

  constructor(
    private readonly config: McpServerConfig,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS
  ) {}

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(this.config.headers ?? {}),
      ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
    };
  }

  private async sendJson(payload: unknown, signal: AbortSignal): Promise<Response> {
    if (!this.config.url) throw new Error(`MCP http server missing url: ${this.config.name}`);
    const res = await fetch(this.config.url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
      signal,
    });
    const session = res.headers.get('mcp-session-id');
    if (session) this.sessionId = session;
    return res;
  }

  private async request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.sendJson({ jsonrpc: '2.0', id, method, params }, controller.signal);
      if (!res.ok) throw new Error(`MCP HTTP request failed (${res.status})`);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/event-stream')) {
        const msg = await this.readSseResponse(res, id);
        return unwrapResponse(msg);
      }
      const body = (await res.json()) as JsonRpcMessage;
      return unwrapResponse(body);
    } finally {
      clearTimeout(timer);
    }
  }

  private async readSseResponse(res: Response, id: number): Promise<JsonRpcMessage> {
    const reader = res.body?.getReader();
    if (!reader) throw new Error('MCP HTTP SSE response has no body');
    const decoder = new TextDecoder();
    let buffer = '';
    let match: JsonRpcMessage | null = null;
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const data = trimmed.slice(5).trim();
      if (!data) return;
      try {
        const parsed = JSON.parse(data) as JsonRpcMessage;
        if (match === null && (parsed.id === id || parsed.result !== undefined || parsed.error)) {
          match = parsed;
        }
      } catch {
        // ignore malformed SSE data
      }
    };
    try {
      while (match === null) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          handleLine(line);
          if (match !== null) break;
        }
      }
      if (match === null && buffer.trim()) handleLine(buffer);
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (match === null) throw new Error('MCP HTTP SSE response missing JSON-RPC result');
    return match;
  }

  private async notify(method: string, params: unknown): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.sendJson({ jsonrpc: '2.0', method, params }, controller.signal);
      if (!res.ok && res.status !== 202 && res.status !== 204) {
        throw new Error(`MCP HTTP notification failed (${res.status})`);
      }
      await res.text().catch(() => '');
    } finally {
      clearTimeout(timer);
    }
  }

  async connect(): Promise<void> {
    await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: MCP_CLIENT_INFO,
    });
    await this.notify('notifications/initialized', undefined);
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = (await this.request('tools/list', {})) as { tools?: unknown };
    if (!Array.isArray(result?.tools)) return [];
    return (result.tools as McpToolInfo[]).filter((t) => t && typeof t.name === 'string');
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallToolResult> {
    const result = await this.request('tools/call', { name, arguments: args });
    return (result ?? {}) as McpCallToolResult;
  }

  async close(): Promise<void> {
    this.sessionId = null;
  }

  isHealthy(): boolean {
    return true;
  }
}

export function createMcpClient(
  config: McpServerConfig,
  options: McpClientOptions | number = {}
): McpClient {
  const opts: McpClientOptions = typeof options === 'number' ? { timeoutMs: options } : options;
  return config.transport === 'http'
    ? new McpHttpClient(config, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    : new McpStdioClient(config, opts);
}

export function sanitizeMcpName(part: string): string {
  return part.replace(/[^A-Za-z0-9_-]/g, '_');
}

export function isMcpToolAllowed(
  allowedTools: string[],
  serverName: string,
  toolName: string
): boolean {
  const qualified = `mcp__${sanitizeMcpName(serverName)}__${sanitizeMcpName(toolName)}`;
  const grants = new Set(allowedTools);
  return (
    grants.has('mcp') ||
    grants.has('mcp:*') ||
    grants.has(`mcp:${serverName}`) ||
    grants.has(`mcp:${serverName}:*`) ||
    grants.has(`mcp:${serverName}:${toolName}`) ||
    grants.has(`mcp__${serverName}`) ||
    grants.has(`mcp__${serverName}__*`) ||
    grants.has(`mcp__${serverName}__${toolName}`) ||
    grants.has(qualified)
  );
}

export function formatMcpToolResult(result: McpCallToolResult): Record<string, unknown> {
  const parts: string[] = [];
  if (Array.isArray(result?.content)) {
    for (const item of result.content) {
      if (item && typeof item === 'object' && typeof item.text === 'string') {
        parts.push(item.text);
      }
    }
  }
  let text = parts.length > 0 ? parts.join('\n') : JSON.stringify(result ?? null);
  if (text.length > MAX_TOOL_RESULT_CHARS) {
    text = `${text.slice(0, MAX_TOOL_RESULT_CHARS)}\n…(truncated)`;
  }
  return result?.isError ? { ok: false, isError: true, text } : { ok: true, text };
}

function normalizeInputSchema(schema: unknown): Record<string, unknown> {
  if (schema && typeof schema === 'object' && !Array.isArray(schema)) {
    return schema as Record<string, unknown>;
  }
  return { type: 'object', properties: {} };
}

export function hasAnyMcpGrant(allowedTools: string[]): boolean {
  return allowedTools.some(
    (t) => t === 'mcp' || t === 'mcp:*' || t.startsWith('mcp:') || t.startsWith('mcp__')
  );
}

export function isMcpServerAllowed(allowedTools: string[], serverName: string): boolean {
  if (allowedTools.includes('mcp') || allowedTools.includes('mcp:*')) return true;
  if (allowedTools.includes(`mcp:${serverName}`) || allowedTools.includes(`mcp:${serverName}:*`)) {
    return true;
  }
  if (allowedTools.includes(`mcp__${serverName}`) || allowedTools.includes(`mcp__${serverName}__*`)) {
    return true;
  }
  const prefixes = [`mcp:${serverName}:`, `mcp__${serverName}__`];
  return allowedTools.some((t) => prefixes.some((p) => t.startsWith(p)));
}

export interface McpToolError {
  server: string;
  message: string;
}

export interface McpToolBundle {
  tools: Record<string, CoreTool>;
  servers: string[];
  errors: McpToolError[];
  close: () => Promise<void>;
}

interface PooledMcpEntry {
  key: string;
  repoRoot: string;
  client: McpClient;
  tools: McpToolInfo[];
  activeLeases: number;
  lastUsedAt: number;
}

export class McpConnectionPool {
  private readonly entries = new Map<string, PooledMcpEntry>();
  private readonly inFlight = new Map<string, Promise<PooledMcpEntry>>();
  private readonly idleTtlMs: number;
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(options: { idleTtlMs?: number } = {}) {
    this.idleTtlMs = options.idleTtlMs ?? 5 * 60_000;
  }

  get size(): number {
    return this.entries.size;
  }

  private ensureSweepTimer(): void {
    if (this.sweepTimer) return;
    const interval = Math.min(60_000, Math.max(5_000, Math.floor(this.idleTtlMs / 2)));
    this.sweepTimer = setInterval(() => {
      void this.pruneIdle();
    }, interval);
    this.sweepTimer.unref?.();
  }

  private buildKey(repoRoot: string, workingDir: string, config: McpServerConfig): string {
    return JSON.stringify({
      repoRoot: path.resolve(repoRoot),
      workingDir: path.resolve(workingDir),
      name: config.name,
      transport: config.transport,
      command: config.command ?? '',
      args: config.args ?? [],
      env: config.env ?? {},
      url: config.url ?? '',
      headers: config.headers ?? {},
    });
  }

  async pruneIdle(now = Date.now()): Promise<void> {
    const expired: PooledMcpEntry[] = [];
    for (const [key, entry] of this.entries.entries()) {
      const healthy = entry.client.isHealthy ? entry.client.isHealthy() : true;
      if (!healthy || (entry.activeLeases <= 0 && now - entry.lastUsedAt >= this.idleTtlMs)) {
        this.entries.delete(key);
        expired.push(entry);
      }
    }
    await Promise.allSettled(expired.map((e) => e.client.close()));
    if (this.entries.size === 0 && this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  async acquire(params: {
    repoRoot: string;
    workingDir: string;
    config: McpServerConfig;
    timeoutMs?: number;
  }): Promise<{
    client: McpClient;
    tools: McpToolInfo[];
    release: () => void;
    evict: () => Promise<void>;
  }> {
    await this.pruneIdle();
    const key = this.buildKey(params.repoRoot, params.workingDir, params.config);
    const existing = this.entries.get(key);
    if (existing && (existing.client.isHealthy ? existing.client.isHealthy() : true)) {
      existing.activeLeases += 1;
      existing.lastUsedAt = Date.now();
      let released = false;
      return {
        client: existing.client,
        tools: existing.tools,
        release: () => {
          if (released) return;
          released = true;
          existing.activeLeases = Math.max(0, existing.activeLeases - 1);
          existing.lastUsedAt = Date.now();
        },
        evict: async () => {
          if (!released) {
            released = true;
            existing.activeLeases = Math.max(0, existing.activeLeases - 1);
          }
          if (this.entries.get(key) === existing) {
            this.entries.delete(key);
            await existing.client.close().catch(() => {});
          }
        },
      };
    }

    if (existing) {
      this.entries.delete(key);
      await existing.client.close().catch(() => {});
    }

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = (async () => {
        const client = createMcpClient(params.config, {
          timeoutMs: params.timeoutMs,
          cwd: params.workingDir,
          onExit: () => {
            const cur = this.entries.get(key);
            if (cur && cur.client === client) {
              this.entries.delete(key);
            }
          },
        });
        await client.connect();
        const tools = await client.listTools();
        const created: PooledMcpEntry = {
          key,
          repoRoot: path.resolve(params.repoRoot),
          client,
          tools,
          activeLeases: 0,
          lastUsedAt: Date.now(),
        };
        this.entries.set(key, created);
        this.ensureSweepTimer();
        return created;
      })();
      this.inFlight.set(key, pending);
    }

    let entry: PooledMcpEntry;
    try {
      entry = await pending;
    } finally {
      this.inFlight.delete(key);
    }

    entry.activeLeases += 1;
    entry.lastUsedAt = Date.now();
    let released = false;
    return {
      client: entry.client,
      tools: entry.tools,
      release: () => {
        if (released) return;
        released = true;
        entry.activeLeases = Math.max(0, entry.activeLeases - 1);
        entry.lastUsedAt = Date.now();
      },
      evict: async () => {
        if (!released) {
          released = true;
          entry.activeLeases = Math.max(0, entry.activeLeases - 1);
        }
        if (this.entries.get(key) === entry) {
          this.entries.delete(key);
          await entry.client.close().catch(() => {});
        }
      },
    };
  }

  async closeWorkspace(repoRoot: string): Promise<void> {
    const resolved = path.resolve(repoRoot);
    const toClose: PooledMcpEntry[] = [];
    for (const [key, entry] of this.entries.entries()) {
      if (entry.repoRoot === resolved) {
        this.entries.delete(key);
        toClose.push(entry);
      }
    }
    await Promise.allSettled(toClose.map((e) => e.client.close()));
  }

  async closeAll(): Promise<void> {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    const all = Array.from(this.entries.values());
    this.entries.clear();
    await Promise.allSettled(all.map((e) => e.client.close()));
  }

  async evictServer(serverName: string): Promise<void> {
    const matched: PooledMcpEntry[] = [];
    for (const [key, entry] of this.entries.entries()) {
      try {
        const parsed = JSON.parse(key) as { name?: string };
        if (parsed.name === serverName) {
          this.entries.delete(key);
          matched.push(entry);
        }
      } catch {
        // ignore
      }
    }
    await Promise.allSettled(matched.map((e) => e.client.close()));
  }
}

export const sharedMcpConnectionPool = new McpConnectionPool();

/**
 * Connects to workspace & global MCP servers (only `.kite/mcp.json` and `~/.kite/mcp.json` are
 * trusted for execution), discovers tools and exposes the subset granted to the current actor.
 * Connections run in parallel; individual server failures are isolated and reported via `errors`.
 */
export async function buildMcpRuntimeTools(
  ctx: CompiledRunContext,
  options: {
    timeoutMs?: number;
    pool?: McpConnectionPool;
    includeGlobal?: boolean;
    homeDir?: string;
  } = {}
): Promise<McpToolBundle> {
  if (!hasAnyMcpGrant(ctx.actor.allowedTools)) {
    return { tools: {}, servers: [], errors: [], close: async () => {} };
  }
  const configs = loadWorkspaceMcpConfigs(ctx.workspace.repoPath, {
    includeGlobal: options.includeGlobal,
    homeDir: options.homeDir,
  });
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
  const closers: Array<() => Promise<void> | void> = [];
  const tools: Record<string, CoreTool> = {};
  const servers: string[] = [];
  const errors: McpToolError[] = [];

  const connectOne = async (config: McpServerConfig): Promise<void> => {
    if (!isMcpServerAllowed(ctx.actor.allowedTools, config.name)) return;
    if (!isTrustedMcpSourceFile(config.sourceFile)) {
      errors.push({
        server: config.name,
        message:
          '已跳过：自动执行仅信任 .kite/mcp.json 或 ~/.kite/mcp.json，请在受信任文件中显式声明以启用此 MCP Server',
      });
      return;
    }

    if (options.pool) {
      try {
        const lease = await options.pool.acquire({
          repoRoot: ctx.workspace.repoPath,
          workingDir,
          config,
          timeoutMs: options.timeoutMs,
        });
        const granted = lease.tools.filter((remoteTool) =>
          isMcpToolAllowed(ctx.actor.allowedTools, config.name, remoteTool.name)
        );
        if (granted.length === 0) {
          await lease.evict();
          return;
        }
        for (const remoteTool of granted) {
          const qualifiedName = `mcp__${sanitizeMcpName(config.name)}__${sanitizeMcpName(remoteTool.name)}`;
          if (tools[qualifiedName]) continue;
          tools[qualifiedName] = tool({
            description: `[MCP:${config.name}] ${remoteTool.description ?? remoteTool.name}`,
            parameters: jsonSchema(
              normalizeInputSchema(remoteTool.inputSchema) as Parameters<typeof jsonSchema>[0]
            ),
            execute: async (args) => {
              try {
                const result = await lease.client.callTool(
                  remoteTool.name,
                  (args ?? {}) as Record<string, unknown>
                );
                return formatMcpToolResult(result);
              } catch (err) {
                if (lease.client.isHealthy && !lease.client.isHealthy()) {
                  await lease.evict().catch(() => {});
                }
                return { ok: false, error: err instanceof Error ? err.message : String(err) };
              }
            },
          });
        }
        closers.push(() => lease.release());
        servers.push(config.name);
      } catch (err) {
        errors.push({
          server: config.name,
          message: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    let client: McpClient | null = null;
    try {
      client = createMcpClient(config, { timeoutMs: options.timeoutMs, cwd: workingDir });
      await client.connect();
      const list = await client.listTools();
      const granted = list.filter((remoteTool) =>
        isMcpToolAllowed(ctx.actor.allowedTools, config.name, remoteTool.name)
      );
      if (granted.length === 0) {
        await client.close();
        return;
      }
      for (const remoteTool of granted) {
        const qualifiedName = `mcp__${sanitizeMcpName(config.name)}__${sanitizeMcpName(remoteTool.name)}`;
        if (tools[qualifiedName]) continue;
        const activeClient = client;
        tools[qualifiedName] = tool({
          description: `[MCP:${config.name}] ${remoteTool.description ?? remoteTool.name}`,
          parameters: jsonSchema(
            normalizeInputSchema(remoteTool.inputSchema) as Parameters<typeof jsonSchema>[0]
          ),
          execute: async (args) => {
            try {
              const result = await activeClient.callTool(
                remoteTool.name,
                (args ?? {}) as Record<string, unknown>
              );
              return formatMcpToolResult(result);
            } catch (err) {
              return { ok: false, error: err instanceof Error ? err.message : String(err) };
            }
          },
        });
      }
      const ownedClient = client;
      closers.push(() => ownedClient.close());
      servers.push(config.name);
      client = null;
    } catch (err) {
      errors.push({
        server: config.name,
        message: err instanceof Error ? err.message : String(err),
      });
      if (client) await client.close().catch(() => {});
    }
  };

  await Promise.allSettled(configs.map((config) => connectOne(config)));
  return {
    tools,
    servers,
    errors,
    close: async () => {
      await Promise.allSettled(closers.map((fn) => Promise.resolve(fn())));
    },
  };
}
