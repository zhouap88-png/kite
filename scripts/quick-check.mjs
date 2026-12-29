// A fixed local example, intentionally independent of the user's checkout and Kite profile.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runHarnessVerificationGate } from '../packages/core/src/runtime/harness-gate.ts';
import { commitFixture, initFixtureRepo, isolateFixtureGit } from '../packages/eval/src/fixture-git.ts';

async function run() {
  if (process.argv.length !== 2) throw new Error('Usage: node kite-check.mjs');
  isolateFixtureGit(process.env);
  // Ignore relative search paths when finding Git.
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute);
  process.env.PATH = dirs.join(path.delimiter);

  let repo;
  try {
    repo = initFixtureRepo('kite-quick-check-');
  } catch {
    throw new Error('Cannot create the temporary repository. Check Git on PATH and the system temp folder.');
  }

  // Use the same Node that launched this example for the two checks.
  process.env.PATH = [path.dirname(process.execPath), ...dirs].join(path.delimiter);
  const config = path.join(repo, '.kite', 'verify.json');
  const valueFile = path.join(repo, 'val.txt');
  const command = 'node check.mjs';
  const verify = () => runHarnessVerificationGate(repo, repo);
  try {
    fs.mkdirSync(path.dirname(config));
    fs.writeFileSync(config, JSON.stringify({ commands: [command] }));
    fs.writeFileSync(path.join(repo, 'check.mjs'),
      'import fs from "node:fs";\nprocess.exit(fs.readFileSync("val.txt", "utf8").trim() === "42" ? 0 : 1);\n');
    fs.writeFileSync(valueFile, '0\n');
    commitFixture(repo, 'Add local check');

    console.log('Kite · local project checks · temporary Git repo · no model');
    for (const expected of [1, 0]) {
      if (expected === 0) fs.writeFileSync(valueFile, '42\n');
      const result = await verify();
      const check = result.runs[0];
      if (result.runs.length !== 1 || check.command !== command || check.exitCode !== expected ||
          result.passed !== (expected === 0) || result.attestation.verifiedByHarness !== result.passed) {
        throw new Error('Unexpected check result. Check your Node.js installation and shell permissions.');
      }
      const value = fs.readFileSync(valueFile, 'utf8').trim();
      const status = result.passed ? 'PASSED' : 'BLOCKED';
      console.log(`${status}  val.txt = ${value} · ${check.command} · exit ${check.exitCode} · ${check.durationMs} ms`);
      if (result.passed) {
        const changes = result.attestation.touchedFiles;
        if (changes.length !== 1 || changes[0] !== 'val.txt') throw new Error('Unexpected Git diff.');
        console.log('Changed file · ' + changes[0]);
      }
    }

    fs.unlinkSync(config);
    const missing = await verify();
    if (missing.attestation.verificationStatus !== 'unverified' || !missing.passed || missing.runs.length) {
      throw new Error('Unexpected result without a config.');
    }
    console.log('UNVERIFIED  no checks configured · handoff allowed');
    fs.writeFileSync(config, '{');
    const invalid = await verify();
    if (invalid.attestation.verificationStatus !== 'invalid_config' || !invalid.passed || invalid.runs.length) {
      throw new Error('Unexpected result with invalid JSON.');
    }
    console.log('INVALID  .kite/verify.json is malformed · no commands ran · handoff allowed');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 });
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
