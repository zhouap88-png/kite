import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RelayDatabase, RelayOrchestrator, type HandoffCardPayload, type HarnessAttestation } from '../index.js';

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
  }, 40_000);
});

describe('verification evidence through local and Hub handoffs', () => {
  const handoff = {
    toRole: 'reviewer' as const, toStage: 'verify' as const, summary: 'Ready for review', artifacts: [], openRisks: [],
  };
  const run = { command: 'pnpm test', durationMs: 7, exitCode: 0, outputSnippet: 'ok' };
  const legacy: HarnessAttestation = {
    verifiedByHarness: true, verificationRuns: [run], touchedFiles: ['value.txt'], diffStat: '', attestedAt: 1,
  };
  let repo: string;
  let db: RelayDatabase;
  let orch: RelayOrchestrator;
  let id: string;

  beforeEach(async () => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-handoff-'));
    db = await RelayDatabase.open(null);
    orch = new RelayOrchestrator(db);
    const ws = db.createWorkspace({ name: 'verification', repoPath: repo, defaultBranch: 'main' });
    id = db.createRequirement({
      workspaceId: ws.id, title: 'Verification', workflowTier: 'lite', initialStage: 'build',
    }).id;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(repo, { recursive: true, force: true });
  });

  function pushedBranch() {
    orch.setExecutionLocation('hub');
    orch.recordBranchReport({
      requirementId: id, ownerActorId: 'actor_dev', ownerName: 'Dev', host: 'Mac', branchName: 'req/test',
      baseCommit: 'base', localHead: 'head', remoteHead: 'head', unpushedCount: 0, dirtyCount: 0,
      merged: false, diffStat: '', diff: '',
    });
  }

  function card() {
    return db.listMessages(id).find((m) => m.msgType === 'handoff_card')?.payload as HandoffCardPayload;
  }

  const windows = process.platform === 'win32';
  const longCommand = windows ? 'node -e "setTimeout(() => {}, 30000)"' : 'exec sleep 3';
  it.each([
    // cmd.exe reports a numeric process status where a POSIX shell can receive a signal.
    windows ? ['exit /b -1073741819', 0xc0000005] as const : ['kill -TERM $$', null] as const,
    [longCommand, null],
    ['exit 1', 1],
    ['exit 7', 7],
  ] as const)('blocks %s and reports only an observed exit code', async (command, exitCode) => {
    fs.mkdirSync(path.join(repo, '.kite'));
    fs.writeFileSync(path.join(repo, '.kite/verify.json'), JSON.stringify({
      commands: ['exit 0', command],
      timeoutMs: command === longCommand ? (windows ? 2500 : 250) : 5000,
    }));
    const blocked = await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff);
    expect(blocked).toMatchObject({ ok: false, gateBlocked: true, failedCommand: command });
    if (exitCode === null) expect(blocked).not.toHaveProperty('failedExitCode');
    else expect(blocked.failedExitCode).toBe(exitCode);
    expect(db.getRequirement(id)?.stage).toBe('build');
    expect(card()).toBeUndefined();
    expect(db.listEvidences(id)).toEqual([]);
    const manual = await orch.runRequirementVerification(id, { previewUrls: [] });
    expect(manual).toMatchObject({
      ok: false, failedCommand: command, runs: [{ exitCode: 0 }, { command, exitCode }],
    });
  }, 30_000);

  it.each([
    ['unverified', '未验证'],
    ['invalid_config', '配置错误'],
  ])('allows %s handoffs without successful evidence, including after a manual check', async (status, label) => {
    if (status === 'invalid_config') {
      fs.mkdirSync(path.join(repo, '.kite'));
      fs.writeFileSync(path.join(repo, '.kite/verify.json'), '{');
    }
    const manual = await orch.runRequirementVerification(id);
    expect(manual).toMatchObject({ ok: false, configured: false, runs: [] });
    expect(manual.message).toContain(label);
    expect(manual.message).toContain('.kite/verify.json');
    expect(await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff)).toMatchObject({ ok: true });
    expect(db.getRequirement(id)?.stage).toBe('verify');
    expect(card().harnessAttestation).toMatchObject({
      verificationStatus: status, verifiedByHarness: false, verificationRuns: [],
    });
    expect(db.listEvidences(id)).toHaveLength(0);
  });

  it.each([
    { ...legacy, verificationRuns: [] },
    { ...legacy, verifiedByHarness: false },
    { ...legacy, verificationRuns: [{ ...run, command: ' ' }] },
    { ...legacy, verificationStatus: 'invalid_config' as const },
  ])('normalizes unverified remote reports without creating evidence %#', async (remoteAttestation) => {
    pushedBranch();
    expect(await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff, { remoteAttestation })).toMatchObject({ ok: true });
    expect(card().harnessAttestation?.verifiedByHarness).toBe(false);
    expect(card().artifacts).toContain('value.txt');
    expect(db.listEvidences(id)).toHaveLength(0);
  });

  it.each(['failed', undefined] as const)('blocks a remote interruption with status %s', async (verificationStatus) => {
    pushedBranch();
    const remoteAttestation: HarnessAttestation = {
      ...legacy, verifiedByHarness: false, verificationStatus,
      verificationRuns: [{ ...run, exitCode: null }],
    };
    const result = await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff, { remoteAttestation });
    expect(result).toMatchObject({ ok: false, gateBlocked: true, failedCommand: run.command });
    expect(result).not.toHaveProperty('failedExitCode');
    expect(card()).toBeUndefined();
    expect(db.listEvidences(id)).toEqual([]);
  });

  it('prevents failed remote checks from creating a handoff or positive evidence', async () => {
    pushedBranch();
    const remoteAttestation = { ...legacy, verificationRuns: [run, { ...run, exitCode: 8 }] };
    expect(await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff, { remoteAttestation })).toMatchObject({
      ok: false, gateBlocked: true, failedCommand: run.command, failedExitCode: 8,
    });
    expect(db.getRequirement(id)?.stage).toBe('build');
    expect(card()).toBeUndefined();
    expect(db.listEvidences(id)).toHaveLength(0);
  });

  it('keeps only recorded values when a legacy report omits its optional display details', async () => {
    pushedBranch();
    const remoteAttestation = {
      ...legacy, verificationRuns: [{ command: 'pnpm test', exitCode: 0 }, run],
    } as HarnessAttestation;
    expect(await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff, { remoteAttestation }))
      .toMatchObject({ ok: true });
    expect(db.listEvidences(id)[0]?.content).toBe('$ pnpm test (exit=0)\n\n$ pnpm test (exit=0, 7ms)\nok');
  });

  it('accepts a legacy remote report with successful command evidence', async () => {
    pushedBranch();
    expect(await orch.attemptVerifiedHandoff(id, 'actor_dev', handoff, { remoteAttestation: legacy }))
      .toMatchObject({ ok: true });
    expect(card().harnessAttestation?.verifiedByHarness).toBe(true);
    expect(db.listEvidences(id)).toMatchObject([{ title: '[Dev 本机实测通过] pnpm test' }]);
  });
});
