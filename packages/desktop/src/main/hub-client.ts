import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { safeStorage } from 'electron';
import type {
  Actor,
  HubAuthInfo,
  HubConnectionStatus,
  HubUser,
  RuntimeEvent,
} from '@relay-space/core';

interface PersistedHubSession {
  serverUrl: string;
  token: string;
  companyName: string;
  user: HubUser;
  actor: Actor;
  expiresAt: number;
}

const SESSION_FILE = path.join(os.homedir(), '.relay-space', 'hub-session.enc');

function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return trimmed;
}

export class HubRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export class DesktopHubClient {
  private session: PersistedHubSession | null = null;
  private sessionSaved = false;
  private sseConnected = false;
  private sseReq: http.ClientRequest | null = null;
  private sseReadyResolvers: Array<() => void> = [];
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastError: string | null = null;
  private onEvent: (event: RuntimeEvent) => void;
  private onStatusChange: (status: HubConnectionStatus) => void;

  constructor(callbacks: {
    onEvent: (event: RuntimeEvent) => void;
    onStatusChange: (status: HubConnectionStatus) => void;
  }) {
    this.onEvent = callbacks.onEvent;
    this.onStatusChange = callbacks.onStatusChange;
  }

  isActive(): boolean {
    return this.session !== null;
  }

  getStatus(): HubConnectionStatus {
    if (!this.session) {
      return {
        mode: 'local',
        canRestoreSession: fs.existsSync(SESSION_FILE),
        connected: false,
        serverUrl: null,
        companyName: null,
        user: null,
        actor: null,
        error: this.lastError,
      };
    }
    return {
      mode: 'hub',
      sessionSaved: this.sessionSaved,
      connected: this.sseConnected,
      serverUrl: this.session.serverUrl,
      companyName: this.session.companyName,
      user: this.session.user,
      actor: this.session.actor,
      error: this.lastError,
    };
  }

  getCurrentActorId(): string | null {
    return this.session?.actor.id ?? null;
  }

  async restoreAtStartup(platform: NodeJS.Platform = process.platform): Promise<HubConnectionStatus> {
    // macOS can show a blocking Keychain prompt even before the first window exists.
    // Only an explicit user action may unlock a saved Hub login on this platform.
    if (platform === 'darwin') return this.getStatus();
    return this.restoreFromDisk();
  }

  async restoreFromDisk(): Promise<HubConnectionStatus> {
    if (this.session) return this.getStatus();
    const saved = this.loadPersistedSession();
    if (!saved) return this.getStatus();
    if (saved.expiresAt && saved.expiresAt <= Date.now()) {
      this.clearPersistedSession();
      return this.getStatus();
    }
    this.session = saved;
    try {
      const me = await this.request<{
        companyName: string;
        user: HubUser | null;
        actor: Actor | null;
      }>('GET', '/api/auth/me');
      if (me.user && me.actor) {
        this.session = {
          ...saved,
          companyName: me.companyName || saved.companyName,
          user: me.user,
          actor: me.actor,
        };
        this.lastError = null;
        this.startSseAndHeartbeat();
        await this.waitForSseReady(1500);
      } else {
        this.session = null;
        this.clearPersistedSession();
      }
    } catch (err) {
      // Keep session in memory if server is temporarily offline so reconnect works
      this.lastError = err instanceof Error ? err.message : String(err);
      this.startSseAndHeartbeat();
    }
    const status = this.getStatus();
    this.onStatusChange(status);
    return status;
  }

  async probe(serverUrl: string): Promise<HubAuthInfo & { serverUrl: string }> {
    const base = normalizeServerUrl(serverUrl);
    const info = await this.rawRequest<HubAuthInfo>(base, 'GET', '/api/auth/info');
    return { ...info, serverUrl: base };
  }

  async register(input: {
    serverUrl: string;
    inviteCode?: string;
    email: string;
    name: string;
    roleTitle?: string;
    password: string;
  }): Promise<HubConnectionStatus> {
    const base = normalizeServerUrl(input.serverUrl);
    const res = await this.rawRequest<{
      token: string;
      expiresAt: number;
      companyName: string;
      user: HubUser;
      actor: Actor;
    }>(base, 'POST', '/api/auth/register', {
      inviteCode: input.inviteCode,
      email: input.email,
      name: input.name,
      roleTitle: input.roleTitle,
      password: input.password,
      deviceName: os.hostname(),
    });
    this.disconnectStreams();
    this.session = {
      serverUrl: base,
      token: res.token,
      companyName: res.companyName,
      user: res.user,
      actor: res.actor,
      expiresAt: res.expiresAt,
    };
    this.lastError = null;
    this.sessionSaved = this.persistSession(this.session);
    this.startSseAndHeartbeat();
    await this.waitForSseReady(2000);
    const status = this.getStatus();
    this.onStatusChange(status);
    return status;
  }

  async login(input: {
    serverUrl: string;
    email: string;
    password: string;
  }): Promise<HubConnectionStatus> {
    const base = normalizeServerUrl(input.serverUrl);
    const res = await this.rawRequest<{
      token: string;
      expiresAt: number;
      companyName: string;
      user: HubUser;
      actor: Actor;
    }>(base, 'POST', '/api/auth/login', {
      email: input.email,
      password: input.password,
      deviceName: os.hostname(),
    });
    this.disconnectStreams();
    this.session = {
      serverUrl: base,
      token: res.token,
      companyName: res.companyName,
      user: res.user,
      actor: res.actor,
      expiresAt: res.expiresAt,
    };
    this.lastError = null;
    this.sessionSaved = this.persistSession(this.session);
    this.startSseAndHeartbeat();
    await this.waitForSseReady(2000);
    const status = this.getStatus();
    this.onStatusChange(status);
    return status;
  }

  async updateTwin(input: {
    twinMode?: 'off' | 'copilot' | 'autopilot';
    twinPrompt?: string;
  }): Promise<HubConnectionStatus> {
    if (!this.session) throw new Error('未连接到企业中台');
    const res = await this.request<{ companyName: string; user: HubUser; actor: Actor | null }>(
      'PATCH',
      '/api/auth/twin',
      input
    );
    this.session = {
      ...this.session,
      user: res.user,
      ...(res.actor ? { actor: res.actor } : {}),
    };
    // The next restore refreshes profile data via /auth/me. No extra Keychain access.
    const status = this.getStatus();
    this.onStatusChange(status);
    return status;
  }

  async logout(): Promise<HubConnectionStatus> {
    if (this.session) {
      try {
        await this.request('POST', '/api/auth/logout', {});
      } catch {
        // Ignore network errors on logout
      }
    }
    this.disconnectStreams();
    this.session = null;
    this.lastError = null;
    this.clearPersistedSession();
    const status = this.getStatus();
    this.onStatusChange(status);
    return status;
  }

  dispose(): void {
    this.disconnectStreams();
  }

  async request<T>(method: string, endpoint: string, body?: unknown): Promise<T> {
    if (!this.session) {
      throw new Error('未连接到企业中台');
    }
    return this.rawRequest<T>(this.session.serverUrl, method, endpoint, body, this.session.token);
  }

  private async rawRequest<T>(
    baseUrl: string,
    method: string,
    endpoint: string,
    body?: unknown,
    token?: string
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const hasBody = body !== undefined && method !== 'GET';
    if (hasBody) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: hasBody ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { error: text };
      }
    }
    if (!res.ok) {
      const msg =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? String((parsed as { error: unknown }).error)
          : `HTTP ${res.status}`;
      throw new HubRequestError(msg, res.status);
    }
    return parsed as T;
  }

  private waitForSseReady(timeoutMs: number): Promise<void> {
    if (this.sseConnected) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      timer.unref?.();
      this.sseReadyResolvers.push(done);
    });
  }

  private flushSseReady(): void {
    const resolvers = this.sseReadyResolvers.splice(0, this.sseReadyResolvers.length);
    for (const r of resolvers) r();
  }

  private startSseAndHeartbeat(): void {
    this.disconnectStreams();
    if (!this.session) return;
    this.connectSse();
    void this.sendRunnerHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      void this.sendRunnerHeartbeat();
    }, 60_000);
    this.heartbeatTimer.unref?.();
  }

  private async sendRunnerHeartbeat(): Promise<void> {
    if (!this.session) return;
    try {
      await this.request('POST', '/api/runners/register', {
        runnerId: `desktop_${this.session.user.id}_${os.hostname()}`,
        hostname: `${this.session.user.name}@${os.hostname()}`,
        repoPaths: [],
        runtimes: ['native'],
      });
    } catch {
      // non-fatal
    }
  }

  private connectSse(): void {
    if (!this.session) return;
    const { serverUrl, token, actor } = this.session;
    const sseUrl = new URL(
      `/api/events?actorId=${encodeURIComponent(actor.id)}&token=${encodeURIComponent(token)}`,
      serverUrl
    );
    const transport = sseUrl.protocol === 'https:' ? https : http;

    const req = transport.request(
      sseUrl,
      {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        if (res.statusCode !== 200) {
          this.sseConnected = false;
          this.lastError = `SSE 连接失败 (HTTP ${res.statusCode})`;
          this.onStatusChange(this.getStatus());
          res.resume();
          this.scheduleReconnect();
          return;
        }
        this.sseConnected = true;
        this.lastError = null;
        this.flushSseReady();
        this.onStatusChange(this.getStatus());

        let buffer = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const dataLines = frame
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim());
            if (dataLines.length === 0) continue;
            try {
              const event = JSON.parse(dataLines.join('\n')) as RuntimeEvent | { type: 'connected' };
              if (event.type !== 'connected') {
                this.onEvent(event as RuntimeEvent);
              }
            } catch {
              // ignore malformed SSE frame
            }
          }
        });
        const onDisconnect = () => {
          if (!this.sseConnected) return;
          this.sseConnected = false;
          this.onStatusChange(this.getStatus());
          this.scheduleReconnect();
        };
        res.on('end', onDisconnect);
        res.on('close', onDisconnect);
      }
    );

    req.on('error', (err) => {
      this.sseConnected = false;
      this.lastError = err.message;
      this.onStatusChange(this.getStatus());
      this.scheduleReconnect();
    });

    req.end();
    this.sseReq = req;
  }

  private scheduleReconnect(): void {
    if (!this.session || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.session) {
        this.connectSse();
      }
    }, 3000);
    this.reconnectTimer.unref?.();
  }

  private disconnectStreams(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.sseReq) {
      this.sseReq.destroy();
      this.sseReq = null;
    }
    this.sseConnected = false;
  }

  private persistSession(session: PersistedHubSession): boolean {
    const temp = SESSION_FILE + '.' + process.pid + '.tmp';
    let created = false;
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      const encrypted = safeStorage.encryptString(JSON.stringify(session));
      fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
      fs.writeFileSync(temp, Buffer.concat([Buffer.from('ENC1:'), encrypted]), {
        mode: 0o600, flag: 'wx',
      });
      created = true;
      fs.renameSync(temp, SESSION_FILE);
      return true;
    } catch {
      // Keep this login in memory. Never replace an existing session with plaintext.
      if (created) {
        try { fs.unlinkSync(temp); } catch { /* Restore can still use the previous file. */ }
      }
      return false;
    }
  }

  private loadPersistedSession(): PersistedHubSession | null {
    try {
      if (!fs.existsSync(SESSION_FILE)) return null;
      const buf = fs.readFileSync(SESSION_FILE);
      if (buf.subarray(0, 5).toString('utf-8') === 'ENC1:') {
        if (!safeStorage.isEncryptionAvailable()) return null;
        const decrypted = safeStorage.decryptString(buf.subarray(5));
        const session = JSON.parse(decrypted) as PersistedHubSession;
        this.sessionSaved = true;
        return session;
      }
      if (buf.subarray(0, 5).toString('utf-8') === 'RAW1:') {
        const legacy = JSON.parse(buf.subarray(5).toString('utf-8')) as PersistedHubSession;
        this.sessionSaved = this.persistSession(legacy);
        return legacy;
      }
      return null;
    } catch {
      return null;
    }
  }

  private clearPersistedSession(): void {
    try {
      if (fs.existsSync(SESSION_FILE)) {
        fs.unlinkSync(SESSION_FILE);
      }
    } catch {
      // ignore
    }
  }
}
