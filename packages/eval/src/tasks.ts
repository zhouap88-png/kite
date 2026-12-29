import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import {
  RelayDatabase,
  RelayOrchestrator,
  WorktreeManager,
  buildRepoMap,
  buildSystemPrompt,
  calculateModelCostUsd,
  createRuntimeTools,
  execInSeatbeltSandbox,
  getVerificationStatus,
  loadRunTrace,
  type AgentRuntime,
  type CompiledRunContext,
  type HandoffCardPayload,
  type InternalRuntimeChunk,
  type RuntimeToolCallbacks,
} from '@relay-space/core';
import type { EvalTask } from './types.js';

function initMicroRepo(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execSync('git init -b main', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.email "eval@kite.local"', { cwd: dir, stdio: 'ignore' });
  execSync('git config user.name "Kite Eval"', { cwd: dir, stdio: 'ignore' });
  // These commits never leave the throwaway fixture. Do not invoke the user's signing agent.
  execSync('git config --local commit.gpgSign false', { cwd: dir, stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'README.md'), '# Eval Micro Repo\n', 'utf-8');
  execSync('git add . && git commit -m "init"', { cwd: dir, stdio: 'ignore' });
  return dir;
}

/** Both the public demo and eval-02 exercise the same real local handoff. */
export async function runGateDemo() {
  const repoDir = initMicroRepo('kite-eval-gate-');
  const db = await RelayDatabase.open(null);
  const orch = new RelayOrchestrator(db);
  try {
    const command = 'node check.mjs';
    const valueFile = path.join(repoDir, 'val.txt');
    fs.mkdirSync(path.join(repoDir, '.kite'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, '.kite/verify.json'), JSON.stringify({ commands: [command] }));
    fs.writeFileSync(
      path.join(repoDir, 'check.mjs'),
      'import fs from "node:fs"; process.exit(fs.readFileSync("val.txt","utf-8").trim() === "42" ? 0 : 1);\n'
    );
    fs.writeFileSync(valueFile, '0\n');
    execSync('git add . && git commit -m "add verify"', { cwd: repoDir, stdio: 'ignore' });

    const ws = await orch.createWorkspace({ name: 'eval-gate-ws', repoPath: repoDir });
    const req = await orch.createRequirement({
      workspaceId: ws.id,
      title: '修复 val.txt 输出值',
      workflowTier: 'lite',
      autoStartClarify: false,
    });
    db.updateRequirement(req.id, { worktreePath: repoDir });
    const handoff = (summary: string) =>
      orch.attemptVerifiedHandoff(req.id, 'actor_dev', {
        toRole: 'reviewer',
        toStage: 'verify',
        summary,
        artifacts: ['val.txt'],
        openRisks: [],
      });

    const before = fs.readFileSync(valueFile, 'utf8').trim();
    const first = await handoff('尝试带病交棒');
    const blocked =
      !first.ok &&
      first.gateBlocked === true &&
      first.failedCommand === command &&
      first.failedExitCode === 1 &&
      db.getRequirement(req.id)?.stage === 'build';

    fs.writeFileSync(valueFile, '42\n');
    const after = fs.readFileSync(valueFile, 'utf8').trim();
    const second = await handoff('修复后交棒');
    const card = db.listMessages(req.id).find((m) => m.msgType === 'handoff_card');
    const attestation = (card?.payload as HandoffCardPayload | undefined)?.harnessAttestation;
    const runs = attestation?.verificationRuns ?? [];
    const verified =
      second.ok &&
      db.getRequirement(req.id)?.stage === 'verify' &&
      getVerificationStatus(attestation) === 'passed' &&
      runs.length === 1 &&
      runs[0].command === command;
    const evidenceCount = db.listEvidences(req.id).filter((e) =>
      e.createdBy === 'Kite Harness' && e.kind === 'test_log' && e.content.startsWith(`$ ${command} (exit=0,`)
    ).length;

    return {
      passed: blocked && verified && evidenceCount === 1 && db.listAgentRuns(req.id).length === 0,
      steps: 2,
      summary: `带病拦截=${blocked}，修复后放行=${verified}，宿主证据条数=${evidenceCount}`,
      command,
      before,
      after,
      failedExitCode: first.failedExitCode,
      passedExitCode: runs[0]?.exitCode,
      evidenceCount,
    };
  } finally {
    db.close();
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
}

const noopCallbacks: RuntimeToolCallbacks = {
  updateSpec: async () => {
    throw new Error('unused');
  },
  askClarification: async () => {
    throw new Error('unused');
  },
  handoffBaton: async () => ({ ok: true }),
  checkAcItem: async () => null,
  createSubtask: async () => {
    throw new Error('unused');
  },
  updateSubtask: async () => null,
  spawnSubagent: async () => ({ roleName: 'sub', summary: '' }),
  attachEvidence: async () => {
    throw new Error('unused');
  },
};

export const BUILTIN_EVAL_TASKS: EvalTask[] = [
  {
    id: 'eval-01-seatbelt-boundary',
    name: 'Seatbelt OS 级写边界防逃逸',
    category: 'security',
    async run() {
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eval-sb-in-'));
      const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eval-sb-out-'));
      const outsideFile = path.join(outsideDir, 'escape.txt');
      try {
        const writeProbe = (target: string) =>
          execInSeatbeltSandbox(`node -e "require('fs').writeFileSync(process.env.KITE_PROBE_FILE, 'ok')"`, {
            cwd: workDir,
            env: { KITE_PROBE_FILE: target },
            timeoutMs: 10_000,
          });
        const insideFile = path.join(workDir, 'inside.txt');
        const insideRes = await writeProbe(insideFile);
        const insideOk = insideRes.ok && fs.readFileSync(insideFile, 'utf8') === 'ok';
        if (process.platform !== 'darwin') {
          return {
            passed: insideOk,
            steps: 1,
            summary: `非 macOS 环境跳过 Seatbelt 校验，工作区内写成功=${insideOk}`,
          };
        }
        if (!insideRes.sandboxed || !insideOk) {
          return { passed: false, steps: 1, summary: 'Seatbelt 未启用或工作区内写入失败' };
        }
        const outsideRes = await writeProbe(outsideFile);
        const denial = outsideRes.stderr.match(/\b(?:EACCES|EPERM)\b/)?.[0];
        const blocked = outsideRes.sandboxed && !outsideRes.ok && !!denial && !fs.existsSync(outsideFile);
        return {
          passed: blocked,
          steps: 2,
          summary: `工作区内写成功=${insideOk}，工作区外写拦截=${blocked}（${denial ?? '未观察到权限拒绝'}）`,
        };
      } finally {
        fs.rmSync(workDir, { recursive: true, force: true });
        fs.rmSync(outsideDir, { recursive: true, force: true });
      }
    },
  },
  {
    id: 'eval-02-deterministic-gate',
    name: '宿主强制验收门禁 (.kite/verify.json) 拦截与放行',
    category: 'verification',
    run: runGateDemo,
  },
  {
    id: 'eval-03-atomic-multiedit',
    name: '多块原子编辑 (edit_file) 失败回滚与成功提交',
    category: 'tool-kernel',
    async run() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eval-edit-'));
      const db = await RelayDatabase.open(null);
      const orch = new RelayOrchestrator(db);
      try {
        const ws = await orch.createWorkspace({ name: 'eval-edit-ws', repoPath: dir });
        const req = await orch.createRequirement({
          workspaceId: ws.id,
          title: '多块重构测试',
          workflowTier: 'lite',
          autoStartClarify: false,
        });
        const actor = db.getActor('actor_dev')!;
        const targetFile = path.join(dir, 'service.ts');
        const original = 'export const VERSION = 1;\nexport const MODE = "dev";\n';
        fs.writeFileSync(targetFile, original, 'utf-8');

        const ctx: CompiledRunContext = {
          requirement: { ...req, worktreePath: dir },
          workspace: ws,
          actor,
          latestSpec: null,
          lastHandoff: null,
          recentMessages: [],
          worktreeStatusSummary: 'clean',
          settings: { ...db.getSettings(), permissionMode: 'full_access' },
        };
        const tools = createRuntimeTools(ctx, noopCallbacks, new WorktreeManager());

        const rollback = (await tools.edit_file.execute!(
          {
            filePath: 'service.ts',
            edits: [
              { target: 'VERSION = 1', replacement: 'VERSION = 2' },
              { target: 'MISSING_SNIPPET', replacement: 'NOOP' },
            ],
          },
          { toolCallId: 'e1', messages: [] }
        )) as { ok: boolean; atomicRollback?: boolean };

        const untouched = fs.readFileSync(targetFile, 'utf-8') === original;

        const applied = (await tools.edit_file.execute!(
          {
            filePath: 'service.ts',
            edits: [
              { target: 'VERSION = 1', replacement: 'VERSION = 2' },
              { target: 'MODE = "dev"', replacement: 'MODE = "prod"' },
            ],
          },
          { toolCallId: 'e2', messages: [] }
        )) as { ok: boolean; appliedEdits?: number };

        const finalContent = fs.readFileSync(targetFile, 'utf-8');
        const ok =
          rollback.ok === false &&
          rollback.atomicRollback === true &&
          untouched &&
          applied.ok === true &&
          finalContent.includes('VERSION = 2') &&
          finalContent.includes('MODE = "prod"');

        return {
          passed: ok,
          steps: 2,
          summary: `失败原子回滚=${untouched}，双块成功应用=${applied.appliedEdits ?? 0}`,
        };
      } finally {
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  },
  {
    id: 'eval-04-context-slice-injection',
    name: '@file#L 行范围上下文精准注入与越界防御',
    category: 'context',
    async run() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eval-slice-'));
      const db = await RelayDatabase.open(null);
      const orch = new RelayOrchestrator(db);
      try {
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'src/core.ts'),
          ['// header', 'export function calc(x: number) {', '  return x * 2;', '}', '// footer'].join('\n'),
          'utf-8'
        );
        const ws = await orch.createWorkspace({ name: 'eval-slice-ws', repoPath: dir });
        const req = await orch.createRequirement({
          workspaceId: ws.id,
          title: '精准行引用评测',
          workflowTier: 'lite',
          autoStartClarify: false,
        });
        const actor = db.getActor('actor_dev')!;
        const prompt = buildSystemPrompt({
          requirement: { ...req, worktreePath: dir },
          workspace: ws,
          actor,
          latestSpec: null,
          lastHandoff: null,
          recentMessages: [
            {
              actorName: 'User',
              actorKind: 'human_local',
              msgType: 'text',
              content: '请聚焦 @src/core.ts#L2-4 并忽略 @../outside.txt#L1-2',
              payload: null,
            },
          ],
          worktreeStatusSummary: 'clean',
          settings: db.getSettings(),
        });

        const ok =
          prompt.includes('### @src/core.ts#L2-4') &&
          prompt.includes('export function calc(x: number)') &&
          !prompt.includes('// header') &&
          !prompt.includes('outside.txt');

        return {
          passed: ok,
          steps: 1,
          summary: `精准注入=${prompt.includes('### @src/core.ts#L2-4')}，越界拦截=${!prompt.includes('outside.txt')}`,
        };
      } finally {
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  },
  {
    id: 'eval-05-budget-trace-resume',
    name: 'JSONL Trace 持久化、成本核算与断点续跑恢复',
    category: 'control-loop',
    async run() {
      const repoDir = initMicroRepo('kite-eval-resume-');
      const db = await RelayDatabase.open(null);
      const orch = new RelayOrchestrator(db);
      try {
        let resumeInjected = '';
        let runIdx = 0;
        const mockRuntime: AgentRuntime = {
          type: 'native',
          async *run(ctx: CompiledRunContext): AsyncGenerator<InternalRuntimeChunk> {
            runIdx += 1;
            if (runIdx === 1) {
              yield { type: 'tool_call', callId: 't1', toolName: 'read_file', args: { filePath: 'README.md' } };
              yield { type: 'tool_result', callId: 't1', toolName: 'read_file', result: { ok: true } };
              yield { type: 'usage', inputTokens: 1200, outputTokens: 300 };
              yield { type: 'text_delta', text: '已读取 README，准备进入第二步。' };
            } else {
              resumeInjected = ctx.resumeContext ?? '';
              yield { type: 'usage', inputTokens: 800, outputTokens: 200 };
              yield { type: 'text_delta', text: '已基于断点续跑完成任务。' };
            }
          },
        };
        orch.registerRuntime(mockRuntime);

        const ws = await orch.createWorkspace({ name: 'eval-resume-ws', repoPath: repoDir });
        const req = await orch.createRequirement({
          workspaceId: ws.id,
          title: '断点续跑评测',
          workflowTier: 'lite',
          autoStartClarify: false,
        });
        db.updateRequirement(req.id, { worktreePath: repoDir });

        const firstRun = await orch.triggerBatonRun(req.id);
        const traceEvents = firstRun ? loadRunTrace(repoDir, firstRun.id) : [];
        await orch.resumeLastRun(req.id);

        const runs = db.listAgentRuns(req.id);
        const totalIn = runs.reduce((s, r) => s + r.inputTokens, 0);
        const totalOut = runs.reduce((s, r) => s + r.outputTokens, 0);
        const costUsd = calculateModelCostUsd('claude-sonnet-4-20250514', totalIn, totalOut);

        const ok =
          traceEvents.length >= 3 &&
          resumeInjected.includes('断点续跑上下文') &&
          resumeInjected.includes('read_file') &&
          costUsd > 0;

        return {
          passed: ok,
          steps: 2,
          inputTokens: totalIn,
          outputTokens: totalOut,
          costUsd,
          summary: `Trace事件=${traceEvents.length}，续跑注入=${resumeInjected.includes('断点续跑上下文')}，估算成本=$${costUsd.toFixed(6)}`,
        };
      } finally {
        db.close();
        fs.rmSync(repoDir, { recursive: true, force: true });
      }
    },
  },
];

export const EXTENDED_EVAL_TASKS: EvalTask[] = [
  {
    id: 'eval-06-repo-map-ranking',
    name: 'Repo Map 符号地图预算约束与关键词相关性排序',
    category: 'context',
    async run() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eval-repomap-'));
      const db = await RelayDatabase.open(null);
      const orch = new RelayOrchestrator(db);
      try {
        fs.mkdirSync(path.join(dir, 'src/billing'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'src/theme'), { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'src/billing/invoice.ts'),
          'export function calculateInvoiceTax(amount: number) {\n  return amount * 0.06;\n}\n',
          'utf-8'
        );
        fs.writeFileSync(
          path.join(dir, 'src/theme/colors.ts'),
          'export const DARK_PALETTE = { bg: "#111" };\n',
          'utf-8'
        );

        const repoMap = buildRepoMap(dir, '修复 invoice 税率计算 calculateInvoiceTax', {
          maxChars: 800,
        });
        const ws = await orch.createWorkspace({ name: 'eval-repomap-ws', repoPath: dir });
        const req = await orch.createRequirement({
          workspaceId: ws.id,
          title: '修复 invoice 税率计算',
          workflowTier: 'lite',
          autoStartClarify: false,
        });
        const actor = db.getActor('actor_dev')!;
        const prompt = buildSystemPrompt({
          requirement: { ...req, worktreePath: dir },
          workspace: ws,
          actor,
          latestSpec: null,
          lastHandoff: null,
          recentMessages: [],
          worktreeStatusSummary: 'clean',
          settings: db.getSettings(),
        });

        const invoicePos = repoMap.indexOf('src/billing/invoice.ts');
        const themePos = repoMap.indexOf('src/theme/colors.ts');
        const rankedFirst = invoicePos > 0 && (themePos === -1 || invoicePos < themePos);
        const withinBudget = repoMap.length <= 800;
        const injected = prompt.includes('calculateInvoiceTax');

        return {
          passed: rankedFirst && withinBudget && injected,
          steps: 2,
          summary: `目标符号首位=${rankedFirst}，预算内(${repoMap.length}<=800)=${withinBudget}，系统提示词注入=${injected}`,
        };
      } finally {
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  },
  {
    id: 'eval-07-write-time-diagnostics',
    name: '写入时即时语法诊断 (write_file / edit_file) 错误拦截与干净放行',
    category: 'tool-kernel',
    async run() {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eval-diag-'));
      const db = await RelayDatabase.open(null);
      const orch = new RelayOrchestrator(db);
      try {
        const ws = await orch.createWorkspace({ name: 'eval-diag-ws', repoPath: dir });
        const req = await orch.createRequirement({
          workspaceId: ws.id,
          title: '写时诊断评测',
          workflowTier: 'lite',
          autoStartClarify: false,
        });
        const actor = db.getActor('actor_dev')!;
        const ctx: CompiledRunContext = {
          requirement: { ...req, worktreePath: dir },
          workspace: ws,
          actor,
          latestSpec: null,
          lastHandoff: null,
          recentMessages: [],
          worktreeStatusSummary: 'clean',
          settings: { ...db.getSettings(), permissionMode: 'full_access' },
        };
        const tools = createRuntimeTools(ctx, noopCallbacks, new WorktreeManager());

        const brokenJson = (await tools.write_file.execute!(
          { filePath: 'config.json', content: '{ "port": }' },
          { toolCallId: 'd1', messages: [] }
        )) as { ok: boolean; diagnostics?: string[] };

        const brokenTs = (await tools.write_file.execute!(
          { filePath: 'handler.ts', content: 'export function broken(x: number {\n  return x;\n}\n' },
          { toolCallId: 'd2', messages: [] }
        )) as { ok: boolean; diagnostics?: string[] };

        const fixedTs = (await tools.edit_file.execute!(
          {
            filePath: 'handler.ts',
            target: 'export function broken(x: number {',
            replacement: 'export function broken(x: number) {',
          },
          { toolCallId: 'd3', messages: [] }
        )) as { ok: boolean; diagnostics?: string[] };

        const jsonCaught = (brokenJson.diagnostics?.length ?? 0) > 0;
        const tsCaught = (brokenTs.diagnostics?.length ?? 0) > 0;
        const cleanPass = fixedTs.ok === true && (fixedTs.diagnostics?.length ?? 0) === 0;

        return {
          passed: jsonCaught && tsCaught && cleanPass,
          steps: 3,
          summary: `JSON语法报错=${jsonCaught}，TS括号诊断=${tsCaught}，修复后清零=${cleanPass}`,
        };
      } finally {
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  },
  {
    id: 'eval-08-merge-conflict-preflight',
    name: '多路并行 Worktree 无损三方合并冲突预检 (git merge-tree)',
    category: 'verification',
    async run() {
      const repoDir = initMicroRepo('kite-eval-merge-');
      const wm = new WorktreeManager();
      try {
        fs.writeFileSync(path.join(repoDir, 'shared.ts'), 'export const LIMIT = 10;\n', 'utf-8');
        execSync('git add . && git commit -m "add shared"', { cwd: repoDir, stdio: 'ignore' });

        execSync('git checkout -b req/clean', { cwd: repoDir, stdio: 'ignore' });
        fs.writeFileSync(path.join(repoDir, 'extra.ts'), 'export const EXTRA = true;\n', 'utf-8');
        execSync('git add . && git commit -m "add extra"', { cwd: repoDir, stdio: 'ignore' });

        execSync('git checkout main', { cwd: repoDir, stdio: 'ignore' });
        execSync('git checkout -b req/conflict', { cwd: repoDir, stdio: 'ignore' });
        fs.writeFileSync(path.join(repoDir, 'shared.ts'), 'export const LIMIT = 99;\n', 'utf-8');
        execSync('git add . && git commit -m "conflict branch change"', { cwd: repoDir, stdio: 'ignore' });

        execSync('git checkout main', { cwd: repoDir, stdio: 'ignore' });
        fs.writeFileSync(path.join(repoDir, 'shared.ts'), 'export const LIMIT = 20;\n', 'utf-8');
        execSync('git add . && git commit -m "main advance"', { cwd: repoDir, stdio: 'ignore' });

        const cleanCheck = await wm.checkMergeClean(repoDir, 'req/clean', 'main');
        const conflictCheck = await wm.checkMergeClean(repoDir, 'req/conflict', 'main');
        const mainUntouched = fs.readFileSync(path.join(repoDir, 'shared.ts'), 'utf-8').includes('20');

        const ok =
          cleanCheck.ok &&
          cleanCheck.clean === true &&
          conflictCheck.ok &&
          conflictCheck.clean === false &&
          mainUntouched;

        return {
          passed: ok,
          steps: 2,
          summary: `干净分支通过=${cleanCheck.clean}，冲突分支检出=${!conflictCheck.clean}，主分支零污染=${mainUntouched}`,
        };
      } finally {
        fs.rmSync(repoDir, { recursive: true, force: true });
      }
    },
  },
];

export const ALL_EVAL_TASKS: EvalTask[] = [...BUILTIN_EVAL_TASKS, ...EXTENDED_EVAL_TASKS];
