import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { boundToolResult, MAX_TOOL_RESULT_CHARS } from '../runtime/tool-result-bound.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('boundToolResult (W-12)', () => {
  it('returns small results untouched', () => {
    const result = { ok: true, stdout: 'hello' };
    expect(boundToolResult(result)).toBe(result);
    expect(boundToolResult('short string')).toBe('short string');
    expect(boundToolResult(null)).toBeNull();
    expect(boundToolResult(undefined)).toBeUndefined();
  });

  it('replaces an oversized result with a head-and-tail stub', () => {
    const huge = { content: 'z'.repeat(MAX_TOOL_RESULT_CHARS * 3) };
    const bounded = boundToolResult(huge) as {
      __truncated: true;
      originalChars: number;
      preview: string;
      note: string;
    };

    expect(bounded.__truncated).toBe(true);
    expect(bounded.originalChars).toBeGreaterThan(MAX_TOOL_RESULT_CHARS);
    expect(bounded.preview.length).toBeLessThanOrEqual(MAX_TOOL_RESULT_CHARS + 120);
    expect(bounded.preview.startsWith('{"content":"zzz')).toBe(true);
    expect(bounded.preview.trimEnd().endsWith('zzz"}')).toBe(true);
    expect(bounded.note).toContain('已保留');
  });

  it('does not wrap a result that is only just over the limit in a larger stub', () => {
    const justOver = 'y'.repeat(MAX_TOOL_RESULT_CHARS + 10);
    expect(boundToolResult(justOver)).toBe(justOver);
  });

  it('survives a result that cannot be serialized', () => {
    const circular: Record<string, unknown> = { name: 'loop' };
    circular.self = circular;
    const bounded = boundToolResult(circular) as { __unserializable: true; note: string };
    expect(bounded.__unserializable).toBe(true);
    expect(bounded.note).toContain('无法序列化');
  });
});

describe('executeBatonRun bounds persisted tool results (W-12)', () => {
  it('does not write a multi-megabyte tool_trace payload', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);

    const HUGE = 'z'.repeat(28 * 1024 * 1024);
    (orch as unknown as { runtimes: Map<string, unknown> }).runtimes.set('native', {
      type: 'native',
      async *run() {
        yield { type: 'tool_call', callId: 'c1', toolName: 'read_file', args: {} };
        yield { type: 'tool_result', callId: 'c1', toolName: 'read_file', result: { content: HUGE } };
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    });

    const ws = await orch.createWorkspace({ name: 'probe', repoPath: os.tmpdir() });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '工具结果体积',
      initialPrompt: '请读取一个很大的文件',
    });

    const start = Date.now();
    while (Date.now() - start < 20000) {
      const r = orch.db.getRequirement(req.id);
      if (r && r.status !== 'running') break;
      await sleep(30);
    }

    const traces = orch
      .getRequirementDetail(req.id)
      .messages.filter((m) => m.msgType === 'tool_trace');
    expect(traces.length).toBeGreaterThan(0);

    const payloadChars = JSON.stringify(traces[0].payload).length;
    expect(payloadChars).toBeLessThanOrEqual(MAX_TOOL_RESULT_CHARS + 2000);
    expect(JSON.stringify(traces[0].payload)).toContain('__truncated');
  });
});
