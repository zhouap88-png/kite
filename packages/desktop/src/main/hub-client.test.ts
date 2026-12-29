// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { safeStorage } from 'electron';
import { DesktopHubClient } from './hub-client';

// Both the user directory and the filesystem are fakes. An older implementation
// with hard-coded session paths must never touch a developer's actual profile.
const disk = vi.hoisted(() => ({
  data: null as Buffer | null,
  reads: 0,
  writes: 0,
}));
vi.mock('node:os', () => ({ default: { homedir: () => '/virtual/kite', hostname: () => 'test' } }));
vi.mock('node:fs', () => ({
  default: {
    existsSync: () => disk.data !== null,
    mkdirSync: () => {},
    readFileSync: () => { disk.reads++; return disk.data; },
    writeFileSync: (_name: string, bytes: Uint8Array) => { disk.writes++; disk.data = Buffer.from(bytes); },
    renameSync: () => {},
    unlinkSync: () => { disk.data = null; },
  },
}));
vi.mock('electron', () => ({
  safeStorage: { isEncryptionAvailable: vi.fn(), encryptString: vi.fn(), decryptString: vi.fn() },
}));

beforeEach(() => {
  disk.data = null;
  disk.reads = 0;
  disk.writes = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function createClient() {
  const client = new DesktopHubClient({ onStatusChange: vi.fn(), onEvent: vi.fn() });
  const streams = client as unknown as { startSseAndHeartbeat(): void; waitForSseReady(): Promise<void> };
  vi.spyOn(streams, 'startSseAndHeartbeat').mockImplementation(() => {});
  vi.spyOn(streams, 'waitForSseReady').mockImplementation(async () => {});
  return client;
}

describe('Local launch and enterprise credentials', () => {
  it('starts on macOS without reading saved data or touching Keychain', async () => {
    disk.data = Buffer.from('ENC1:example');
    const client = createClient();
    const status = await client.restoreAtStartup('darwin');
    expect(status).toMatchObject({ mode: 'local', canRestoreSession: true });
    expect(safeStorage.isEncryptionAvailable).not.toHaveBeenCalled();
    expect(safeStorage.decryptString).not.toHaveBeenCalled();
    expect(disk.reads).toBe(0);
    expect(disk.writes).toBe(0);
  });

  it('does not request credentials on an empty Windows account', async () => {
    const status = await createClient().restoreAtStartup('win32');
    expect(status).toMatchObject({ mode: 'local', canRestoreSession: false });
    expect(safeStorage.isEncryptionAvailable).not.toHaveBeenCalled();
  });

  it('tries once when explicitly requested and keeps the saved session after denial', async () => {
    disk.data = Buffer.from('ENC1:example');
    vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(true);
    vi.mocked(safeStorage.decryptString).mockImplementation(() => { throw new Error('denied'); });
    const client = createClient();
    await client.restoreAtStartup('darwin');
    const status = await client.restoreFromDisk();
    expect(status.mode).toBe('local');
    expect(client.getStatus().canRestoreSession).toBe(true);
    expect(safeStorage.decryptString).toHaveBeenCalledTimes(1);
    expect(safeStorage.encryptString).not.toHaveBeenCalled();
    expect(disk.data.toString()).toBe('ENC1:example');
  });

  it.each([true, false])('only stores an encrypted token when available (%s)', async (available) => {
    vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(available);
    vi.mocked(safeStorage.encryptString).mockReturnValue(Buffer.from('opaque'));
    const client = createClient();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      companyName: 'test', user: { id: '1' }, actor: { id: 'a' }, token: 'example', expiresAt: Date.now() + 10000,
    })));
    const status = await client.login({ serverUrl: 'http://localhost:5555', email: 'demo@example.org', password: 'example' });
    expect(status.mode).toBe('hub');
    expect(status.sessionSaved).toBe(available);
    expect(disk.data?.toString()).toBe(available ? 'ENC1:opaque' : undefined);
    client.dispose();
  });

  it('restores a protected session without writing it back at startup on Windows', async () => {
    disk.data = Buffer.from('ENC1:example');
    vi.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(true);
    vi.mocked(safeStorage.decryptString).mockReturnValue(JSON.stringify({
      serverUrl: 'http://localhost:5555', companyName: 'test', user: {}, actor: {}, token: 'example',
      expiresAt: Date.now() + 10000,
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ user: {}, actor: {} })));
    const client = createClient();
    expect(await client.restoreAtStartup('win32')).toMatchObject({ mode: 'hub', sessionSaved: true });
    expect(safeStorage.decryptString).toHaveBeenCalledTimes(1);
    expect(disk.writes).toBe(0);
    client.dispose();
  });
});
