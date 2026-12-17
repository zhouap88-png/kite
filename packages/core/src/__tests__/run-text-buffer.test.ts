import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import {
  createBoundedRunText,
  MAX_PERSISTED_RUN_TEXT_CHARS,
  MIN_BOUNDED_RUN_TEXT_CHARS,
} from '../runtime/run-text-buffer.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('bounded run text buffer (W-09)', () => {
  it('returns short output verbatim, with no elision note', () => {
    const buf = createBoundedRunText(1000);
    buf.append('开头');
    buf.append('与结尾');
    expect(buf.toString()).toBe('开头与结尾');
    expect(buf.truncated).toBe(false);
    expect(buf.elidedChars).toBe(0);
  });

  it('returns an empty string when nothing was appended', () => {
    expect(createBoundedRunText(1000).toString()).toBe('');
  });

  it('keeps the head and the tail and states how much was elided', () => {
    const buf = createBoundedRunText(1000);
    const chunk = 'x'.repeat(100);
    for (let i = 0; i < 100; i++) buf.append(chunk); // 10_000 chars into a 1000-char budget

    const out = buf.toString();
    expect(buf.truncated).toBe(true);
    expect(out.startsWith('x'.repeat(500))).toBe(true);
    expect(out.endsWith('x'.repeat(500))).toBe(true);
    expect(buf.elidedChars).toBe(10_000 - 1000);
    expect(out).toContain('10000');
    expect(out).toContain('9000');
    // Budget is honoured apart from the note itself.
    expect(out.length).toBeLessThanOrEqual(1000 + 120);
  });

  it('stays bounded no matter how many chunks arrive', () => {
    const buf = createBoundedRunText(1000);
    for (let i = 0; i < 5000; i++) buf.append('y'.repeat(180));
    expect(buf.toString().length).toBeLessThanOrEqual(1000 + 120);
    expect(buf.elidedChars).toBe(5000 * 180 - 1000);
  });

  it('produces the same text whether appended in one piece or chunk by chunk', () => {
    const whole = 'z'.repeat(4000);
    const a = createBoundedRunText(1000);
    a.append(whole);
    const b = createBoundedRunText(1000);
    for (let i = 0; i < whole.length; i += 7) b.append(whole.slice(i, i + 7));
    expect(b.toString()).toBe(a.toString());
  });

  it('ignores empty chunks', () => {
    const buf = createBoundedRunText(1000);
    buf.append('');
    buf.append('内容');
    buf.append('');
    expect(buf.toString()).toBe('内容');
  });

  it('rejects a budget too small to hold both halves and the note', () => {
    expect(() => createBoundedRunText(0)).toThrow(RangeError);
    expect(() => createBoundedRunText(MIN_BOUNDED_RUN_TEXT_CHARS - 1)).toThrow(RangeError);
    expect(() => createBoundedRunText(Number.NaN)).toThrow(RangeError);
  });
});

describe('executeBatonRun persists a bounded group message (W-09)', () => {
  it('does not write one multi-megabyte text message after a long run', async () => {
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);

    const DELTAS = 4000;
    const CHUNK = 'x'.repeat(180);
    (orch as unknown as { runtimes: Map<string, unknown> }).runtimes.set('native', {
      type: 'native',
      async *run() {
        for (let i = 0; i < DELTAS; i++) yield { type: 'text_delta', text: CHUNK };
        yield { type: 'usage', inputTokens: 1, outputTokens: 1 };
      },
    });

    const ws = await orch.createWorkspace({ name: 'probe', repoPath: os.tmpdir() });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '长输出运行',
      initialPrompt: '请输出一段很长的文本',
    });

    const start = Date.now();
    while (Date.now() - start < 15000) {
      const r = orch.db.getRequirement(req.id);
      if (r && r.status !== 'running') break;
      await sleep(30);
    }

    const agentText = orch
      .getRequirementDetail(req.id)
      .messages.filter((m) => m.msgType === 'text' && m.content.length > 1000);

    expect(agentText.length).toBe(1);
    const content = agentText[0].content;
    expect(content.length).toBeLessThanOrEqual(MAX_PERSISTED_RUN_TEXT_CHARS + 120);
    expect(content).toContain('已省略中间');
    expect(content.startsWith(CHUNK.repeat(10))).toBe(true);
    expect(content.endsWith(CHUNK.repeat(10))).toBe(true);
  });
});
