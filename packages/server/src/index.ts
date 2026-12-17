import { createHash, timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { RelayDatabase, RelayOrchestrator, type RuntimeEvent } from '@relay-space/core';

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

const MAX_BODY_BYTES = 2 * 1024 * 1024;
// A subscriber that stops reading must not be able to grow the hub without bound.
const MAX_CLIENT_BUFFER_BYTES = 4 * 1024 * 1024;

async function readJsonBody<T>(req: IncomingMessage, required: string[] = []): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Payload too large (limit 2MB)');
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
  const missing = required.filter((key) => body[key] === undefined || body[key] === null || body[key] === '');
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
  (value ?? '').split(',').map((v) => v.trim()).filter(Boolean);

function hostnameOf(hostHeader: string | undefined): string {
  try {
    return new URL(`http://${hostHeader ?? ''}`).hostname;
  } catch {
    return '';
  }
}

export async function createKiteSyncServer(options?: {
  dbPath?: string | null;
  port?: number;
  host?: string;
  allowedOrigins?: string[];
  allowedHosts?: string[];
  authToken?: string;
}) {
  const authToken = options?.authToken ?? process.env.KITE_SERVER_TOKEN ?? '';
  const tokenDigest = createHash('sha256').update(authToken).digest();
  // EventSource cannot send headers, so the SSE stream may pass the token as ?token=.
  const isAuthorized = (req: IncomingMessage, url: URL): boolean => {
    if (!authToken) return true;
    const header = req.headers.authorization ?? '';
    const presented = header.startsWith('Bearer ')
      ? header.slice('Bearer '.length)
      : url.pathname === '/api/events'
        ? url.searchParams.get('token') ?? ''
        : '';
    return timingSafeEqual(createHash('sha256').update(presented).digest(), tokenDigest);
  };
  const bindHost = options?.host ?? process.env.KITE_HOST ?? '127.0.0.1';
  const allowedOrigins = new Set(options?.allowedOrigins ?? listFromEnv(process.env.KITE_ALLOWED_ORIGINS));
  const allowedHosts = new Set([
    ...LOOPBACK_HOSTNAMES,
    ...(options?.allowedHosts ?? listFromEnv(process.env.KITE_ALLOWED_HOSTS)),
  ]);
  // Host checking defeats DNS rebinding; on a wildcard bind it only applies once hosts are configured.
  const enforceHost = LOOPBACK_HOSTNAMES.has(bindHost) || allowedHosts.size > LOOPBACK_HOSTNAMES.size;
  const dbPath =
    options?.dbPath !== undefined
      ? options.dbPath
      : process.env.KITE_DB_PATH || path.join(os.homedir(), '.kite-server', 'kite-hub.sqlite');
  const db = await RelayDatabase.open(dbPath);
  const orchestrator = new RelayOrchestrator(db);
  const runners = new Map<string, RegisteredRunner>();
  const sseClients = new Set<ServerResponse>();
  const onlineActors = new Map<string, Set<ServerResponse>>();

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
      // A malformed percent-escape is a bad request, not a server fault; never leak the URIError.
      throw new HttpError(400, 'Malformed percent-encoding in requirement id');
    }
    if (!db.getRequirement(id)) throw new HttpError(404, `Requirement not found: ${id}`);
    return id;
  };

  orchestrator.onEvent((event: RuntimeEvent) => {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    // Token deltas are high frequency and not durable state: the finished text still arrives as a
    // `message_created` event, so a lagging client can safely miss them.
    const droppable = event.type === 'text_delta';
    for (const client of sseClients) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(client);
        continue;
      }
      if (client.writableLength > MAX_CLIENT_BUFFER_BYTES) {
        if (droppable) continue;
        // Skipping state events would leave the client permanently inconsistent, and a client
        // this far behind cannot catch up. Drop it; it can resync through the REST endpoints.
        sseClients.delete(client);
        client.end();
        continue;
      }
      client.write(payload);
    }
  });

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      if (!allowedOrigins.has(origin)) {
        sendJson(res, 403, { error: `Origin not allowed: ${origin}` });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (enforceHost && !allowedHosts.has(hostnameOf(req.headers.host))) {
      sendJson(res, 403, { error: `Host not allowed: ${req.headers.host ?? ''}` });
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    if (MUTATING_METHODS.has(req.method ?? '') && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      sendJson(res, 415, { error: 'Content-Type must be application/json' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    const authorized = isAuthorized(req, url);
    if (!authorized && pathname !== '/api/health') {
      res.setHeader('WWW-Authenticate', 'Bearer');
      sendJson(res, 401, { error: 'Missing or invalid bearer token' });
      return;
    }

    try {
      // Real-time multi-client SSE stream + live online actor presence tracking
      if (req.method === 'GET' && pathname === '/api/events') {
        const actorId = url.searchParams.get('actorId');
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
          orchestrator.setActorPresence(actorId, 'online');
        }
        req.on('close', () => {
          sseClients.delete(res);
          if (actorId) {
            const set = onlineActors.get(actorId);
            set?.delete(res);
            if (!set || set.size === 0) {
              onlineActors.delete(actorId);
              orchestrator.setActorPresence(actorId, 'offline');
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
        sendJson(
          res,
          200,
          authorized
            ? { ok: true, clients: sseClients.size, runners: Array.from(runners.values()) }
            : { ok: true }
        );
        return;
      }

      // Distributed Runner Node registration (Mac / Linux build machines)
      if (req.method === 'POST' && pathname === '/api/runners/register') {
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

      if (req.method === 'GET' && pathname === '/api/workspaces') {
        sendJson(res, 200, orchestrator.listWorkspaces());
        return;
      }

      if (req.method === 'GET' && pathname === '/api/projects') {
        sendJson(res, 200, orchestrator.listProjects(url.searchParams.get('workspaceId') ?? undefined));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/projects') {
        const body = await readJsonBody<{
          workspaceId: string;
          name: string;
          description?: string;
          targetDate?: string | null;
        }>(req, ['workspaceId', 'name']);
        requireWorkspace(body.workspaceId);
        sendJson(res, 201, orchestrator.createProject(body));
        return;
      }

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
          title: string;
          priority?: 'p0' | 'p1' | 'p2';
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

      const msgMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/messages$/);
      if (req.method === 'POST' && msgMatch) {
        const requirementId = requireRequirement(msgMatch[1]);
        const body = await readJsonBody<{ content: string; actorId?: string }>(req, ['content']);
        const msg = await orchestrator.sendHumanMessage({
          requirementId,
          content: body.content,
          actorId: body.actorId,
        });
        sendJson(res, 201, msg);
        return;
      }

      const specMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/spec$/);
      if (req.method === 'POST' && specMatch) {
        const requirementId = requireRequirement(specMatch[1]);
        const body = await readJsonBody<{
          contentMd: string;
          acChecklist: Array<{ id: string; text: string; status: 'todo' | 'passed' | 'failed'; evidence?: string }>;
          changeSummary?: string;
          authorActorId?: string;
        }>(req, ['contentMd', 'acChecklist']);
        const spec = orchestrator.saveHumanSpecEdit({
          requirementId,
          ...body,
        });
        sendJson(res, 201, spec);
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, err instanceof HttpError ? err.status : 500, {
        error: err instanceof Error ? err.message : String(err),
      });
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
    close: async () => {
      for (const client of sseClients) client.end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await orchestrator.interruptAllRunsAndWait();
      db.close();
    },
  };
}

// Direct CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  createKiteSyncServer().then(({ server }) => {
    const addr = server.address();
    const where = typeof addr === 'object' && addr ? `${addr.address}:${addr.port}` : String(addr);
    console.log(`[kite-server] Multi-client Sync Hub listening on http://${where}`);
  });
}
