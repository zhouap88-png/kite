import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor, AgentRun, Message } from '@relay-space/core/shared';
import { MessageItem } from '../MessageCards';
import { formatRunTelemetrySummary } from '../AgentTraceCard';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const devActor: Actor = {
  id: 'actor_dev',
  kind: 'agent',
  name: '研发',
  roleKey: 'dev',
  avatar: '💻',
  runtimeType: 'native',
  modelConfig: null,
  systemPrompt: null,
  allowedTools: [],
  skillsPaths: [],
  externalId: null,
};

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

describe('U-06 host-verified harnessAttestation stamp, execution_plan gate, and USD cost telemetry', () => {
  it('renders 宿主实测通过 stamp, command exit code, and diffStat on HandoffCard', () => {
    const msg: Message = {
      id: 'msg_handoff_1',
      requirementId: 'REQ-10',
      actorId: 'actor_dev',
      msgType: 'handoff_card',
      content: '已完成鉴权修复',
      payload: {
        fromRole: '研发',
        toRole: 'reviewer',
        fromStage: 'build',
        toStage: 'verify',
        summary: '已完成鉴权修复并通过门禁校验',
        artifacts: ['src/auth.ts'],
        openRisks: [],
        harnessAttestation: {
          verifiedByHarness: true,
          touchedFiles: ['src/auth.ts'],
          diffStat: '1 file changed, 18 insertions(+), 2 deletions(-)',
          verificationRuns: [
            {
              command: 'pnpm test && pnpm typecheck',
              exitCode: 0,
              durationMs: 640,
              outputSnippet: 'All tests passed',
            },
          ],
          attestedAt: Date.now(),
        },
      },
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: Date.now(),
    };

    act(() => {
      root.render(
        <MessageItem
          message={msg}
          actor={devActor}
          onSubmitClarification={async () => {}}
          onResolveGate={async () => {}}
        />
      );
    });

    expect(container.textContent).toContain('宿主实测通过');
    expect(container.textContent).toContain('pnpm test && pnpm typecheck');
    expect(container.textContent).toContain('exit 0');
    expect(container.textContent).toContain('1 file changed, 18 insertions(+)');
  });

  it('renders execution_plan GateCard with plan unlock action instead of stage handoff picker', () => {
    const gateMsg: Message = {
      id: 'msg_gate_plan',
      requirementId: 'REQ-10',
      actorId: 'actor_dev',
      msgType: 'gate_card',
      content: '执行计划审批：重构路由',
      payload: {
        gateTitle: '执行计划审批：重构路由',
        description: '1. 抽离中间件\n2. 补充单测',
        fromStage: 'build',
        toStage: 'build',
        nextRole: 'dev',
        lockSpecOnApprove: false,
        decision: 'pending',
        gateKind: 'execution_plan',
        planMd: '1. 抽离中间件\n2. 补充单测',
      },
      sourceChannel: 'desktop',
      externalMsgId: null,
      syncToIm: true,
      createdAt: Date.now(),
    };

    act(() => {
      root.render(
        <MessageItem
          message={gateMsg}
          actor={devActor}
          candidateActors={[devActor]}
          onSubmitClarification={async () => {}}
          onResolveGate={async () => {}}
        />
      );
    });

    expect(container.textContent).toContain('批准计划并解锁编码');
    expect(container.textContent).not.toContain('选择下一阶段接收人');
  });

  it('formats cumulative tokens and real USD cost summary cleanly', () => {
    const runs: AgentRun[] = [
      {
        id: 'r1',
        requirementId: 'REQ-10',
        actorId: 'actor_dev',
        stage: 'build',
        status: 'completed',
        inputTokens: 10500,
        outputTokens: 2000,
        costUsd: 0.0425,
        startedAt: 1,
        finishedAt: 2,
      },
    ];
    const summary = formatRunTelemetrySummary(runs);
    expect(summary).toContain('12.5k');
    expect(summary).toContain('$0.0425');
  });
});
