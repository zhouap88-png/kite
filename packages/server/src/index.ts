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

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  return (raw ? JSON.parse(raw) : {}) as T;
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(data));
}

export async function createKiteSyncServer(options?: {
  dbPath?: string | null;
  port?: number;
}) {
  const dbPath =
    options?.dbPath !== undefined
      ? options.dbPath
      : process.env.KITE_DB_PATH || path.join(os.homedir(), '.kite-server', 'kite-hub.sqlite');
  const db = await RelayDatabase.open(dbPath);
  const orchestrator = new RelayOrchestrator(db);
  const runners = new Map<string, RegisteredRunner>();
  const sseClients = new Set<ServerResponse>();
  const onlineActors = new Map<string, Set<ServerResponse>>();

  orchestrator.onEvent((event: RuntimeEvent) => {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of sseClients) {
      client.write(payload);
    }
  });

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      // Real-time multi-client SSE stream + live online actor presence tracking
      if (req.method === 'GET' && pathname === '/api/events') {
        const actorId = url.searchParams.get('actorId');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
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
        sendJson(res, 200, {
          ok: true,
          clients: sseClients.size,
          runners: Array.from(runners.values()),
        });
        return;
      }

      // Distributed Runner Node registration (Mac / Linux build machines)
      if (req.method === 'POST' && pathname === '/api/runners/register') {
        const body = await readJsonBody<{
          runnerId: string;
          hostname: string;
          repoPaths?: string[];
          runtimes?: string[];
        }>(req);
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
        }>(req);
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
        }>(req);
        const created = await orchestrator.createRequirement(body);
        sendJson(res, 201, created);
        return;
      }

      const detailMatch = pathname.match(/^\/api\/requirements\/([^/]+)$/);
      if (req.method === 'GET' && detailMatch) {
        sendJson(res, 200, orchestrator.getRequirementDetail(decodeURIComponent(detailMatch[1])));
        return;
      }

      const msgMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/messages$/);
      if (req.method === 'POST' && msgMatch) {
        const body = await readJsonBody<{ content: string; actorId?: string }>(req);
        const msg = await orchestrator.sendHumanMessage({
          requirementId: decodeURIComponent(msgMatch[1]),
          content: body.content,
          actorId: body.actorId,
        });
        sendJson(res, 201, msg);
        return;
      }

      const specMatch = pathname.match(/^\/api\/requirements\/([^/]+)\/spec$/);
      if (req.method === 'POST' && specMatch) {
        const body = await readJsonBody<{
          contentMd: string;
          acChecklist: Array<{ id: string; text: string; status: 'todo' | 'passed' | 'failed'; evidence?: string }>;
          changeSummary?: string;
          authorActorId?: string;
        }>(req);
        const spec = orchestrator.saveHumanSpecEdit({
          requirementId: decodeURIComponent(specMatch[1]),
          ...body,
        });
        sendJson(res, 201, spec);
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  const requestedPort = options?.port ?? Number(process.env.PORT || 7878);
  await new Promise<void>((resolve) => server.listen(requestedPort, '0.0.0.0', resolve));
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  return {
    server,
    orchestrator,
    port: actualPort,
    close: async () => {
      orchestrator.interruptAllRuns();
      for (const client of sseClients) client.end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await new Promise((r) => setTimeout(r, 30));
      db.close();
    },
  };
}

// Direct CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  createKiteSyncServer().then(({ port }) => {
    console.log(`[kite-server] Multi-client Sync Hub listening on http://0.0.0.0:${port}`);
  });
}
