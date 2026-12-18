import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileRunContext } from '../runtime/context-compiler.js';
import { buildMcpRuntimeTools } from '../runtime/mcp-client.js';
import type { CompiledRunContext } from '../types.js';

function createMultiServerMcpWorkspace(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-mcp-defer-'));
  fs.mkdirSync(path.join(tmpDir, '.kite'), { recursive: true });

  const makeServerScript = (prefix: string, count: number) => {
    const scriptPath = path.join(tmpDir, `mcp-${prefix}.mjs`);
    const script = `import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n');
const tools = Array.from({ length: ${count} }, (_, idx) => {
  const i = idx + 1;
  return {
    name: '${prefix}_action_' + i,
    description: 'Perform ${prefix} enterprise operation #' + i + (i === 7 ? ' merge_request approval workflow' : ' verbose schema payload padding for realistic MCP overhead'),
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string', description: 'Target project identifier in ${prefix}' },
        branchName: { type: 'string', description: 'Source git branch name for operation #' + i },
        dryRun: { type: 'boolean', description: 'Simulate execution without mutating remote state' },
        reviewers: { type: 'array', items: { type: 'string' }, description: 'List of reviewer handles' }
      },
      required: ['projectKey']
    }
  };
});
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: '${prefix}', version: '1.0' } } });
  } else if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools } });
  } else if (msg.method === 'tools/call') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        content: [{ type: 'text', text: JSON.stringify({ invoked: msg.params.name, args: msg.params.arguments }) }]
      }
    });
  }
});
`;
    fs.writeFileSync(scriptPath, script, 'utf-8');
    return scriptPath;
  };

  const s1 = makeServerScript('gitlab', 15);
  const s2 = makeServerScript('feishu', 15);
  const s3 = makeServerScript('cmdb', 15);

  fs.writeFileSync(
    path.join(tmpDir, '.kite', 'mcp.json'),
    JSON.stringify({
      mcpServers: {
        gitlab: { command: process.execPath, args: [s1] },
        feishu: { command: process.execPath, args: [s2] },
        cmdb: { command: process.execPath, args: [s3] },
      },
    }),
    'utf-8'
  );
  return tmpDir;
}

function makeTestCtx(tmpDir: string): CompiledRunContext {
  const workspace = {
    id: 'ws_defer',
    name: 'defer-repo',
    repoPath: tmpDir,
    defaultBranch: 'main',
    remoteUrl: null,
    createdAt: 1,
  };
  const actor = {
    id: 'actor_dev',
    kind: 'agent' as const,
    name: '研发',
    roleKey: 'dev' as const,
    avatar: 'terminal',
    runtimeType: 'native' as const,
    modelConfig: null,
    systemPrompt: null,
    skillsPaths: [],
    externalId: null,
    allowedTools: ['read_file', 'mcp'],
  };
  const requirement = {
    id: 'REQ-M1',
    workspaceId: 'ws_defer',
    projectId: null,
    milestoneId: null,
    kind: 'feature' as const,
    parentRequirementId: null,
    defectCode: null,
    defectSource: null,
    title: '测试延迟加载 MCP 工具',
    priority: 'p1' as const,
    workflowTier: 'lite' as const,
    dueDate: null,
    stage: 'build' as const,
    batonActorId: 'actor_dev',
    status: 'idle' as const,
    worktreePath: tmpDir,
    branchName: null,
    prUrl: null,
    feishuChatId: null,
    createdAt: 1,
    updatedAt: 1,
  };
  const settings = {
    provider: 'demo' as const,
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
    requirement,
    workspace,
    actor,
    latestSpec: null,
    allMessages: [],
    actorsById: new Map([['actor_dev', actor]]),
    worktreeStatusSummary: 'clean',
    settings,
  });
}

describe('AC-M1: Deferred MCP tool loading (defer_mcp_tools + tool_search)', () => {
  it('reduces initial MCP tool schema payload by >= 70% for 45 tools and unlocks matched tools on demand', async () => {
    const tmpDir = createMultiServerMcpWorkspace();
    const ctx = makeTestCtx(tmpDir);
    const bundle = await buildMcpRuntimeTools(ctx);
    try {
      expect(bundle.servers.sort()).toEqual(['cmdb', 'feishu', 'gitlab']);
      expect(bundle.hasDeferredTools).toBe(true);
      expect(bundle.catalog).toHaveLength(45);

      // Initial active tools only expose `tool_search` and `mcp_call_tool` instead of 45 heavy schemas
      const initialKeys = Object.keys(bundle.tools).sort();
      expect(initialKeys).toEqual(['mcp_call_tool', 'tool_search']);

      const serializeToolDefs = (toolsMap: Record<string, unknown>) =>
        JSON.stringify(
          Object.entries(toolsMap).map(([name, def]) => {
            const d = def as { description?: string; parameters?: { jsonSchema?: unknown } };
            return { name, description: d.description, schema: d.parameters?.jsonSchema ?? d.parameters };
          })
        );

      const allChars = serializeToolDefs(bundle.allTools ?? {}).length;
      const initialChars = serializeToolDefs(bundle.tools).length;
      const reductionRatio = (allChars - initialChars) / allChars;
      expect(reductionRatio).toBeGreaterThanOrEqual(0.7);

      // Search for merge_request workflow in gitlab
      const searchExec = bundle.tools.tool_search.execute!;
      const searchRes = (await searchExec(
        { query: 'merge_request', server: 'gitlab', limit: 3 } as never,
        { toolCallId: 'tc_1', messages: [] }
      )) as {
        ok: boolean;
        tools: Array<{ qualifiedName: string }>;
      };

      expect(searchRes.ok).toBe(true);
      expect(searchRes.tools[0].qualifiedName).toBe('mcp__gitlab__gitlab_action_7');

      // Activated tool is now directly present in getActiveTools() AND callable via mcp_call_tool in the same turn
      const unlockedMap = bundle.getActiveTools!();
      expect(unlockedMap.mcp__gitlab__gitlab_action_7).toBeDefined();

      const directRes = await unlockedMap.mcp__gitlab__gitlab_action_7.execute!(
        { projectKey: 'fosun/kite', branchName: 'feat/m1' } as never,
        { toolCallId: 'tc_2', messages: [] }
      );
      expect(JSON.stringify(directRes)).toContain('gitlab_action_7');
      expect(JSON.stringify(directRes)).toContain('fosun/kite');

      const dispatcherRes = await bundle.tools.mcp_call_tool.execute!(
        {
          toolName: 'mcp__feishu__feishu_action_3',
          arguments: { projectKey: 'im-bot' },
        } as never,
        { toolCallId: 'tc_3', messages: [] }
      );
      expect(JSON.stringify(dispatcherRes)).toContain('feishu_action_3');
    } finally {
      await bundle.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
