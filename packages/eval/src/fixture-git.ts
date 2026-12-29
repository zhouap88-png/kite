import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Git for Windows handles /dev/null itself. Node's Windows device path
// (\\.\nul) is rejected as an invalid configuration path by Git.
const GIT_NULL_DEVICE = '/dev/null';

/** Only apply to the dedicated CLI process or to a copy for a Git child. */
export function isolateFixtureGit(env: NodeJS.ProcessEnv) {
  for (const name of Object.keys(env)) {
    if (name.toUpperCase().startsWith('GIT_')) delete env[name];
  }
  env.GIT_CONFIG_GLOBAL = GIT_NULL_DEVICE;
  env.GIT_CONFIG_NOSYSTEM = '1';
}

// Core also invokes Git (status, diff, merge-tree) with its inherited environment.
// Library callers may be doing unrelated work concurrently. Never mutate their env.
export function assertNoGitRedirection() {
  const redirect = [
    'GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_QUARANTINE_PATH',
    'GIT_SHALLOW_FILE', 'GIT_GRAFT_FILE', 'GIT_NAMESPACE', 'GIT_REPLACE_REF_BASE',
    'GIT_CONFIG', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS',
  ].find((name) => process.env[name] !== undefined);
  if (redirect) {
    throw new Error(`Cannot safely run an eval with ${redirect} set. Use the isolated eval CLI or unset ${redirect}.`);
  }
}

export function fixtureGit(cwd: string, ...args: string[]) {
  const env = { ...process.env };
  isolateFixtureGit(env);
  // Explicit paths also prevent Git discovering a parent repository during setup.
  execFileSync('git', ['--git-dir=.git', '--work-tree=.', ...args], { cwd, env, stdio: 'pipe' });
}

export function commitFixture(dir: string, message: string) {
  fixtureGit(dir, 'add', '.');
  fixtureGit(dir, 'commit', '-m', message);
}

export function initFixtureRepo(prefix: string, kind: 'eval' | 'bench' = 'eval'): string {
  assertNoGitRedirection();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    fixtureGit(dir, 'init', '--template=', '-b', 'main');
    fixtureGit(dir, 'config', '--local', 'user.email', `${kind}@kite.local`);
    fixtureGit(dir, 'config', '--local', 'user.name', kind === 'eval' ? 'Kite Eval' : 'Kite Live Bench');
    fixtureGit(dir, 'config', '--local', 'core.hooksPath', GIT_NULL_DEVICE);
    fixtureGit(dir, 'config', '--local', 'commit.gpgSign', 'false');
    if (kind === 'eval') {
      fs.writeFileSync(path.join(dir, 'README.md'), '# Eval Micro Repo\n');
      commitFixture(dir, 'init');
    }
    return dir;
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
