import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { inspectBrowserPage } from '../runtime/web-browser-harness.js';

// Intercept the actual launch without opening Chrome or prompting for credentials.
vi.mock('node:child_process', () => ({
  spawn: vi.fn(() => {
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: vi.fn() });
    queueMicrotask(() => child.emit('exit', 0));
    return child;
  }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['darwin', 'linux', 'win32'])('isolates the temporary %s preview from the macOS login keychain', async (platform) => {
  vi.stubEnv('KITE_CHROME_PATH', process.execPath);
  vi.stubGlobal('process', Object.create(process, { platform: { value: platform } }));
  await inspectBrowserPage({ url: 'http://127.0.0.1/', allowLocalhost: true });

  expect(spawn).toHaveBeenCalledTimes(1);
  const args = vi.mocked(spawn).mock.calls[0][1] as readonly string[];
  expect(args).toContain('--headless=new');
  const profile = args.find((arg) => arg.startsWith('--user-data-dir='))?.split('=')[1];
  expect(profile).toContain('kite-cdp-profile-');
  expect(existsSync(profile!)).toBe(false);
  expect(args.includes('--use-mock-keychain')).toBe(platform === 'darwin');
});
