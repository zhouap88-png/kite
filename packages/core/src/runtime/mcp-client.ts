import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { jsonSchema, tool, type CoreTool } from 'ai';
import { loadWorkspaceMcpConfigs, type McpServerConfig } from './skills-memory.js';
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
}

const MCP_PROTOCOL_VERSION = '2024-11-05';
const MCP_CLIENT_INFO = { name: 'kite', version: '0.1.0' };
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_TOOL_RESULT_CHARS = 8000;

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

  constructor(private readonly config: McpServerConfig) {}

  private send(payload: string): void {
    if (!this.child) throw new Error('MCP stdio server is not running');
    this.child.stdin.write(`${payload}\n`);
  }

  async connect(): Promise<void> {
    if (!this.config.command) throw new Error(`MCP stdio server missing command: ${this.config.name}`);
    const child = spawn(this.config.command, this.config.args ?? [], {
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
    });
    child.stdout.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf-8');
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

    await this.rpc.request(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: MCP_CLIENT_INFO,
      },
      DEFAULT_TIMEOUT_MS,
      (payload) => this.send(payload)
    );
    this.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  }

  private request(method: string, params: unknown): Promise<unknown> {
    return this.rpc.request(method, params, DEFAULT_TIMEOUT_MS, (payload) => this.send(payload));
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
}

export function createMcpClient(
  config: McpServerConfig,
  timeoutMs = DEFAULT_TIMEOUT_MS
): McpClient {
  return config.transport === 'http'
    ? new McpHttpClient(config, timeoutMs)
    : new McpStdioClient(config);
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

export interface McpToolBundle {
  tools: Record<string, CoreTool>;
  servers: string[];
  close: () => Promise<void>;
}

/**
 * Connects to workspace MCP servers, discovers their tools and exposes the subset
 * granted to the current actor (see isMcpToolAllowed). Individual server failures
 * are isolated and never block the calling run.
 */
export async function buildMcpRuntimeTools(ctx: CompiledRunContext): Promise<McpToolBundle> {
  const configs = loadWorkspaceMcpConfigs(ctx.workspace.repoPath);
  const clients: McpClient[] = [];
  const tools: Record<string, CoreTool> = {};
  const connected: string[] = [];

  for (const config of configs) {
    let client: McpClient | null = null;
    try {
      client = createMcpClient(config);
      await client.connect();
      const list = await client.listTools();
      clients.push(client);
      connected.push(config.name);
      for (const remoteTool of list) {
        if (!isMcpToolAllowed(ctx.actor.allowedTools, config.name, remoteTool.name)) continue;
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
    } catch {
      if (client) await client.close().catch(() => {});
    }
  }

  return {
    tools,
    servers: connected,
    close: async () => {
      await Promise.allSettled(clients.map((client) => client.close()));
    },
  };
}
