import fs from 'node:fs';
import { formatScorecardMarkdown, runEvalSuite } from './runner.js';

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

  const scorecard = await runEvalSuite();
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
