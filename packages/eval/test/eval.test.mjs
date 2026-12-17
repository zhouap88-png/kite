import test from 'node:test';
import assert from 'node:assert/strict';
import { formatScorecardMarkdown, runEvalSuite } from '../dist/index.js';

test('Kite Harness Eval Suite passes all 5 built-in benchmark tasks', async () => {
  const scorecard = await runEvalSuite();
  assert.equal(scorecard.totalTasks, 5);
  assert.equal(scorecard.failedTasks, 0, JSON.stringify(scorecard.results, null, 2));
  assert.equal(scorecard.passRate, 1);

  const md = formatScorecardMarkdown(scorecard);
  assert.ok(md.includes('Kite Harness Eval Scorecard'));
  assert.ok(md.includes('100.0%'));
});
