import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, compileRunContext } from '../runtime/context-compiler.js';
import {
  findWorkspaceSkill,
  loadWorkspaceSkills,
  parseFrontmatter,
} from '../runtime/skills-memory.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { CompiledRunContext, RuntimeToolCallbacks } from '../types.js';

function makeCtx(tmpDir: string, allowedTools: string[] = ['read_file']): CompiledRunContext {
  const workspace = { id: 'ws', name: 'skill-repo', repoPath: tmpDir, defaultBranch: 'main', createdAt: 1 };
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
    title: '技能测试',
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

function makeSkillsRepo(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-skills-'));
  const deployDir = path.join(tmpDir, '.kite', 'skills', 'release-check');
  fs.mkdirSync(path.join(deployDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(deployDir, 'references'), { recursive: true });
  fs.writeFileSync(
    path.join(deployDir, 'SKILL.md'),
    ['---', 'name: release-check', 'description: 发布前检查清单', '---', '# Release Check', '执行测试并检查清单，确认 AC 证据齐全。'].join(
      '\n'
    ),
    'utf-8'
  );
  fs.writeFileSync(path.join(deployDir, 'scripts', 'check.sh'), 'echo check', 'utf-8');
  fs.writeFileSync(path.join(deployDir, 'references', 'guide.md'), '# Guide\n参考步骤', 'utf-8');

  fs.mkdirSync(path.join(tmpDir, '.agents', 'skills'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, '.agents', 'skills', 'agent-note.md'),
    '# Agent Note\n来自 agents 目录的技能。',
    'utf-8'
  );

  fs.mkdirSync(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, '.claude', 'skills', 'shared.md'), 'CLAUDE VERSION', 'utf-8');
  fs.mkdirSync(path.join(tmpDir, '.kite', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, '.kite', 'skills', 'shared.md'), 'KITE VERSION', 'utf-8');
  return tmpDir;
}

describe('H1-2 SKILL.md directory skills with frontmatter and resources', () => {
  it('parses frontmatter values and keeps backward-compatible flat skills', () => {
    expect(parseFrontmatter('---\nname: "quoted"\ndescription: \'desc\'\n---\nBody text')).toEqual({
      attrs: { name: 'quoted', description: 'desc' },
      body: 'Body text',
    });
    expect(parseFrontmatter('no frontmatter')).toEqual({ attrs: {}, body: 'no frontmatter' });

    const tmpDir = makeSkillsRepo();
    try {
      const skills = loadWorkspaceSkills(tmpDir);
      const release = skills.find((s) => s.name === 'release-check');
      expect(release).toBeDefined();
      expect(release!.description).toBe('发布前检查清单');
      expect(release!.sourceDir).toBe('.kite/skills');
      expect(release!.baseDir).toBe(path.join(tmpDir, '.kite', 'skills', 'release-check'));
      expect(release!.resources).toEqual(['references/guide.md', 'scripts/check.sh']);
      expect(release!.content).toContain('执行测试并检查清单');

      const agentNote = skills.find((s) => s.name === 'agent-note');
      expect(agentNote).toBeDefined();
      expect(agentNote!.description).toBe('来自 agents 目录的技能。');
      expect(agentNote!.sourceDir).toBe('.agents/skills');
      expect(agentNote!.resources).toEqual([]);

      const shared = skills.filter((s) => s.name === 'shared');
      expect(shared).toHaveLength(1);
      expect(shared[0].content).toContain('KITE VERSION');

      expect(findWorkspaceSkill(tmpDir, 'release-check')?.name).toBe('release-check');
      expect(findWorkspaceSkill(tmpDir, 'missing-skill')).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('injects only a skill index into the system prompt (progressive disclosure)', () => {
    const tmpDir = makeSkillsRepo();
    try {
      const prompt = buildSystemPrompt(makeCtx(tmpDir));
      expect(prompt).toContain('可用技能目录 (Workspace Skills)');
      expect(prompt).toContain('`release-check`');
      expect(prompt).toContain('发布前检查清单');
      expect(prompt).toContain('scripts/check.sh');
      expect(prompt).toContain('read_skill');
      expect(prompt).not.toContain('执行测试并检查清单');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exposes an always-on read_skill tool that loads bodies and resources safely', async () => {
    const tmpDir = makeSkillsRepo();
    try {
      const ctx = makeCtx(tmpDir, ['read_file']);
      const tools = createRuntimeTools(ctx, {} as RuntimeToolCallbacks, new WorktreeManager());
      expect(tools.read_skill).toBeDefined();
      const call = (args: Record<string, unknown>) =>
        tools.read_skill.execute!(args as never, { toolCallId: 't', messages: [] } as never) as Promise<
          Record<string, unknown>
        >;

      const body = await call({ name: 'release-check' });
      expect(body.ok).toBe(true);
      expect(body.content).toContain('执行测试并检查清单');
      expect(body.resources).toEqual(['references/guide.md', 'scripts/check.sh']);

      const resource = await call({ name: 'release-check', resource: 'scripts/check.sh' });
      expect(resource.ok).toBe(true);
      expect(resource.content).toBe('echo check');

      const escaped = await call({ name: 'release-check', resource: '../shared.md' });
      expect(escaped.ok).toBe(false);
      expect(String(escaped.error)).toMatch(/escapes/);

      const missing = await call({ name: 'nope' });
      expect(missing.ok).toBe(false);
      expect(String(missing.error)).toMatch(/Skill not found/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
