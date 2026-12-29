import fs from 'node:fs';
import { isolateFixtureGit } from './fixture-git.js';
import { formatScorecardMarkdown, runEvalSuite } from './runner.js';
import { formatLiveScorecardMarkdown, LIVE_BENCH_TASKS, runLiveModelEval } from './live-bench.js';
import { ALL_EVAL_TASKS, BUILTIN_EVAL_TASKS, runGateDemo } from './tasks.js';
import type { LiveModelEvalOptions } from './types.js';

function readFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

// Reject invalid selections up front, before running a partial suite or calling a live model.
function readTaskFilter(args: string[], tasks: { id: string }[]): string[] | undefined {
  const flags = args.filter((arg) => arg === '--filter' || arg.startsWith('--filter='));
  if (!flags.length) return undefined;
  if (flags.length > 1) throw new Error('Use --filter once with comma-separated task IDs.');

  const raw = flags[0] === '--filter' ? readFlagValue(args, '--filter') : flags[0].slice('--filter='.length);
  const ids = (raw ?? '').split(',').map((id) => id.trim());
  if (ids.some((id) => !id || id.startsWith('--'))) {
    throw new Error('--filter requires one or more comma-separated task IDs.');
  }
  const known = new Set(tasks.map((task) => task.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) {
    throw new Error(`Unknown --filter ID for this suite: ${unknown.join(', ')}. Available: ${[...known].join(', ')}`);
  }
  return ids;
}

async function main() {
  isolateFixtureGit(process.env);
  const args = process.argv.slice(2);
  if (args.includes('--demo')) {
    if (args.some((arg) => arg !== '--' && arg !== '--demo')) {
      throw new Error('Run --demo on its own for the scripted local check.');
    }
    const demo = await runGateDemo();
    if (!demo.passed) throw new Error(`Handoff demo failed. ${demo.summary}`);
    console.log([
      'Kite · Local handoff check',
      'Scripted · no model · 0 tokens',
      '',
      `  BLOCKED  val.txt = ${demo.before}   · ${demo.command} · exit ${demo.failedExitCode}`,
      `  PASSED   val.txt = ${demo.after}  · ${demo.command} · exit ${demo.passedExitCode}`,
      '',
      `${demo.evidenceCount} host evidence record · handed off for review`,
    ].join('\n'));
    return;
  }

  const asJson = args.includes('--json');
  const runAll = args.includes('--all');
  const runLive = args.includes('--live');
  const outPath = readFlagValue(args, '--out');
  const pool = runLive ? LIVE_BENCH_TASKS : runAll ? ALL_EVAL_TASKS : BUILTIN_EVAL_TASKS;
  const filterIds = readTaskFilter(args, pool);

  if (runLive) {
    const liveCard = await runLiveModelEval({
      provider: readFlagValue(args, '--provider') as LiveModelEvalOptions['provider'],
      model: readFlagValue(args, '--model'),
      apiKey: readFlagValue(args, '--api-key'),
      baseUrl: readFlagValue(args, '--base-url'),
      filterIds,
    });
    const output = asJson
      ? JSON.stringify(liveCard, null, 2)
      : formatLiveScorecardMarkdown(liveCard);
    if (outPath) {
      fs.writeFileSync(outPath, output, 'utf-8');
    }
    console.log(output);
    if (liveCard.failedTasks > 0) {
      process.exitCode = 1;
    }
    return;
  }

  const scorecard = await runEvalSuite({
    suite: runAll ? 'all' : 'core',
    filterIds,
  });
  const output = asJson ? JSON.stringify(scorecard, null, 2) : formatScorecardMarkdown(scorecard);

  if (outPath) {
    fs.writeFileSync(outPath, output, 'utf-8');
  }
  console.log(output);

  if (scorecard.failedTasks > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
