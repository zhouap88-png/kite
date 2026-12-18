import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, compileRunContext } from '../runtime/context-compiler.js';
import {
  buildMcpRuntimeTools,
  createMcpClient,
  hasAnyMcpGrant,
  isMcpServerAllowed,
  isMcpToolAllowed,
  McpHttpClient,
  McpStdioClient,
} from '../runtime/mcp-client.js';
import { loadWorkspaceMcpConfigs, loadWorkspaceMcpServers } from '../runtime/skills-memory.js';
import { DEFAULT_AGENT_ACTORS } from '../presets/roles.js';
import type { CompiledRunContext } from '../types.js';

const FAKE_STDIO_SERVER = `import fs from 'node:fs';
import readline from 'node:readline';
if (process.env.MCP_PID_FILE) fs.writeFileSync(process.env.MCP_PID_FILE, String(process.pid));
const rl = readline.createInterface({ input: process.stdin });
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\\n'); }
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1.0' } } });
  } else if (msg.method === 'notifications/initialized') {
    // notification: no response
  } else if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools: [
      { name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
      { name: 'env_probe', description: 'Show token and cwd', inputSchema: { type: 'object', properties: {} } },
    ] } });
  } else if (msg.method === 'tools/call') {
    if (msg.params && msg.params.name === 'echo') {
      send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'echo:' + msg.params.arguments.text }] } });
    } else if (msg.params && msg.params.name === 'env_probe') {
      send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: (process.env.MCP_TEST_TOKEN || '') + '@' + process.cwd() }] } });
    } else {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'unknown tool' } });
    }
  }
});
`;

const HANGING_STDIO_SERVER = `import fs from 'node:fs';
if (process.env.MCP_PID_FILE) fs.writeFileSync(process.env.MCP_PID_FILE, String(process.pid));
setInterval(() => {}, 1000);
`;

function makeWorkspace(withBrokenServer = false): { tmpDir: string; serverScript: string } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-'));
  fs.mkdirSync(path.join(tmpDir, '.kite'), { recursive: true });
  const serverScript = path.join(tmpDir, 'fake-mcp-server.mjs');
  fs.writeFileSync(serverScript, FAKE_STDIO_SERVER, 'utf-8');
  const mcpServers: Record<string, unknown> = {
    echo: {
      command: process.execPath,
      args: [serverScript],
      env: { MCP_TEST_TOKEN: 'top-secret-token' },
    },
  };
  if (withBrokenServer) {
    mcpServers.broken = { command: '/definitely/not/existing/kite-mcp-server' };
  }
  fs.writeFileSync(
    path.join(tmpDir, '.kite', 'mcp.json'),
    JSON.stringify({ mcpServers }),
    'utf-8'
  );
  return { tmpDir, serverScript };
}

function makeMcpJsonOnlyWorkspace(serverScript: string): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-mcpjson-'));
  fs.writeFileSync(
    path.join(tmpDir, '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        echo: { command: process.execPath, args: [serverScript] },
      },
    }),
    'utf-8'
  );
  return tmpDir;
}

function makeCtx(tmpDir: string, allowedTools: string[]): CompiledRunContext {
  const workspace = { id: 'ws', name: 'mcp-repo', repoPath: tmpDir, defaultBranch: 'main', createdAt: 1 };
  const actor = {
    id: 'actor_dev',
    kind: 'agent',
    name: '研发',
    roleKey: 'dev',
    avatar: 'terminal',
    runtimeType: 'native',
    modelConfig: null,
    systemPrompt: null,
    skillsPaths: [],
    externalId: null,
    allowedTools,
  };
  const requirement = {
    id: 'REQ-1',
    workspaceId: 'ws',
    projectId: null,
    milestoneId: null,
    kind: 'feature',
    parentRequirementId: null,
    defectCode: null,
    defectSource: null,
    title: 'MCP 测试',
    priority: 'p2',
    workflowTier: 'lite',
    dueDate: null,
    stage: 'build',
    batonActorId: 'actor_dev',
    status: 'idle',
    worktreePath: tmpDir,
    branchName: null,
    prUrl: null,
    feishuChatId: null,
    createdAt: 1,
    updatedAt: 1,
  };
  const settings = {
    provider: 'demo',
    apiKey: '',
    baseUrl: '',
    defaultModel: 'demo',
    feishuAppId: '',
    feishuAppSecret: '',
    feishuEnabled: false,
    syncServerUrl: '',
    userDisplayName: '我',
  };
  return compileRunContext({
    requirement: requirement as never,
    workspace: workspace as never,
    actor: actor as never,
    latestSpec: null,
    allMessages: [],
    actorsById: new Map([['actor_dev', actor as never]]),
    worktreeStatusSummary: 'clean',
    settings: settings as never,
  });
}

describe('H1-1 workspace MCP configs stay sanitized outside the runtime', () => {
  it('exposes env values only through loadWorkspaceMcpConfigs and never in prompts', () => {
    const { tmpDir } = makeWorkspace();
    try {
      const raw = loadWorkspaceMcpConfigs(tmpDir);
      expect(raw[0].name).toBe('echo');
      expect(raw[0].env).toEqual({ MCP_TEST_TOKEN: 'top-secret-token' });
      expect(raw[0].envKeys).toEqual(['MCP_TEST_TOKEN']);

      const sanitized = loadWorkspaceMcpServers(tmpDir);
      expect(JSON.stringify(sanitized)).not.toContain('top-secret-token');
      expect('env' in sanitized[0]).toBe(false);

      const prompt = buildSystemPrompt(makeCtx(tmpDir, ['mcp']));
      expect(prompt).toContain('Workspace MCP');
      expect(prompt).toContain('MCP_TEST_TOKEN');
      expect(prompt).not.toContain('top-secret-token');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('grants mcp and controlled skill/mcp installation tools across built-in agent roles', () => {
    const byId = new Map(DEFAULT_AGENT_ACTORS.map((a) => [a.id, a]));
    for (const id of ['actor_clarifier', 'actor_arch', 'actor_dev', 'actor_reviewer']) {
      expect(byId.get(id)!.allowedTools).toEqual(
        expect.arrayContaining(['mcp', 'upsert_skill', 'upsert_mcp_server'])
      );
    }
  });
});

describe('H1-1 MCP stdio client', () => {
  it('connects, lists tools and calls tools with configured env and cwd', async () => {
    const { tmpDir } = makeWorkspace();
    const config = loadWorkspaceMcpConfigs(tmpDir)[0];
    const client = createMcpClient(config, { cwd: tmpDir });
    expect(client).toBeInstanceOf(McpStdioClient);
    try {
      await client.connect();
      const tools = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(['echo', 'env_probe']);
      const echoed = await client.callTool('echo', { text: 'hi' });
      expect(echoed.content?.[0]?.text).toBe('echo:hi');
      const envProbe = await client.callTool('env_probe', {});
      const [token, cwd] = String(envProbe.content?.[0]?.text).split('@');
      expect(token).toBe('top-secret-token');
      expect(fs.realpathSync(cwd)).toBe(fs.realpathSync(tmpDir));
    } finally {
      await client.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('times out a hanging server and cleans up the spawned child process', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-hang-'));
    fs.mkdirSync(path.join(tmpDir, '.kite'), { recursive: true });
    const script = path.join(tmpDir, 'hang-server.mjs');
    const pidFile = path.join(tmpDir, 'server.pid');
    fs.writeFileSync(script, HANGING_STDIO_SERVER, 'utf-8');
    fs.writeFileSync(
      path.join(tmpDir, '.kite', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          hang: {
            command: process.execPath,
            args: [script],
            env: { MCP_PID_FILE: pidFile },
          },
        },
      }),
      'utf-8'
    );
    const config = loadWorkspaceMcpConfigs(tmpDir)[0];
    // Allow enough headroom for Node to boot and write server.pid under parallel Vitest load
    const client = createMcpClient(config, { timeoutMs: 800 });
    try {
      await expect(client.connect()).rejects.toThrow(/timed out/);
      const pid = Number(fs.readFileSync(pidFile, 'utf-8'));
      expect(Number.isFinite(pid) && pid > 0).toBe(true);
      const alive = () => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      for (let i = 0; i < 40 && alive(); i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(alive()).toBe(false);
    } finally {
      await client.close().catch(() => {});
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('skips all connections before spawning when the actor has no MCP grant', async () => {
    const { tmpDir } = makeWorkspace(true);
    try {
      expect(hasAnyMcpGrant(['read_file'])).toBe(false);
      const denied = await buildMcpRuntimeTools(makeCtx(tmpDir, ['read_file']));
      expect(denied.tools).toEqual({});
      expect(denied.servers).toEqual([]);
      // No spawn / no connection attempt happened, so the broken server is not reported.
      expect(denied.errors).toEqual([]);
      await denied.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('filters MCP tools by role grant, isolates broken servers and reports errors', async () => {
    const { tmpDir } = makeWorkspace(true);
    try {
      const allowed = await buildMcpRuntimeTools(makeCtx(tmpDir, ['mcp']));
      expect(allowed.servers).toEqual(['echo']);
      expect(Object.keys(allowed.tools).sort()).toEqual(['mcp__echo__echo', 'mcp__echo__env_probe']);
      expect(allowed.errors).toHaveLength(1);
      expect(allowed.errors[0].server).toBe('broken');
      expect(allowed.errors[0].message.length).toBeGreaterThan(0);
      const res = await allowed.tools['mcp__echo__echo'].execute!(
        { text: 'hi' } as never,
        { toolCallId: 't', messages: [] } as never
      );
      expect(res).toEqual({ ok: true, text: 'echo:hi' });
      await allowed.close();

      const serverScoped = await buildMcpRuntimeTools(makeCtx(tmpDir, ['mcp:echo']));
      expect(serverScoped.servers).toEqual(['echo']);
      expect(serverScoped.errors).toEqual([]);
      await serverScoped.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('does not auto-execute stdio servers discovered only in .mcp.json', async () => {
    const { tmpDir: base } = makeWorkspace();
    const serverScript = path.join(base, 'fake-mcp-server.mjs');
    const mcpJsonOnly = makeMcpJsonOnlyWorkspace(serverScript);
    try {
      const bundle = await buildMcpRuntimeTools(makeCtx(mcpJsonOnly, ['mcp']));
      expect(bundle.tools).toEqual({});
      expect(bundle.servers).toEqual([]);
      expect(bundle.errors).toHaveLength(1);
      expect(bundle.errors[0].server).toBe('echo');
      expect(bundle.errors[0].message).toContain('.kite/mcp.json');
      await bundle.close();
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
      fs.rmSync(mcpJsonOnly, { recursive: true, force: true });
    }
  });

  it('closes a server immediately when none of its tools are granted', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-empty-'));
    fs.mkdirSync(path.join(tmpDir, '.kite'), { recursive: true });
    const serverScript = path.join(tmpDir, 'fake-mcp-server.mjs');
    const pidFile = path.join(tmpDir, 'server.pid');
    fs.writeFileSync(serverScript, FAKE_STDIO_SERVER, 'utf-8');
    fs.writeFileSync(
      path.join(tmpDir, '.kite', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          echo: {
            command: process.execPath,
            args: [serverScript],
            env: { MCP_PID_FILE: pidFile },
          },
        },
      }),
      'utf-8'
    );
    try {
      const bundle = await buildMcpRuntimeTools(makeCtx(tmpDir, ['mcp__echo__missing_tool']));
      expect(bundle.tools).toEqual({});
      expect(bundle.servers).toEqual([]);
      expect(bundle.errors).toEqual([]);
      const pid = Number(fs.readFileSync(pidFile, 'utf-8'));
      const alive = () => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      for (let i = 0; i < 40 && alive(); i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(alive()).toBe(false);
      await bundle.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports server-scoped and exact MCP tool grants', () => {
    expect(isMcpToolAllowed(['mcp'], 'echo', 'echo')).toBe(true);
    expect(isMcpToolAllowed(['mcp:echo'], 'echo', 'echo')).toBe(true);
    expect(isMcpToolAllowed(['mcp:echo'], 'other', 'echo')).toBe(false);
    expect(isMcpToolAllowed(['mcp__echo__echo'], 'echo', 'echo')).toBe(true);
    expect(isMcpToolAllowed(['mcp__echo__echo'], 'echo', 'echo2')).toBe(false);
    expect(isMcpToolAllowed(['mcp__echo__*'], 'echo', 'anything')).toBe(true);

    expect(isMcpServerAllowed(['mcp:echo'], 'echo')).toBe(true);
    expect(isMcpServerAllowed(['mcp:echo'], 'other')).toBe(false);
    expect(isMcpServerAllowed(['mcp__echo__echo'], 'echo')).toBe(true);
    expect(isMcpServerAllowed(['mcp__echo__echo'], 'other')).toBe(false);
  });
});

describe('H1-1 MCP HTTP client', () => {
  it('sends the session header, parses JSON and SSE responses', async () => {
    let sseMode = false;
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const msg = JSON.parse(body || '{}');
        if (msg.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'mcp-session-id': 'sess-1' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                protocolVersion: '2024-11-05',
                capabilities: { tools: {} },
                serverInfo: { name: 'http-fake', version: '1' },
              },
            })
          );
          return;
        }
        if (msg.method === 'notifications/initialized') {
          res.writeHead(202);
          res.end();
          return;
        }
        if (req.headers['mcp-session-id'] !== 'sess-1') {
          res.writeHead(400);
          res.end('missing session');
          return;
        }
        const result =
          msg.method === 'tools/list'
            ? { tools: [{ name: 'ping', description: 'Ping', inputSchema: { type: 'object', properties: {} } }] }
            : { content: [{ type: 'text', text: `pong:${msg.params?.arguments?.x ?? ''}` }] };
        const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
        if (sseMode) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
          res.write(`data: ${payload}\n\n`);
          res.end();
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(payload);
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const client = new McpHttpClient({
      name: 'http-fake',
      transport: 'http',
      url: `http://127.0.0.1:${port}/mcp`,
      envKeys: [],
      sourceFile: '.kite/mcp.json',
    });
    try {
      await client.connect();
      expect((await client.listTools()).map((t) => t.name)).toEqual(['ping']);
      expect((await client.callTool('ping', { x: '1' })).content?.[0]?.text).toBe('pong:1');
      sseMode = true;
      expect((await client.listTools()).map((t) => t.name)).toEqual(['ping']);
      expect((await client.callTool('ping', { x: '2' })).content?.[0]?.text).toBe('pong:2');
    } finally {
      await client.close();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
