import assert from 'node:assert/strict';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import test from 'node:test';

test('the desktop install contains a usable Electron distribution for its package version', () => {
  const desktop = createRequire(new URL('../packages/desktop/package.json', import.meta.url));
  const dist = join(dirname(desktop.resolve('electron/package.json')), 'dist');
  const executable = desktop('electron');
  const version = readFileSync(join(dist, 'version'), 'utf8').trim().replace(/^v/, '');
  assert.equal(version, desktop('electron/package.json').version);
  assert.ok(executable.startsWith(dist + sep), 'Electron must resolve inside the installed distribution');
  assert.ok(statSync(executable).isFile());
  accessSync(executable, constants.X_OK);

  if (process.platform === 'darwin') {
    const framework = join(dirname(executable), '..', 'Frameworks', 'Electron Framework.framework', 'Electron Framework');
    assert.ok(statSync(framework).isFile());
    accessSync(framework, constants.R_OK);
  }
});
