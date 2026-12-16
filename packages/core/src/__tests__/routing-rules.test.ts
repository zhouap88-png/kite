import { describe, expect, it } from 'vitest';
import {
  classifyRequirementIntent,
  estimateContextBudget,
  parseMentionedRole,
} from '../state-machine/relay-rules.js';
import { deriveRequirementWorkflow, focusGroupOf } from '../state-machine/brigade-workflow.js';
import type { Message, Requirement, RequirementSpec, Subtask } from '../types.js';

describe('W-02 context budget measures what is actually sent to the model', () => {
  const msg = (i: number, len: number): Message =>
    ({
      id: `m${i}`,
      requirementId: 'r',
      actorId: 'actor_human_local',
      msgType: 'text',
      content: 'x'.repeat(len),
      payload: null,
      createdAt: i,
    }) as unknown as Message;

  const spec = (len: number): RequirementSpec =>
    ({ contentMd: 'y'.repeat(len), acChecklist: [], version: 1, isLocked: false }) as unknown as RequirementSpec;

  it('does not count history the compiler will never send', () => {
    // 100 messages of 500 chars = 50k raw, but ContextCompiler only keeps the newest 24 and
    // caps the dialogue at maxDialogueChars, so the estimate must not report 50k.
    const messages = Array.from({ length: 100 }, (_, i) => msg(i, 500));
    const budget = estimateContextBudget(spec(100), messages, 14000, 76);
    expect(budget.historyChars).toBeLessThanOrEqual(14000);
    expect(budget.usageRatio).toBeLessThan(1);
  });

  it('caps a single oversized message the same way the compiler does', () => {
    const budget = estimateContextBudget(spec(0), [msg(0, 50_000)], 14000, 0);
    expect(budget.historyChars).toBeLessThanOrEqual(14000);
  });

  it('counts pinned sections that buildSystemPrompt always injects', () => {
    // 8 skills x 3000 + 4000 memory = 28000 chars of always-injected context.
    const budget = estimateContextBudget(spec(500), [msg(0, 1000)], 14000, 0, 28000);
    expect(budget.pinnedChars).toBe(28000);
    expect(budget.totalChars).toBe(500 + 28000 + 1000);
    expect(budget.level).toBe('compact_recommended');
  });

  it('keeps the dropped-history signal that flags compaction', () => {
    const budget = estimateContextBudget(spec(0), [msg(0, 10)], 14000, 5);
    expect(budget.droppedMessages).toBe(5);
    expect(budget.level).toBe('compact_recommended');
  });
});

describe('Q-09 Lite vs Full intent routing', () => {
  it.each([
    '调整权限弹窗的间距',
    '修改平台首页标题文案',
    '改一下系统设置页的错别字',
    '把设置页「同步」按钮颜色改成蓝色',
    'Fix typo in README',
    'Update the settings icon color',
  ])('routes small UI tweak %s to lite', (title) => {
    expect(classifyRequirementIntent(title).tier).toBe('lite');
  });

  it.each([
    'Add OAuth login and payment integration',
    'Build a blog with user accounts and comments',
    'Refactor auth',
    '实现用户注册与登录',
    'Migrate DB to Postgres',
    '支付页按钮文案调整并接入新支付渠道',
  ])('routes risky feature %s to full', (title) => {
    expect(classifyRequirementIntent(title).tier).toBe('full');
  });

  it('never explains a lite decision with a keyword that only matched inside another word', () => {
    const result = classifyRequirementIntent('Improve login page copy');
    expect(result.tier).toBe('lite');
    expect(result.reason).not.toMatch(/（log[ ）]/);
  });
});

describe('Q-10 failed and archived requirements land in the right ball-in-court bucket', () => {
  const req = (patch: Partial<Requirement>) => ({ stage: 'build', status: 'idle', kind: 'feature', ...patch }) as Requirement;
  const staleSubtask = { type: 'dev', status: 'in_progress' } as Subtask;

  it('treats a blocked (failed run) requirement as waiting on a human', () => {
    const derived = deriveRequirementWorkflow(req({ status: 'blocked' }), []);
    expect(derived.ballInCourt).toBe('human');
    expect(derived.ballLabel).not.toBe('空闲');
    expect(focusGroupOf(req({ status: 'blocked' }))).toBe('human');
    expect(focusGroupOf(req({ status: 'blocked', kind: 'bug' }))).toBe('human');
  });

  it('does not show archived requirements as in progress', () => {
    const derived = deriveRequirementWorkflow(req({ stage: 'archived' }), [staleSubtask]);
    expect(derived.ballInCourt).toBe('idle');
    expect(derived.ballLabel).toBe('已归档');
    expect(focusGroupOf(req({ stage: 'archived' }))).toBe('archived');
  });

  it('keeps the existing buckets for other states', () => {
    expect(focusGroupOf(req({ status: 'waiting_human' }))).toBe('human');
    expect(focusGroupOf(req({ status: 'running' }))).toBe('agent');
    expect(focusGroupOf(req({ kind: 'bug' }))).toBe('bugs');
    expect(focusGroupOf(req({}))).toBe('flow');
    expect(focusGroupOf(req({ stage: 'done', status: 'waiting_human' }))).toBe('done');
  });
});

describe('Q-08 role mention fallback', () => {
  it.each([
    ['发给 zhou@devops.example.com 看看', null],
    ['请 @dev 按 @arch 的方案改', 'dev'],
    ['@Dev 请直接修复，参考 @需求方 的截图', 'dev'],
    ['@devops 看下流水线', null],
    ['@研发 帮忙看下', 'dev'],
    ['@产品经理 再澄清一下', 'clarifier'],
    ['@架构师 出方案', 'arch'],
    ['（@评审）看看', 'reviewer'],
    ['@QA 回归一下', 'reviewer'],
    ['@clarifier', 'clarifier'],
  ])('%s → %s', (text, expected) => {
    expect(parseMentionedRole(text)).toBe(expected);
  });
});
