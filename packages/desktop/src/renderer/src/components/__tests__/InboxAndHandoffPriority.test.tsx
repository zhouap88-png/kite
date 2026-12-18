import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor, ActorPresenceInfo, InboxItem } from '@relay-space/core/shared';
import { InboxView } from '../InboxView';
import { rankHandoffCandidates } from '../MessageCards';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe('InboxView & Human Baton Priority (M-01 / M-03)', () => {
  it('renders empty state when Inbox is clear and navigates on click when items exist', () => {
    const onOpenItem = vi.fn();
    act(() => {
      root.render(
        <InboxView
          items={[]}
          onOpenItem={onOpenItem}
          onOpenBoard={() => {}}
          onNewRequirement={() => {}}
        />
      );
    });
    expect(container.querySelector('[data-testid="inbox-empty-state"]')).toBeTruthy();

    const sampleItems: InboxItem[] = [
      {
        id: 'i1',
        kind: 'tool_approval',
        requirementId: 'REQ-101',
        requirementTitle: '数据库索引优化',
        requirementKind: 'feature',
        stage: 'build',
        priority: 'p0',
        messageId: 'msg_appr_1',
        title: '请求执行迁移脚本',
        summary: 'pnpm db:migrate',
        fromActorName: '研发',
        createdAt: Date.now() - 30_000,
      },
      {
        id: 'i2',
        kind: 'clarification',
        requirementId: 'REQ-102',
        requirementTitle: '账单导出 CSV',
        requirementKind: 'feature',
        stage: 'clarify',
        priority: 'p1',
        messageId: 'msg_clar_2',
        title: '字段范围确认',
        summary: '是否包含退款明细？',
        fromActorName: '产品经理',
        createdAt: Date.now() - 120_000,
      },
    ];

    act(() => {
      root.render(
        <InboxView
          items={sampleItems}
          onOpenItem={onOpenItem}
          onOpenBoard={() => {}}
          onNewRequirement={() => {}}
        />
      );
    });

    const btn = container.querySelector('[data-testid="inbox-item-REQ-101"]') as HTMLButtonElement | null;
    expect(btn).toBeTruthy();
    act(() => {
      btn!.click();
    });
    expect(onOpenItem).toHaveBeenCalledWith('REQ-101', 'msg_appr_1');
  });

  it('prioritizes real online human teammates (`@小六子`) above virtual `@研发` on GateCard handoff', () => {
    const devAgent: Actor = {
      id: 'actor_dev',
      kind: 'agent',
      name: '研发',
      roleKey: 'dev',
      avatar: 'terminal',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: '',
      allowedTools: [],
      skillsPaths: [],
      externalId: null,
    };
    const xiaoliu: Actor = {
      id: 'actor_emp_xl',
      kind: 'human_feishu',
      name: '小六子',
      roleKey: null,
      avatar: '小六',
      runtimeType: 'native',
      modelConfig: null,
      systemPrompt: null,
      allowedTools: [],
      skillsPaths: [],
      externalId: 'xl@example.com',
    };
    const presence = new Map<string, ActorPresenceInfo>([
      ['actor_dev', { actorId: 'actor_dev', presence: 'online' }],
      ['actor_emp_xl', { actorId: 'actor_emp_xl', presence: 'online' }],
    ]);

    const ranked = rankHandoffCandidates('build', 'dev', [devAgent, xiaoliu], presence);
    expect(ranked[0].id).toBe('actor_emp_xl');
  });
});
