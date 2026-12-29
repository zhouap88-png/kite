import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';
import { RelayOrchestrator } from '../orchestrator.js';
import { execInSeatbeltSandbox } from '../runtime/seatbelt-sandbox.js';
import { runLifecycleHooks } from '../runtime/hooks-runner.js';
import { runHarnessVerificationGate } from '../runtime/harness-gate.js';
import { createRuntimeTools } from '../runtime/tools.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type { CompiledRunContext, HandoffCardPayload, RuntimeToolCallbacks } from '../types.js';

describe('Harness Phase 1 — Seatbelt Sandbox, Hooks, Deterministic Gate & Plan-First Lock', () => {
  it('enforces macOS Seatbelt OS-level write boundary even against node -e bypasses', async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-sb-work-'));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-sb-out-'));
    fs.mkdirSync(path.join(workDir, '.git', 'hooks'), { recursive: true });

    try {
      // Run identical, known-good code for the allowed and blocked paths.
      const writeProbe = (target: string) =>
        execInSeatbeltSandbox(`node -e "require('fs').writeFileSync(process.env.KITE_PROBE_FILE, 'hello')"`, {
          cwd: workDir,
          env: { KITE_PROBE_FILE: target },
        });
      const okRes = await writeProbe(path.join(workDir, 'allowed.txt'));
      expect(okRes.ok).toBe(true);
      expect(fs.existsSync(path.join(workDir, 'allowed.txt'))).toBe(true);

      if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec')) {
        // 2. Writing to a sibling directory outside workDir via node -e is blocked by XNU kernel
        const outsideTarget = path.join(outsideDir, 'escaped.txt');
        const escRes = await writeProbe(outsideTarget);
        expect(escRes.ok).toBe(false);
        expect(escRes.sandboxed).toBe(true);
        expect(escRes.stderr).toMatch(/\b(?:EPERM|EACCES)\b/);
        expect(fs.existsSync(outsideTarget)).toBe(false);

        // 3. Writing into .git/hooks inside workDir via node -e is ALSO blocked by Seatbelt
        const hookTarget = path.join(workDir, '.git', 'hooks', 'pre-commit');
        const gitRes = await writeProbe(hookTarget);
        expect(gitRes.ok).toBe(false);
        expect(gitRes.sandboxed).toBe(true);
        expect(gitRes.stderr).toMatch(/\b(?:EPERM|EACCES)\b/);
        expect(fs.existsSync(hookTarget)).toBe(false);
      }
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('executes preToolUse and postToolUse lifecycle hooks from .kite/hooks.json', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-hooks-'));
    try {
      fs.mkdirSync(path.join(repoDir, '.kite'), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, '.kite', 'hooks.json'),
        JSON.stringify({
          preToolUse: [
            {
              matcher: 'write_file|edit_file',
              command: `node -e "if ((process.env.KITE_TARGET_FILE || '').includes('frozen.ts')) { console.error('frozen file protected'); process.exit(2); }"`,
            },
          ],
          postToolUse: [
            {
              matcher: 'write_file',
              command: `node -e "require('fs').writeFileSync('hook-ran.flag', process.env.KITE_TOOL_NAME || '')"`,
            },
          ],
        }),
        'utf-8'
      );

      const preBlocked = await runLifecycleHooks({
        repoRoot: repoDir,
        cwd: repoDir,
        event: 'preToolUse',
        toolName: 'write_file',
        targetFile: 'src/frozen.ts',
      });
      expect(preBlocked.allowed).toBe(false);
      expect(preBlocked.output).toContain('frozen file protected');

      const db = await RelayDatabase.open(null);
      const orch = new RelayOrchestrator(db);
      const ws = await orch.createWorkspace({ name: 'hook-ws', repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: 'Hook tool integration',
        autoStartClarify: false,
      });
      const dev = db.listActors().find((a) => a.roleKey === 'dev')!;
      const ctx: CompiledRunContext = {
        requirement: req,
        workspace: ws,
        actor: dev,
        latestSpec: null,
        lastHandoff: null,
        recentMessages: [],
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
      };
      const noopCallbacks = {} as RuntimeToolCallbacks;
      const tools = createRuntimeTools(ctx, noopCallbacks, new WorktreeManager());

      const blockedWrite = await tools.write_file.execute!(
        { filePath: 'src/frozen.ts', content: 'bad' },
        { toolCallId: 'c1', messages: [] }
      );
      expect(blockedWrite).toMatchObject({ ok: false, blockedByHook: true });
      expect(fs.existsSync(path.join(repoDir, 'src', 'frozen.ts'))).toBe(false);

      const okWrite = await tools.write_file.execute!(
        { filePath: 'src/normal.ts', content: 'export const x = 1;\n' },
        { toolCallId: 'c2', messages: [] }
      );
      expect(okWrite).toMatchObject({ ok: true });
      expect(fs.readFileSync(path.join(repoDir, 'hook-ran.flag'), 'utf-8')).toBe('write_file');
      db.close();
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('intercepts handoff_baton when .kite/verify.json fails and attaches host-attested execution state when passing', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-gate-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      execFileSync('git', ['init'], { cwd: repoDir });
      execFileSync('git', ['config', 'user.email', 'test@kite.local'], { cwd: repoDir });
      execFileSync('git', ['config', 'user.name', 'Kite Test'], { cwd: repoDir });
      fs.mkdirSync(path.join(repoDir, '.kite'), { recursive: true });
      fs.writeFileSync(path.join(repoDir, 'check.js'), 'process.exit(1);\n', 'utf-8');
      fs.writeFileSync(
        path.join(repoDir, '.kite', 'verify.json'),
        JSON.stringify({ commands: ['node check.js'] }),
        'utf-8'
      );
      execFileSync('git', ['add', '.'], { cwd: repoDir });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

      // Direct gate runner check
      const failGate = await runHarnessVerificationGate(repoDir, repoDir);
      expect(failGate.passed).toBe(false);
      expect(failGate.failedCommand).toBe('node check.js');

      const ws = await orch.createWorkspace({ name: 'gate-ws', repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: '微调按钮颜色',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      // Attempt handoff while check.js exits 1 -> must be rejected by host harness
      const blocked = await orch.attemptVerifiedHandoff(req.id, 'actor_dev', {
        toRole: 'reviewer',
        toStage: 'verify',
        summary: '口头声称已完成',
        artifacts: [],
        openRisks: [],
      });
      expect(blocked.ok).toBe(false);
      expect(blocked.gateBlocked).toBe(true);
      expect(blocked.failedExitCode).toBe(1);
      expect(db.getRequirement(req.id)?.stage).toBe('build');

      // Fix check.js in the active working directory -> handoff must pass & record host-attested state
      const activeDir = db.getRequirement(req.id)?.worktreePath ?? repoDir;
      fs.writeFileSync(path.join(activeDir, 'check.js'), 'console.log("ALL TESTS GREEN"); process.exit(0);\n', 'utf-8');

      const passed = await orch.attemptVerifiedHandoff(req.id, 'actor_dev', {
        toRole: 'reviewer',
        toStage: 'verify',
        summary: '修复并通过校验',
        artifacts: [],
        openRisks: [],
      });
      expect(passed.ok).toBe(true);
      expect(db.getRequirement(req.id)?.stage).toBe('verify');

      const handoffMsg = db.listMessages(req.id).find((m) => m.msgType === 'handoff_card');
      const payload = handoffMsg?.payload as HandoffCardPayload;
      expect(payload.harnessAttestation?.verifiedByHarness).toBe(true);
      expect(payload.harnessAttestation?.touchedFiles).toContain('check.js');
      expect(payload.harnessAttestation?.verificationRuns[0].exitCode).toBe(0);
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('enforces Plan-First read-only lock until plan gate is approved', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-plan-'));
    const db = await RelayDatabase.open(null);
    const orch = new RelayOrchestrator(db);
    try {
      const ws = await orch.createWorkspace({ name: 'plan-ws', repoPath: repoDir });
      const req = await orch.createRequirement({
        workspaceId: ws.id,
        title: 'Plan-First 读写双态锁测试',
        workflowTier: 'lite',
        autoStartClarify: false,
      });

      orch.setPlanMode(req.id, true);
      expect(orch.isPlanModeActive(req.id)).toBe(true);

      const dev = db.listActors().find((a) => a.roleKey === 'dev')!;
      const ctx: CompiledRunContext = {
        requirement: db.getRequirement(req.id)!,
        workspace: ws,
        actor: dev,
        latestSpec: null,
        lastHandoff: null,
        recentMessages: [],
        worktreeStatusSummary: 'clean',
        settings: db.getSettings(),
        planMode: true,
      };
      const callbacks = {
        submitPlan: async (input: { title: string; planMd: string }) =>
          orch.submitExecutionPlan(req.id, dev.id, input),
      } as unknown as RuntimeToolCallbacks;
      const tools = createRuntimeTools(ctx, callbacks, new WorktreeManager());

      // Write tool blocked while planMode is active
      const writeAttempt = await tools.write_file.execute!(
        { filePath: 'a.ts', content: 'export const a = 1;' },
        { toolCallId: 'p1', messages: [] }
      );
      expect(writeAttempt).toMatchObject({ ok: false, blockedByPlanMode: true });

      // Submitting plan creates a gate_card; approving it unlocks planMode!
      const planGateMsg = await orch.submitExecutionPlan(req.id, dev.id, {
        title: '两步重构计划',
        planMd: '1. 修改接口\n2. 补充测试',
      });
      await orch.resolveGate({
        requirementId: req.id,
        messageId: planGateMsg.id,
        decision: 'approved',
        autoTriggerRun: false,
      });
      expect(orch.isPlanModeActive(req.id)).toBe(false);
    } finally {
      db.close();
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
