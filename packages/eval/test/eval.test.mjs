import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntimeTools, WorktreeManager } from '@relay-space/core';
import {
  formatLiveScorecardMarkdown,
  formatScorecardMarkdown,
  runEvalSuite,
  runLiveModelEval,
} from '../dist/index.js';

test('Kite Harness Eval Suite passes all 5 built-in benchmark tasks', async () => {
  const scorecard = await runEvalSuite();
  assert.equal(scorecard.totalTasks, 5);
  assert.equal(scorecard.failedTasks, 0, JSON.stringify(scorecard.results, null, 2));
  assert.equal(scorecard.passRate, 1);

  const md = formatScorecardMarkdown(scorecard);
  assert.ok(md.includes('Kite Harness Eval Scorecard'));
  assert.ok(md.includes('100.0%'));
});

test('Extended Eval Suite (--all) passes all 8 tasks including repo-map, write-diagnostics, and merge-preflight', async () => {
  const scorecard = await runEvalSuite({ suite: 'all' });
  assert.equal(scorecard.totalTasks, 8);
  assert.equal(scorecard.failedTasks, 0, JSON.stringify(scorecard.results, null, 2));
  assert.equal(scorecard.passRate, 1);
  const ids = scorecard.results.map((r) => r.id);
  assert.ok(ids.includes('eval-06-repo-map-ranking'));
  assert.ok(ids.includes('eval-07-write-time-diagnostics'));
  assert.ok(ids.includes('eval-08-merge-conflict-preflight'));
});

test('Live Model Benchmark Runner verifies real micro-repo repairs via host .kite/verify.json gate', async () => {
  const scriptedAgentRuntime = {
    type: 'native',
    async *run(ctx, callbacks) {
      const tools = createRuntimeTools(ctx, callbacks, new WorktreeManager());
      if (ctx.requirement.title.includes('分页')) {
        yield { type: 'tool_call', callId: 'c1', toolName: 'edit_file', args: { filePath: 'src/paginate.mjs' } };
        const res = await tools.edit_file.execute(
          {
            filePath: 'src/paginate.mjs',
            target: 'const start = page * pageSize;',
            replacement: 'const start = Math.max(0, (page - 1) * pageSize);',
          },
          { toolCallId: 'c1', messages: [] }
        );
        yield { type: 'tool_result', callId: 'c1', toolName: 'edit_file', result: res };
      } else {
        yield { type: 'tool_call', callId: 'c2', toolName: 'edit_file', args: { filePath: 'src/config.mjs' } };
        const res = await tools.edit_file.execute(
          {
            filePath: 'src/config.mjs',
            target: 'const merged = defaults;',
            replacement: 'const merged = structuredClone(defaults);',
          },
          { toolCallId: 'c2', messages: [] }
        );
        yield { type: 'tool_result', callId: 'c2', toolName: 'edit_file', result: res };
      }
      yield { type: 'usage', inputTokens: 1500, outputTokens: 400 };
      yield { type: 'text_delta', text: '已完成微仓库缺陷修复并通过自检。' };
    },
  };

  const liveCard = await runLiveModelEval({
    model: 'claude-sonnet-4-20250514',
    provider: 'anthropic',
    customRuntime: scriptedAgentRuntime,
  });
  assert.equal(liveCard.totalTasks, 2);
  assert.equal(liveCard.passedTasks, 2, JSON.stringify(liveCard.results, null, 2));
  assert.ok(liveCard.totalTokens > 0);
  assert.ok(liveCard.totalCostUsd > 0);

  const md = formatLiveScorecardMarkdown(liveCard);
  assert.ok(md.includes('Kite Live Model Benchmark'));
  assert.ok(md.includes('claude-sonnet-4-20250514'));
  assert.ok(md.includes('100.0%'));
});
