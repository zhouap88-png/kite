import type {
  AcStatus,
  ClarificationQuestion,
  EvidenceKind,
  HarnessAttestation,
  InternalRuntimeChunk,
  Message,
  RemoteRunEvent,
  RemoteToolName,
  RequirementSpec,
  RequirementStage,
  RoleKey,
  RuntimeToolCallbacks,
  VerificationEvidence,
  AcItem,
} from '../types.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import { runHarnessVerificationGate } from './harness-gate.js';

export type HubRequest = <T>(method: 'POST' | 'PUT', endpoint: string, body: unknown) => Promise<T>;

export interface RemoteDispatchBridgeOptions {
  requirementId: string;
  dispatchId: string;
  /** Stage when the dispatch was sent; build → verify/done runs the local verification gate first. */
  stage: RequirementStage;
  host: string;
  request: HubRequest;
  /** Present when this run writes code in a requirement worktree on this machine. */
  code: { repoRoot: string; workDir: string; branchName: string; defaultBranch: string } | null;
  isClosedError: (err: unknown) => boolean;
  /** Called once when the Hub says the dispatch was cancelled or already finished. */
  onClosed: () => void;
  worktreeManager?: WorktreeManager;
  flushIntervalMs?: number;
  requestToolApproval?: RuntimeToolCallbacks['requestToolApproval'];
}

/** Tools a forwarded run may use: everything the Hub can record for it, plus local code work. */
export const FORWARDED_RUN_EXCLUDED_TOOLS: readonly string[] = ['mcp', 'create_subtask', 'update_subtask', 'spawn_subagent'];

/**
 * Wires a run on the owner's machine to the Hub: Hub-record tools are applied on the Hub,
 * the run trace streams there, and handoff pushes the requirement branch first.
 */
export function createRemoteDispatchBridge(opts: RemoteDispatchBridgeOptions) {
  const base = `/api/requirements/${encodeURIComponent(opts.requirementId)}`;
  const wm = opts.worktreeManager ?? new WorktreeManager();
  let buffer: RemoteRunEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let closed = false;

  const markClosed = () => {
    if (closed) return;
    closed = true;
    buffer = [];
    if (timer) clearTimeout(timer);
    timer = null;
    opts.onClosed();
  };

  const flush = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (closed || buffer.length === 0) return chain;
    const events = buffer;
    buffer = [];
    chain = chain.then(async () => {
      if (closed) return;
      try {
        await opts.request('POST', `${base}/remote-events`, { dispatchId: opts.dispatchId, events });
      } catch (err) {
        if (opts.isClosedError(err)) markClosed();
      }
    });
    return chain;
  };

  const forward = (chunk: InternalRuntimeChunk) => {
    if (closed || chunk.type === 'usage') return;
    const last = buffer[buffer.length - 1];
    if (chunk.type === 'text_delta' && last?.type === 'text_delta') {
      last.text += chunk.text;
    } else {
      buffer.push(chunk);
    }
    if (!timer) timer = setTimeout(() => void flush(), opts.flushIntervalMs ?? 400);
  };

  const tool = async <T>(toolName: RemoteToolName, args: unknown): Promise<T> => {
    await flush();
    if (closed) throw new Error('这次派发已结束，Hub 不再接收本机的结果');
    try {
      const res = await opts.request<{ result: T }>('POST', `${base}/remote-tool`, {
        dispatchId: opts.dispatchId,
        toolName,
        args,
      });
      return res.result;
    } catch (err) {
      if (opts.isClosedError(err)) markClosed();
      throw err;
    }
  };

  const uploadBranchReport = async (): Promise<boolean> => {
    if (!opts.code || closed) return false;
    try {
      const report = await wm.collectBranchReport(opts.code.workDir, opts.code.branchName, opts.code.defaultBranch);
      await opts.request('PUT', `${base}/branch-report`, {
        branchName: opts.code.branchName,
        host: opts.host,
        ...report,
      });
      return true;
    } catch {
      return false;
    }
  };

  const callbacks: RuntimeToolCallbacks = {
    updateSpec: (input: { contentMd: string; acChecklist: AcItem[]; changeSummary: string }) =>
      tool<RequirementSpec>('update_spec', input),
    askClarification: (input: { title: string; questions: ClarificationQuestion[] }) =>
      tool<Message>('ask_clarification', input),
    checkAcItem: (input: { acId: string; status: AcStatus; evidence: string }) =>
      tool<RequirementSpec | null>('check_ac_item', input),
    attachEvidence: (input: { acId: string; kind: EvidenceKind; title: string; content: string }) =>
      tool<VerificationEvidence>('attach_evidence', input),
    handoffBaton: async (input: {
      toRole: RoleKey;
      toStage: RequirementStage;
      summary: string;
      artifacts: string[];
      openRisks: string[];
    }) => {
      let harnessAttestation: HarnessAttestation | undefined;
      if (opts.code) {
        if (opts.stage === 'build' && (input.toStage === 'verify' || input.toStage === 'done')) {
          const gate = await runHarnessVerificationGate(opts.code.repoRoot, opts.code.workDir, opts.requirementId, 'dev');
          if (!gate.passed) {
            return {
              ok: false,
              gateBlocked: true,
              failedCommand: gate.failedCommand,
              output: `本机验收门禁未通过（命令: ${gate.failedCommand}）。请先修复以下真实报错后再交棒：\n${gate.failureOutput ?? ''}`,
            };
          }
          harnessAttestation = gate.attestation;
        }
        const subject = input.summary.split('\n')[0].slice(0, 72) || '交棒';
        const pushed = await wm.commitAndPush(opts.code.workDir, opts.code.branchName, `${opts.requirementId}: ${subject}`);
        if (!pushed.ok) {
          await uploadBranchReport();
          return {
            ok: false,
            gateBlocked: true,
            output: `交棒前推送需求分支 ${opts.code.branchName} 失败，交棒没有发生：${pushed.reason}\n请在本机处理（例如先合入远程分支的新提交）后再交棒。`,
          };
        }
        await uploadBranchReport();
      }
      return tool('handoff_baton', { ...input, ...(harnessAttestation ? { harnessAttestation } : {}) });
    },
    createSubtask: async () => {
      throw new Error('本机执行不能拆子任务，请在 Kite 群里操作');
    },
    updateSubtask: async () => null,
    spawnSubagent: async () => {
      throw new Error('本机执行不能派生子 agent');
    },
    ...(opts.requestToolApproval ? { requestToolApproval: opts.requestToolApproval } : {}),
  };

  return {
    callbacks,
    forward,
    flush,
    uploadBranchReport,
    isClosed: () => closed,
  };
}
