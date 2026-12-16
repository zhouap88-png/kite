import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { calculateModelCostUsd } from '../runtime/model-pricing.js';
import {
  appendRunTraceEvent,
  buildResumeContextFromTrace,
  loadRunTrace,
} from '../runtime/run-trace.js';
import type {
  AgentRuntime,
  CompiledRunContext,
  InternalRuntimeChunk,
  RuntimeToolCallbacks,
} from '../types.js';

describe('Harness Phase 2A — Budgets, Mid-Run Steer, JSONL Traces/Resume, Cost & Tool Approval', () => {
  it('calculates accurate per-model USD cost across Anthropic, OpenAI, DeepSeek, and Demo', () => {
    expect(calculateModelCostUsd('demo', 100_000, 50_000)).toBe(0);
    // claude-sonnet-4: $3/1M input + $15/1M output => 100k in ($0.30) + 10k out ($0.15) = $0.45
    expect(calculateModelCostUsd('claude-sonnet-4-20250514', 100_000, 10_000)).toBeCloseTo(0.45, 5);
    // deepseek-chat: much lower cost than Sonnet
    const dsCost = calculateModelCostUsd('deepseek-chat', 100_000, 10_000);
    expect(dsCost).toBeGreaterThan(0);
    expect(dsCost).toBeLessThan(0.05);
  });

  it('persists append-only JSONL run traces and builds structured resume checkpoints', () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-trace-'));
    try {
      appendRunTraceEvent(repoDir, 'run_test_1', {
        type: 'run_start',
        requirementId: 'REQ-101',
        actorId: 'actor_dev',
        ts: 1000,
      });
      appendRunTraceEvent(repoDir, 'run_test_1', {
        type: 'tool_call',
        callId: 'c1',
        toolName: 'edit_file',
        args: { filePath: 'src/dto.ts' },
        ts: 1100,
      });
      appendRunTraceEvent(repoDir, 'run_test_1', {
        type: 'tool_result',
        callId: 'c1',
        toolName: 'edit_file',
        ok: true,
        summary: 'edited src/dto.ts',
        ts: 1200,
      });
      appendRunTraceEvent(repoDir, 'run_test_1', {
        type: 'run_end',
        status: 'interrupted',
        reason: 'step_budget_exceeded',
        partialText: '已完成 DTO 字段新增，尚未补齐单元测试',
        ts: 1300,
      });

      const events = loadRunTrace(repoDir, 'run_test_1');
      expect(events.length).toBe(4);

      const resumePrompt = buildResumeContextFromTrace(repoDir, 'run_test_1');
      expect(resumePrompt).toContain('run_test_1');
      expect(resumePrompt).toContain('src/dto.ts');
      expect(resumePrompt).toContain('尚未补齐单元测试');
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('supports mid-run Streaming Steer when human sends a group message during an active run', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-steer-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      let step1StartedResolve!: () => void;
      const step1Started = new Promise<void>((r) => {
        step1StartedResolve = r;
      });
      let allowStep2Resolve!: () => void;
      const allowStep2 = new Promise<void>((r) => {
        allowStep2Resolve = r;
      });

      const steerableRuntime: AgentRuntime = {
        type: 'native',
        async *run(
          _ctx: CompiledRunContext,
          callbacks: RuntimeToolCallbacks
        ): AsyncGenerator<InternalRuntimeChunk> {
          yield { type: 'text_delta', text: '第1步：准备检查数据层...\n' };
          step1StartedResolve();
          await allowStep2;
          const steers = callbacks.drainSteerMessages ? callbacks.drainSteerMessages() : [];
          if (steers.length > 0) {
            yield { type: 'text_delta', text: `已实时吸收插话指令：${steers.join('; ')}` };
          }
          yield { type: 'usage', inputTokens: 200, outputTokens: 80 };
        },
      };
      orch.registerRuntime(steerableRuntime);

      const ws = await orch.createWorkspace({ name: 'steer-ws', repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调文案样式',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      const runPromise = orch.triggerBatonRun(req.id);
      await step1Started;

      // Human sends a message while @Dev is mid-run!
      await orch.sendHumanMessage({
        requirementId: req.id,
        content: '别动数据库 Schema，只改 DTO 层！',
      });
      allowStep2Resolve();

      const finished = await runPromise;
      expect(finished?.status).toBe('completed');

      const messages = db.listMessages(req.id);
      expect(messages.some((m) => m.content.includes('已实时吸收插话指令：别动数据库 Schema'))).toBe(true);

      // Also verify JSONL trace was written automatically by orchestrator
      const traceEvents = loadRunTrace(repoDir, finished!.id);
      expect(traceEvents.some((e) => e.type === 'steer_injected')).toBe(true);
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('suspends on interactive tool_approval_card and resumes cleanly once human approves', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-approve-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      let approvalCardReadyResolve!: () => void;
      const approvalCardReady = new Promise<void>((r) => {
        approvalCardReadyResolve = r;
      });

      orch.onEvent((ev) => {
        if (ev.type === 'message_created' && ev.message.msgType === 'tool_approval_card') {
          approvalCardReadyResolve();
        }
      });

      const approvalRuntime: AgentRuntime = {
        type: 'native',
        async *run(
          _ctx: CompiledRunContext,
          callbacks: RuntimeToolCallbacks
        ): AsyncGenerator<InternalRuntimeChunk> {
          const decision = await callbacks.requestToolApproval!({
            toolName: 'run_command',
            commandOrTarget: 'pnpm add zod-validation-error',
            reason: '安装新增依赖包需人工确认',
          });
          yield {
            type: 'text_delta',
            text: decision.approved ? '已获批并执行依赖安装' : `已拒绝：${decision.feedback}`,
          };
        },
      };
      orch.registerRuntime(approvalRuntime);

      const ws = await orch.createWorkspace({ name: 'app-ws', repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调表单报错文案',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      const runPromise = orch.triggerBatonRun(req.id);
      await approvalCardReady;

      const card = db.listMessages(req.id).find((m) => m.msgType === 'tool_approval_card')!;
      expect(card).toBeDefined();

      await orch.resolveToolApproval({
        requirementId: req.id,
        messageId: card.id,
        approved: true,
      });

      await runPromise;
      const msgs = db.listMessages(req.id);
      expect(msgs.some((m) => m.content.includes('已获批并执行依赖安装'))).toBe(true);
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
