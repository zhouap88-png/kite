import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  RelayDatabase,
  RelayOrchestrator,
  RemoteDispatchClosedError,
  sameRemote,
  type Actor,
  type HubAuthInfo,
  type HubUser,
  type RemoteDispatch,
  type RemoteRunEvent,
  type RemoteToolName,
  type RuntimeEvent,
  type RoleKey,
} from '@relay-space/core';
import { PgHubStore } from './pg-store.js';
import { renderWebWorkbenchHtml } from './web-ui.js';
export { PgHubStore, translateSqliteToPg } from './pg-store.js';
export { renderWebWorkbenchHtml } from './web-ui.js';

const ROLE_KEYS: readonly RoleKey[] = ['clarifier', 'arch', 'dev', 'reviewer'];
function isRoleKey(value: unknown): value is RoleKey {
  return typeof value === 'string' && (ROLE_KEYS as readonly string[]).includes(value);
}

const REMOTE_TOOL_NAMES: readonly RemoteToolName[] = [
  'update_spec',
  'check_ac_item',
  'attach_evidence',
  'ask_clarification',
  'handoff_baton',
];
function isRemoteToolName(value: unknown): value is RemoteToolName {
  return typeof value === 'string' && (REMOTE_TOOL_NAMES as readonly string[]).includes(value);
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function toOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export interface RegisteredRunner {
  runnerId: string;
  hostname: string;
  repoPaths: string[];
  runtimes: string[];
  lastHeartbeatAt: number;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const MAX_BODY_BYTES = 8 * 1024 * 1024;
// A subscriber that stops reading must not be able to grow the hub without bound.
const MAX_CLIENT_BUFFER_BYTES = 4 * 1024 * 1024;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_UPLOADED_DIFF_CHARS = 400_000;

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

function safeEqualStrings(a: string, b: string): boolean {
  const da = createHash('sha256').update(a).digest();
  const db = createHash('sha256').update(b).digest();
  return timingSafeEqual(da, db);
}

function getLanIpAddresses(): string[] {
  const nets = os.networkInterfaces();
  const ips: string[] = [];
  for (const list of Object.values(nets)) {
    for (const info of list ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

async function readJsonBody<T>(req: IncomingMessage, required: string[] = []): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Payload too large (limit 8MB)');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    throw new HttpError(400, 'Malformed JSON body');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'JSON body must be an object');
  }
  const body = parsed as Record<string, unknown>;
  const missing = required.filter(
    (key) => body[key] === undefined || body[key] === null || body[key] === ''
  );
  if (missing.length > 0) {
    throw new HttpError(400, `Missing required field(s): ${missing.join(', ')}`);
  }
  return body as T;
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const listFromEnv = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

function hostnameOf(hostHeader: string | undefined): string {
  try {
    return new URL(`http://${hostHeader ?? ''}`).hostname;
  } catch {
    return '';
  }
}

function isSameOriginAsHost(originHeader: string, hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  try {
    const parsed = new URL(originHeader);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.host.toLowerCase() === hostHeader.toLowerCase()
    );
  } catch {
    return false;
  }
}

export async function createKiteSyncServer(options?: {
  dbPath?: string | null;
  databaseUrl?: string;
  port?: number;
  host?: string;
  allowedOrigins?: string[];
  allowedHosts?: string[];
  authToken?: string;
  inviteCode?: string;
  companyName?: string;
  allowedEmailDomains?: string[];
  /** Employees allowed to change Hub-wide settings such as the company model key. */
  adminEmails?: string[];
  autoSeedWorkspace?: boolean;
  /** Where read-only clones of pushed requirement branches live; `null` turns mirroring off. */
  mirrorsDir?: string | null;
  /** Heartbeat TTL for `/api/runners/register` nodes before automatic eviction (default 90s). */
  runnerTtlMs?: number;
  /** Verification token for inbound Feishu event & interactive card callbacks (`KITE_FEISHU_VERIFICATION_TOKEN`). */
  feishuVerificationToken?: string;
}) {
  const authToken = options?.authToken ?? process.env.KITE_SERVER_TOKEN ?? '';
  const feishuVerificationToken =
    options?.feishuVerificationToken ?? process.env.KITE_FEISHU_VERIFICATION_TOKEN ?? '';
  const inviteCode = options?.inviteCode ?? process.env.KITE_INVITE_CODE ?? '';
  const companyName = options?.companyName ?? process.env.KITE_COMPANY_NAME ?? 'Kite 企业协同空间';
  const databaseUrl =
    options?.databaseUrl !== undefined
      ? options.databaseUrl
      : options?.dbPath === null
        ? ''
        : process.env.KITE_DATABASE_URL || process.env.DATABASE_URL || '';
  const allowedEmailDomains = (
    options?.allowedEmailDomains ?? listFromEnv(process.env.KITE_ALLOWED_EMAIL_DOMAINS)
  ).map((d) => d.toLowerCase().replace(/^@/, ''));
  const adminEmails = new Set(
    (options?.adminEmails ?? listFromEnv(process.env.KITE_ADMIN_EMAILS)).map((e) => e.toLowerCase())
  );

  const tokenDigest = createHash('sha256').update(authToken).digest();
  const bindHost = options?.host ?? process.env.KITE_HOST ?? '127.0.0.1';
  const allowedOrigins = new Set(
    options?.allowedOrigins ?? listFromEnv(process.env.KITE_ALLOWED_ORIGINS)
  );
  const allowedHosts = new Set([
    ...LOOPBACK_HOSTNAMES,
    ...(options?.allowedHosts ?? listFromEnv(process.env.KITE_ALLOWED_HOSTS)),
  ]);
  // Host checking defeats DNS rebinding; on a wildcard bind it only applies once hosts are configured.
  const enforceHost =
    LOOPBACK_HOSTNAMES.has(bindHost) || allowedHosts.size > LOOPBACK_HOSTNAMES.size;

  const defaultSqlitePath =
    process.env.KITE_DB_PATH || path.join(os.homedir(), '.kite-server', 'kite-hub.sqlite');
  let pgStore: PgHubStore | null = null;
  let db: RelayDatabase;
  let migratedFromSqlite = 0;

  if (databaseUrl) {
    pgStore = new PgHubStore(databaseUrl);
    await pgStore.initSchema();
    if (options?.dbPath === undefined) {
      migratedFromSqlite = await pgStore.migrateFromSqliteIfEmpty(defaultSqlitePath);
    }
    db = await RelayDatabase.open(null);
    await pgStore.hydrateInto(db);
    // Hydrated roles already have the tool permissions chosen by their owner.
    pgStore.attachWriteThrough(db);
  } else {
    const dbPath = options?.dbPath !== undefined ? options.dbPath : defaultSqlitePath;
    db = await RelayDatabase.open(dbPath);
  }

  const storageEngine: 'postgresql' | 'sqlite' = pgStore ? 'postgresql' : 'sqlite';
  const orchestrator = new RelayOrchestrator(db);
  orchestrator.setExecutionLocation('hub');
  const mirrorsDir =
    options?.mirrorsDir !== undefined
      ? options.mirrorsDir
      : process.env.KITE_MIRRORS_DIR || path.join(path.dirname(defaultSqlitePath), 'mirrors');
  if (mirrorsDir) orchestrator.setReadOnlyMirrorsRoot(mirrorsDir);

  if (options?.autoSeedWorkspace && orchestrator.listWorkspaces().length === 0) {
    const defaultRepoName = path.basename(process.cwd()) || companyName;
    await orchestrator.createWorkspace({
      name: defaultRepoName,
      repoPath: process.cwd(),
    });
    if (pgStore) await pgStore.flush();
  }

  const runners = new Map<string, RegisteredRunner>();
  const runnerTtlMs =
    options?.runnerTtlMs ?? (Number(process.env.KITE_RUNNER_TTL_MS) || 90_000);
  const pruneStaleRunners = () => {
    const cutoff = Date.now() - runnerTtlMs;
    for (const [id, runner] of runners.entries()) {
      if (runner.lastHeartbeatAt < cutoff) {
        runners.delete(id);
      }
    }
  };
  const sseClients = new Set<ServerResponse>();
  const onlineActors = new Map<string, Set<ServerResponse>>();
  const activeActorHeartbeats = new Map<string, number>();

  const markActorActive = (actorId: string) => {
    const wasOnline = onlineActors.has(actorId) || activeActorHeartbeats.has(actorId);
    activeActorHeartbeats.set(actorId, Date.now());
    orchestrator.setActorPresence(actorId, 'online');
    if (!wasOnline) {
      broadcastEvent({ type: 'presence_changed', actorId, presence: 'online' });
    }
  };

  // Sweep stale HTTP-only heartbeats after 2.5 minutes if the actor has no open SSE stream
  const presenceSweep = setInterval(() => {
    pruneStaleRunners();
    const cutoff = Date.now() - 150_000;
    for (const [actorId, lastSeen] of activeActorHeartbeats.entries()) {
      if (lastSeen < cutoff && !onlineActors.has(actorId)) {
        activeActorHeartbeats.delete(actorId);
        orchestrator.setActorPresence(actorId, 'offline');
        broadcastEvent({ type: 'presence_changed', actorId, presence: 'offline' });
      }
    }
  }, 30_000);
  presenceSweep.unref?.();

  const broadcastEvent = (event: RuntimeEvent) => {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const droppable = event.type === 'text_delta';
    for (const client of sseClients) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(client);
        continue;
      }
      if (client.writableLength > MAX_CLIENT_BUFFER_BYTES) {
        if (droppable) continue;
        sseClients.delete(client);
        client.end();
        continue;
      }
      client.write(payload);
    }
  };

  orchestrator.onEvent(broadcastEvent);

  const extractPresentedToken = (req: IncomingMessage, url: URL): string => {
    const header = req.headers.authorization ?? '';
    if (header.startsWith('Bearer ')) {
      return header.slice('Bearer '.length).trim();
    }
    if (url.pathname === '/api/events') {
      return (url.searchParams.get('token') ?? '').trim();
    }
    return '';
  };

  interface RequestAuth {
    authorized: boolean;
    user: HubUser | null;
    actor: Actor | null;
    tokenHash: string | null;
  }

  const resolveRequestAuth = (req: IncomingMessage, url: URL): RequestAuth => {
    const presented = extractPresentedToken(req, url);

    // 1) Check user session token first
    if (presented) {
      const tHash = hashToken(presented);
      const session = db.getHubSessionByTokenHash(tHash);
      if (session) {
        if (session.expiresAt > Date.now()) {
          const user = db.getHubUserById(session.userId);
          if (user) {
            const actor = db.getActor(user.actorId);
            return { authorized: true, user, actor, tokenHash: tHash };
          }
        } else {
          db.deleteHubSession(tHash);
        }
      }
    }

    // 2) Check static server service token (if configured)
    if (authToken) {
      if (
        presented &&
        timingSafeEqual(createHash('sha256').update(presented).digest(), tokenDigest)
      ) {
        return { authorized: true, user: null, actor: null, tokenHash: null };
      }
      return { authorized: false, user: null, actor: null, tokenHash: null };
    }

    // 3) If inviteCode is configured or users exist, require a valid session token
    if (inviteCode || db.countHubUsers() > 0) {
      return { authorized: false, user: null, actor: null, tokenHash: null };
    }

    // 4) Zero-config local mode (preserves local dev & existing tests)
    return { authorized: true, user: null, actor: null, tokenHash: null };
  };

  // Service token / zero-config callers have no user; employees need to be listed in adminEmails.
  const isHubAdmin = (auth: RequestAuth): boolean =>
    auth.authorized && (auth.user === null || adminEmails.has(auth.user.email.toLowerCase()));

  const maskSecret = (value: string | undefined): string => (value ? '********' : '');

  const settingsForCaller = (auth: RequestAuth) => {
    const settings = orchestrator.getSettings();
    if (isHubAdmin(auth)) return settings;
    return {
      ...settings,
      apiKey: maskSecret(settings.apiKey),
      feishuAppSecret: maskSecret(settings.feishuAppSecret),
      feishuSignSecret: maskSecret(settings.feishuSignSecret),
      feishuVerificationToken: maskSecret(settings.feishuVerificationToken),
      modelProfiles: settings.modelProfiles?.map((p) => ({ ...p, apiKey: maskSecret(p.apiKey) })),
    };
  };

  const requireWorkspace = (workspaceId: string) => {
    if (!orchestrator.listWorkspaces().some((w) => w.id === workspaceId)) {
      throw new HttpError(404, `Workspace not found: ${workspaceId}`);
    }
  };
  const requireRequirement = (encodedId: string) => {
    let id: string;
    try {
      id = decodeURIComponent(encodedId);
    } catch {
      throw new HttpError(400, 'Malformed percent-encoding in requirement id');
    }
    if (!db.getRequirement(id)) throw new HttpError(404, `Requirement not found: ${id}`);
    return id;
  };

  /** Only the person whose machine runs the dispatch may report into it. */
  const requireDispatchOwnedBy = (requirementId: string, dispatchId: string, actorId: string | undefined): RemoteDispatch => {
    if (!actorId) throw new HttpError(401, '需要企业员工登录态才可回传本机执行');
    const dispatch = db.getRemoteDispatch(dispatchId);
    if (!dispatch || dispatch.requirementId !== requirementId) throw new HttpError(404, `派发记录不存在：${dispatchId}`);
    if (dispatch.ownerActorId !== actorId) throw new HttpError(403, '这次派发不是派给你的，不能代为回传');
    return dispatch;
  };

  const issueSession = (user: HubUser, deviceName?: string) => {
    const rawToken = randomBytes(32).toString('hex');
    const expiresAt = Date.now() + SESSION_TTL_MS;
    db.createHubSession({
      tokenHash: hashToken(rawToken),
      userId: user.id,
      deviceName: deviceName || 'Kite Desktop',
      expiresAt,
    });
    const actor = db.getActor(user.actorId);
    return {
      token: rawToken,
      expiresAt,
      companyName,
      user,
      actor,
    };
  };

  const PUBLIC_AUTH_ROUTES = new Set([
    '/',
    '/app',
    '/api/health',
    '/api/auth/info',
    '/api/auth/register',
    '/api/auth/login',
    '/api/webhooks/feishu',
  ]);

  const server = http.createServer(async (req, res) => {
    if (enforceHost && !allowedHosts.has(hostnameOf(req.headers.host))) {
      sendJson(res, 403, { error: `Host not allowed: ${req.headers.host ?? ''}` });
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      const explicitAllow = allowedOrigins.has(origin);
      const sameOrigin = isSameOriginAsHost(origin, req.headers.host);
      if (!explicitAllow && !sameOrigin) {
        sendJson(res, 403, { error: `Origin not allowed: ${origin}` });
        return;
      }
      if (explicitAllow) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (
      MUTATING_METHODS.has(req.method ?? '') &&
      !/^application\/json\b/i.test(req.headers['content-type'] ?? '')
    ) {
      sendJson(res, 415, { error: 'Content-Type must be application/json' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    const auth = resolveRequestAuth(req, url);

    if (!auth.authorized && !PUBLIC_AUTH_ROUTES.has(pathname)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      sendJson(res, 401, { error: 'Missing or invalid bearer token' });
      return;
    }

    // Any authenticated API activity from a logged-in employee marks them online immediately
    if (auth.actor && pathname !== '/api/auth/logout') {
      markActorActive(auth.actor.id);
    }

    try {
      // --- Zero-Install Browser Web Workbench ---
      if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/' || pathname === '/app')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Frame-Options': 'DENY',
          'Content-Security-Policy':
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
        });
        res.end(req.method === 'HEAD' ? undefined : renderWebWorkbenchHtml(companyName));
        return;
      }

      // --- Auth & Enterprise Member Directory ---

      if (req.method === 'GET' && pathname === '/api/auth/info') {
        const info: HubAuthInfo = {
          companyName,
          inviteRequired: Boolean(inviteCode),
          allowedEmailDomains,
        };
        sendJson(res, 200, info);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody<{
          inviteCode?: string;
          email: string;
          name: string;
          password: string;
          roleTitle?: string;
          deviceName?: string;
        }>(req, ['email', 'name', 'password']);

        if (inviteCode) {
          if (!body.inviteCode || !safeEqualStrings(body.inviteCode.trim(), inviteCode)) {
            throw new HttpError(403, '公司邀请口令不正确，请联系管理员获取正确口令');
          }
        }

        const email = body.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new HttpError(400, '请输入有效的企业邮箱地址');
        }
        if (allowedEmailDomains.length > 0) {
          const domain = email.split('@')[1] ?? '';
          if (!allowedEmailDomains.includes(domain)) {
            throw new HttpError(
              403,
              `仅允许以下企业邮箱域名注册：${allowedEmailDomains.join(', ')}`
            );
          }
        }
        if (body.password.length < 6) {
          throw new HttpError(400, '密码长度至少为 6 位');
        }
        if (db.getHubUserWithHashByEmail(email)) {
          throw new HttpError(409, '该邮箱已注册，请直接切换到「员工登录」');
        }

        const displayName = body.name.trim();
        const roleTitle = (body.roleTitle || '成员').trim();
        const actor = db.upsertActor({
          id: `actor_emp_${randomBytes(6).toString('hex')}`,
          name: displayName,
          kind: 'human_feishu',
          roleKey: null,
          avatar: displayName.slice(0, 2).toUpperCase(),
          runtimeType: 'native',
          modelConfig: null,
          systemPrompt: null,
          allowedTools: [],
          skillsPaths: [],
          externalId: email,
        });
        const user = db.createHubUser({
          email,
          name: displayName,
          roleTitle,
          passwordHash: hashPassword(body.password),
          actorId: actor.id,
          authProvider: 'local',
        });

        // Broadcast new colleague immediately so all connected clients can @mention them
        broadcastEvent({ type: 'actor_joined', actor, user });
        sendJson(res, 201, issueSession(user, body.deviceName));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody<{
          email: string;
          password: string;
          deviceName?: string;
        }>(req, ['email', 'password']);
        const record = db.getHubUserWithHashByEmail(body.email);
        if (!record || !verifyPassword(body.password, record.passwordHash)) {
          throw new HttpError(401, '邮箱或密码错误');
        }
        sendJson(res, 200, issueSession(record.user, body.deviceName));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        if (auth.tokenHash) {
          db.deleteHubSession(auth.tokenHash);
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/auth/me') {
        sendJson(res, 200, {
          companyName,
          user: auth.user,
          actor: auth.actor,
        });
        return;
      }

      if (req.method === 'PATCH' && pathname === '/api/auth/twin') {
        if (!auth.user) {
          throw new HttpError(401, '请先以企业员工身份登录');
        }
        const body = await readJsonBody<{
          twinMode?: 'off' | 'copilot' | 'autopilot';
          twinPrompt?: string;
        }>(req);
        if (
          body.twinMode !== undefined &&
          body.twinMode !== 'off' &&
          body.twinMode !== 'copilot' &&
          body.twinMode !== 'autopilot'
        ) {
          throw new HttpError(400, 'Invalid twinMode: must be off | copilot | autopilot');
        }
        const updated = db.updateHubUserTwin(auth.user.id, {
          twinMode: body.twinMode,
          twinPrompt: body.twinPrompt,
        });
        if (!updated) throw new HttpError(404, 'User not found');
        sendJson(res, 200, { companyName, user: updated, actor: auth.actor });
        return;
      }

      // --- Real-time Multi-Client SSE Stream + Live Presence ---

      if (req.method === 'GET' && pathname === '/api/events') {
        const actorId = auth.actor?.id ?? url.searchParams.get('actorId');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);
        sseClients.add(res);
        if (actorId) {
          const set = onlineActors.get(actorId) ?? new Set();
          set.add(res);
          onlineActors.set(actorId, set);
          activeActorHeartbeats.set(actorId, Date.now());
          orchestrator.setActorPresence(actorId, 'online');
          broadcastEvent({ type: 'presence_changed', actorId, presence: 'online' });
        }
        // Immediately sync all other currently online actors to this newly connected client
        const allOnline = new Set<string>([
          ...onlineActors.keys(),
          ...activeActorHeartbeats.keys(),
        ]);
        for (const onlineId of allOnline) {
          res.write(
            `data: ${JSON.stringify({ type: 'presence_changed', actorId: onlineId, presence: 'online' })}\n\n`
          );
        }
        const keepalive = setInterval(() => {
          if (!res.writableEnded && !res.destroyed) {
            res.write(': keepalive\n\n');
          }
        }, 25_000);
        keepalive.unref?.();
        if (auth.actor) {
          const ownerId = auth.actor.id;
          void orchestrator
            .flushQueuedDispatches(ownerId)
            .then((n) => (n > 0 && pgStore ? pgStore.flush() : undefined))
            .catch(() => {});
        }

        // IMPORTANT: In Node.js 16+, `req` emits 'close' as soon as the GET request body finishes
        // (within ~1ms), whereas `res` emits 'close' only when the SSE stream actually disconnects!
        res.on('close', () => {
          clearInterval(keepalive);
          sseClients.delete(res);
          if (actorId) {
            const set = onlineActors.get(actorId);
            set?.delete(res);
            if (!set || set.size === 0) {
              onlineActors.delete(actorId);
              activeActorHeartbeats.delete(actorId);
              orchestrator.setActorPresence(actorId, 'offline');
              broadcastEvent({ type: 'presence_changed', actorId, presence: 'offline' });
            }
          }
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/presence') {
        sendJson(res, 200, await orchestrator.getActorsPresence());
        return;
      }

      if (req.method === 'GET' && pathname === '/api/health') {
        pruneStaleRunners();
        sendJson(
          res,
          200,
          auth.authorized
            ? {
                ok: true,
                companyName,
                storageEngine,
                clients: sseClients.size,
                users: db.countHubUsers(),
                runners: Array.from(runners.values()),
              }
            : { ok: true, storageEngine }
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/webhooks/feishu') {
        const body = await readJsonBody<Record<string, unknown>>(req);
        const configuredVerifyToken =
          feishuVerificationToken || orchestrator.getSettings().feishuVerificationToken || '';
        if (!configuredVerifyToken) {
          throw new HttpError(
            503,
            '尚未配置飞书 Verification Token（KITE_FEISHU_VERIFICATION_TOKEN 或设置页），拒绝未验签回调'
          );
        }
        const headerObj = (body.header as Record<string, unknown> | undefined) ?? {};
        const presentedVerifyToken = String(body.token ?? headerObj.token ?? '');
        if (!presentedVerifyToken || !safeEqualStrings(presentedVerifyToken, configuredVerifyToken)) {
          throw new HttpError(403, 'Invalid Feishu verification token');
        }

        if (body.type === 'url_verification') {
          sendJson(res, 200, { challenge: String(body.challenge ?? '') });
          return;
        }

        const actionObj = (body.action as Record<string, unknown> | undefined) ?? {};
        const actionValue = (actionObj.value as Record<string, unknown> | undefined) ?? {};
        if (actionValue.action === 'resolve_gate') {
          requireRequirement(String(actionValue.requirementId ?? ''));
        }
        const handled = await orchestrator.handleFeishuInboundPayload(body);
        sendJson(res, 200, handled);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/runners') {
        pruneStaleRunners();
        sendJson(res, 200, Array.from(runners.values()));
        return;
      }

      // Distributed Runner Node registration (Mac / Linux build machines)
      if (req.method === 'POST' && pathname === '/api/runners/register') {
        pruneStaleRunners();
        const body = await readJsonBody<{
          runnerId: string;
          hostname: string;
          repoPaths?: string[];
          runtimes?: string[];
        }>(req, ['runnerId', 'hostname']);
        const runner: RegisteredRunner = {
          runnerId: body.runnerId,
          hostname: body.hostname,
          repoPaths: body.repoPaths ?? [],
          runtimes: body.runtimes ?? ['native'],
          lastHeartbeatAt: Date.now(),
        };
        runners.set(runner.runnerId, runner);
        sendJson(res, 200, runner);
        return;
      }

      // --- Actors & Workspaces & Projects & Milestones ---

      if (req.method === 'GET' && pathname === '/api/actors') {
        sendJson(res, 200, orchestrator.listActors());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/actors') {
        const body = await readJsonBody<{
          name: string;
          kind?: 'agent' | 'human_local' | 'human_feishu';
          avatar?: string;
          systemPrompt?: string;
          allowedTools?: string[];
          runtimeType?: 'native' | 'claude_code' | 'codex' | 'qoder';
        }>(req, ['name']);
        const created = orchestrator.createCustomAgentActor({
          name: body.name,
          kind: body.kind ?? 'agent',
          avatar: body.avatar || body.name.slice(0, 2),
          systemPrompt: body.systemPrompt ?? '',
          allowedTools: Array.isArray(body.allowedTools) ? body.allowedTools : ['list_dir', 'read_file', 'grep_search'],
          runtimeType: body.runtimeType ?? 'native',
        });
        const stamped = auth.actor
          ? db.upsertActor({ ...created, externalId: `owner:${auth.actor.id}` })
          : created;
        broadcastEvent({ type: 'actor_joined', actor: stamped });
        sendJson(res, 201, stamped);
        return;
      }

      const actorMatch = pathname.match(/^\/api\/actors\/([^/]+)$/);
      if (actorMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const targetId = decodeURIComponent(actorMatch[1]);
        const BUILTIN_IDS = new Set([
          'actor_human_local',
          'actor_clarifier',
          'actor_arch',
          'actor_dev',
          'actor_reviewer',
        ]);
        const targetActor = db.getActor(targetId);
        if (!targetActor) throw new HttpError(404, `Actor not found: ${targetId}`);
        if (BUILTIN_IDS.has(targetId) && !isHubAdmin(auth)) {
          throw new HttpError(403, '内置模式角色在 Hub 上仅管理员可修改');
        }
        if (db.getHubUserByActorId(targetId) && auth.actor?.id !== targetId && !isHubAdmin(auth)) {
          throw new HttpError(403, '不能修改或删除其他企业员工账号');
        }
        if (
          targetActor.externalId?.startsWith('owner:') &&
          auth.actor &&
          targetActor.externalId !== `owner:${auth.actor.id}` &&
          !isHubAdmin(auth)
        ) {
          throw new HttpError(403, '该自定义专家模板由其他成员创建，仅创建人或管理员可修改/删除');
        }

        if (req.method === 'PATCH') {
          const patch = await readJsonBody<
            Partial<{
              name: string;
              kind: 'agent' | 'human_local' | 'human_feishu';
              avatar: string;
              systemPrompt: string;
              allowedTools: string[];
              runtimeType: 'native' | 'claude_code' | 'codex' | 'qoder';
            }>
          >(req);
          const updated = orchestrator.updateActor(targetId, patch);
          broadcastEvent({ type: 'actor_joined', actor: updated });
          sendJson(res, 200, updated);
          return;
        }

        if (BUILTIN_IDS.has(targetId) || db.getHubUserByActorId(targetId)) {
          throw new HttpError(400, '内置角色与已注册企业员工不能删除');
        }
        const deleted = orchestrator.deleteActor(targetId);
        sendJson(res, 200, { deleted });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/settings') {
        sendJson(res, 200, settingsForCaller(auth));
        return;
      }

      if (req.method === 'PATCH' && pathname === '/api/settings') {
        if (!isHubAdmin(auth)) {
          throw new HttpError(403, 'Hub 的模型与密钥只能由管理员修改；个人模型设置只保存在你自己的电脑上');
        }
        const patch = await readJsonBody<Record<string, unknown>>(req);
        orchestrator.saveSettings(patch);
        sendJson(res, 200, settingsForCaller(auth));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/workspaces') {
        sendJson(res, 200, orchestrator.listWorkspaces());
        return;
      }

      if (req.method === 'POST' && pathname === '/api/workspaces') {
        const body = await readJsonBody<{ name: string; repoPath: string; remoteUrl?: string | null }>(req, [
          'name',
          'repoPath',
        ]);
        const existing = orchestrator.listWorkspaces().find((w) => {
          if (body.remoteUrl && w.remoteUrl && sameRemote(w.remoteUrl, body.remoteUrl)) {
            return true;
          }
          return !body.remoteUrl && !w.remoteUrl && w.repoPath === body.repoPath;
        });
        if (existing) {
          const requestedName = body.name.trim();
          const upgraded =
            existing.name === companyName && requestedName && requestedName !== companyName
              ? (db.updateWorkspaceName(existing.id, requestedName) ?? existing)
              : existing;
          sendJson(res, 200, upgraded);
          return;
        }
        const ws = await orchestrator.createWorkspace(body);
        sendJson(res, 201, ws);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/projects') {
        sendJson(
          res,
          200,
          orchestrator.listProjects(url.searchParams.get('workspaceId') ?? undefined)
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/projects') {
        const body = await readJsonBody<{
          workspaceId: string;
          keyPrefix?: string;
          name: string;
          description?: string;
          goalMd?: string;
          leadActorId?: string | null;
          health?: 'on_track' | 'at_risk' | 'off_track';
          startDate?: string | null;
          targetDate?: string | null;
          budgetUsd?: number | null;
        }>(req, ['workspaceId', 'name']);
        requireWorkspace(body.workspaceId);
        sendJson(res, 201, orchestrator.createProject(body));
        return;
      }

      const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (projectMatch) {
        let projectId: string;
        try {
          projectId = decodeURIComponent(projectMatch[1]);
        } catch {
          throw new HttpError(400, 'Malformed percent-encoding in project id');
        }
        if (req.method === 'PATCH') {
          if (!orchestrator.getProject(projectId)) {
            throw new HttpError(404, `Project not found: ${projectId}`);
          }
          const patch = await readJsonBody<{
            keyPrefix?: string;
            name?: string;
            description?: string;
            goalMd?: string;
            leadActorId?: string | null;
            health?: 'on_track' | 'at_risk' | 'off_track';
            startDate?: string | null;
            targetDate?: string | null;
            budgetUsd?: number | null;
            status?: 'active' | 'completed' | 'archived';
          }>(req);
          sendJson(res, 200, orchestrator.updateProject(projectId, patch));
          return;
        }
        if (req.method === 'DELETE') {
          if (!orchestrator.deleteProject(projectId)) {
            throw new HttpError(404, `Project not found: ${projectId}`);
          }
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      if (req.method === 'GET' && pathname === '/api/cycles') {
        sendJson(
          res,
          200,
          orchestrator.listCycles(
            url.searchParams.get('workspaceId') ?? undefined,
            url.searchParams.get('projectId') ?? undefined
          )
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/cycles') {
        const body = await readJsonBody<{
          workspaceId: string;
          projectId?: string | null;
          name: string;
          goal?: string;
          startDate?: string | null;
          endDate?: string | null;
          status?: 'upcoming' | 'active' | 'completed';
        }>(req, ['workspaceId', 'name']);
        requireWorkspace(body.workspaceId);
        sendJson(res, 201, orchestrator.createCycle(body));
        return;
      }

      const cycleMatch = pathname.match(/^\/api\/cycles\/([^/]+)$/);
      if (cycleMatch) {
        let cycleId: string;
        try {
          cycleId = decodeURIComponent(cycleMatch[1]);
        } catch {
          throw new HttpError(400, 'Malformed percent-encoding in cycle id');
        }
        if (req.method === 'PATCH') {
          if (!db.getCycle(cycleId)) {
            throw new HttpError(404, `Cycle not found: ${cycleId}`);
          }
          const patch = await readJsonBody<{
            projectId?: string | null;
            name?: string;
            goal?: string;
            startDate?: string | null;
            endDate?: string | null;
            status?: 'upcoming' | 'active' | 'completed';
          }>(req);
          sendJson(res, 200, orchestrator.updateCycle(cycleId, patch));
          return;
        }
        if (req.method === 'DELETE') {
          if (!orchestrator.deleteCycle(cycleId)) {
            throw new HttpError(404, `Cycle not found: ${cycleId}`);
          }
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      if (req.method === 'GET' && pathname === '/api/milestones') {
        sendJson(
          res,
          200,
          orchestrator.listMilestones(url.searchParams.get('projectId') ?? undefined)
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/milestones') {
        const body = await readJsonBody<{
          projectId: string;
          name: string;
          targetDate?: string | null;
        }>(req, ['projectId', 'name']);
        sendJson(res, 201, orchestrator.createMilestone(body));
        return;
      }

      const releaseNotesMatch = pathname.match(/^\/api\/milestones\/([^/]+)\/release-notes$/);
      if (req.method === 'GET' && releaseNotesMatch) {
        let milestoneId: string;
        try {
          milestoneId = decodeURIComponent(releaseNotesMatch[1]);
        } catch {
          throw new HttpError(400, 'Malformed percent-encoding in milestone id');
        }
        try {
          sendJson(res, 200, { content: orchestrator.generateReleaseNotes(milestoneId) });
        } catch {
          throw new HttpError(404, `Milestone not found: ${milestoneId}`);
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/standup') {
        sendJson(
          res,
          200,
          orchestrator.generateStandupSummary(url.searchParams.get('workspaceId') ?? undefined)
        );
        return;
      }

      if (req.method === 'GET' && pathname === '/api/inbox') {
        sendJson(
          res,
          200,
          orchestrator.listInboxItems({
            workspaceId: url.searchParams.get('workspaceId') ?? undefined,
            viewerActorId: auth.actor?.id ?? undefined,
          })
        );
        return;
      }

      // --- Requirements & Collaboration ---

      if (req.method === 'GET' && pathname === '/api/requirements') {
        sendJson(
          res,
          200,
          orchestrator.listRequirements(url.searchParams.get('workspaceId') ?? undefined)
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/requirements') {
        const body = await readJsonBody<{
          workspaceId: string;
          projectId?: string | null;
          milestoneId?: string | null;
          cycleId?: string | null;
          kind?: 'feature' | 'bug' | 'chore' | 'chat';
          workflowTier?: 'lite' | 'full';
          title: string;
          priority?: 'p0' | 'p1' | 'p2';
          estimatePoints?: number | null;
          triageStatus?: 'triage' | 'accepted' | 'declined';
          blockedByIds?: string[];
          dueDate?: string | null;
          initialPrompt?: string;
          autoStartClarify?: boolean;
        }>(req, ['workspaceId', 'title']);
        requireWorkspace(body.workspaceId);
        const created = await orchestrator.createRequirement(body);
        sendJson(res, 201, created);
        return;
      }

      const detailMatch = pathname.match(/^\/api\/requirements\/([^/]+)$/);
      if (req.method === 'GET' && detailMatch) {
        sendJson(res, 200, orchestrator.getRequirementDetail(requireRequirement(detailMatch[1])));
        return;
      }
      if (req.method === 'PATCH' && detailMatch) {
        const requirementId = requireRequirement(detailMatch[1]);
        const patch = await readJsonBody<{
          projectId?: string | null;
          milestoneId?: string | null;
          cycleId?: string | null;
          kind?: 'feature' | 'bug' | 'chore' | 'chat';
          title?: string;
          priority?: 'p0' | 'p1' | 'p2';
          estimatePoints?: number | null;
          triageStatus?: 'triage' | 'accepted' | 'declined';
          blockedByIds?: string[];
          dueDate?: string | null;
          stage?: 'clarify' | 'design' | 'build' | 'verify' | 'done' | 'archived';
          batonActorId?: string | null;
        }>(req);
        sendJson(res, 200, await orchestrator.updateRequirementMeta(requirementId, patch));
        return;
      }

      const msgMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/messages$/);
      if (req.method === 'POST' && msgMatch) {
        const requirementId = requireRequirement(msgMatch[1]);
        const body = await readJsonBody<{
          content?: unknown;
          actorId?: string;
          attachments?: unknown;
          baseline?: { branch?: unknown; commit?: unknown };
          preferredMode?: unknown;
        }>(req);
        const contentStr = typeof body.content === 'string' ? body.content : '';
        const hasAttachments = Array.isArray(body.attachments) && body.attachments.length > 0;
        if (!contentStr.trim() && !hasAttachments) {
          throw new HttpError(400, 'Missing required field(s): content');
        }
        // Stamp authenticated employee's real actorId so colleagues cannot spoof each other
        const effectiveActorId = auth.actor?.id ?? body.actorId;
        const baseline =
          typeof body.baseline?.branch === 'string' && typeof body.baseline?.commit === 'string'
            ? { branch: body.baseline.branch, commit: body.baseline.commit }
            : undefined;
        const preferredMode = isRoleKey(body.preferredMode) ? body.preferredMode : undefined;
        const msg = await orchestrator.sendHumanMessage({
          requirementId,
          content: contentStr,
          actorId: effectiveActorId,
          attachments: hasAttachments ? (body.attachments as never) : undefined,
          baseline,
          preferredMode,
        });
        sendJson(res, 201, msg);
        return;
      }

      const specMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/spec$/);
      if (req.method === 'POST' && specMatch) {
        const requirementId = requireRequirement(specMatch[1]);
        const body = await readJsonBody<{
          contentMd: string;
          acChecklist: Array<{
            id: string;
            text: string;
            status: 'todo' | 'passed' | 'failed';
            evidence?: string;
          }>;
          changeSummary?: string;
          authorActorId?: string;
        }>(req, ['contentMd', 'acChecklist']);
        const spec = orchestrator.saveHumanSpecEdit({
          requirementId,
          ...body,
          authorActorId: auth.actor?.id ?? body.authorActorId,
        });
        sendJson(res, 201, spec);
        return;
      }

      const gateMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/gate$/);
      if (req.method === 'POST' && gateMatch) {
        const requirementId = requireRequirement(gateMatch[1]);
        const body = await readJsonBody<{
          messageId: string;
          decision: 'approved' | 'rejected';
          feedback?: string;
          nextActorId?: string;
        }>(req, ['messageId', 'decision']);
        const updatedReq = await orchestrator.resolveGate({
          requirementId,
          ...body,
          decidedBy: auth.actor?.id,
        });
        sendJson(res, 200, updatedReq);
        return;
      }

      const clarMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/clarification$/);
      if (req.method === 'POST' && clarMatch) {
        const requirementId = requireRequirement(clarMatch[1]);
        const body = await readJsonBody<{
          messageId: string;
          answers: Record<string, string>;
        }>(req, ['messageId', 'answers']);
        await orchestrator.submitClarificationAnswers({ requirementId, ...body });
        sendJson(res, 200, { ok: true });
        return;
      }

      const apprMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/tool-approval$/);
      if (req.method === 'POST' && apprMatch) {
        const requirementId = requireRequirement(apprMatch[1]);
        const body = await readJsonBody<{
          messageId: string;
          decision: 'approved' | 'rejected';
        }>(req, ['messageId', 'decision']);
        orchestrator.resolveToolApproval({ requirementId, ...body });
        sendJson(res, 200, { ok: true });
        return;
      }

      const intMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/interrupt$/);
      if (req.method === 'POST' && intMatch) {
        const requirementId = requireRequirement(intMatch[1]);
        sendJson(res, 200, { interrupted: orchestrator.interruptRun(requirementId) });
        return;
      }

      const trigMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/trigger$/);
      if (req.method === 'POST' && trigMatch) {
        const requirementId = requireRequirement(trigMatch[1]);
        const body = await readJsonBody<{ actorId?: string }>(req);
        void orchestrator.triggerBatonRun(requirementId, body.actorId);
        sendJson(res, 202, { ok: true });
        return;
      }

      const planMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/plan-mode$/);
      if (req.method === 'POST' && planMatch) {
        const requirementId = requireRequirement(planMatch[1]);
        const body = await readJsonBody<{ active: boolean }>(req, ['active']);
        orchestrator.setPlanMode(requirementId, Boolean(body.active));
        sendJson(res, 200, { ok: true, planModeActive: orchestrator.isPlanModeActive(requirementId) });
        return;
      }

      const resumeMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/resume$/);
      if (req.method === 'POST' && resumeMatch) {
        const requirementId = requireRequirement(resumeMatch[1]);
        void orchestrator.resumeLastRun(requirementId);
        sendJson(res, 202, { ok: true });
        return;
      }

      const acMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/promote-ac$/);
      if (req.method === 'POST' && acMatch) {
        const requirementId = requireRequirement(acMatch[1]);
        const body = await readJsonBody<{ messageId: string }>(req, ['messageId']);
        sendJson(res, 200, orchestrator.promoteMessageToAc(requirementId, body.messageId));
        return;
      }

      const memMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/promote-memory$/);
      if (req.method === 'POST' && memMatch) {
        const requirementId = requireRequirement(memMatch[1]);
        const body = await readJsonBody<{ messageId: string; title?: string }>(req, ['messageId']);
        sendJson(res, 200, orchestrator.promoteMessageToMemory(requirementId, body.messageId));
        return;
      }

      const promoteChatMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/promote-chat$/);
      if (req.method === 'POST' && promoteChatMatch) {
        const requirementId = requireRequirement(promoteChatMatch[1]);
        const updated = await orchestrator.promoteChatToRequirement(requirementId);
        sendJson(res, 200, updated);
        return;
      }

      const upgradeWfMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/upgrade-workflow$/);
      if (req.method === 'POST' && upgradeWfMatch) {
        const requirementId = requireRequirement(upgradeWfMatch[1]);
        const updated = await orchestrator.upgradeToFullWorkflow(requirementId);
        sendJson(res, 200, updated);
        return;
      }

      const forkMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/fork$/);
      if (req.method === 'POST' && forkMatch) {
        const requirementId = requireRequirement(forkMatch[1]);
        const body = await readJsonBody<{
          upToMessageId?: string | null;
          mode?: 'context_only' | 'new_worktree';
          title?: string;
        }>(req);
        if (body.mode && body.mode !== 'context_only' && body.mode !== 'new_worktree') {
          throw new HttpError(400, 'mode 仅支持 context_only 或 new_worktree');
        }
        try {
          const forked = await orchestrator.forkRequirement({
            sourceRequirementId: requirementId,
            upToMessageId: body.upToMessageId ?? null,
            mode: body.mode ?? 'context_only',
            title: body.title,
          });
          sendJson(res, 201, forked);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.startsWith('Message not found')) {
            throw new HttpError(400, msg);
          }
          throw err;
        }
        return;
      }

      const remoteToolMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/remote-tool$/);
      if (req.method === 'POST' && remoteToolMatch) {
        const requirementId = requireRequirement(remoteToolMatch[1]);
        const body = await readJsonBody<{ dispatchId: string; toolName: unknown; args?: unknown }>(req, [
          'dispatchId',
          'toolName',
        ]);
        const dispatch = requireDispatchOwnedBy(requirementId, body.dispatchId, auth.actor?.id);
        if (!isRemoteToolName(body.toolName)) throw new HttpError(400, `本机不能转交这个工具给 Hub：${String(body.toolName)}`);
        const args = body.args && typeof body.args === 'object' ? (body.args as Record<string, unknown>) : {};
        sendJson(res, 200, { result: await orchestrator.applyRemoteTool(dispatch.id, body.toolName, args) });
        return;
      }

      const remoteEventsMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/remote-events$/);
      if (req.method === 'POST' && remoteEventsMatch) {
        const requirementId = requireRequirement(remoteEventsMatch[1]);
        const body = await readJsonBody<{ dispatchId: string; events: unknown }>(req, ['dispatchId', 'events']);
        const dispatch = requireDispatchOwnedBy(requirementId, body.dispatchId, auth.actor?.id);
        if (!Array.isArray(body.events)) throw new HttpError(400, 'events 必须是数组');
        const events = body.events.filter(
          (e): e is RemoteRunEvent =>
            !!e && typeof e === 'object' && ['text_delta', 'tool_call', 'tool_result'].includes((e as { type?: string }).type ?? '')
        );
        orchestrator.recordRemoteRunEvents(dispatch.id, events);
        sendJson(res, 200, { accepted: events.length });
        return;
      }

      const branchReportMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/branch-report$/);
      if (req.method === 'PUT' && branchReportMatch) {
        const requirementId = requireRequirement(branchReportMatch[1]);
        const actor = auth.actor;
        if (!actor) throw new HttpError(401, '需要企业员工登录态才可上报需求分支状态');
        const holder = db
          .listRemoteDispatches({ requirementId })
          .filter((d) => d.status === 'running' || d.status === 'done')
          .sort((a, b) => b.createdAt - a.createdAt)[0];
        if (holder?.ownerActorId !== actor.id) {
          throw new HttpError(403, '只有最近一次在本机执行这个需求的人才能上报需求分支状态');
        }
        const body = await readJsonBody<Record<string, unknown>>(req, ['branchName', 'host']);
        if (typeof body.branchName !== 'string' || !body.branchName) throw new HttpError(400, 'branchName 不能为空');
        const diff = typeof body.diff === 'string' ? body.diff : '';
        const report = orchestrator.recordBranchReport({
          requirementId,
          ownerActorId: actor.id,
          ownerName: auth.user?.name ?? actor.name,
          host: String(body.host).slice(0, 200),
          branchName: body.branchName,
          baseCommit: toOptionalString(body.baseCommit),
          localHead: toOptionalString(body.localHead),
          remoteHead: toOptionalString(body.remoteHead),
          unpushedCount: toCount(body.unpushedCount),
          dirtyCount: toCount(body.dirtyCount),
          merged: body.merged === true,
          diffStat: typeof body.diffStat === 'string' ? body.diffStat.slice(0, 20_000) : '',
          diff: diff.length > MAX_UPLOADED_DIFF_CHARS ? `${diff.slice(0, MAX_UPLOADED_DIFF_CHARS)}\n…（diff 过长已截断）` : diff,
        });
        sendJson(res, 200, report);
        return;
      }

      const runnerResMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/runner-result$/);
      if (req.method === 'POST' && runnerResMatch) {
        const requirementId = requireRequirement(runnerResMatch[1]);
        const body = await readJsonBody<{
          content: string;
          twinPayload: {
            isTwin: true;
            twinOwnerName: string;
            twinMode: 'off' | 'copilot' | 'autopilot';
            twinIntent: 'quick_reply' | 'task_delegate' | 'human_decision';
            suggestedWorkflow: 'chat_reply' | 'spec_draft' | 'code_build' | 'human_gate';
            intentReason: string;
            executedOnHost?: string;
          };
          updatedSpecMd?: string;
          updatedAcChecklist?: Array<{
            id: string;
            text: string;
            status: 'todo' | 'passed' | 'failed';
            evidence?: string;
          }>;
          changeSummary?: string;
          executedBy?: { mode?: unknown; location?: unknown };
          branchName?: unknown;
          dispatchId?: unknown;
          failed?: unknown;
        }>(req, ['twinPayload']);
        if (
          typeof body.content !== 'string' ||
          (!body.content.trim() && !(typeof body.dispatchId === 'string' && body.dispatchId))
        ) {
          throw new HttpError(400, 'Missing required field(s): content');
        }
        const actorId = auth.actor?.id;
        if (!actorId) throw new HttpError(401, '需要企业员工登录态才可回传本机执行结果');
        const { executedBy: reportedBy, branchName: reportedBranch, dispatchId: rawDispatchId, failed, ...rest } = body;
        const dispatchId =
          typeof rawDispatchId === 'string' && rawDispatchId
            ? requireDispatchOwnedBy(requirementId, rawDispatchId, actorId).id
            : undefined;
        const location = reportedBy?.location;
        const mode = reportedBy?.mode;
        const executedBy =
          typeof location === 'string' && location.startsWith('host:')
            ? {
                ownerActorId: actorId,
                ownerName: auth.user?.name ?? auth.actor?.name ?? '同事',
                mode: isRoleKey(mode) ? mode : null,
                location: location as `host:${string}`,
              }
            : undefined;
        const msg = orchestrator.recordRemoteRunnerResult(requirementId, {
          actorId,
          ...rest,
          executedBy,
          branchName: typeof reportedBranch === 'string' && reportedBranch ? reportedBranch : undefined,
          dispatchId,
          failed: failed === true,
        });
        sendJson(res, 201, msg);
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      const status =
        err instanceof HttpError ? err.status : err instanceof RemoteDispatchClosedError ? 409 : 500;
      sendJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (pgStore && MUTATING_METHODS.has(req.method ?? '')) {
        await pgStore.flush().catch(() => {});
      }
    }
  });

  const requestedPort = options?.port ?? Number(process.env.PORT || 7878);
  await new Promise<void>((resolve) => server.listen(requestedPort, bindHost, resolve));
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  return {
    server,
    orchestrator,
    port: actualPort,
    storageEngine,
    migratedFromSqlite,
    flushStorage: async () => {
      if (pgStore) await pgStore.flush();
    },
    close: async () => {
      clearInterval(presenceSweep);
      for (const client of sseClients) client.end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await orchestrator.interruptAllRunsAndWait();
      if (pgStore) {
        await pgStore.flush().catch(() => {});
        await pgStore.close();
      }
      db.close();
    },
  };
}

// Direct CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  createKiteSyncServer({ autoSeedWorkspace: true }).then(({ port, storageEngine, migratedFromSqlite }) => {
    const host = process.env.KITE_HOST || '127.0.0.1';
    const lanIps = getLanIpAddresses();
    const company = process.env.KITE_COMPANY_NAME || 'Kite 企业协同空间';
    const invite = process.env.KITE_INVITE_CODE || '';
    console.log(`[kite-server] 「${company}」企业协同中台已启动！`);
    console.log(`  - 存储引擎: ${storageEngine === 'postgresql' ? 'PostgreSQL (已连接)' : 'SQLite (本地文件)'}`);
    if (migratedFromSqlite > 0) {
      console.log(`  - 已自动从旧 SQLite 迁移 ${migratedFromSqlite} 条历史记录到 PostgreSQL`);
    }
    console.log(`  - 本机地址: http://127.0.0.1:${port}`);
    if (host === '0.0.0.0' && lanIps.length > 0) {
      for (const ip of lanIps) {
        console.log(`  - 局域网地址: http://${ip}:${port}`);
      }
    }
    if (invite) {
      console.log(`  - 公司邀请口令: ${invite}`);
    }
  });
}
