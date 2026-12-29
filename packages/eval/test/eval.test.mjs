import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRuntimeTools, RelayDatabase, WorktreeManager } from '@relay-space/core';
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

  const boundary = scorecard.results.find((task) => task.id === 'eval-01-seatbelt-boundary');
  if (process.platform === 'darwin') {
    assert.match(boundary.summary, /\b(?:EPERM|EACCES)\b/, 'Require an actual OS permission denial');
  } else {
    assert.match(boundary.summary, /跳过 Seatbelt/);
    assert.equal(boundary.metrics.steps, 1, 'Only the in-workspace write ran');
  }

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

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function runCli(...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR },
    timeout: 30_000,
  });
}

const gateId = 'eval-02-deterministic-gate';

for (const args of [
  ['--filter', 'missing-task'],
  ['--filter', gateId + ',missing-task'],
  ['--filter', ' , '],
  ['--filter'],
  ['--filter=missing-task'],
  ['--live', '--filter', 'missing-task'],
]) {
  test(`eval CLI rejects an invalid filter before running any checks (${args.join(' ')})`, () => {
    const result = runCli(...args);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /--filter/);
    assert.equal(result.stdout, '');
  });
}

test('eval CLI still selects one real, zero-token verification with --filter', () => {
  const result = runCli('--filter', gateId, '--json');
  assert.equal(result.status, 0, result.stderr);
  const card = JSON.parse(result.stdout);
  assert.deepEqual(card.results.map((task) => task.id), [gateId]);
  assert.equal(card.totalTasks, 1);
  assert.equal(card.passedTasks, 1);
  assert.equal(card.totalTokens, 0);
  assert.equal(card.totalSteps, 2);
  assert.match(card.results[0].summary, /带病拦截=true，修复后放行=true，宿主证据条数=1/);
});

test('the local demo shows both actual handoffs and only the host evidence', () => {
  const result = runCli('--demo');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Scripted · no model · 0 tokens/);
  assert.match(result.stdout, /BLOCKED +val\.txt = 0 +· node check\.mjs · exit 1/);
  assert.match(result.stdout, /PASSED +val\.txt = 42 +· node check\.mjs · exit 0/);
  assert.match(result.stdout, /1 host evidence record · handed off for review/);
  assert.doesNotMatch(result.stdout, /eval-0[1345678]/);
});

test('the demo cannot be combined with a live model or another task selection', () => {
  for (const option of ['--live', '--all', '--filter']) {
    const result = runCli('--demo', option);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--demo/);
    assert.equal(result.stdout, '');
  }
});

test('eval-02 rejects unrelated evidence even if it names Kite Harness as the author', async (t) => {
  t.mock.method(RelayDatabase.prototype, 'listEvidences', () => [
    { createdBy: 'Kite Harness', kind: 'screenshot', content: 'Preview' },
    { createdBy: 'Kite Harness', kind: 'test_log', content: 'A different command passed' },
  ]);
  const card = await runEvalSuite({ filterIds: [gateId] });
  assert.equal(card.failedTasks, 1);
  assert.equal(card.results[0].error, undefined);
  assert.match(card.results[0].summary, /宿主证据条数=0/);
});

test('eval-02 rejects a successful handoff that lacks command results', async (t) => {
  const list = RelayDatabase.prototype.listMessages;
  t.mock.method(RelayDatabase.prototype, 'listMessages', function (id) {
    return list.call(this, id).map((m) => m.msgType !== 'handoff_card' ? m : {
      ...m, payload: { ...m.payload, harnessAttestation: { verifiedByHarness: true, verificationRuns: [] } },
    });
  });
  const card = await runEvalSuite({ filterIds: [gateId] });
  assert.equal(card.failedTasks, 1);
  assert.equal(card.results[0].error, undefined);
});

test('the temporary demo works without access to a developer’s signing key', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'kite-demo-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  writeFileSync(join(home, '.gitconfig'), '[commit]\n  gpgSign = true\n[gpg]\n  program = false\n');
  const result = spawnSync(process.execPath, [cli, '--demo'], {
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home },
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /1 host evidence record/);
});
