import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import {
  detectDefaultDevCommand,
  extractPreviewUrls,
} from '../runtime/background-sessions.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('U-12 background dev-server preview detection & orchestrator lifecycle', () => {
  it('strips ANSI escape codes to extract localhost preview URLs and normalizes 0.0.0.0 to localhost', () => {
    const viteLog =
      '  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m\n  Network: http://0.0.0.0:5173/';
    const urls = extractPreviewUrls(viteLog);
    expect(urls).toContain('http://localhost:5173/');
    expect(urls.some((u) => u.includes('0.0.0.0'))).toBe(false);
  });

  it('detects package manager + dev script from package.json and lockfile', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u12-pkg-'));
    tempDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { dev: 'vite', build: 'tsc' } }),
      'utf-8'
    );
    fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n', 'utf-8');
    expect(detectDefaultDevCommand(dir)).toBe('pnpm dev');
  });

  it('manages start, read (with previewUrls), list, and stop via RelayOrchestrator while blocking dangerous commands', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-u12-orch-'));
    tempDirs.push(dir);
    const db = await RelayDatabase.open(path.join(dir, 'test.sqlite'));
    const orch = new RelayOrchestrator(db);
    const ws = await orch.createWorkspace({ name: 'PreviewRepo', repoPath: dir });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '预览服务测试',
      workflowTier: 'lite',
      autoStartClarify: false,
    });

    expect(() => orch.startRequirementBgSession(req.id, 'rm -rf /')).toThrow();

    const started = orch.startRequirementBgSession(
      req.id,
      'node -e "console.log(\'ready at http://127.0.0.1:4321/\'); setTimeout(() => {}, 5000)"'
    );
    expect(started.status).toBe('running');

    let foundUrl = false;
    for (let i = 0; i < 40; i++) {
      const snap = orch.readRequirementBgSession(started.sessionId);
      if (snap.previewUrls?.includes('http://127.0.0.1:4321/')) {
        foundUrl = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(foundUrl).toBe(true);

    const list = orch.listRequirementBgSessions(req.id);
    expect(list.some((s) => s.sessionId === started.sessionId)).toBe(true);

    const stopped = orch.stopRequirementBgSession(started.sessionId);
    expect(stopped.ok).toBe(true);
    expect(stopped.info?.status).toBe('stopped');

    await orch.interruptAllRunsAndWait();
    db.close();
  });
});
