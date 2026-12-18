import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { buildSystemPrompt, compileRunContext, measurePinnedContextChars } from '../runtime/context-compiler.js';
import { buildRepoMap } from '../runtime/repo-map.js';

const tempDirs: string[] = [];

function createCodeRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u07-repomap-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'src', 'auth'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'billing'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'services'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'src', 'auth', 'jwt-verifier.ts'),
    [
      'export interface JwtClaims { sub: string; exp: number; }',
      'export async function verifyJwtToken(token: string): Promise<JwtClaims> {',
      '  return { sub: token, exp: 0 };',
      '}',
      'export class SessionGuard {}',
    ].join('\n'),
    'utf-8'
  );

  fs.writeFileSync(
    path.join(dir, 'src', 'billing', 'invoice.ts'),
    'export function calculateInvoiceTotal(cents: number) { return cents; }\n',
    'utf-8'
  );

  fs.writeFileSync(
    path.join(dir, 'services', 'worker.py'),
    'class TaskDispatcher:\n    pass\n\ndef run_worker_loop():\n    pass\n',
    'utf-8'
  );

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-07 lightweight Repo Map extraction, relevance ranking, and pinned context sync', () => {
  it('extracts TS and Python symbols, ranks query-relevant files first, and respects maxChars', () => {
    const repo = createCodeRepo();
    const map = buildRepoMap(repo, '修复 verifyJwtToken 过期校验', { maxChars: 1200 });

    expect(map).toContain('## 仓库符号地图 (Repo Map)');
    expect(map).toContain('src/auth/jwt-verifier.ts');
    expect(map).toContain('verifyJwtToken');
    expect(map).toContain('JwtClaims');
    expect(map).toContain('services/worker.py');
    expect(map).toContain('TaskDispatcher');

    // Relevant auth file must appear before unrelated billing file
    expect(map.indexOf('src/auth/jwt-verifier.ts')).toBeLessThan(
      map.indexOf('src/billing/invoice.ts')
    );

    const tightMap = buildRepoMap(repo, 'verifyJwtToken', { maxChars: 180 });
    expect(tightMap.length).toBeLessThanOrEqual(180);
  });

  it('injects Repo Map into buildSystemPrompt and counts it accurately in measurePinnedContextChars', async () => {
    const repo = createCodeRepo();
    const db = await RelayDatabase.open(path.join(repo, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'MapRepo', repoPath: repo });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '修复 SessionGuard 与 verifyJwtToken 逻辑',
      workflowTier: 'lite',
      autoStartClarify: false,
    });

    const detail = orch.getRequirementDetail(req.id);
    const actorsById = new Map(detail.actors.map((a) => [a.id, a]));
    const dev = detail.actors.find((a) => a.id === 'actor_dev')!;
    const compiled = compileRunContext({
      requirement: detail.requirement,
      workspace: ws,
      actor: dev,
      latestSpec: null,
      allMessages: detail.messages,
      actorsById,
      worktreeStatusSummary: 'clean',
      settings: orch.getSettings(),
    });

    const prompt = buildSystemPrompt(compiled);
    expect(prompt).toContain('## 仓库符号地图 (Repo Map)');
    expect(prompt).toContain('verifyJwtToken');
    expect(measurePinnedContextChars(compiled)).toBeGreaterThan(60);

    await orch.interruptAllRunsAndWait();
    db.close();
  });
});
