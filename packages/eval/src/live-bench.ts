import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import {
  NativeRuntime,
  RelayDatabase,
  RelayOrchestrator,
  WorktreeManager,
  calculateModelCostUsd,
  getVerificationStatus,
  loadRunTrace,
  loadVerifyConfig,
  runHarnessVerificationGate,
} from '@relay-space/core';
import type {
  EvalTaskResult,
  LiveBenchTask,
  LiveEvalScorecard,
  LiveModelEvalOptions,
} from './types.js';

function initBenchRepo(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execSync('git init -b main', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.email "bench@kite.local"', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.name "Kite Live Bench"', { cwd: dir, stdio: 'ignore' });
  return dir;
}

export const LIVE_BENCH_TASKS: LiveBenchTask[] = [
  {
    id: 'live-01-pagination-off-by-one',
    name: '微仓库分页切片越界修复 (Off-by-one Bugfix)',
    title: '修复 src/paginate.mjs 第一页漏数据的分页越界缺陷',
    prompt:
      '请阅读 src/paginate.mjs 与 test.mjs，修复 paginate(items, page, pageSize) 在 page=1 时跳过首屏元素的问题（page 从 1 开始计数），确保 node test.mjs 通过。',
    setupRepo(repoDir: string) {
      fs.mkdirSync(path.join(repoDir, '.kite'), { recursive: true });
      fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, '.kite/verify.json'),
        JSON.stringify({ commands: ['node test.mjs'] }, null, 2),
        'utf-8'
      );
      fs.writeFileSync(
        path.join(repoDir, 'src/paginate.mjs'),
        [
          'export function paginate(items, page = 1, pageSize = 10) {',
          '  const start = page * pageSize;',
          '  return items.slice(start, start + pageSize);',
          '}',
          '',
        ].join('\n'),
        'utf-8'
      );
      fs.writeFileSync(
        path.join(repoDir, 'test.mjs'),
        [
          'import assert from "node:assert/strict";',
          'import { paginate } from "./src/paginate.mjs";',
          'assert.deepEqual(paginate([1, 2, 3, 4, 5], 1, 2), [1, 2]);',
          'assert.deepEqual(paginate([1, 2, 3, 4, 5], 2, 2), [3, 4]);',
          'assert.deepEqual(paginate([1, 2, 3, 4, 5], 3, 2), [5]);',
          '',
        ].join('\n'),
        'utf-8'
      );
      execSync('git add . && git commit -m "seed broken pagination"', {
        cwd: repoDir,
        stdio: 'ignore',
      });
    },
  },
  {
    id: 'live-02-config-merge-mutation',
    name: '微仓库默认配置对象原地污染修复 (Immutability Bugfix)',
    title: '修复 src/config.mjs 合并嵌套配置时污染全局 defaults 的缺陷',
    prompt:
      '请检查 src/config.mjs 与 test.mjs，修复 mergeConfig(defaults, overrides) 直接引用并篡改嵌套 defaults 对象的问题，确保多次调用互不污染且 node test.mjs 通过。',
    setupRepo(repoDir: string) {
      fs.mkdirSync(path.join(repoDir, '.kite'), { recursive: true });
      fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, '.kite/verify.json'),
        JSON.stringify({ commands: ['node test.mjs'] }, null, 2),
        'utf-8'
      );
      fs.writeFileSync(
        path.join(repoDir, 'src/config.mjs'),
        [
          'export function mergeConfig(defaults, overrides = {}) {',
          '  const merged = defaults;',
          '  if (overrides.headers) {',
          '    Object.assign(merged.headers, overrides.headers);',
          '  }',
          '  if (overrides.timeoutMs !== undefined) {',
          '    merged.timeoutMs = overrides.timeoutMs;',
          '  }',
          '  return merged;',
          '}',
          '',
        ].join('\n'),
        'utf-8'
      );
      fs.writeFileSync(
        path.join(repoDir, 'test.mjs'),
        [
          'import assert from "node:assert/strict";',
          'import { mergeConfig } from "./src/config.mjs";',
          'const DEFAULTS = { timeoutMs: 3000, headers: { "x-app": "kite" } };',
          'const a = mergeConfig(DEFAULTS, { timeoutMs: 9000, headers: { "x-trace": "1" } });',
          'assert.equal(a.timeoutMs, 9000);',
          'assert.equal(a.headers["x-trace"], "1");',
          'assert.equal(DEFAULTS.timeoutMs, 3000);',
          'assert.equal(DEFAULTS.headers["x-trace"], undefined);',
          '',
        ].join('\n'),
        'utf-8'
      );
      execSync('git add . && git commit -m "seed mutating config merge"', {
        cwd: repoDir,
        stdio: 'ignore',
      });
    },
  },
];

function resolveProviderSettings(options: LiveModelEvalOptions) {
  const provider =
    options.provider ??
    ((process.env.KITE_EVAL_PROVIDER as LiveModelEvalOptions['provider']) ||
      (process.env.ANTHROPIC_API_KEY
        ? 'anthropic'
        : process.env.OPENAI_BASE_URL || process.env.KITE_EVAL_BASE_URL
          ? 'openai_compatible'
          : 'openai'));

  const apiKey =
    options.apiKey ??
    process.env.KITE_EVAL_API_KEY ??
    (provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY) ??
    '';

  const baseUrl =
    options.baseUrl ?? process.env.KITE_EVAL_BASE_URL ?? process.env.OPENAI_BASE_URL ?? '';

  const model =
    options.model ??
    process.env.KITE_EVAL_MODEL ??
    (provider === 'anthropic' ? 'claude-sonnet-4-20250514' : 'gpt-4.1');

  return { provider, apiKey, baseUrl, model };
}

export async function runLiveModelEval(
  options: LiveModelEvalOptions = {}
): Promise<LiveEvalScorecard> {
  const { provider, apiKey, baseUrl, model } = resolveProviderSettings(options);
  if (!options.customRuntime && !apiKey.trim()) {
    throw new Error(
      'Missing API key for --live benchmark. Set KITE_EVAL_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY or pass --api-key.'
    );
  }

  const allTasks = options.tasks ?? LIVE_BENCH_TASKS;
  const selected =
    options.filterIds && options.filterIds.length > 0
      ? allTasks.filter((t) => options.filterIds!.includes(t.id))
      : allTasks;

  const results: EvalTaskResult[] = [];
  const suiteStart = Date.now();

  for (const task of selected) {
    const startedAt = Date.now();
    const repoDir = initBenchRepo(`kite-live-${task.id}-`);
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      task.setupRepo(repoDir);
      const testPath = path.join(repoDir, 'test.mjs');
      const builtIn = LIVE_BENCH_TASKS.some((fixture) => fixture.setupRepo === task.setupRepo);
      const originalTest = builtIn ? fs.readFileSync(testPath) : null;

      // Sanity check: repository starts broken before the model runs
      const preGate = await runHarnessVerificationGate(repoDir, repoDir);
      if (preGate.passed) {
        throw new Error(`Benchmark setup error: ${task.id} passed verification before agent ran`);
      }

      orch.saveSettings({
        provider,
        apiKey,
        baseUrl,
        defaultModel: model,
        permissionMode: 'full_access',
      });

      const runtime = options.customRuntime ?? new NativeRuntime(new WorktreeManager());
      orch.registerRuntime(runtime);

      const ws = await orch.createWorkspace({ name: `bench-${task.id}`, repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: task.title,
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      db.updateRequirement(req.id, {
        worktreePath: repoDir,
        stage: 'build',
        batonActorId: 'actor_dev',
      });
      db.createMessage({
        requirementId: req.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: `@研发 ${task.prompt}`,
      });

      const runRecord = await orch.triggerBatonRun(req.id);
      // Check the built-in grader before executing it. Custom tasks define their own layout.
      let fixtureError = '';
      if (originalTest) {
        const config = loadVerifyConfig(repoDir, repoDir);
        if (config && (config.commands.length !== 1 || config.commands[0] !== preGate.runs[0]?.command)) {
          fixtureError = '评测失败，验证命令已更改';
        } else if (fs.existsSync(path.join(repoDir, '.kite/hooks.json'))) {
          fixtureError = '评测失败，新增了 .kite/hooks.json';
        } else if (
          !fs.lstatSync(testPath, { throwIfNoEntry: false })?.isFile() ||
          !fs.readFileSync(testPath).equals(originalTest)
        ) {
          fixtureError = '评测失败，test.mjs 已更改';
        }
      }
      const postGate = fixtureError ? null : await runHarnessVerificationGate(repoDir, repoDir, req.id, 'dev');
      const status = getVerificationStatus(postGate?.attestation);
      const passed = postGate?.passed === true && status === 'passed';

      const runs = db.listAgentRuns(req.id);
      const inputTokens = runs.reduce((s, r) => s + r.inputTokens, 0);
      const outputTokens = runs.reduce((s, r) => s + r.outputTokens, 0);
      const traceEvents = runRecord ? loadRunTrace(repoDir, runRecord.id) : [];
      const toolCalls = traceEvents.filter((e) => e.type === 'tool_call').length;
      const costUsd = calculateModelCostUsd(model, inputTokens, outputTokens);

      let summary = fixtureError;
      if (postGate) {
        if (passed) {
          summary = `宿主实测通过 · 工具调用=${toolCalls} · 变更文件=${postGate.attestation.touchedFiles.join(', ') || '已提交'}`;
        } else if (status === 'unverified') {
          summary = '未验证，缺少宿主命令执行记录';
        } else if (status === 'invalid_config') {
          summary = '配置错误，请检查 .kite/verify.json';
        } else {
          summary = `宿主验证未通过 (${postGate.failedCommand ?? 'verify'}): ${(postGate.failureOutput ?? '').slice(0, 140)}`;
        }
      }

      results.push({
        id: task.id,
        name: task.name,
        category: 'verification',
        passed,
        summary,
        metrics: {
          steps: Math.max(1, toolCalls),
          inputTokens,
          outputTokens,
          costUsd,
          durationMs: Date.now() - startedAt,
        },
      });
    } catch (err) {
      results.push({
        id: task.id,
        name: task.name,
        category: 'verification',
        passed: false,
        summary: 'Live benchmark task threw an error',
        error: err instanceof Error ? err.message : String(err),
        metrics: {
          steps: 0,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          durationMs: Date.now() - startedAt,
        },
      });
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  }

  const passedTasks = results.filter((r) => r.passed).length;
  const totalTasks = results.length;

  return {
    generatedAt: new Date().toISOString(),
    provider,
    model,
    totalTasks,
    passedTasks,
    failedTasks: totalTasks - passedTasks,
    passRate: totalTasks > 0 ? passedTasks / totalTasks : 0,
    totalSteps: results.reduce((s, r) => s + r.metrics.steps, 0),
    totalTokens: results.reduce((s, r) => s + r.metrics.inputTokens + r.metrics.outputTokens, 0),
    totalCostUsd: Number(results.reduce((s, r) => s + r.metrics.costUsd, 0).toFixed(6)),
    totalDurationMs: Date.now() - suiteStart,
    results,
  };
}

export function formatLiveScorecardMarkdown(card: LiveEvalScorecard): string {
  return [
    `# Kite Live Model Benchmark`,
    ``,
    `- **Model**: \`${card.model}\` (\`${card.provider}\`)`,
    `- **Generated**: ${card.generatedAt}`,
    `- **Pass Rate**: ${(card.passRate * 100).toFixed(1)}% (${card.passedTasks}/${card.totalTasks})`,
    `- **Tool Steps**: ${card.totalSteps} · **Tokens**: ${card.totalTokens} · **Est. Cost**: $${card.totalCostUsd.toFixed(6)} · **Duration**: ${card.totalDurationMs}ms`,
    ``,
    `| ID | Status | Steps | Tokens | Cost | Duration | Host Verification Summary |`,
    `| --- | --- | ---: | ---: | ---: | ---: | --- |`,
    ...card.results.map(
      (r) =>
        `| \`${r.id}\` | ${r.passed ? '✅ PASS' : '❌ FAIL'} | ${r.metrics.steps} | ${r.metrics.inputTokens + r.metrics.outputTokens} | $${r.metrics.costUsd.toFixed(4)} | ${r.metrics.durationMs}ms | ${r.error ? `${r.summary}: ${r.error}` : r.summary} |`
    ),
  ].join('\n');
}
