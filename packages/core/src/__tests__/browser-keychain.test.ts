import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { inspectBrowserPage } from '../runtime/web-browser-harness.js';
import { stopWindowsTree } from '../runtime/windows-process.js';

// Intercept the actual launch without opening Chrome or prompting for credentials.
const spawn = vi.hoisted(() => vi.fn((_binary: string, _args: string[]) => {
  const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: vi.fn() });
  child.kill.mockImplementation(() => child.emit('close', null, 'SIGKILL'));
  return child;
}));
vi.mock('node:child_process', () => ({ spawn }));
vi.mock('../runtime/windows-process.js', () => ({ stopWindowsTree: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function launchPreview(timeoutMs?: number) {
  vi.useFakeTimers();
  vi.stubEnv('KITE_CHROME_PATH', process.execPath);
  // Simulate a live debugging endpoint that has no pages yet.
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
  const result = inspectBrowserPage({ url: 'http://127.0.0.1/', allowLocalhost: true, timeoutMs });
  await vi.advanceTimersByTimeAsync(0);
  expect(spawn).toHaveBeenCalledTimes(1);
  const child = spawn.mock.results[0].value;
  const args = spawn.mock.calls[0][1];
  const profile = args.find((arg) => arg.startsWith('--user-data-dir='))?.split('=')[1];
  expect(profile).toContain('kite-cdp-profile-');
  expect(existsSync(profile!)).toBe(true);

  function expectCleanedUp(forced = true) {
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(child.kill).toHaveBeenCalledTimes(forced ? 1 : 0);
    if (forced) expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(existsSync(profile!)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  }
  return { child, args, profile: profile!, result, expectCleanedUp };
}

it.each(['darwin', 'linux', 'win32'])('isolates the temporary %s preview from the macOS login keychain', async (platform) => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: platform } }));
  const { child, args, result, expectCleanedUp } = await launchPreview();
  child.emit('exit', 0);
  child.emit('close', 0);
  expect((await result).error).toContain('提前退出');
  expect(args).toContain('--headless=new');
  expect(args.includes('--use-mock-keychain')).toBe(platform === 'darwin');
  expectCleanedUp(false);
});

it('keeps the disposable profile until the browser releases it after a startup timeout', async () => {
  const { child, result, profile, expectCleanedUp } = await launchPreview(250);
  child.kill.mockReturnValueOnce(true);
  await vi.advanceTimersByTimeAsync(250);
  expect(child.kill).toHaveBeenCalledOnce();
  expect(existsSync(profile)).toBe(true);
  child.emit('close', null, 'SIGKILL');
  expect((await result).error).toContain('启动无头浏览器超时');
  expectCleanedUp();
});

it('bounds cleanup if the killed browser never reports that its pipes closed', async () => {
  const { child, result, expectCleanedUp } = await launchPreview(250);
  child.kill.mockReturnValueOnce(true);
  await vi.advanceTimersByTimeAsync(2_250);
  expect((await result).error).toContain('启动无头浏览器超时');
  expectCleanedUp();
});

it('stops only the launched Windows browser tree on a startup timeout', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }));
  const { child, result, expectCleanedUp } = await launchPreview(250);
  Object.assign(child, { pid: 1234, exitCode: null, signalCode: null });
  vi.mocked(stopWindowsTree).mockImplementationOnce(target => { target.emit('close', 1); });
  await vi.advanceTimersByTimeAsync(250);
  expect((await result).error).toContain('启动无头浏览器超时');
  expect(stopWindowsTree).toHaveBeenCalledExactlyOnceWith(child);
  expectCleanedUp(false);
});

it('refuses to launch when temporary browser files would land inside a checkout', async () => {
  vi.stubEnv('KITE_CHROME_PATH', process.execPath);
  const result = await inspectBrowserPage({
    url: 'http://127.0.0.1/',
    allowLocalhost: true,
    workspaceRoots: [dirname(tmpdir())],
    timeoutMs: 20,
  });
  expect(spawn).not.toHaveBeenCalled();
  expect(result).toMatchObject({ ok: false, error: expect.stringContaining('临时目录') });
});

it('removes the temporary profile even if spawn throws before returning a child', async () => {
  vi.stubEnv('KITE_CHROME_PATH', process.execPath);
  spawn.mockImplementationOnce(() => { throw new Error('launch rejected'); });
  const result = await inspectBrowserPage({ url: 'http://127.0.0.1/', allowLocalhost: true });
  expect(result).toMatchObject({ ok: false, error: expect.stringContaining('launch rejected') });
  const profile = spawn.mock.calls[0][1].find(a => a.startsWith('--user-data-dir='))?.split('=')[1];
  expect(profile).toContain('kite-cdp-profile-');
  expect(existsSync(profile!)).toBe(false);
});

it('uses the remaining second for page discovery after a 9-second port handshake', async () => {
  const { child, result, expectCleanedUp } = await launchPreview(10_000);
  await vi.advanceTimersByTimeAsync(9_000);
  child.stderr.emit('data', Buffer.from('DevTools listening on ws://127.0.0.1:9222/devtools/browser/test\n'));
  await vi.advanceTimersByTimeAsync(1_000);
  expect((await result).error).toContain('未找到可用的浏览器 Page 调试目标');
  expect(fetch).toHaveBeenCalledTimes(10);
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:9222/json/list', expect.anything());
  expectCleanedUp();
});

it('caps page discovery at four seconds even with a longer launch budget', async () => {
  const { child, result, expectCleanedUp } = await launchPreview(60_000);
  const startedAt = Date.now();
  const elapsed = result.then(() => Date.now() - startedAt);
  child.stderr.emit('data', Buffer.from('DevTools listening on ws://127.0.0.1:9222/devtools/browser/test\n'));
  await vi.advanceTimersByTimeAsync(4_000);
  expect((await result).error).toContain('未找到可用的浏览器 Page 调试目标');
  expect(await elapsed).toBe(4_000);
  expect(fetch).toHaveBeenCalledTimes(40);
  expectCleanedUp();
});

it('stops polling when the temporary browser exits', async () => {
  const { child, result, expectCleanedUp } = await launchPreview();
  child.stderr.emit('data', Buffer.from('DevTools listening on ws://127.0.0.1:9222/devtools/browser/test\n'));
  await vi.advanceTimersByTimeAsync(125);
  Object.assign(child, { exitCode: 0 });
  child.emit('exit', 0);
  child.emit('close', 0);
  await vi.advanceTimersByTimeAsync(100);
  expect((await result).error).toContain('提前退出');
  expect(fetch).toHaveBeenCalledTimes(2);
  expectCleanedUp(false);
});

it('never connects to a page exposed by a different browser process', async () => {
  const { child, result, expectCleanedUp } = await launchPreview();
  const connect = vi.fn();
  vi.stubGlobal('WebSocket', class {
    constructor(url: string) { connect(url); throw new Error('unexpected browser connection'); }
  });
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([
    { type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:9333/devtools/page/test' },
  ]));
  child.stderr.emit('data', Buffer.from('DevTools listening on ws://127.0.0.1:9222/devtools/browser/test\n'));
  expect((await result).ok).toBe(false);
  expect(connect).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
  expectCleanedUp();
});

it('reports a failed page query without replaying the request', async () => {
  const { child, result, expectCleanedUp } = await launchPreview();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([], { status: 503 }));
  child.stderr.emit('data', Buffer.from('DevTools listening on ws://127.0.0.1:9222/devtools/browser/test\n'));
  expect((await result).error).toContain('HTTP 503');
  expect(fetch).toHaveBeenCalledTimes(1);
  expectCleanedUp();
});

it.each([
  { timeoutMs: 250, expectedMs: 250 },
  { timeoutMs: 10_000, expectedMs: 10_000 },
  { timeoutMs: undefined, expectedMs: 20_000 },
  { timeoutMs: 60_000, expectedMs: 20_000 },
])('waits $expectedMs ms for the launch handshake with timeoutMs=$timeoutMs', async ({ timeoutMs, expectedMs }) => {
  const { result, expectCleanedUp } = await launchPreview(timeoutMs);
  const startedAt = Date.now();
  const elapsed = result.then(() => Date.now() - startedAt);
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({ ok: false, error: expect.stringContaining('启动无头浏览器超时') });
  expect(fetch).not.toHaveBeenCalled();
  expectCleanedUp();
  expect(await elapsed).toBe(expectedMs);
});

it.each([
  { navigation: 'load', timeoutMs: 20_000, waitMs: 0 },
  { navigation: 'late page', timeoutMs: 20_000, waitMs: 200 },
  { navigation: 'ignores close', timeoutMs: 20_000, waitMs: 0 },
  { navigation: 'error', timeoutMs: 20_000, waitMs: 0 },
  { navigation: 'no event', timeoutMs: 20_000, waitMs: 10_000 },
  { navigation: 'no event', timeoutMs: 1_000, waitMs: 1_000 },
])('releases the load timer after $navigation (timeout $timeoutMs ms)', async ({ navigation, timeoutMs, waitMs }) => {
  const { child, result, expectCleanedUp } = await launchPreview(timeoutMs);
  if (navigation === 'late page') {
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([
        { type: 'service_worker', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/worker' },
        { type: 'page' },
      ]));
  }
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([{ type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/page' }]));
  const commands: string[] = [];
  const sockets: string[] = [];
  vi.stubGlobal('WebSocket', class extends EventEmitter {
    addEventListener = this.on;
    constructor(url: string) {
      super();
      sockets.push(url);
      queueMicrotask(() => this.emit('open'));
    }
    send(frame: string) {
      const { id, method } = JSON.parse(frame);
      commands.push(method);
      if (method === 'Browser.close' && navigation !== 'ignores close') child.emit('close', 0);
      const navigating = method === 'Page.navigate';
      if (navigating && navigation !== 'error' && navigation !== 'no event') {
        this.emit('message', { data: JSON.stringify({ method: 'Page.loadEventFired' }) });
      }
      const error = navigating && navigation === 'error' ? { message: 'navigation failed' } : undefined;
      this.emit('message', { data: JSON.stringify({ id, error }) });
    }
    close() { this.emit('close'); }
  });
  const startedAt = Date.now();
  const elapsed = result.then(() => Date.now() - startedAt);
  child.stderr.emit('data', Buffer.from('DevTools listening on ws://127.0.0.1:9222/devtools/browser/test\n'));
  const stuck = navigation === 'ignores close';
  const expectedMs = navigation === 'error' ? 0 : waitMs + 350 + (stuck ? 1_500 : 0);
  await vi.advanceTimersByTimeAsync(expectedMs);
  expect(await elapsed).toBe(expectedMs);
  expect(fetch).toHaveBeenCalledTimes(navigation === 'late page' ? 3 : 1);
  expect(sockets).toEqual(['ws://127.0.0.1:9222/page']);
  expect(commands.filter(method => method === 'Page.navigate')).toHaveLength(1);
  expect(commands.at(-1)).toBe('Browser.close');
  expectCleanedUp(stuck);
  if (navigation === 'error') expect((await result).error).toContain('navigation failed');
  else expect((await result).ok).toBe(true);
});
