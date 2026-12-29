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
  function renderHandoff(harnessAttestation: unknown, fromStage = 'build', toStage = 'verify') {
    const msg: Message = {
      id: 'msg_handoff_1',
      requirementId: 'REQ-10',
      actorId: 'actor_dev',
      msgType: 'handoff_card',
      content: '已完成鉴权修复',
      payload: {
        fromRole: '研发',
        toRole: 'reviewer',
        fromStage,
        toStage,
        summary: '已完成鉴权修复',
        artifacts: ['src/auth.ts'],
        openRisks: [],
        harnessAttestation,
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
  }

  const successfulRun = {
    command: 'pnpm test && pnpm typecheck', exitCode: 0, durationMs: 640, outputSnippet: 'All tests passed',
  };

  it('renders 宿主实测通过 stamp, command exit code, and diffStat on HandoffCard', () => {
    renderHandoff({
      verifiedByHarness: true,
      touchedFiles: ['src/auth.ts'],
      diffStat: '1 file changed, 18 insertions(+), 2 deletions(-)',
      verificationRuns: [successfulRun],
      attestedAt: Date.now(),
    });
    expect(container.textContent).toContain('宿主实测通过');
    expect(container.textContent).toContain('pnpm test && pnpm typecheck');
    expect(container.textContent).toContain('exit 0');
    expect(container.textContent).toContain('1 file changed, 18 insertions(+)');
  });

  it('keeps old git changes while marking historical empty verification results as unverified', () => {
    renderHandoff({ verifiedByHarness: true, verificationRuns: [], diffStat: '1 file changed' });
    expect(container.textContent).toContain('未验证');
    expect(container.textContent).not.toContain('宿主实测通过');
    expect(container.textContent).toContain('1 file changed');
    expect(container.textContent).not.toContain('exit 0');
  });

  it.each([
    undefined,
    { verifiedByHarness: true, verificationRuns: [null] },
    { verifiedByHarness: false, verificationRuns: [successfulRun] },
    { verifiedByHarness: true, verificationRuns: [{ ...successfulRun, command: '' }] },
    { verifiedByHarness: true, verificationRuns: [{ ...successfulRun, exitCode: '0' }] },
  ])('rejects missing and inconsistent verification records %#', (report) => {
    renderHandoff(report);
    expect(container.textContent).toContain('未验证');
    expect(container.textContent).not.toContain('宿主实测通过');
  });

  it('identifies invalid configuration and points to the file', () => {
    renderHandoff({ verifiedByHarness: false, verificationStatus: 'invalid_config', verificationRuns: [] });
    expect(container.textContent).toContain('配置错误');
    expect(container.textContent).toContain('.kite/verify.json');
    expect(container.textContent).not.toContain('宿主实测通过');
  });

  it('shows the real failure exit code even when the old boolean claims success', () => {
    renderHandoff({ verifiedByHarness: true, verificationRuns: [successfulRun, { ...successfulRun, exitCode: 2 }] });
    expect(container.textContent).toContain('校验失败');
    expect(container.textContent).toContain('exit 2');
    expect(container.textContent).not.toContain('宿主实测通过');
  });

  it('keeps transitions outside the build gate free of verification badges', () => {
    renderHandoff(undefined, 'clarify', 'build');
    expect(container.textContent).not.toContain('未验证');
    renderHandoff({ verifiedByHarness: true, verificationRuns: [successfulRun] }, 'verify', 'done');
    expect(container.textContent).not.toContain('宿主实测通过');
    expect(container.textContent).not.toContain('exit 0');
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
