import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

// Main-process modules may resolve profile paths as soon as they are imported.
// Set both variables before importing the suite, even if a test forgets to mock fs.
const original = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
const tempHome = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'kite-desktop-test-'));
process.env.HOME = tempHome;
process.env.USERPROFILE = tempHome;

if (os.homedir() !== tempHome) {
  throw new Error('Refusing to load desktop tests outside a disposable user profile');
}

afterAll(() => {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tempHome, { recursive: true, force: true, maxRetries: 3 });
});
