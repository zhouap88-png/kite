import { assertNoGitRedirection } from './fixture-git.js';
import { ALL_EVAL_TASKS, BUILTIN_EVAL_TASKS } from './tasks.js';
import type { EvalScorecard, EvalTask, EvalTaskResult } from './types.js';

export async function runEvalSuite(options?: {
  tasks?: EvalTask[];
  filterIds?: string[];
  suite?: 'core' | 'all';
}): Promise<EvalScorecard> {
  if (!options?.tasks) assertNoGitRedirection();
  const defaultPool = options?.suite === 'all' ? ALL_EVAL_TASKS : BUILTIN_EVAL_TASKS;
  const allTasks = options?.tasks ?? defaultPool;
  const selected =
    options?.filterIds && options.filterIds.length > 0
      ? allTasks.filter((t) => options.filterIds!.includes(t.id))
      : allTasks;

  const results: EvalTaskResult[] = [];
  const suiteStart = Date.now();

  for (const task of selected) {
    const startedAt = Date.now();
    try {
      const outcome = await task.run();
      results.push({
        id: task.id,
        name: task.name,
        category: task.category,
        passed: outcome.passed,
        summary: outcome.summary,
        metrics: {
          steps: outcome.steps ?? 0,
          inputTokens: outcome.inputTokens ?? 0,
          outputTokens: outcome.outputTokens ?? 0,
          costUsd: outcome.costUsd ?? 0,
          durationMs: Date.now() - startedAt,
        },
      });
    } catch (err) {
      results.push({
        id: task.id,
        name: task.name,
        category: task.category,
        passed: false,
        summary: 'Task threw an unhandled error',
        error: err instanceof Error ? err.message : String(err),
        metrics: {
          steps: 0,
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          durationMs: Date.now() - startedAt,
        },
      });
    }
  }

  const passedTasks = results.filter((r) => r.passed).length;
  const totalTasks = results.length;

  return {
    generatedAt: new Date().toISOString(),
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

export function formatScorecardMarkdown(card: EvalScorecard): string {
  const lines = [
    `# Kite Harness Eval Scorecard`,
    ``,
    `- **Generated**: ${card.generatedAt}`,
    `- **Pass Rate**: ${(card.passRate * 100).toFixed(1)}% (${card.passedTasks}/${card.totalTasks})`,
    `- **Total Steps**: ${card.totalSteps} · **Tokens**: ${card.totalTokens} · **Est. Cost**: $${card.totalCostUsd.toFixed(6)} · **Duration**: ${card.totalDurationMs}ms`,
    ``,
    `| ID | Category | Status | Duration | Summary |`,
    `| --- | --- | --- | ---: | --- |`,
    ...card.results.map(
      (r) =>
        `| \`${r.id}\` | ${r.category} | ${r.passed ? '✅ PASS' : '❌ FAIL'} | ${r.metrics.durationMs}ms | ${r.error ? `${r.summary}: ${r.error}` : r.summary} |`
    ),
  ];
  return lines.join('\n');
}
