import fs from 'node:fs';
import { formatScorecardMarkdown, runEvalSuite } from './runner.js';
import { formatLiveScorecardMarkdown, runLiveModelEval } from './live-bench.js';
import type { LiveModelEvalOptions } from './types.js';

function readFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const runAll = args.includes('--all');
  const runLive = args.includes('--live');
  const outPath = readFlagValue(args, '--out');
  const filterRaw = readFlagValue(args, '--filter');
  const filterIds = filterRaw
    ? filterRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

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
  console.error(err);
  process.exit(1);
});
