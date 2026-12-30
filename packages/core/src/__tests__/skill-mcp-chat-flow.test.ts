import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { BackgroundSessionManager } from '../runtime/background-sessions.js';
import { buildSystemPrompt, compileRunContext } from '../runtime/context-compiler.js';
import { buildMcpRuntimeTools } from '../runtime/mcp-client.js';
import {
  GLOBAL_MCP_SOURCE_FILE,
  loadWorkspaceMcpConfigs,
  loadWorkspaceSkills,
  normalizeSkillMarkdown,
  upsertMcpServerConfig,
  upsertSkillFile,
} from '../runtime/skills-memory.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { CompiledRunContext, RuntimeEvent, RuntimeToolCallbacks, TaskDispatchEnvelope } from '../types.js';

const tmpDirs: string[] = [];
function tmp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

function makeBaseCallbacks(overrides: Partial<RuntimeToolCallbacks> = {}): RuntimeToolCallbacks {
  return {
    updateSpec: async () => {
      throw new Error('unexpected updateSpec');
    },
    askClarification: async () => {
      throw new Error('unexpected askClarification');
    },
    handoffBaton: async () => ({ ok: true }),
    checkAcItem: async () => null,
    createSubtask: async () => {
      throw new Error('unexpected createSubtask');
    },
    updateSubtask: async () => null,
    spawnSubagent: async () => ({ roleName: 'sub', summary: '' }),
    attachEvidence: async () => {
      throw new Error('unexpected attachEvidence');
    },
    ...overrides,
  };
}

function makeChatContext(
  repoDir: string,
  kind: 'chat' | 'feature' = 'chat',
  permissionMode: 'ask_every_time' | 'auto_approve' | 'full_access' = 'auto_approve'
): CompiledRunContext {
  const workspace = {
    id: 'ws_1',
    name: 'kite',
    repoPath: repoDir,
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
    systemPrompt: '你是研发',
    allowedTools: [
      'list_dir',
      'read_file',
      'write_file',
      'run_command',
      'update_spec',
      'ask_clarification',
      'check_ac_item',
      'handoff_baton',
      'upsert_skill',
      'upsert_mcp_server',
      'mcp',
    ],
    skillsPaths: [],
    externalId: null,
  };
  const requirement = {
    id: 'REQ-105',
    workspaceId: 'ws_1',
    projectId: null,
    milestoneId: null,
    kind,
    parentRequirementId: null,
    defectCode: null,
    defectSource: null,
    title: '自由对话 03:35 PM',
    priority: 'p2' as const,
    workflowTier: 'lite' as const,
    dueDate: null,
    stage: 'build' as const,
    batonActorId: 'actor_dev',
    status: 'running' as const,
    worktreePath: repoDir,
    branchName: null,
    prUrl: null,
    feishuChatId: null,
    createdAt: 1,
    updatedAt: 1,
  };
  return compileRunContext({
    requirement,
    workspace,
    actor,
    latestSpec: null,
    allMessages: [],
    actorsById: new Map([['actor_dev', actor]]),
    worktreeStatusSummary: 'clean',
    settings: {
      provider: 'demo',
      apiKey: '',
      baseUrl: '',
      defaultModel: 'demo',
      permissionMode,
      feishuAppId: '',
      feishuAppSecret: '',
      feishuEnabled: false,
      syncServerUrl: '',
      userDisplayName: '我',
    },
  });
}

describe('normalizeSkillMarkdown & upsertSkillFile', () => {
  it('preserves multi-line YAML frontmatter verbatim and normalizes inline compressed frontmatter', () => {
    const rawMultiline = [
      '---',
      'name: product-agent',
      'description: 产品研发顾问入口',
      '---',
      '# 产品研发顾问',
      '先调 get_workflow。',
    ].join('\n');
    const multi = normalizeSkillMarkdown({ name: 'product-agent', content: rawMultiline });
    expect(multi.slug).toBe('product-agent');
    expect(multi.resolvedName).toBe('product-agent');
    expect(multi.resolvedDescription).toBe('产品研发顾问入口');
    expect(multi.finalMarkdown).toBe(`${rawMultiline}\n`);
    // Never double-wraps `---`
    expect(multi.finalMarkdown.match(/^---$/gm)).toHaveLength(2);

    const compressed =
      '--- name: product-agent description: 产品研发顾问的入口：提想法时用。 --- # 产品研发顾问 先调 get_workflow';
    const norm = normalizeSkillMarkdown({ name: 'product-agent', content: compressed });
    expect(norm.resolvedName).toBe('product-agent');
    expect(norm.resolvedDescription).toBe('产品研发顾问的入口：提想法时用。');
    expect(norm.finalMarkdown).toContain('---\nname: product-agent\ndescription: 产品研发顾问的入口：提想法时用。\n---');
    expect(norm.finalMarkdown).toContain('# 产品研发顾问 先调 get_workflow');

    const homeDir = tmp('kite-home-');
    const repoDir = tmp('kite-repo-');
    const saved = upsertSkillFile({
      repoRoot: repoDir,
      scope: 'global',
      name: 'product-agent',
      content: compressed,
      homeDir,
    });
    expect(saved.sourceDir).toBe('~/.kite/skills');
    expect(saved.filePath).toBe(path.join(homeDir, '.kite', 'skills', 'product-agent', 'SKILL.md'));
    expect(fs.existsSync(path.join(repoDir, '.kite'))).toBe(false);

    const loaded = loadWorkspaceSkills(repoDir, 3000, { includeGlobal: true, homeDir });
    expect(loaded.map((s) => s.name)).toContain('product-agent');
  });
});

describe('global ~/.kite/mcp.json discovery, precedence and execution trust', () => {
  it('loads ~/.kite/mcp.json globally, lets workspace .kite/mcp.json override same-name servers, and executes trusted global HTTP MCP tools', async () => {
    const homeDir = tmp('kite-mcp-home-');
    const repoDir = tmp('kite-mcp-repo-');

    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const msg = JSON.parse(body || '{}');
        if (msg.method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                protocolVersion: '2024-11-05',
                capabilities: { tools: {} },
                serverInfo: { name: 'product-agent', version: '1.0' },
              },
            })
          );
          return;
        }
        if (msg.method === 'notifications/initialized') {
          res.writeHead(202).end();
          return;
        }
        const result =
          msg.method === 'tools/list'
            ? {
                tools: [
                  {
                    name: 'get_workflow',
                    description: 'Fetch product workflow',
                    inputSchema: {
                      type: 'object',
                      properties: { name: { type: 'string' } },
                      required: ['name'],
                    },
                  },
                ],
              }
            : { content: [{ type: 'text', text: `workflow:${msg.params?.arguments?.name}` }] };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const savedGlobal = upsertMcpServerConfig({
        repoRoot: repoDir,
        scope: 'global',
        name: 'product-agent',
        transport: 'http',
        url: `http://127.0.0.1:${port}/product-agent/mcp`,
        homeDir,
      });
      expect(savedGlobal.sourceFile).toBe(GLOBAL_MCP_SOURCE_FILE);

      const configs = loadWorkspaceMcpConfigs(repoDir, { includeGlobal: true, homeDir });
      expect(configs).toHaveLength(1);
      expect(configs[0]).toMatchObject({
        name: 'product-agent',
        transport: 'http',
        sourceFile: '~/.kite/mcp.json',
      });

      // Connect and call the global MCP tool from an actor with `mcp` grant (e.g. PM / Dev)
      const ctx = makeChatContext(repoDir, 'chat');
      const bundle = await buildMcpRuntimeTools(ctx, { includeGlobal: true, homeDir });
      expect(bundle.errors).toEqual([]);
      expect(bundle.servers).toEqual(['product-agent']);
      const toolFn = bundle.tools['mcp__product-agent__get_workflow'];
      expect(toolFn).toBeDefined();
      const out = await toolFn.execute!(
        { name: 'explore' } as never,
        { toolCallId: 'c1', messages: [] } as never
      );
      expect(out).toEqual({ ok: true, text: 'workflow:explore' });
      await bundle.close();

      // Workspace server with same name overrides global
      upsertMcpServerConfig({
        repoRoot: repoDir,
        scope: 'workspace',
        name: 'product-agent',
        transport: 'http',
        url: 'http://127.0.0.1:9999/override',
        homeDir,
      });
      const merged = loadWorkspaceMcpConfigs(repoDir, { includeGlobal: true, homeDir });
      expect(merged).toHaveLength(1);
      expect(merged[0].sourceFile).toBe('.kite/mcp.json');
      expect(merged[0].url).toBe('http://127.0.0.1:9999/override');
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('free chat (`kind === "chat"`) strips workflow ceremony & gates tool approvals cleanly', () => {
  it('removes handoff_baton / update_spec / check_ac_item in chat mode while exposing upsert_skill & upsert_mcp_server', async () => {
    const repoDir = tmp('kite-chat-tools-');
    const chatTools = createRuntimeTools(
      makeChatContext(repoDir, 'chat', 'auto_approve'),
      makeBaseCallbacks(),
      new WorktreeManager()
    );
    expect(Object.keys(chatTools)).toEqual(
      expect.arrayContaining(['upsert_skill', 'upsert_mcp_server', 'read_skill'])
    );
    for (const forbidden of [
      'handoff_baton',
      'update_spec',
      'ask_clarification',
      'check_ac_item',
      'create_subtask',
      'update_subtask',
      'attach_evidence',
    ]) {
      expect(chatTools[forbidden]).toBeUndefined();
    }

    const prompt = buildSystemPrompt(makeChatContext(repoDir, 'chat'));
    expect(prompt).toContain('upsert_skill');
    expect(prompt).toContain('upsert_mcp_server');

    // stdio MCP registration in auto_approve triggers caution approval, while HTTP MCP does not
    let approvals = 0;
    const gatedTools = createRuntimeTools(
      makeChatContext(repoDir, 'chat', 'auto_approve'),
      makeBaseCallbacks({
        requestToolApproval: async () => {
          approvals += 1;
          return false;
        },
      }),
      new WorktreeManager()
    );
    const blockedStdio = await gatedTools.upsert_mcp_server.execute!(
      {
        name: 'local-stdio',
        scope: 'workspace',
        transport: 'stdio',
        command: 'node',
        args: ['-e', '1'],
      } as never,
      { toolCallId: 't1', messages: [] } as never
    );
    expect(approvals).toBe(1);
    expect(blockedStdio).toMatchObject({ ok: false, blockedByPolicy: true });

    const allowedHttp = await gatedTools.upsert_mcp_server.execute!(
      {
        name: 'remote-http',
        scope: 'workspace',
        transport: 'http',
        url: 'http://127.0.0.1:8085/product-agent/mcp',
      } as never,
      { toolCallId: 't2', messages: [] } as never
    );
    expect(approvals).toBe(1);
    expect(allowedHttp).toMatchObject({ ok: true, sourceFile: '.kite/mcp.json' });
  });

  it('dispatches free chat on Hub with requirementKind="chat", no branch banner, and blocks handoff_baton on chat', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    orch.setExecutionLocation('hub');
    const events: RuntimeEvent[] = [];
    orch.onEvent((e) => events.push(e));

    const emp = db.upsertActor({
      id: 'actor_emp_1',
      name: 'AI架构师',
      kind: 'human_feishu',
      roleKey: null,
      avatar: 'AI',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: [],
      skillsPaths: [],
      externalId: 'arch@example.com',
    });
    db.createHubUser({
      email: 'arch@example.com',
      name: 'AI架构师',
      roleTitle: '架构师',
      passwordHash: 'x',
      actorId: emp.id,
    });
    orch.setActorPresence(emp.id, 'online');

    const ws = await orch.createWorkspace({ name: 'kite', repoPath: tmp('kite-hub-chat-') });
    const chatReq = await orch.createRequirement({
      workspaceId: ws.id,
      title: '自由对话 04:50 PM',
      kind: 'chat',
      autoStartClarify: false,
    });

    await orch.sendHumanMessage({
      requirementId: chatReq.id,
      content: '帮我安装用户级 skill 和 mcp',
      actorId: emp.id,
    });

    for (let i = 0; i < 40 && !events.some((e) => e.type === 'task_dispatch'); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }

    const dispatchEvt = events.find((e) => e.type === 'task_dispatch') as
      | { type: 'task_dispatch'; envelope: TaskDispatchEnvelope }
      | undefined;
    expect(dispatchEvt).toBeDefined();
    expect(dispatchEvt!.envelope).toMatchObject({
      requirementId: chatReq.id,
      requirementKind: 'chat',
      suggestedWorkflow: 'chat_reply',
      requirementBranch: null,
    });
    // Does NOT pollute chat room with "基于 main 建独立工作区"
    expect(db.listMessages(chatReq.id).some((m) => m.content.includes('建独立工作区'))).toBe(false);

    // State machine rejects handoff_baton if ever invoked on a chat requirement
    const handoffRes = await orch.attemptVerifiedHandoff(chatReq.id, 'actor_dev', {
      toRole: 'reviewer',
      toStage: 'verify',
      summary: 'should be blocked',
      artifacts: [],
      openRisks: [],
    });
    expect(handoffRes.ok).toBe(false);
    expect(db.getRequirement(chatReq.id)?.stage).toBe('build');
  });

  it('upgrades legacy built-in actors in DB and enforces Seatbelt on macOS background sessions', async () => {
    const db = await RelayDatabase.open(null);
    const pm = db.getActor('actor_clarifier')!;
    db.upsertActor({ ...pm, allowedTools: ['list_dir', 'read_file'] });
    expect(db.getActor('actor_clarifier')!.allowedTools).not.toContain('mcp');

    db.upgradeBuiltinActorCapabilities();
    expect(db.getActor('actor_clarifier')!.allowedTools).toEqual(
      expect.arrayContaining(['mcp', 'upsert_skill', 'upsert_mcp_server'])
    );

    if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec')) {
      const cwd = tmp('kite-bg-sb-');
      const forbiddenProbe = path.join(
        os.homedir(),
        `.kite-seatbelt-bg-probe-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`
      );
      const mgr = new BackgroundSessionManager();
      try {
        const info = mgr.start({
          requirementId: 'REQ-SB',
          cwd,
          command: `echo blocked > "${forbiddenProbe}"`,
        });
        for (let i = 0; i < 40; i++) {
          const st = mgr.read(info.sessionId);
          if (st.info?.status !== 'running') break;
          await new Promise((r) => setTimeout(r, 25));
        }
        expect(fs.existsSync(forbiddenProbe)).toBe(false);
      } finally {
        mgr.stopAll();
        fs.rmSync(forbiddenProbe, { force: true });
      }
    }
  });
});

describe('saved tool choices for built-in roles', () => {
  it('preserves narrowed tools across restarts, including a legacy display name upgrade', async () => {
    const file = path.join(tmp('kite-saved-tools-'), 'kite.sqlite');
    const db = await RelayDatabase.open(file);
    expect(db.getActor('actor_dev')!.allowedTools).toContain('run_command');
    db.updateActor('actor_dev', {
      name: '@Developer',
      allowedTools: ['read_file', 'edit_file'],
      systemPrompt: 'Use only approved tools.',
    });
    db.updateActor('actor_arch', { allowedTools: [] });
    db.updateActor('actor_clarifier', { allowedTools: ['list_dir', 'read_file'] });
    db.updateActor('actor_reviewer', { allowedTools: ['read_file', 'git_diff'] });
    db.close();

    for (let open = 0; open < 2; open++) {
      const saved = await RelayDatabase.open(file);
      try {
        expect(saved.getActor('actor_dev')).toMatchObject({
          name: '研发',
          systemPrompt: 'Use only approved tools.',
          allowedTools: ['read_file', 'edit_file'],
        });
        expect(saved.getActor('actor_arch')!.allowedTools).toEqual([]);
        expect(saved.getActor('actor_clarifier')!.allowedTools).toEqual(['list_dir', 'read_file']);
        expect(saved.getActor('actor_reviewer')!.allowedTools).toEqual(['read_file', 'git_diff']);
      } finally {
        saved.close();
      }
    }
  });

  it('does not grant installation tools when entering free chat', () => {
    const ctx = makeChatContext(tmp('kite-tools-chat-'));
    ctx.actor.allowedTools = ['read_file'];
    const tools = createRuntimeTools(ctx, makeBaseCallbacks(), new WorktreeManager());
    expect(tools.read_file).toBeDefined();
    expect(tools.read_skill).toBeDefined();
    expect(tools.upsert_mcp_server).toBeUndefined();
    expect(tools.upsert_skill).toBeUndefined();
    expect(tools.run_command).toBeUndefined();
    ctx.actor.allowedTools.push('upsert_skill');
    const partial = createRuntimeTools(ctx, makeBaseCallbacks(), new WorktreeManager());
    expect(partial.upsert_skill).toBeDefined();
    expect(partial.upsert_mcp_server).toBeUndefined();
  });

  it('only recommends configuration tools available in this turn', () => {
    for (const kind of ['chat', 'feature'] as const) {
      const ctx = makeChatContext(tmp('kite-tools-prompt-'), kind);
      ctx.requirement.workflowTier = 'lite';
      ctx.actor.allowedTools = ['read_file', 'upsert_mcp_server'];
      for (const modelTier of ['flash', 'frontier'] as const) {
        const prompt = buildSystemPrompt(ctx, { modelTier });
        expect(prompt).toContain('upsert_mcp_server');
        expect(prompt).not.toContain('upsert_skill');
        const restricted = buildSystemPrompt({ ...ctx, effectiveAllowedTools: ['read_file'] }, { modelTier });
        expect(restricted).not.toMatch(/upsert_skill|upsert_mcp_server/);
      }
    }
  });
});
