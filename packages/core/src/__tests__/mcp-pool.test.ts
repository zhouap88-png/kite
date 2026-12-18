import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileRunContext } from '../runtime/context-compiler.js';
import { buildMcpRuntimeTools, McpConnectionPool } from '../runtime/mcp-client.js';
import type { CompiledRunContext } from '../types.js';

const COUNTING_STDIO_SERVER = `import fs from 'node:fs';
import readline from 'node:readline';
const countFile = process.env.MCP_SPAWN_COUNT_FILE;
if (countFile) {
  const prev = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, 'utf-8')) : 0;
  fs.writeFileSync(countFile, String(prev + 1), 'utf-8');
}
if (process.env.MCP_PID_FILE) {
  fs.writeFileSync(process.env.MCP_PID_FILE, String(process.pid), 'utf-8');
}
const rl = readline.createInterface({ input: process.stdin });
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\\n'); }
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'pooled', version: '1.0' } } });
  } else if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools: [
      { name: 'ping', description: 'Return pid and tag', inputSchema: { type: 'object', properties: {} } }
    ] } });
  } else if (msg.method === 'tools/call') {
    send({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: process.pid + ':' + (process.env.MCP_TAG || 'v1') }] } });
  }
});
`;

function makeCtx(repoDir: string): CompiledRunContext {
  return compileRunContext({
    workspace: {
      id: 'ws_pool',
      name: 'pool-repo',
      repoPath: repoDir,
      defaultBranch: 'main',
      remoteUrl: null,
      createdAt: 1,
    },
    actor: {
      id: 'actor_dev',
      kind: 'agent',
      name: '研发',
      roleKey: 'dev',
      avatar: 'DV',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: ['mcp'],
      skillsPaths: [],
      externalId: null,
    },
    requirement: {
      id: 'REQ-POOL',
      workspaceId: 'ws_pool',
      projectId: null,
      milestoneId: null,
      kind: 'feature',
      parentRequirementId: null,
      defectCode: null,
      defectSource: null,
      title: 'MCP Pool Test',
      priority: 'p1',
      workflowTier: 'lite',
      dueDate: null,
      stage: 'build',
      batonActorId: 'actor_dev',
      status: 'idle',
      worktreePath: repoDir,
      branchName: null,
      prUrl: null,
      feishuChatId: null,
      createdAt: 1,
      updatedAt: 1,
    },
    latestSpec: null,
    allMessages: [],
    actorsById: new Map(),
    worktreeStatusSummary: 'clean',
    settings: {
      provider: 'anthropic',
      apiKey: 'sk-test',
      baseUrl: '',
      defaultModel: 'claude-sonnet-4-20250514',
      feishuAppId: '',
      feishuAppSecret: '',
      feishuEnabled: false,
      syncServerUrl: '',
      userDisplayName: 'Gavin',
    },
  });
}

describe('P-04 Session-level warm MCP connection pool & crash auto-recovery', () => {
  it('reuses warm stdio MCP process across consecutive runs, invalidates on config change, and auto-heals after crash', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-pool-'));
    fs.mkdirSync(path.join(dir, '.kite'), { recursive: true });
    const script = path.join(dir, 'server.mjs');
    const countFile = path.join(dir, 'spawns.txt');
    const pidFile = path.join(dir, 'pid.txt');
    fs.writeFileSync(script, COUNTING_STDIO_SERVER, 'utf-8');

    const writeConfig = (tag: string) => {
      fs.writeFileSync(
        path.join(dir, '.kite/mcp.json'),
        JSON.stringify({
          mcpServers: {
            demo: {
              command: process.execPath,
              args: [script],
              env: { MCP_SPAWN_COUNT_FILE: countFile, MCP_PID_FILE: pidFile, MCP_TAG: tag },
            },
          },
        }),
        'utf-8'
      );
    };

    const pool = new McpConnectionPool({ idleTtlMs: 60_000 });
    try {
      writeConfig('v1');
      const ctx = makeCtx(dir);

      // Run 1: spawns process #1
      const run1 = await buildMcpRuntimeTools(ctx, { pool });
      const res1 = (await run1.tools['mcp__demo__ping'].execute!(
        {} as never,
        { toolCallId: 'c1', messages: [] } as never
      )) as { ok: boolean; text: string };
      expect(res1.ok).toBe(true);
      expect(res1.text).toContain(':v1');
      await run1.close(); // Releases lease back to pool without killing warm process!

      expect(Number(fs.readFileSync(countFile, 'utf-8'))).toBe(1);
      const firstPid = Number(fs.readFileSync(pidFile, 'utf-8'));

      // Run 2: reuses exact same warm process (spawn count stays 1!)
      const run2 = await buildMcpRuntimeTools(ctx, { pool });
      const res2 = (await run2.tools['mcp__demo__ping'].execute!(
        {} as never,
        { toolCallId: 'c2', messages: [] } as never
      )) as { ok: boolean; text: string };
      expect(res2.text).toBe(`${firstPid}:v1`);
      await run2.close();
      expect(Number(fs.readFileSync(countFile, 'utf-8'))).toBe(1);

      // Simulate unexpected child crash -> next run auto-heals by respawning!
      process.kill(firstPid, 'SIGKILL');
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 20));
        if (pool.size === 0) break;
      }

      const run3 = await buildMcpRuntimeTools(ctx, { pool });
      const res3 = (await run3.tools['mcp__demo__ping'].execute!(
        {} as never,
        { toolCallId: 'c3', messages: [] } as never
      )) as { ok: boolean; text: string };
      expect(res3.ok).toBe(true);
      await run3.close();
      expect(Number(fs.readFileSync(countFile, 'utf-8'))).toBe(2);

      // Config change (v1 -> v2) spawns fresh server with new env
      writeConfig('v2');
      await pool.closeWorkspace(dir);
      const run4 = await buildMcpRuntimeTools(ctx, { pool });
      const res4 = (await run4.tools['mcp__demo__ping'].execute!(
        {} as never,
        { toolCallId: 'c4', messages: [] } as never
      )) as { ok: boolean; text: string };
      expect(res4.text).toContain(':v2');
      await run4.close();
      expect(Number(fs.readFileSync(countFile, 'utf-8'))).toBe(3);

      const finalPid = Number(fs.readFileSync(pidFile, 'utf-8'));
      await pool.closeAll();

      // Verify process is terminated after closeAll()
      let stillAlive = true;
      for (let i = 0; i < 40 && stillAlive; i++) {
        try {
          process.kill(finalPid, 0);
          await new Promise((r) => setTimeout(r, 25));
        } catch {
          stillAlive = false;
        }
      }
      expect(stillAlive).toBe(false);
    } finally {
      await pool.closeAll();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
