import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, compileRunContext } from '../runtime/context-compiler.js';
import {
  buildSubagentActorContext,
  resolveSubagentTools,
} from '../runtime/native-runtime.js';
import { loadCustomAgents, resolveCustomAgent } from '../runtime/agent-profiles.js';
import type { CompiledRunContext } from '../types.js';

function makeCtx(tmpDir: string, allowedTools: string[]): CompiledRunContext {
  const workspace = { id: 'ws', name: 'agent-repo', repoPath: tmpDir, defaultBranch: 'main', createdAt: 1 };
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
    title: '子智能体测试',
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

function makeAgentsRepo(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-agents-'));
  fs.mkdirSync(path.join(tmpDir, '.kite', 'agents'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, '.claude', 'agents'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, '.kite', 'agents', 'security-auditor.md'),
    [
      '---',
      'name: 安全审计员',
      'description: 检查注入与密钥泄露',
      'tools: read_file, grep_search, write_file',
      '---',
      '你是安全审计专家，只输出风险清单。',
    ].join('\n'),
    'utf-8'
  );
  fs.writeFileSync(
    path.join(tmpDir, '.claude', 'agents', 'helper.md'),
    '# Helper\n总结代码变更。',
    'utf-8'
  );
  fs.writeFileSync(
    path.join(tmpDir, '.kite', 'agents', 'split-tools.md'),
    ['---', 'name: 双分隔测试', 'tools: read_file grep_search', '---', 'body'].join('\n'),
    'utf-8'
  );
  return tmpDir;
}

describe('H1-3 custom agent profiles', () => {
  it('loads .kite/agents and .claude/agents markdown profiles', () => {
    const tmpDir = makeAgentsRepo();
    try {
      const agents = loadCustomAgents(tmpDir);
      const security = agents.find((a) => a.name === '安全审计员');
      expect(security).toBeDefined();
      expect(security!.description).toBe('检查注入与密钥泄露');
      expect(security!.tools).toEqual(['read_file', 'grep_search', 'write_file']);
      expect(security!.systemPrompt).toContain('你是安全审计专家');
      expect(security!.sourceDir).toBe('.kite/agents');

      const helper = agents.find((a) => a.name === 'helper');
      expect(helper).toBeDefined();
      expect(helper!.sourceDir).toBe('.claude/agents');
      expect(helper!.tools).toBeNull();

      const split = agents.find((a) => a.name === '双分隔测试');
      expect(split!.tools).toEqual(['read_file', 'grep_search']);

      expect(resolveCustomAgent(tmpDir, ' 安全审计员 ')?.name).toBe('安全审计员');
      expect(resolveCustomAgent(tmpDir, 'nope')).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('lists custom agents in the system prompt roster', () => {
    const tmpDir = makeAgentsRepo();
    try {
      const prompt = buildSystemPrompt(makeCtx(tmpDir, ['read_file']));
      expect(prompt).toContain('可派生专家子智能体 (Custom Agents)');
      expect(prompt).toContain('`安全审计员`');
      expect(prompt).toContain('检查注入与密钥泄露');
      expect(prompt).toContain('tools: read_file, grep_search, write_file');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('narrows subagent tools by profile and never exceeds the parent grant', () => {
    const devParent = ['read_file', 'grep_search', 'edit_file', 'write_file', 'run_command', 'mcp'];
    const narrowed = resolveSubagentTools(devParent, false, ['read_file', 'grep_search', 'write_file']);
    expect(narrowed).toEqual(expect.arrayContaining(['read_file', 'grep_search', 'write_file']));
    expect(narrowed).not.toContain('edit_file');
    expect(narrowed).not.toContain('run_command');
    expect(narrowed).not.toContain('mcp');

    // A read-only parent cannot be widened by a custom profile.
    const readonlyParent = ['read_file', 'grep_search'];
    const attempted = resolveSubagentTools(readonlyParent, false, ['run_command', 'write_file', 'read_file']);
    expect(attempted).toContain('read_file');
    expect(attempted).not.toContain('run_command');
    expect(attempted).not.toContain('write_file');

    // readOnly flag still wins over a custom profile.
    const readOnly = resolveSubagentTools(devParent, true, ['write_file', 'read_file']);
    expect(readOnly.some((t) => ['edit_file', 'write_file', 'run_command'].includes(t))).toBe(false);
  });

  it('passes parent MCP grants to writing subagents but not to read-only ones', () => {
    expect(resolveSubagentTools(['read_file', 'mcp'], false)).toContain('mcp');
    expect(resolveSubagentTools(['read_file', 'mcp:echo'], false)).toContain('mcp:echo');
    expect(resolveSubagentTools(['read_file', 'mcp'], true)).not.toContain('mcp');
  });

  it('builds a subagent context using the custom agent prompt and narrowed tools', () => {
    const tmpDir = makeAgentsRepo();
    try {
      const parentCtx = makeCtx(tmpDir, [
        'read_file',
        'grep_search',
        'edit_file',
        'write_file',
        'run_command',
      ]);
      const subCtx = buildSubagentActorContext(parentCtx, {
        roleName: '安全审计员',
        task: '检查 src 目录',
        readOnly: false,
      });
      expect(subCtx.actor.name).toBe('安全审计员');
      expect(subCtx.actor.systemPrompt).toContain('你是安全审计专家');
      expect(subCtx.actor.allowedTools).toEqual(
        expect.arrayContaining(['read_file', 'grep_search', 'write_file'])
      );
      expect(subCtx.actor.allowedTools).not.toContain('run_command');
      expect(subCtx.actor.allowedTools).not.toContain('edit_file');
      expect(subCtx.recentMessages).toEqual([]);

      const generic = buildSubagentActorContext(parentCtx, {
        roleName: '临时调研员',
        task: '看看代码',
      });
      expect(generic.actor.name).toBe('临时调研员');
      expect(generic.actor.systemPrompt).toContain('临时调研员');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
