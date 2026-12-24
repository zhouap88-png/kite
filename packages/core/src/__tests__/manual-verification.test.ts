import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase, RelayOrchestrator } from '../index.js';

describe('P-06 Manual 1-click host verification gate & live preview HTTP probe', () => {
  it('runs .kite/verify.json commands, probes live localhost preview server, and records real VerificationEvidence', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-manual-verify-'));
    execFileSync('git', ['init', '-b', 'main'], { cwd: repo });
    execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'Kite'], { cwd: repo });

    fs.mkdirSync(path.join(repo, '.kite'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, '.kite/verify.json'),
      JSON.stringify({ commands: ['node verify-flag.mjs'] }),
      'utf-8'
    );
    fs.writeFileSync(
      path.join(repo, 'verify-flag.mjs'),
      'import fs from "node:fs"; if (fs.readFileSync("flag.txt","utf-8").trim() !== "GREEN") { console.error("FLAG_NOT_GREEN"); process.exit(1); }\n',
      'utf-8'
    );
    fs.writeFileSync(path.join(repo, 'flag.txt'), 'RED\n', 'utf-8');
    execFileSync('git', ['add', '.'], { cwd: repo });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });

    // Start a real local HTTP preview server
    const previewServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Kite Live Preview</title></head><body><h1>Hello</h1></body></html>');
    });
    await new Promise<void>((resolve) => previewServer.listen(0, '127.0.0.1', resolve));
    const addr = previewServer.address() as { port: number };
    const previewUrl = `http://localhost:${addr.port}/`;

    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'verify-ws', repoPath: repo });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '手动跑门禁测试',
        workflowTier: 'lite',
        autoStartClarify: false,
      });
      db.updateRequirement(req.id, { worktreePath: repo });

      // 1) Fails when flag.txt is RED
      const failed = await orch.runRequirementVerification(req.id, {
        previewUrls: [previewUrl],
      });
      expect(failed.ok).toBe(false);
      expect(failed.configured).toBe(true);
      expect(failed.failedCommand).toBe('node verify-flag.mjs');
      expect(failed.failureOutput).toContain('FLAG_NOT_GREEN');

      // 2) Passes when flag.txt is GREEN and records both gate + live preview HTTP 200 evidence
      fs.writeFileSync(path.join(repo, 'flag.txt'), 'GREEN\n', 'utf-8');
      const passed = await orch.runRequirementVerification(req.id, {
        previewUrls: [previewUrl],
      });
      expect(passed.ok).toBe(true);
      expect(passed.previewChecks).toHaveLength(1);
      expect(passed.previewChecks[0]!.status).toBe(200);
      expect(passed.previewChecks[0]!.title).toBe('Kite Live Preview');

      const evidences = db.listEvidences(req.id);
      expect(evidences.some((e) => e.title.includes('宿主实测通过'))).toBe(true);
      expect(
        evidences.some(
          (e) => e.title.includes('预览端口实测 200') && e.content.includes('Kite Live Preview')
        )
      ).toBe(true);
    } finally {
      await new Promise<void>((resolve) => previewServer.close(() => resolve()));
      db.close();
      fs.rmSync(repo, { recursive: true, force: true });
    }
  }, 20_000);
});
