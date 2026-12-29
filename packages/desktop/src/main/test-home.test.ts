// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

it('loads desktop modules only after the test process has a disposable home', () => {
  const dir = os.homedir();
  expect(path.basename(dir)).toMatch(/^kite-desktop-test-/);
  expect(path.dirname(dir)).toBe(path.resolve(os.tmpdir()));
  expect(dir).toBe(process.env.HOME);
  expect(dir).toBe(process.env.USERPROFILE);
  expect(fs.existsSync(path.join(dir, '.relay-space'))).toBe(false);
});
