import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { RelayDatabase } from './db/database.js';
import { getLatestHandoffCheck, getVerificationStatus, HANDOFF_VERIFICATION_LABELS } from './verification-status.js';
import {
  FeishuChannelBridge,
  parseFeishuInboundEvent,
  type MinimalWebSocket,
} from './channels/channel-adapter.js';
import { compileRunContext } from './runtime/context-compiler.js';
import { probeLocalPreviewUrl, runHarnessVerificationGate } from './runtime/harness-gate.js';
import { calculateModelCostUsd } from './runtime/model-pricing.js';
import { appendRunTraceEvent, buildResumeContextFromTrace } from './runtime/run-trace.js';
import {
  backgroundSessionManager,
  detectDefaultDevCommand,
} from './runtime/background-sessions.js';
import { sharedMcpConnectionPool } from './runtime/mcp-client.js';
import {
  computeEffectiveAllowedTools,
  evaluateCommandPolicy,
  type GroupSenderSecurityMeta,
} from './runtime/tool-policy.js';
import {
  detectInstalledRuntimes,
  ExternalCliRuntime,
  type DetectedRuntimeInfo,
} from './runtime/external-cli-runtime.js';
import { AcpRuntime } from './runtime/acp-runtime.js';
import { NativeRuntime } from './runtime/native-runtime.js';
import {
  auditAcEvidenceReadiness,
  canTransitionStage,
  classifyRequirementIntent,
  classifyTwinIntent,
  matchMentionedActors,
  nextAcId,
  parseMentionedRole,
  parseSlashModeCommand,
  requiresHumanGate,
  sanitizeImageAttachments,
  STAGE_DEFAULT_ROLE,
  STAGE_LABELS,
} from './state-machine/relay-rules.js';
import {
  appendProjectMemory,
  isTransientRuntimeErrorNoise,
  listProjectMemoryHeaders,
} from './runtime/skills-memory.js';
import { createBoundedRunText } from './runtime/run-text-buffer.js';
import { boundToolResult } from './runtime/tool-result-bound.js';
import { WorktreeManager } from './worktree/worktree-manager.js';
import {
  deriveBranchState,
  formatBranchState,
  MODE_LABELS,
  mustRunOnOwnerMachine,
  normalizeRemoteUrl,
  restrictToHubReadOnly,
} from './execution-owner.js';
import type {
  AcItem,
  AcStatus,
  Actor,
  ActorPresence,
  ActorPresenceInfo,
  AgentRun,
  AgentRuntime,
  AppSettings,
  BackgroundSessionInfo,
  BranchReport,
  ClarificationCardPayload,
  ContextBudgetEstimate,
  ClarificationQuestion,
  Cycle,
  CycleStatus,
  DefectSource,
  DerivedWorkflowState,
  ImageAttachment,
  InboxItem,
  InboxItemKind,
  MergePreflightResult,
  DispatchBaseline,
  ExecutedBy,
  EvidenceKind,
  GateCardPayload,
  GitCheckpoint,
  HandoffCardPayload,
  HarnessAttestation,
  HubUser,
  Message,
  Milestone,
  Project,
  ProjectHealth,
  RemoteDispatch,
  RemoteRunEvent,
  RemoteToolName,
  Requirement,
  RequirementPriority,
  RequirementSpec,
  RequirementStage,
  RoleKey,
  RuntimeEvent,
  RuntimeToolCallbacks,
  SourceChannel,
  SpecDiffPayload,
  StandupSummary,
  Subtask,
  SubtaskStatus,
  SubtaskType,
  TaskDispatchEnvelope,
  ToolApprovalCardPayload,
  ToolTracePayload,
  TriageStatus,
  TwinMessagePayload,
  VerificationEvidence,
  WorkflowLogEntry,
  WorkflowTier,
  WorkItemKind,
  Workspace,
} from './types.js';
import { deriveRequirementWorkflow, SUBTASK_STATUS_LABELS } from './state-machine/brigade-workflow.js';

// Defect codes restart per parent (D1, D2…), so they are only meaningful as PARENT/Dn; the stored title already starts with the code.
function defectHeadline(r: Requirement, boldId = false): string {
  const id = boldId ? `**${r.id}**` : r.id;
  if (!r.defectCode) return `${id} ${r.title}`;
  const title = r.title.startsWith(`${r.defectCode} `) ? r.title.slice(r.defectCode.length + 1) : r.title;
  const code = r.parentRequirementId ? `${r.parentRequirementId}/${r.defectCode}` : r.defectCode;
  return `${id} (${code}) ${title}`;
}

// These tools render their own cards, so they get no extra tool_trace message.
const UI_CARD_TOOLS = new Set(['update_spec', 'ask_clarification', 'handoff_baton']);

/** The dispatch was cancelled or already finished; the owner's machine should stop its run. */
export class RemoteDispatchClosedError extends Error {
  constructor(readonly dispatchStatus: string) {
    super(`这次派发已${dispatchStatus === 'cancelled' ? '被取消' : '结束'}，本机请停止执行`);
  }
}

export function deriveQuickChatTitle(rawText: string): string | null {
  const firstMeaningfulLine = rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/@[\w\u4e00-\u9fa5.-]+/g, '')
        .replace(/(?:^|\s)\/[A-Za-z0-9_\u4e00-\u9fa5-]+/g, ' ')
        .replace(/^#+\s*/, '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .find((line) => line.length >= 2);

  if (!firstMeaningfulLine) return null;
  return firstMeaningfulLine.length > 26
    ? `${firstMeaningfulLine.slice(0, 26).trimEnd()}…`
    : firstMeaningfulLine;
}

export class RelayOrchestrator {
  readonly db: RelayDatabase;
  readonly worktreeManager: WorktreeManager;
  private runtimes: Map<string, AgentRuntime> = new Map();
  private emitter = new EventEmitter();
  private activeControllers = new Map<string, AbortController>();
  private inflightRuns = new Set<Promise<AgentRun | null>>();
  private humanPresenceOverrides = new Map<string, ActorPresence>();
  private planModeRequirements = new Set<string>();
  private steerQueues = new Map<string, string[]>();
  private resumeContexts = new Map<string, string>();
  private pendingApprovals = new Map<
    string,
    { requirementId: string; messageId: string; resolve: (approved: boolean) => void }
  >();
  // Per-requirement budget of the most recent compiled run. The renderer cannot read `.kite/*`
  // itself, so this is how the context capsule learns the size of the pinned sections.
  private lastContextBudgets = new Map<string, ContextBudgetEstimate>();
  private executionLocation: 'hub' | 'local' = 'local';
  // Hub mode: the person whose message started the current run owns its AI output.
  private runInitiators = new Map<string, string>();
  private requirementBaselines = new Map<string, DispatchBaseline>();
  private readOnlyMirrorsRoot: string | null = null;
  // Outcome of tools forwarded from an owner's machine, applied when that dispatch reports its result.
  private remoteRunFlags = new Map<string, { waitingHuman: boolean; autoWake: boolean }>();
  private remoteToolArgs = new Map<string, unknown>();
  private remoteTextBuffers = new Map<string, ReturnType<typeof createBoundedRunText>>();
  private remoteFlushedSegments = new Map<
    string,
    { rawPrefix: string; lastMessage: Message }
  >();
  private feishuBridge = new FeishuChannelBridge();

  constructor(db: RelayDatabase, worktreeManager = new WorktreeManager()) {
    this.db = db;
    this.worktreeManager = worktreeManager;
    const native = new NativeRuntime(worktreeManager);
    this.runtimes.set(native.type, native);
    this.runtimes.set('claude_code', new ExternalCliRuntime('claude_code'));
    this.runtimes.set('codex', new ExternalCliRuntime('codex'));
    this.runtimes.set('qoder', new ExternalCliRuntime('qoder'));
    this.runtimes.set('qwen_code', new ExternalCliRuntime('qwen_code'));
    this.runtimes.set('workbuddy', new AcpRuntime('workbuddy'));
    this.runtimes.set('codebuddy', new AcpRuntime('codebuddy'));
    this.runtimes.set('acp', new AcpRuntime('acp'));
    this.recoverInterruptedRuns();
  }

  // A fresh process owns no AbortControllers, so any persisted 'running' state is stale.
  private recoverInterruptedRuns(): void {
    for (const req of this.db.listRequirements()) {
      if (req.status !== 'running') continue;
      for (const run of this.db.listAgentRuns(req.id)) {
        if (run.status === 'running') {
          this.db.finishAgentRun(run.id, { status: 'interrupted', errorMessage: '应用退出时运行被中断' });
        }
      }
      for (const d of this.db.listRemoteDispatches({ requirementId: req.id, status: 'running' })) {
        this.db.updateRemoteDispatch(d.id, { status: 'cancelled' });
      }
      this.db.updateRequirement(req.id, { status: 'blocked' });
      this.db.appendWorkflowLog(req.id, '[运行中断]', '上次运行在应用退出时被中断，请人工确认后重新执棒');
    }
  }

  async detectRuntimes(): Promise<DetectedRuntimeInfo[]> {
    return detectInstalledRuntimes();
  }

  registerRuntime(runtime: AgentRuntime): void {
    this.runtimes.set(runtime.type, runtime);
  }

  hasActiveRun(requirementId: string): boolean {
    for (const key of this.activeControllers.keys()) {
      if (key.startsWith(`${requirementId}:`)) return true;
    }
    return false;
  }

  /** On the Hub, code-writing modes are dispatched to the owner's machine instead of running here. */
  setExecutionLocation(location: 'hub' | 'local'): void {
    this.executionLocation = location;
  }

  /** Where the Hub keeps bare clones it reads code from; without it Hub modes read the workspace folder if present. */
  setReadOnlyMirrorsRoot(dir: string | null): void {
    this.readOnlyMirrorsRoot = dir;
  }

  setActorPresence(actorId: string, presence: ActorPresence): void {
    this.humanPresenceOverrides.set(actorId, presence);
  }

  resolveToolApproval(input: {
    requirementId: string;
    messageId: string;
    decision: 'approved' | 'rejected';
  }): { ok: boolean } {
    const msg = this.db.getMessage(input.messageId);
    if (!msg || msg.requirementId !== input.requirementId || msg.msgType !== 'tool_approval_card') {
      throw new Error(`Tool approval card not found: ${input.messageId}`);
    }
    const payload = msg.payload as ToolApprovalCardPayload | null;
    if (!payload || payload.decision !== 'pending') {
      return { ok: false };
    }
    const updatedPayload: ToolApprovalCardPayload = {
      ...payload,
      decision: input.decision,
      decidedAt: Date.now(),
    };
    this.db.updateMessagePayload(msg.id, updatedPayload);
    const pending = this.pendingApprovals.get(msg.id);
    if (pending) {
      this.pendingApprovals.delete(msg.id);
      pending.resolve(input.decision === 'approved');
    }
    return { ok: true };
  }

  async getActorsPresence(): Promise<ActorPresenceInfo[]> {
    const [actors, runtimes] = await Promise.all([
      Promise.resolve(this.db.listActors()),
      detectInstalledRuntimes(),
    ]);
    const runtimeAvail = new Map(runtimes.map((r) => [r.type, r.available]));
    const busyActorIds = new Set(
      Array.from(this.activeControllers.keys()).map((k) => k.split(':')[1])
    );

    return actors.map((actor) => {
      if (actor.id === 'actor_human_local') {
        return { actorId: actor.id, presence: 'online', reason: '本机在线' };
      }
      if (actor.kind === 'agent') {
        if (busyActorIds.has(actor.id)) {
          return { actorId: actor.id, presence: 'busy', reason: '正在执行任务' };
        }
        const avail = runtimeAvail.get(actor.runtimeType) ?? true;
        return {
          actorId: actor.id,
          presence: avail ? 'online' : 'offline',
          reason: avail ? `${actor.runtimeType} 就绪` : `未检测到 ${actor.runtimeType} CLI`,
        };
      }
      // Real human role (e.g. external PM / teammate)
      const override = this.humanPresenceOverrides.get(actor.id);
      if (override) {
        return {
          actorId: actor.id,
          presence: override,
          reason: override === 'online' ? '客户端在线' : '当前离线',
        };
      }
      const settings = this.db.getSettings();
      const online = Boolean(settings.syncServerUrl);
      return {
        actorId: actor.id,
        presence: online ? 'online' : 'offline',
        reason: online ? '联机在线' : '未连联机服务（将推送离线提醒）',
      };
    });
  }

  onEvent(listener: (event: RuntimeEvent) => void): () => void {
    this.emitter.on('event', listener);
    return () => this.emitter.off('event', listener);
  }

  private emit(event: RuntimeEvent): void {
    this.emitter.emit('event', event);
    if (event.type === 'message_created') {
      void this.projectMessageToExternalIm(event.requirementId, event.message).catch(() => {
        // External IM projection failures must never crash the local orchestrator loop
      });
    }
  }

  async syncFeishuBridge(customWsFactory?: (url: string) => MinimalWebSocket): Promise<void> {
    const settings = this.db.getSettings();
    if (!settings.feishuEnabled) {
      if (this.feishuBridge.isConnected()) {
        await this.feishuBridge.disconnect();
      }
      return;
    }
    this.feishuBridge.configure({
      webhookUrl: settings.feishuWebhookUrl,
      signSecret: settings.feishuSignSecret,
      appId: settings.feishuAppId,
      appSecret: settings.feishuAppSecret,
      connectionMode: settings.feishuConnectionMode ?? 'webhook',
      onInboundPayload: (payload) => this.handleFeishuInboundPayload(payload),
      ...(customWsFactory ? { wsFactory: customWsFactory } : {}),
    });
    if (!this.feishuBridge.isConnected() || (settings.feishuConnectionMode === 'websocket' && !this.feishuBridge.isWebSocketActive())) {
      await this.feishuBridge.connect();
    }
  }

  async handleFeishuInboundPayload(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const parsed = parseFeishuInboundEvent(body);
    if (parsed.kind === 'url_verification') {
      return { challenge: parsed.challenge };
    }
    if (parsed.kind === 'resolve_gate') {
      const req = this.db.getRequirement(parsed.requirementId);
      if (!req) return { ok: false, error: 'requirement_not_found' };
      await this.resolveGate({
        requirementId: parsed.requirementId,
        messageId: parsed.messageId,
        decision: parsed.decision,
        feedback: parsed.feedback,
        autoTriggerRun: true,
      });
      return {
        toast: {
          type: 'success',
          content:
            parsed.decision === 'approved' ? '门控已批准并同步至 Kite' : '已打回修改并同步至 Kite',
        },
      };
    }
    if (parsed.kind === 'im_message') {
      const matchedReq = this.db
        .listRequirements()
        .find((r) => r.feishuChatId === parsed.chatId);
      if (!matchedReq) {
        return { ok: true, matched: false };
      }
      if (
        parsed.externalMsgId &&
        this.db.listMessages(matchedReq.id).some((m) => m.externalMsgId === parsed.externalMsgId)
      ) {
        return { ok: true, deduplicated: true };
      }
      await this.sendHumanMessage({
        requirementId: matchedReq.id,
        content: parsed.text,
        sourceChannel: 'feishu',
        externalMsgId: parsed.externalMsgId || null,
        senderMeta: {
          feishuChatType: parsed.chatType,
          feishuOpenId: parsed.senderOpenId,
          // P2P 1-on-1 DM with bot is owner-scoped; shared group chat defaults to non-owner ceiling
          isOwner: parsed.chatType === 'p2p',
        },
      });
      return { ok: true, matched: true, requirementId: matchedReq.id };
    }
    return { ok: true };
  }

  async projectMessageToExternalIm(requirementId: string, message: Message): Promise<void> {
    const settings = this.db.getSettings();
    if (!settings.feishuEnabled) return;
    const req = this.db.getRequirement(requirementId);
    if (!req) return;
    await this.syncFeishuBridge();
    const actorName = this.db.getActor(message.actorId)?.name ?? 'Kite';
    await this.feishuBridge.projectMessage(req, message, actorName);
  }

  // --- Settings & Workspaces ---

  getSettings(): AppSettings {
    return this.db.getSettings();
  }

  saveSettings(patch: Partial<AppSettings>): AppSettings {
    const next = this.db.saveSettings(patch);
    if (
      'feishuEnabled' in patch ||
      'feishuConnectionMode' in patch ||
      'feishuAppId' in patch ||
      'feishuAppSecret' in patch
    ) {
      void this.syncFeishuBridge().catch(() => {});
    }
    return next;
  }

  listWorkspaces(): Workspace[] {
    return this.db.listWorkspaces();
  }

  async createWorkspace(input: {
    name: string;
    repoPath: string;
    remoteUrl?: string | null;
  }): Promise<Workspace> {
    const defaultBranch = await this.worktreeManager.getDefaultBranch(input.repoPath);
    const remoteUrl = input.remoteUrl || (await this.worktreeManager.getRemoteUrl(input.repoPath));
    return this.db.createWorkspace({
      name: input.name,
      repoPath: input.repoPath,
      defaultBranch,
      remoteUrl,
    });
  }

  listActors(): Actor[] {
    return this.db.listActors();
  }

  createCustomAgentActor(input: {
    name: string;
    kind?: Actor['kind'];
    avatar: string;
    systemPrompt: string;
    allowedTools: string[];
    runtimeType?: Actor['runtimeType'];
  }): Actor {
    return this.db.createCustomAgentActor(input);
  }

  updateActor(
    id: string,
    patch: Partial<{
      name: string;
      kind: Actor['kind'];
      avatar: string;
      systemPrompt: string;
      allowedTools: string[];
      runtimeType: Actor['runtimeType'];
    }>
  ): Actor {
    return this.db.updateActor(id, patch);
  }

  deleteActor(id: string): boolean {
    return this.db.deleteActor(id);
  }

  // --- Projects, Cycles & Requirements ---

  listProjects(workspaceId?: string): Project[] {
    return this.db.listProjects(workspaceId);
  }

  getProject(id: string): Project | null {
    return this.db.getProject(id);
  }

  createProject(input: {
    workspaceId: string;
    keyPrefix?: string;
    name: string;
    description?: string;
    goalMd?: string;
    leadActorId?: string | null;
    health?: ProjectHealth;
    startDate?: string | null;
    targetDate?: string | null;
    budgetUsd?: number | null;
  }): Project {
    const project = this.db.createProject(input);
    this.emit({ type: 'project_updated', project });
    return project;
  }

  updateProject(
    id: string,
    patch: Partial<{
      keyPrefix: string;
      name: string;
      description: string;
      goalMd: string;
      leadActorId: string | null;
      health: ProjectHealth;
      startDate: string | null;
      targetDate: string | null;
      budgetUsd: number | null;
      status: Project['status'];
    }>
  ): Project {
    const project = this.db.updateProject(id, patch);
    this.emit({ type: 'project_updated', project });
    return project;
  }

  deleteProject(id: string): boolean {
    const ok = this.db.deleteProject(id);
    if (ok) {
      this.emit({ type: 'project_deleted', projectId: id });
    }
    return ok;
  }

  listCycles(workspaceId?: string, projectId?: string): Cycle[] {
    return this.db.listCycles(workspaceId, projectId);
  }

  createCycle(input: {
    workspaceId: string;
    projectId?: string | null;
    name: string;
    goal?: string;
    startDate?: string | null;
    endDate?: string | null;
    status?: CycleStatus;
  }): Cycle {
    const cycle = this.db.createCycle(input);
    this.emit({ type: 'cycle_updated', cycle });
    return cycle;
  }

  updateCycle(
    id: string,
    patch: Partial<{
      projectId: string | null;
      name: string;
      goal: string;
      startDate: string | null;
      endDate: string | null;
      status: CycleStatus;
    }>
  ): Cycle {
    const cycle = this.db.updateCycle(id, patch);
    this.emit({ type: 'cycle_updated', cycle });
    return cycle;
  }

  deleteCycle(id: string): boolean {
    const ok = this.db.deleteCycle(id);
    if (ok) {
      this.emit({ type: 'cycle_deleted', cycleId: id });
    }
    return ok;
  }

  listMilestones(projectId?: string): Milestone[] {
    return this.db.listMilestones(projectId);
  }

  createMilestone(input: {
    projectId: string;
    name: string;
    targetDate?: string | null;
  }): Milestone {
    const milestone = this.db.createMilestone(input);
    this.emit({ type: 'milestone_updated', milestone });
    return milestone;
  }

  generateReleaseNotes(milestoneId: string): string {
    const ms = this.db.listMilestones().find((m) => m.id === milestoneId);
    if (!ms) throw new Error(`Milestone not found: ${milestoneId}`);
    const reqs = this.db
      .listRequirements()
      .filter((r) => r.milestoneId === milestoneId && r.stage !== 'archived');
    const features = reqs.filter((r) => r.kind === 'feature');
    const bugs = reqs.filter((r) => r.kind === 'bug');
    const chores = reqs.filter((r) => r.kind === 'chore');
    const openBugs = bugs.filter((b) => b.stage !== 'done');

    return [
      `# ${ms.name} 发版说明 (Release Notes)`,
      ms.targetDate ? `> 目标日期：${ms.targetDate}` : '',
      openBugs.length > 0 ? `> ⚠️ 当前仍有 ${openBugs.length} 个未闭环缺陷阻断项` : '> ✅ 无未闭环缺陷阻断项',
      '',
      '## 新功能 (Features)',
      ...(features.length > 0
        ? features.map((f) => `- [${f.stage === 'done' ? 'x' : ' '}] ${f.id} ${f.title}`)
        : ['- 无']),
      '',
      '## 缺陷修复 (Bug Fixes)',
      ...(bugs.length > 0
        ? bugs.map(
            (b) =>
              `- [${b.stage === 'done' ? 'x' : ' '}] ${defectHeadline(b)}`
          )
        : ['- 无']),
      '',
      '## 优化与重构 (Chores)',
      ...(chores.length > 0
        ? chores.map((c) => `- [${c.stage === 'done' ? 'x' : ' '}] ${c.id} ${c.title}`)
        : ['- 无']),
    ]
      .filter((l) => l !== '')
      .join('\n');
  }

  /**
   * Production Bug Fix-Forward: creates a linked hotfix bug (D1/D2...) on top of
   * a delivered requirement without reverting the original requirement.
   */
  async createFixForwardBug(input: {
    parentRequirementId: string;
    title: string;
    defectSource: DefectSource;
    reproSteps?: string;
    autoStart?: boolean;
  }): Promise<Requirement> {
    const parent = this.db.getRequirement(input.parentRequirementId);
    if (!parent) throw new Error(`Parent requirement not found: ${input.parentRequirementId}`);

    const existingBugs = this.db
      .listRequirements(parent.workspaceId)
      .filter((r) => r.parentRequirementId === parent.id);
    const defectCode = `D${existingBugs.length + 1}`;

    let bugReq = this.db.createRequirement({
      workspaceId: parent.workspaceId,
      projectId: parent.projectId,
      milestoneId: parent.milestoneId,
      kind: 'bug',
      parentRequirementId: parent.id,
      defectCode,
      defectSource: input.defectSource,
      title: `${defectCode} ${input.title}`,
      priority: 'p0',
      workflowTier: 'lite',
      initialStage: 'build',
      initialBatonActorId: 'actor_dev',
    });

    bugReq = await this.ensureRequirementWorktree(bugReq.id);
    this.db.appendWorkflowLog(
      parent.id,
      `[修复前滚:${defectCode}]`,
      `线上发现缺陷「${input.title}」(${input.defectSource})，已派生热修单 ${bugReq.id}`
    );

    const intro = this.db.createMessage({
      requirementId: bugReq.id,
      actorId: 'actor_human_local',
      msgType: 'text',
      content: `线上修复前滚（关联原需求 ${parent.id}「${parent.title}」· 来源：${input.defectSource}）：\n${input.reproSteps?.trim() || input.title}\n\n请 @研发 复现问题、补充回归测试并挂载真实验证证据！`,
    });
    this.emit({ type: 'requirement_updated', requirement: bugReq });
    this.emit({ type: 'message_created', requirementId: bugReq.id, message: intro });
    if (input.autoStart !== false) {
      void this.triggerBatonRun(bugReq.id);
    }
    return bugReq;
  }

  transitionSubtaskWithGuard(
    requirementId: string,
    subtaskId: string,
    status: SubtaskStatus,
    note?: string,
    actorId = 'actor_reviewer'
  ): { subtask: Subtask | null; escalated: boolean } {
    const updated = this.db.updateSubtask(requirementId, subtaskId, { status, note });
    if (!updated) return { subtask: null, escalated: false };

    // Brigade / OpenHands programmatic guardrail: >= 3 review rounds hitting rework -> escalate to Human Gate
    if (status === 'rework' && updated.reviewRounds >= 3) {
      this.interruptRun(requirementId);
      const req = this.db.getRequirement(requirementId);
      if (req) {
        const waitingReq = this.db.updateRequirement(requirementId, { status: 'waiting_human' });
        this.emit({ type: 'requirement_updated', requirement: waitingReq });
        const gatePayload: GateCardPayload = {
          gateTitle: `评审超限升级：${updated.id} 已返工第 ${updated.reviewRounds} 轮`,
          description: `子任务「${updated.title}」连续 ${updated.reviewRounds} 轮评审未通过${note ? `（${note}）` : ''}，已自动暂停 AI 返工，请人类介入拍板。`,
          fromStage: req.stage,
          toStage: req.stage,
          nextRole: 'dev',
          lockSpecOnApprove: false,
          decision: 'pending',
        };
        const gateMsg = this.db.createMessage({
          requirementId,
          actorId,
          msgType: 'gate_card',
          content: gatePayload.gateTitle,
          payload: gatePayload,
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId, message: gateMsg });
        this.db.appendWorkflowLog(
          requirementId,
          `[升级门控:${updated.id}]`,
          `连续评审 ${updated.reviewRounds} 轮返工，自动移交人类介入`
        );
      }
      return { subtask: updated, escalated: true };
    }

    return { subtask: updated, escalated: false };
  }

  attachEvidence(input: {
    requirementId: string;
    acId: string;
    kind: EvidenceKind;
    title: string;
    content: string;
    createdBy?: string;
  }): VerificationEvidence {
    return this.db.createEvidence({
      ...input,
      createdBy: input.createdBy ?? '我',
    });
  }

  async restoreCheckpoint(
    requirementId: string,
    checkpointId: string
  ): Promise<{ ok: boolean; message: string }> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const cp = this.db.listCheckpoints(requirementId).find((c) => c.id === checkpointId);
    if (!cp) return { ok: false, message: '未找到指定快照' };
    const res = await this.worktreeManager.restoreToCommit(
      req.worktreePath ?? ws.repoPath,
      cp.commitSha
    );
    if (res.ok) {
      this.db.appendWorkflowLog(requirementId, '[快照回退]', `已回退至 ${cp.commitSha} (${cp.label})`);
    }
    return res;
  }

  generateStandupSummary(workspaceId?: string): StandupSummary {
    const now = Date.now();
    const reqs = this.db.listRequirements(workspaceId);
    const actorsById = new Map(this.db.listActors().map((a) => [a.id, a]));
    const active = reqs.filter((r) => r.stage !== 'done' && r.stage !== 'archived');

    const waitingHuman = active
      .filter((r) => r.status === 'waiting_human')
      .map((r) => ({
        id: r.id,
        title: r.title,
        waitingHours: Math.max(0, Math.round(((now - r.updatedAt) / 3_600_000) * 10) / 10),
        batonName: r.batonActorId ? actorsById.get(r.batonActorId)?.name ?? '待定' : '人类',
      }));

    const openBugReqs = active.filter((r) => r.kind === 'bug');
    const openBugs = openBugReqs.map((r) => ({
      id: r.id,
      defectCode: r.defectCode,
      title: r.title,
      stage: r.stage,
    }));

    const recentlyCompleted = reqs
      .filter((r) => r.stage === 'done' && now - r.updatedAt < 48 * 3_600_000)
      .map((r) => ({ id: r.id, title: r.title }));

    const lines = [
      `### 今日 AI 站会摘要 (${new Date(now).toLocaleDateString()})`,
      `- 进行中工作项：**${active.length}** 个（含未闭环缺陷 **${openBugs.length}** 个）`,
      '',
      '#### 🟡 等你拍板 / 卡点提醒',
      ...(waitingHuman.length > 0
        ? waitingHuman.map(
            (w) => `- **${w.id}** ${w.title}（球在「${w.batonName}」手里 · 已等待 ${w.waitingHours}h）`
          )
        : ['- 当前无积压卡点']),
      '',
      '#### 🔴 未闭环线上缺陷',
      ...(openBugs.length > 0
        ? openBugReqs.map((b) => `- ${defectHeadline(b, true)}（${STAGE_LABELS[b.stage]}）`)
        : ['- 无未闭环缺陷']),
      '',
      '#### ✅ 近 48h 已交付',
      ...(recentlyCompleted.length > 0
        ? recentlyCompleted.map((c) => `- **${c.id}** ${c.title}`)
        : ['- 暂无']),
    ];

    return {
      generatedAt: now,
      totalActive: active.length,
      waitingHuman,
      openBugs,
      recentlyCompleted,
      markdown: lines.join('\n'),
    };
  }

  async createPullRequestForRequirement(
    requirementId: string
  ): Promise<{ ok: boolean; prUrl?: string; message: string }> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    if (!req.branchName) return { ok: false, message: '当前需求尚未创建独立分支' };
    // Keep the full report local. Only fixed labels and a count may enter the remote body.
    const check = getLatestHandoffCheck(req, this.db.listMessages(requirementId));
    const result = HANDOFF_VERIFICATION_LABELS[check?.status ?? 'unverified'];
    const count = check?.status === 'passed' ? check.attestation?.verificationRuns.length : 0;
    const detail = count ? `（${count} 条命令均返回 0）` : '';
    const body = `上次开发交接检查 · ${result}${detail}。请对最新提交重新检查。`;
    const res = await this.worktreeManager.createPullRequest(
      req.worktreePath ?? ws.repoPath,
      `${req.id}: ${req.title}`,
      body,
      { repoPath: ws.repoPath, branchName: req.branchName }
    );
    if (res.ok && res.prUrl) {
      const updated = this.db.updateRequirement(requirementId, { prUrl: res.prUrl });
      this.db.appendWorkflowLog(requirementId, '[PR]', `已创建 PR: ${res.prUrl}`);
      this.emit({ type: 'requirement_updated', requirement: updated });
    }
    return res;
  }

  getDefaultDevCommand(requirementId: string): string {
    const req = this.db.getRequirement(requirementId);
    if (!req) return 'npm run dev';
    const ws = this.db.getWorkspace(req.workspaceId);
    return detectDefaultDevCommand(req.worktreePath ?? ws?.repoPath ?? '');
  }

  listRequirementBgSessions(requirementId: string): BackgroundSessionInfo[] {
    return backgroundSessionManager.list(requirementId);
  }

  startRequirementBgSession(requirementId: string, command?: string): BackgroundSessionInfo {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const cwd = req.worktreePath ?? ws.repoPath;
    const cmd = (command?.trim() || detectDefaultDevCommand(cwd)).trim();
    const policy = evaluateCommandPolicy(cmd);
    if (!policy.allowed) {
      throw new Error(`命令被安全策略拦截：${policy.reason ?? cmd}`);
    }
    const info = backgroundSessionManager.start({
      requirementId,
      cwd,
      command: cmd,
    });
    this.db.appendWorkflowLog(requirementId, '[后台预览]', `已启动后台会话 (${info.sessionId}): ${cmd}`);
    return info;
  }

  readRequirementBgSession(sessionId: string, maxChars = 6000) {
    return backgroundSessionManager.read(sessionId, maxChars);
  }

  stopRequirementBgSession(sessionId: string) {
    return backgroundSessionManager.stop(sessionId);
  }

  private recordPassedVerification(
    requirementId: string,
    attestation: HarnessAttestation | undefined,
    remote?: Pick<BranchReport, 'ownerName' | 'host'>
  ): void {
    if (!attestation || getVerificationStatus(attestation) !== 'passed') return;
    const runs = attestation.verificationRuns;
    const label = remote ? `${remote.ownerName} 本机实测通过` : '宿主实测通过';
    this.db.createEvidence({
      requirementId,
      acId: this.db.getLatestSpec(requirementId)?.acChecklist[0]?.id ?? 'HARNESS-GATE',
      kind: 'test_log',
      title: `[${label}] ${runs.map((r) => r.command).join(' && ')}`,
      content: runs
        .map((r) => {
          const duration = Number.isFinite(r.durationMs) && r.durationMs >= 0 ? `, ${r.durationMs}ms` : '';
          const output = typeof r.outputSnippet === 'string' && r.outputSnippet ? `\n${r.outputSnippet}` : '';
          return `$ ${r.command} (exit=${r.exitCode}${duration})${output}`;
        })
        .join('\n\n'),
      createdBy: remote ? `Kite Harness · ${remote.host}` : 'Kite Harness',
    });
  }

  async runRequirementVerification(
    requirementId: string,
    options?: { previewUrls?: string[] }
  ): Promise<import('./types.js').ManualVerificationResult> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const workingDir = req.worktreePath ?? ws.repoPath;

    const gate = await runHarnessVerificationGate(
      ws.repoPath,
      workingDir,
      requirementId,
      'human_verify'
    );

    const candidateUrls =
      options?.previewUrls ??
      Array.from(
        new Set(
          backgroundSessionManager
            .list(requirementId)
            .filter((s) => s.status === 'running')
            .flatMap((s) => s.previewUrls ?? [])
        )
      );

    const previewChecks = await Promise.all(
      candidateUrls.map((u) =>
        probeLocalPreviewUrl(u, 4000, {
          captureVisualScreenshot: this.executionLocation !== 'hub',
          screenshotDir: path.join(workingDir, '.kite', 'screenshots'),
        })
      )
    );

    const firstAcId =
      this.db.getLatestSpec(requirementId)?.acChecklist[0]?.id ?? 'HARNESS-GATE';

    this.recordPassedVerification(requirementId, gate.attestation);

    for (const check of previewChecks) {
      if (check.ok) {
        if (check.screenshotDataUrl) {
          this.db.createEvidence({
            requirementId,
            acId: firstAcId,
            kind: 'screenshot',
            title: `[预览端口实测 ${check.status} · 浏览器截图] ${check.title || check.url}`,
            content: JSON.stringify({
              url: check.url,
              status: check.status,
              title: check.title || '',
              consoleErrors: check.consoleErrors ?? [],
              pageErrors: check.pageErrors ?? [],
              screenshotPath: check.screenshotPath,
              dataUrl: check.screenshotDataUrl,
            }),
            createdBy: 'Kite Browser Harness',
          });
        } else {
          this.db.createEvidence({
            requirementId,
            acId: firstAcId,
            kind: 'test_log',
            title: `[预览端口实测 ${check.status}] ${check.url}`,
            content: `URL: ${check.url}\nHTTP Status: ${check.status}\nPage Title: ${check.title || '（无标题）'}`,
            createdBy: 'Kite Harness',
          });
        }
      }
    }

    const status = getVerificationStatus(gate.attestation);
    const failedPreview = previewChecks.find((check) => !check.ok);
    const ranCheck = gate.runs.length > 0 || previewChecks.length > 0;
    const ok = ranCheck && gate.passed && !failedPreview;

    let message: string;
    if (!gate.passed) {
      message = `门禁命令未通过（${gate.failedCommand ?? 'verify'}）`;
    } else if (status === 'passed') {
      message = `宿主门禁通过（${gate.runs.length} 条校验命令 exit 0）`;
    } else if (status === 'invalid_config') {
      message = '配置错误，未执行校验命令。请检查 .kite/verify.json';
    } else {
      message = '未验证，尚未配置 .kite/verify.json（可在「设置 → 工作区与 Git」一键初始化）';
    }
    if (failedPreview) {
      message += ` · 预览服务探活失败（${failedPreview.url}）`;
    } else if (previewChecks.length > 0) {
      message += ` · ${previewChecks.length} 个预览地址探活通过`;
    }

    this.db.appendWorkflowLog(
      requirementId,
      !ranCheck && gate.passed ? '[未验证]' : ok ? '[宿主实测]' : '[宿主实测未过]',
      message
    );

    return {
      ok,
      configured: gate.configured,
      failedCommand: gate.failedCommand,
      failureOutput: gate.failureOutput,
      runs: gate.runs,
      previewChecks,
      message,
    };
  }

  async checkRequirementMergeClean(requirementId: string): Promise<MergePreflightResult> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    if (!req.branchName || req.branchName === 'local') {
      return { ok: false, clean: false, conflictingFiles: [], message: '尚未创建独立需求分支' };
    }
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    return this.worktreeManager.checkMergeClean(
      ws.repoPath,
      req.branchName,
      ws.defaultBranch || 'main',
      req.worktreePath ?? undefined
    );
  }

  async mergeRequirementToMain(
    requirementId: string
  ): Promise<{ ok: boolean; message: string }> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    if (!req.branchName) return { ok: false, message: '当前需求尚未创建独立分支' };
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const res = await this.worktreeManager.mergeBranchToDefault(
      ws.repoPath,
      req.branchName,
      ws.defaultBranch || 'main',
      req.worktreePath ?? undefined,
      `${req.id}: ${req.title}`
    );
    if (res.ok) {
      this.db.appendWorkflowLog(
        requirementId,
        '[合并主分支]',
        `已将 ${req.branchName} 合并回 ${ws.defaultBranch || 'main'}`
      );
    }
    return res;
  }

  async syncPrCommentsToRoom(
    requirementId: string
  ): Promise<{ ok: boolean; syncedCount: number; message: string }> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const res = await this.worktreeManager.fetchPrComments(req.worktreePath ?? ws.repoPath);
    if (!res.ok) return { ok: false, syncedCount: 0, message: res.message };

    const existingContents = new Set(this.db.listMessages(requirementId).map((m) => m.content));
    let syncedCount = 0;
    for (const c of res.comments) {
      const text = `[PR Review · ${c.author}]: ${c.body}`;
      if (existingContents.has(text)) continue;
      const msg = this.db.createMessage({
        requirementId,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: text,
      });
      this.emit({ type: 'message_created', requirementId, message: msg });
      syncedCount++;
    }
    if (syncedCount > 0) {
      this.db.appendWorkflowLog(requirementId, '[PR评论回流]', `同步了 ${syncedCount} 条评审意见`);
    }
    return { ok: true, syncedCount, message: `已同步 ${syncedCount} 条新 PR 评论` };
  }

  listRequirements(workspaceId?: string): Requirement[] {
    return this.db.listRequirements(workspaceId);
  }

  getRequirementDetail(requirementId: string): {
    requirement: Requirement;
    specs: RequirementSpec[];
    messages: Message[];
    runs: AgentRun[];
    actors: Actor[];
    subtasks: Subtask[];
    logs: WorkflowLogEntry[];
    evidences: VerificationEvidence[];
    checkpoints: GitCheckpoint[];
    derived: DerivedWorkflowState;
    branchReport: BranchReport | null;
    planModeActive: boolean;
  } {
    const requirement = this.db.getRequirement(requirementId);
    if (!requirement) {
      throw new Error(`Requirement not found: ${requirementId}`);
    }
    const subtasks = this.db.listSubtasks(requirementId);
    return {
      requirement,
      specs: this.db.listSpecs(requirementId),
      messages: this.db.listMessages(requirementId),
      runs: this.db.listAgentRuns(requirementId),
      actors: this.db.listActors(),
      subtasks,
      logs: this.db.listWorkflowLogs(requirementId),
      evidences: this.db.listEvidences(requirementId),
      checkpoints: this.db.listCheckpoints(requirementId),
      derived: deriveRequirementWorkflow(requirement, subtasks),
      branchReport: this.db.getBranchReport(requirementId),
      planModeActive: this.isPlanModeActive(requirementId),
    };
  }

  async createRequirement(input: {
    workspaceId: string;
    projectId?: string | null;
    milestoneId?: string | null;
    cycleId?: string | null;
    kind?: WorkItemKind;
    title: string;
    priority?: RequirementPriority;
    workflowTier?: WorkflowTier | 'auto';
    estimatePoints?: number | null;
    triageStatus?: TriageStatus;
    blockedByIds?: string[];
    dueDate?: string | null;
    initialPrompt?: string;
    autoStartClarify?: boolean;
    feishuChatId?: string | null;
  }): Promise<Requirement> {
    const kind: WorkItemKind = input.kind ?? 'feature';
    const isQuickChat = kind === 'chat';
    const isTriageCapture = input.triageStatus === 'triage' && !isQuickChat;
    const autoClassified = classifyRequirementIntent(input.title, input.initialPrompt ?? '');
    const explicitTier = Boolean(input.workflowTier && input.workflowTier !== 'auto');
    const resolvedTier: WorkflowTier = isQuickChat
      ? 'lite'
      : explicitTier
        ? (input.workflowTier as WorkflowTier)
        : kind === 'bug'
          ? 'lite'
          : autoClassified.tier;
    const tierReason = explicitTier
      ? `手动指定为${resolvedTier === 'lite' ? '轻量直通' : '标准全流程'}`
      : kind === 'bug'
        ? '缺陷默认走轻量直通'
        : autoClassified.reason;

    let req = this.db.createRequirement({
      workspaceId: input.workspaceId,
      projectId: isQuickChat ? null : (input.projectId ?? null),
      milestoneId: isQuickChat ? null : (input.milestoneId ?? null),
      cycleId: isQuickChat ? null : (input.cycleId ?? null),
      kind,
      title: input.title,
      priority: input.priority ?? (kind === 'bug' ? 'p0' : 'p2'),
      workflowTier: resolvedTier,
      estimatePoints: isQuickChat ? null : (input.estimatePoints ?? null),
      triageStatus: isQuickChat ? 'accepted' : (input.triageStatus ?? 'accepted'),
      blockedByIds: isQuickChat ? [] : (input.blockedByIds ?? []),
      dueDate: isQuickChat ? null : (input.dueDate ?? null),
      initialStage: resolvedTier === 'lite' ? 'build' : 'clarify',
      initialBatonActorId: resolvedTier === 'lite' ? 'actor_dev' : 'actor_clarifier',
    });

    if (input.feishuChatId) {
      req = this.db.updateRequirement(req.id, { feishuChatId: input.feishuChatId });
    }

    if (resolvedTier === 'lite' && !isQuickChat && !isTriageCapture) {
      req = await this.ensureRequirementWorktree(req.id);
    }

    this.emit({ type: 'requirement_updated', requirement: req });

    if (input.initialPrompt?.trim()) {
      const msg = this.db.createMessage({
        requirementId: req.id,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: input.initialPrompt.trim(),
        sourceChannel: 'desktop',
      });
      this.emit({ type: 'message_created', requirementId: req.id, message: msg });
    }

    if (!isQuickChat) {
      // Intent-tier routing notice
      const tierMsg = this.db.createMessage({
        requirementId: req.id,
        actorId: resolvedTier === 'lite' ? 'actor_dev' : 'actor_clarifier',
        msgType: 'text',
        content: isTriageCapture
          ? `已进入「需求分诊池 (Intake)」，待团队评估优先级与所属迭代后正式排期推进。`
          : resolvedTier === 'lite'
            ? `已识别为「轻量直通」需求（${tierReason}），跳过澄清与方案设计，直接由研发在隔离工作区开干。如需升级为完整流程，可点顶部「升级全流程」。`
            : `已进入「标准全流程」（${tierReason}）：需求澄清 → 锁定 Spec → 方案拆解 → 编码 → 验收。`,
        syncToIm: false,
      });
      this.emit({ type: 'message_created', requirementId: req.id, message: tierMsg });

      // Cross-Requirement Recall: scan .kite/memory.md & past workspace requirements
      const ws = this.db.getWorkspace(input.workspaceId);
      if (ws) {
        const recalled = this.recallRelatedHistory(ws, req.id, input.title, input.initialPrompt ?? '');
        if (recalled.length > 0) {
          const recallMsg = this.db.createMessage({
            requirementId: req.id,
            actorId: 'actor_clarifier',
            msgType: 'text',
            content: `**关联历史经验召回**：\n${recalled.map((line) => `- ${line}`).join('\n')}`,
            syncToIm: false,
          });
          this.emit({ type: 'message_created', requirementId: req.id, message: recallMsg });
        }
      }
    }

    const shouldAutoStart = isTriageCapture
      ? input.autoStartClarify === true
      : input.autoStartClarify !== false && (!isQuickChat || Boolean(input.initialPrompt?.trim()));
    if (shouldAutoStart) {
      void this.triggerBatonRun(req.id);
    }

    return req;
  }

  async promoteChatToRequirement(requirementId: string): Promise<Requirement> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    if (req.kind !== 'chat') return req;
    await this.interruptRun(requirementId);
    const updated = this.db.updateRequirement(requirementId, {
      kind: 'feature',
      stage: 'clarify',
      workflowTier: 'full',
      batonActorId: 'actor_clarifier',
      status: 'idle',
    });
    this.db.appendWorkflowLog(requirementId, '[升级需求]', '自由对话已转为正式研发需求');
    this.emit({ type: 'requirement_updated', requirement: updated });
    return updated;
  }

  /**
   * Forks an existing conversation/requirement from either a specific message turn (`upToMessageId`)
   * or its latest turn into an independent requirement, optionally creating a fresh Git worktree
   * that inherits uncommitted file edits without mutating the source folder.
   */
  async forkRequirement(input: {
    sourceRequirementId: string;
    upToMessageId?: string | null;
    mode?: import('./types.js').ForkMode;
    title?: string;
  }): Promise<Requirement> {
    const source = this.db.getRequirement(input.sourceRequirementId);
    if (!source) {
      throw new Error(`Requirement not found: ${input.sourceRequirementId}`);
    }
    const ws = this.db.getWorkspace(source.workspaceId);
    if (!ws) {
      throw new Error(`Workspace not found: ${source.workspaceId}`);
    }

    const mode: import('./types.js').ForkMode =
      input.mode === 'new_worktree' ? 'new_worktree' : 'context_only';

    const allMessages = this.db.listMessages(source.id);
    let messagesToCopy = allMessages;
    let cutoffMessageId: string | null =
      allMessages.length > 0 ? allMessages[allMessages.length - 1].id : null;

    if (input.upToMessageId) {
      const idx = allMessages.findIndex((m) => m.id === input.upToMessageId);
      if (idx < 0) {
        throw new Error(
          `Message not found in requirement ${source.id}: ${input.upToMessageId}`
        );
      }
      messagesToCopy = allMessages.slice(0, idx + 1);
      cutoffMessageId = allMessages[idx].id;
    }

    const baseTitle = source.title.replace(/\s*\(分叉(?:\s*#?\d+)?\)\s*$/, '').trim() || source.title;
    const siblingForkCount =
      this.db
        .listRequirements(source.workspaceId)
        .filter((r) => r.forkedFromId === source.id).length + 1;
    const derivedTitle =
      input.title?.trim() ||
      (siblingForkCount > 1 ? `${baseTitle} (分叉 ${siblingForkCount})` : `${baseTitle} (分叉)`);

    const resetDoneStage = source.stage === 'done' || source.stage === 'archived';
    const nextStage: RequirementStage = resetDoneStage
      ? source.kind === 'chat'
        ? 'clarify'
        : 'build'
      : source.stage;
    const nextBatonActorId = resetDoneStage
      ? 'actor_dev'
      : source.batonActorId ?? (source.workflowTier === 'lite' ? 'actor_dev' : 'actor_clarifier');

    let forked = this.db.createRequirement({
      workspaceId: source.workspaceId,
      projectId: source.projectId,
      milestoneId: source.milestoneId,
      kind: source.kind,
      parentRequirementId: source.parentRequirementId,
      forkedFromId: source.id,
      forkedFromMessageId: cutoffMessageId,
      title: derivedTitle,
      priority: source.priority,
      workflowTier: source.workflowTier,
      initialStage: nextStage,
      dueDate: source.dueDate,
      initialBatonActorId: nextBatonActorId,
    });

    // Clone messages up to the chosen turn in chronological order without re-broadcasting to Feishu
    let lastTs = 0;
    for (const msg of messagesToCopy) {
      const ts = msg.createdAt > lastTs ? msg.createdAt : lastTs + 1;
      lastTs = ts;
      let clonedPayload = msg.payload;
      if (
        msg.msgType === 'tool_approval_card' &&
        clonedPayload &&
        typeof clonedPayload === 'object' &&
        (clonedPayload as { decision?: string }).decision === 'pending'
      ) {
        clonedPayload = { ...(clonedPayload as Record<string, unknown>), decision: 'rejected' };
      }
      this.db.createMessage({
        requirementId: forked.id,
        actorId: msg.actorId,
        msgType: msg.msgType,
        content: msg.content,
        payload: clonedPayload,
        sourceChannel: msg.sourceChannel,
        syncToIm: false,
        createdAt: ts,
      });
    }

    // Clone latest Living Spec + AC checklist if present
    const latestSpec = this.db.getLatestSpec(source.id);
    if (latestSpec) {
      this.db.createSpecVersion({
        requirementId: forked.id,
        contentMd: latestSpec.contentMd,
        acChecklist: latestSpec.acChecklist.map((ac) => ({ ...ac })),
        authorActorId: latestSpec.authorActorId,
        changeSummary: `分叉继承自 ${source.id} (v${latestSpec.version})`,
        isLocked: latestSpec.isLocked,
      });
    }

    let copiedDirtyFiles = 0;
    if (mode === 'new_worktree') {
      const wt = await this.worktreeManager.forkWorktree(
        ws.repoPath,
        forked.id,
        forked.title,
        source.worktreePath || ws.repoPath
      );
      copiedDirtyFiles = wt.copiedDirtyFiles;
      forked = this.db.updateRequirement(forked.id, {
        worktreePath: wt.worktreePath,
        branchName: wt.branchName,
      });
      if (latestSpec && wt.worktreePath) {
        try {
          const specDir = path.join(wt.worktreePath, '.kite', 'specs');
          fs.mkdirSync(specDir, { recursive: true });
          fs.writeFileSync(
            path.join(specDir, `${forked.id}.md`),
            latestSpec.contentMd,
            'utf-8'
          );
        } catch {
          // Non-fatal if workspace path does not exist on a remote server host
        }
      }
    }

    const modeDesc =
      mode === 'new_worktree'
        ? `隔离 Worktree 分支 ${forked.branchName ?? 'local'}${copiedDirtyFiles > 0 ? `（已同步 ${copiedDirtyFiles} 个未提交文件）` : ''}`
        : '共享当前目录（仅复制对话与 Spec 上下文）';
    this.db.appendWorkflowLog(
      forked.id,
      '[会话分叉]',
      `分叉自 ${source.id}「${source.title}」（保留 ${messagesToCopy.length} 条历史消息 · ${modeDesc}）`
    );
    this.db.appendWorkflowLog(
      source.id,
      '[派生分叉]',
      `从第 ${messagesToCopy.length}/${allMessages.length} 条消息处派生新会话 ${forked.id}「${forked.title}」`
    );

    this.emit({ type: 'requirement_updated', requirement: forked });
    return forked;
  }

  /**
   * Budget of the most recent compiled run for a requirement, or `null` when it has not run yet.
   * In-memory only: it is live telemetry, not a record worth persisting.
   */
  getLastContextBudget(requirementId: string): ContextBudgetEstimate | null {
    return this.lastContextBudgets.get(requirementId) ?? null;
  }

  recallRelatedHistory(
    workspace: Workspace,
    currentReqId: string,
    title: string,
    prompt: string
  ): string[] {
    const rawText = `${title} ${prompt}`.toLowerCase();
    const tokenSet = new Set<string>();
    for (const seg of rawText.split(/[\s,，。、：:；;!?！？()（）/\\-]+/)) {
      if (seg.length < 2) continue;
      tokenSet.add(seg);
      // Extract 2-char CJK bigrams for Chinese keyword recall without external NLP libs
      if (/[\u4e00-\u9fff]/.test(seg) && seg.length > 2) {
        for (let i = 0; i < seg.length - 1; i++) {
          const bi = seg.slice(i, i + 2);
          if (/^[\u4e00-\u9fff]{2}$/.test(bi)) tokenSet.add(bi);
        }
      }
    }
    const tokens = Array.from(tokenSet);
    const hits: string[] = [];
    // Relevance, not just "does it match at all": an entry that hits more query tokens is a
    // better recall than one that only shares a generic word. Ties keep the scan order.
    const scoreHay = (hay: string) =>
      tokens.reduce((n, t) => (hay.includes(t) ? n + 1 : n), 0);

    // 1. Scan past workspace requirements
    const pastReqs = this.db
      .listRequirements(workspace.id)
      .filter((r) => r.id !== currentReqId)
      .map((r) => ({ r, score: scoreHay(r.title.toLowerCase()) }))
      .filter((e) => e.score > 0)
      .sort((a, b) => b.score - a.score);
    for (const { r } of pastReqs.slice(0, 3)) {
      hits.push(`相似历史需求 ${r.id}「${r.title}」（当前阶段：${STAGE_LABELS[r.stage]}）`);
    }

    // 2. Scan .kite/memory.md entries. Headers come from the whole file, not from the
    // prompt-injection window, so an old lesson stays recallable after it stops fitting.
    // Ranked by matched-token count, then newest first, so a precise match is never squeezed out
    // by newer entries that only share generic keywords.
    const memScored = listProjectMemoryHeaders(workspace.repoPath)
      .map((h, idx) => ({ h, idx, score: scoreHay(h.toLowerCase()) }))
      .filter((e) => tokens.length === 0 || e.score > 0)
      .sort((a, b) => b.score - a.score || b.idx - a.idx);
    for (const { h } of memScored.slice(0, Math.max(0, 5 - hits.length))) {
      hits.push(`项目经验账本：${h}`);
    }

    return hits;
  }

  upgradeToFullWorkflow(requirementId: string): Requirement {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    this.interruptRun(requirementId);
    const updated = this.db.updateRequirement(requirementId, {
      workflowTier: 'full',
      stage: 'clarify',
      batonActorId: 'actor_clarifier',
      status: 'idle',
    });
    this.db.appendWorkflowLog(requirementId, '[流程升级]', '由「轻量直通」升级为「标准全流程」');
    this.emit({ type: 'requirement_updated', requirement: updated });
    return updated;
  }

  /**
   * Aggregates ONLY actionable items currently blocked on the human viewer (`viewerActorId`):
   * 1) Pending tool execution approvals (`tool_approval_card` with `decision === 'pending'`)
   * 2) Pending stage/plan gates (`gate_card` with `decision === 'pending'`)
   * 3) Unanswered structured clarifications (`clarification_card` with `answered === false`)
   * 4) Direct human baton assignments / @mentions (`status === 'waiting_human'` & `batonActorId === viewer`)
   */
  listInboxItems(input?: { workspaceId?: string; viewerActorId?: string }): InboxItem[] {
    const viewerId = input?.viewerActorId || 'actor_human_local';
    const onHub = this.executionLocation === 'hub';
    const isSoloLocal = !onHub && viewerId === 'actor_human_local';
    const actorsMap = new Map(this.db.listActors().map((a) => [a.id, a]));
    const items: InboxItem[] = [];

    const cleanSummary = (raw: string) =>
      raw
        .replace(/[#*`>|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);

    for (const req of this.db.listRequirements(input?.workspaceId)) {
      if (req.stage === 'done' || req.stage === 'archived') continue;

      const batonActor = req.batonActorId ? actorsMap.get(req.batonActorId) : undefined;
      const batonIsOtherHuman =
        !isSoloLocal &&
        batonActor !== undefined &&
        batonActor.kind !== 'agent' &&
        batonActor.id !== viewerId;

      const msgs = this.db.listMessages(req.id);
      const owner = onHub ? this.resolveRunOwner(req.id) : null;
      const viewerParticipated =
        isSoloLocal ||
        req.batonActorId === viewerId ||
        owner?.id === viewerId ||
        msgs.some((m) => m.actorId === viewerId) ||
        !msgs.some((m) => {
          const a = actorsMap.get(m.actorId);
          return a && a.kind !== 'agent' && a.id !== 'actor_human_local';
        });

      let matchedCardOnReq = false;

      for (let i = msgs.length - 1; i >= 0; i--) {
        const msg = msgs[i];
        const fromName = actorsMap.get(msg.actorId)?.name ?? msg.actorId;

        if (msg.msgType === 'tool_approval_card' && msg.payload) {
          const p = msg.payload as ToolApprovalCardPayload;
          if (p.decision === 'pending' && (isSoloLocal || viewerParticipated)) {
            matchedCardOnReq = true;
            items.push({
              id: `inbox_appr_${msg.id}`,
              kind: 'tool_approval',
              requirementId: req.id,
              requirementTitle: req.title,
              requirementKind: req.kind,
              stage: req.stage,
              priority: req.priority,
              messageId: msg.id,
              title: p.title,
              summary: cleanSummary(p.detail),
              fromActorName: fromName,
              createdAt: msg.createdAt,
            });
          }
        } else if (req.kind !== 'chat' && msg.msgType === 'gate_card' && msg.payload) {
          const p = msg.payload as GateCardPayload;
          if (p.decision === 'pending' && !batonIsOtherHuman && viewerParticipated) {
            matchedCardOnReq = true;
            items.push({
              id: `inbox_gate_${msg.id}`,
              kind: 'gate_approval',
              requirementId: req.id,
              requirementTitle: req.title,
              requirementKind: req.kind,
              stage: req.stage,
              priority: req.priority,
              messageId: msg.id,
              title: p.gateTitle,
              summary: cleanSummary(p.description),
              fromActorName: fromName,
              createdAt: msg.createdAt,
            });
          }
        } else if (req.kind !== 'chat' && msg.msgType === 'clarification_card' && msg.payload) {
          const p = msg.payload as ClarificationCardPayload;
          if (!p.answered && !batonIsOtherHuman && viewerParticipated) {
            matchedCardOnReq = true;
            const qPreview = p.questions.map((q) => q.question).join(' · ');
            items.push({
              id: `inbox_clarify_${msg.id}`,
              kind: 'clarification',
              requirementId: req.id,
              requirementTitle: req.title,
              requirementKind: req.kind,
              stage: req.stage,
              priority: req.priority,
              messageId: msg.id,
              title: p.title,
              summary: cleanSummary(qPreview),
              fromActorName: fromName,
              createdAt: msg.createdAt,
            });
          }
        }
      }

      if (
        !matchedCardOnReq &&
        req.kind !== 'chat' &&
        req.status === 'waiting_human' &&
        req.batonActorId === viewerId
      ) {
        const lastIncoming = [...msgs]
          .reverse()
          .find((m) => m.msgType === 'text' && m.actorId !== viewerId);
        const fallbackMsg = lastIncoming ?? msgs[msgs.length - 1];
        items.push({
          id: `inbox_baton_${req.id}`,
          kind: 'baton_assigned',
          requirementId: req.id,
          requirementTitle: req.title,
          requirementKind: req.kind,
          stage: req.stage,
          priority: req.priority,
          messageId: fallbackMsg?.id ?? null,
          title: `接力棒已交给你跟进（${STAGE_LABELS[req.stage]}）`,
          summary: cleanSummary(fallbackMsg?.content ?? req.title),
          fromActorName: fallbackMsg
            ? (actorsMap.get(fallbackMsg.actorId)?.name ?? fallbackMsg.actorId)
            : '系统',
          createdAt: fallbackMsg?.createdAt ?? req.updatedAt,
        });
      }
    }

    const kindRank: Record<InboxItemKind, number> = {
      tool_approval: 0,
      gate_approval: 1,
      clarification: 2,
      baton_assigned: 3,
    };
    items.sort((a, b) => kindRank[a.kind] - kindRank[b.kind] || b.createdAt - a.createdAt);
    return items;
  }

  async rollbackRequirementWorktree(requirementId: string): Promise<{ ok: boolean; message: string }> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const res = await this.worktreeManager.rollbackWorktree(req.worktreePath ?? ws.repoPath);
    if (res.ok) {
      this.db.appendWorkflowLog(requirementId, '[快照回滚]', res.message);
    }
    return res;
  }

  async discardRequirementFile(
    requirementId: string,
    filePath: string
  ): Promise<{ ok: boolean; message: string }> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const res = await this.worktreeManager.discardFileChanges(
      req.worktreePath ?? ws.repoPath,
      filePath
    );
    if (res.ok) {
      this.db.appendWorkflowLog(requirementId, '[单文件回滚]', res.message);
    }
    return res;
  }

  async buildDeliveryReportMarkdown(requirementId: string): Promise<string> {
    const detail = this.getRequirementDetail(requirementId);
    const { requirement: req, specs, subtasks, logs, runs, actors } = detail;
    const actorsById = new Map(actors.map((a) => [a.id, a]));
    const latestSpec = specs[0] ?? null;
    const diff = await this.getWorktreeDiff(requirementId);

    const totalTokens = runs.reduce((s, r) => s + r.inputTokens + r.outputTokens, 0);
    const totalCost = runs.reduce((s, r) => s + r.costUsd, 0);
    const audit = auditAcEvidenceReadiness(latestSpec, detail.evidences);
    const auditLine =
      audit.totalAc === 0
        ? '（尚未定义 AC 验收项）'
        : audit.readyForRelease
          ? `✅ 通过（${audit.evidencedAc}/${audit.totalAc} 项 AC 均已附带真实证据）`
          : `⚠️ 存在未闭环项（已附证据 ${audit.evidencedAc}/${audit.totalAc}；缺少实证：${audit.missingEvidenceAcIds.join(', ') || '无'}；未通过：${audit.unverifiedAcIds.join(', ') || '无'}）`;

    const lines: string[] = [
      `# ${req.id} ${req.title} — 交付报告`,
      '',
      `- **流程分级**：${req.workflowTier === 'lite' ? '轻量直通 (Lite)' : '标准全流程 (Full)'}`,
      `- **当前阶段**：${STAGE_LABELS[req.stage]}`,
      `- **优先级**：${req.priority.toUpperCase()}${req.dueDate ? ` · 目标日期：${req.dueDate}` : ''}`,
      `- **分支**：\`${req.branchName ?? '—'}\``,
      `- **AI 效能统计**：执行 ${runs.length} 次 · ${totalTokens} tokens · $${totalCost.toFixed(4)}`,
      `- **证据完备度审计**：${auditLine}`,
      '',
      '---',
      '',
      '## 1. Living Spec',
      latestSpec ? latestSpec.contentMd : '（暂无需求规格文档）',
      '',
      '## 2. 验收标准 (AC Checklist)',
      ...(latestSpec && latestSpec.acChecklist.length > 0
        ? latestSpec.acChecklist.map(
            (ac) =>
              `- [${ac.status === 'passed' ? 'x' : ' '}] **${ac.id}**: ${ac.text}${ac.evidence ? ` — 证据：${ac.evidence}` : ''}`
          )
        : ['- （暂无 AC 项）']),
      '',
      '## 3. 拆分任务包 (Subtasks)',
      ...(subtasks.length > 0
        ? subtasks.map((s) => {
            const owner = s.ownerActorId ? actorsById.get(s.ownerActorId)?.name ?? '' : '';
            return `- **${s.id}** [${SUBTASK_STATUS_LABELS[s.status]}] ${s.title}${owner ? `（${owner}）` : ''}${s.reviewRounds > 0 ? ` · 评审 ${s.reviewRounds} 轮` : ''}`;
          })
        : ['- （暂无子任务）']),
      '',
      '## 4. 流转轨迹日志',
      ...(logs.length > 0
        ? logs.map((l) => `- ${new Date(l.createdAt).toLocaleString()} ${l.tag} ${l.text}`)
        : ['- （暂无日志）']),
      '',
      '## 5. 代码变更摘要 (Git Diff)',
      '```diff',
      diff.slice(0, 15000),
      '```',
      '',
    ];

    return lines.join('\n');
  }

  async updateRequirementMeta(
    requirementId: string,
    patch: Partial<{
      projectId: string | null;
      milestoneId: string | null;
      cycleId: string | null;
      kind: WorkItemKind;
      title: string;
      priority: RequirementPriority;
      estimatePoints: number | null;
      triageStatus: TriageStatus;
      blockedByIds: string[];
      dueDate: string | null;
      stage: RequirementStage;
      batonActorId: string | null;
    }>
  ): Promise<Requirement> {
    const current = this.db.getRequirement(requirementId);
    if (!current) throw new Error(`Requirement not found: ${requirementId}`);
    if (patch.stage && patch.stage !== current.stage) {
      this.interruptRun(requirementId);
    }
    let updated = this.db.updateRequirement(requirementId, patch);
    if (patch.stage && patch.batonActorId === undefined) {
      const defaultRole = STAGE_DEFAULT_ROLE[patch.stage];
      const nextActor = defaultRole ? this.db.getActorByRole(defaultRole) : null;
      updated = this.db.updateRequirement(requirementId, {
        batonActorId: patch.stage === 'done' || patch.stage === 'archived' ? null : nextActor?.id ?? updated.batonActorId,
      });
    }
    if (patch.stage === 'build' && !updated.worktreePath && this.executionLocation === 'local') {
      updated = await this.ensureRequirementWorktree(requirementId);
    }
    this.emit({ type: 'requirement_updated', requirement: updated });
    return updated;
  }

  private mirrorSpecToDisk(workspace: Workspace, spec: RequirementSpec): void {
    try {
      const specsDir = path.join(workspace.repoPath, '.kite', 'specs');
      fs.mkdirSync(specsDir, { recursive: true });
      const acSection =
        spec.acChecklist.length > 0
          ? `\n\n## 验收标准 (AC Checklist)\n${spec.acChecklist
              .map(
                (ac) =>
                  `- [${ac.status === 'passed' ? 'x' : ' '}] **${ac.id}**: ${ac.text}${ac.evidence ? ` _(${ac.evidence})_` : ''}`
              )
              .join('\n')}\n`
          : '';
      const fullContent = `<!-- Kite Living Spec · ${spec.requirementId} · v${spec.version} -->\n\n${spec.contentMd}${acSection}`;
      fs.writeFileSync(path.join(specsDir, `${spec.requirementId}.md`), fullContent, 'utf-8');
    } catch {
      // ignore read-only repo errors
    }
  }

  promoteMessageToAc(requirementId: string, messageId: string): RequirementSpec {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const msg = this.db.getMessage(messageId);
    if (!msg) throw new Error(`Message not found: ${messageId}`);
    if (msg.requirementId !== requirementId) {
      throw new Error(`Message does not belong to requirement ${requirementId}: ${messageId}`);
    }
    const latest = this.db.getLatestSpec(requirementId);
    const existingAc = latest?.acChecklist ?? [];
    const nextAc: AcItem = {
      id: nextAcId(existingAc),
      text: msg.content.replace(/\s+/g, ' ').trim().slice(0, 180),
      status: 'todo',
    };
    return this.saveHumanSpecEdit({
      requirementId,
      contentMd:
        latest?.contentMd ?? `# ${req.id} ${req.title}\n\n## 背景与目标\n`,
      acChecklist: [...existingAc, nextAc],
      changeSummary: `从群消息一键沉淀 ${nextAc.id}`,
    });
  }

  promoteMessageToMemory(requirementId: string, messageId: string): string {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    const msg = this.db.getMessage(messageId);
    if (!msg) throw new Error(`Message not found: ${messageId}`);
    if (msg.requirementId !== requirementId) {
      throw new Error(`Message does not belong to requirement ${requirementId}: ${messageId}`);
    }
    const title = `${req.id} ${req.title}`;
    const detail = msg.content.trim();
    if (isTransientRuntimeErrorNoise(title, detail)) {
      throw new Error(
        '该消息主要是瞬态网络/限流原始报错，为避免污染长期经验账本已拦截直接入库。请提炼为明确的规避约定后再沉淀。'
      );
    }
    const author = this.db.getActor(msg.actorId)?.name ?? '团队成员';
    const memPath = appendProjectMemory(ws.repoPath, {
      title,
      detail,
      author,
    });
    this.db.appendWorkflowLog(requirementId, '[经验账本]', `已将群消息沉淀至 .kite/memory.md`);
    return memPath;
  }

  saveHumanSpecEdit(input: {
    requirementId: string;
    contentMd: string;
    acChecklist: AcItem[];
    changeSummary?: string;
    authorActorId?: string;
  }): RequirementSpec {
    const req = this.db.getRequirement(input.requirementId);
    if (!req) throw new Error(`Requirement not found: ${input.requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    const authorId = input.authorActorId ?? 'actor_human_local';
    const latest = this.db.getLatestSpec(input.requirementId);

    const spec = this.db.createSpecVersion({
      requirementId: input.requirementId,
      contentMd: input.contentMd,
      acChecklist: input.acChecklist,
      authorActorId: authorId,
      changeSummary: input.changeSummary?.trim() || '人工直接编辑需求文档',
      isLocked: latest?.isLocked ?? false,
    });
    if (ws) this.mirrorSpecToDisk(ws, spec);

    this.emit({ type: 'spec_updated', requirementId: input.requirementId, spec });

    const diffPayload: SpecDiffPayload = {
      version: spec.version,
      summary: spec.changeSummary,
      acCount: spec.acChecklist.length,
    };
    const msg = this.db.createMessage({
      requirementId: input.requirementId,
      actorId: authorId,
      msgType: 'spec_diff',
      content: `更新了 Living Spec v${spec.version}：${spec.changeSummary}`,
      payload: diffPayload,
    });
    this.emit({ type: 'message_created', requirementId: input.requirementId, message: msg });
    this.db.appendWorkflowLog(input.requirementId, '[文档]', `更新 Living Spec v${spec.version}`);
    return spec;
  }

  async getWorktreeDiff(requirementId: string): Promise<string> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);
    return this.worktreeManager.getDiff(req.worktreePath ?? ws.repoPath);
  }

  async ensureRequirementWorktree(requirementId: string): Promise<Requirement> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);

    if (this.executionLocation === 'hub') {
      // The Hub only names the branch; the baton holder's machine creates and pushes it.
      if (req.branchName?.startsWith('req/')) return req;
      const updated = this.db.updateRequirement(req.id, {
        branchName: this.worktreeManager.requirementBranchName(req.id, req.title),
      });
      this.emit({ type: 'requirement_updated', requirement: updated });
      return updated;
    }

    const info = await this.worktreeManager.ensureWorktree(ws.repoPath, req.id, req.title);
    const updated = this.db.updateRequirement(req.id, {
      worktreePath: info.worktreePath,
      branchName: info.branchName,
    });
    this.emit({ type: 'requirement_updated', requirement: updated });
    return updated;
  }

  // --- Group Chat & Relay Actions ---

  async sendHumanMessage(input: {
    requirementId: string;
    content: string;
    actorId?: string;
    sourceChannel?: SourceChannel;
    externalMsgId?: string | null;
    attachments?: ImageAttachment[];
    baseline?: DispatchBaseline;
    preferredMode?: RoleKey;
    senderMeta?: GroupSenderSecurityMeta;
  }): Promise<Message> {
    let req = this.db.getRequirement(input.requirementId);
    if (!req) throw new Error(`Requirement not found: ${input.requirementId}`);
    if (input.actorId) this.runInitiators.set(req.id, input.actorId);
    if (input.baseline) this.requirementBaselines.set(req.id, input.baseline);

    const safeAttachments = sanitizeImageAttachments(input.attachments);
    const rawTrimmed = input.content.trim();

    // Auto-derive a concise semantic title when sending the first prompt in an untitled Quick Chat
    if (req.kind === 'chat' && /^自由对话(?:\s|$)/.test(req.title.trim()) && rawTrimmed) {
      const derivedTitle = deriveQuickChatTitle(rawTrimmed);
      if (derivedTitle) {
        req = this.db.updateRequirement(req.id, { title: derivedTitle });
        this.emit({ type: 'requirement_updated', requirement: req });
      }
    }
    const slashCmd = parseSlashModeCommand(rawTrimmed);
    const effectiveContent =
      (slashCmd ? slashCmd.strippedText : rawTrimmed) ||
      (safeAttachments.length > 0 ? '（附截图）' : '');
    const payloadObj: Record<string, unknown> = {};
    if (safeAttachments.length > 0) payloadObj.attachments = safeAttachments;
    if (input.senderMeta) Object.assign(payloadObj, input.senderMeta);
    const msgPayload = Object.keys(payloadObj).length > 0 ? payloadObj : null;

    const settings = this.db.getSettings();
    const isUntrustedGroupSender = Boolean(
      input.senderMeta?.untrustedSender ||
        Array.isArray(input.senderMeta?.allowedToolsCeiling) ||
        (input.sourceChannel === 'feishu' &&
          settings.feishuGroupOwnerToolsOnly !== false &&
          input.senderMeta?.isOwner !== true &&
          input.senderMeta?.feishuChatType !== 'p2p')
    );

    // Support both single @mention and multi-role parallel @A @B relay (including Human roles!)
    const allRoleActors = this.db
      .listActors()
      .filter((a) => a.id !== 'actor_human_local');
    const matchedActors = matchMentionedActors(rawTrimmed, allRoleActors);
    const mentionedRole = matchedActors.length === 0 ? parseMentionedRole(rawTrimmed) : null;
    const explicitRoleKey =
      matchedActors.length === 0
        ? (slashCmd?.mode ?? mentionedRole ?? null)
        : null;
    const explicitRoleActor = explicitRoleKey ? this.db.getActorByRole(explicitRoleKey) : null;

    // Mid-run Streaming Steer: if an agent is actively running and human didn't explicitly @mention
    // or /mode switch, inject the message live into the running control loop — UNLESS the sender is
    // an untrusted group member (preventing mid-run steer injection into an owner's privileged run!).
    const hasExplicitMention = matchedActors.length > 0 || Boolean(explicitRoleActor);

    if (this.hasActiveRun(req.id) && !hasExplicitMention) {
      const msg = this.db.createMessage({
        requirementId: req.id,
        actorId: input.actorId ?? 'actor_human_local',
        msgType: 'text',
        content: effectiveContent,
        payload: msgPayload,
        sourceChannel: input.sourceChannel ?? 'desktop',
        externalMsgId: input.externalMsgId ?? null,
      });
      this.emit({ type: 'message_created', requirementId: req.id, message: msg });
      if (!isUntrustedGroupSender) {
        const queue = this.steerQueues.get(req.id) ?? [];
        queue.push(effectiveContent);
        this.steerQueues.set(req.id, queue);
        this.db.appendWorkflowLog(req.id, '[实时插话]', `已向运行中 Agent 注入实时纠偏指令：${effectiveContent.slice(0, 80)}`);
      }
      return msg;
    }

    // Untrusted group messages must not kill an owner's active privileged run
    if (!isUntrustedGroupSender) {
      this.interruptRun(req.id);
    }

    const msg = this.db.createMessage({
      requirementId: req.id,
      actorId: input.actorId ?? 'actor_human_local',
      msgType: 'text',
      content: effectiveContent,
      payload: msgPayload,
      sourceChannel: input.sourceChannel ?? 'desktop',
      externalMsgId: input.externalMsgId ?? null,
    });
    this.emit({ type: 'message_created', requirementId: req.id, message: msg });

    if (matchedActors.length > 0) {
      const primary = matchedActors[0];
      const presenceList = await this.getActorsPresence();
      const presenceMap = new Map(presenceList.map((p) => [p.actorId, p]));

      const updated = this.db.updateRequirement(req.id, {
        batonActorId: primary.id,
        status: primary.kind === 'agent' ? 'idle' : 'waiting_human',
      });
      this.emit({ type: 'requirement_updated', requirement: updated });

      for (const target of matchedActors) {
        if (target.kind !== 'agent') {
          const info = presenceMap.get(target.id);
          const isOnline = info?.presence === 'online';
          this.emit({
            type: 'human_mentioned',
            requirementId: req.id,
            requirementTitle: req.title,
            targetActor: target,
            isOnline,
            previewText: input.content.slice(0, 120),
          });
          const noticeText = isOnline
            ? `已通知在线成员「${target.name}」并移交当前任务。`
            : `成员「${target.name}」当前离线（${info?.reason ?? '离线'}），已记入待办并推送提醒。`;
          const noticeMsg = this.db.createMessage({
            requirementId: req.id,
            actorId: target.id,
            msgType: 'text',
            content: noticeText,
            syncToIm: true,
          });
          this.emit({ type: 'message_created', requirementId: req.id, message: noticeMsg });

          // If this enterprise employee has an active AI Digital Twin, classify intent & route workflow!
          const hubUser = this.db.getHubUserByActorId(target.id);
          if (hubUser && hubUser.twinMode !== 'off') {
            const senderActor = this.db.getActor(input.actorId ?? 'actor_human_local');
            const classification = classifyTwinIntent(input.content, hubUser.roleTitle);
            const devMode = this.db.listActors().find((a) => a.kind === 'agent' && a.roleKey === 'dev');
            if (classification.intent === 'task_delegate' && classification.suggestedWorkflow === 'code_build' && devMode) {
              await this.dispatchToColleague(req, devMode, target, {
                fromActorName: senderActor?.name ?? '同事',
                triggerText: input.content,
                autoStart: hubUser.twinMode === 'autopilot',
                isOnline,
              });
            } else if (classification.intent === 'task_delegate' && isOnline) {
              const workspace = this.db.getWorkspace(req.workspaceId);
              // Package full context envelope and dispatch to target employee's own local Kite Runner!
              const latestSpec = this.db.getLatestSpec(req.id);
              const actorsMap = new Map(this.db.listActors().map((a) => [a.id, a]));
              const recentDialogue = this.db
                .listMessages(req.id)
                .filter((m) => m.msgType === 'text')
                .slice(-12)
                .map((m) => ({
                  actorName: actorsMap.get(m.actorId)?.name ?? m.actorId,
                  content: m.content.slice(0, 600),
                }));
              const envelope: TaskDispatchEnvelope = {
                dispatchId: `disp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                requirementId: req.id,
                requirementTitle: req.title,
                requirementKind: req.kind,
                stage: req.stage,
                fromActorName: senderActor?.name ?? '同事',
                targetActorId: target.id,
                targetActorName: target.name,
                targetRoleTitle: hubUser.roleTitle,
                twinMode: hubUser.twinMode,
                twinPrompt: hubUser.twinPrompt,
                intent: classification.intent,
                suggestedWorkflow: classification.suggestedWorkflow,
                intentReason: classification.reason,
                triggerText: input.content,
                specMd: latestSpec?.contentMd ?? null,
                acChecklist: latestSpec?.acChecklist ?? [],
                recentDialogue,
                createdAt: Date.now(),
                workspaceName: workspace?.name,
                repoRemoteUrl: await this.remoteUrlFor(workspace),
                baseBranch: workspace?.defaultBranch ?? 'main',
                requirementBranch: req.branchName?.startsWith('req/') ? req.branchName : null,
              };
              this.emit({ type: 'task_dispatch', envelope });
              const dispatchMsg = this.db.createMessage({
                requirementId: req.id,
                actorId: target.id,
                msgType: 'text',
                content: `已打包需求上下文（${latestSpec ? `Living Spec v${latestSpec.version} · ${latestSpec.acChecklist.length} 条 AC` : '当前对话上下文'}）派发至 **${target.name}**（${hubUser.roleTitle}）本机环境，${
                  hubUser.twinMode === 'autopilot'
                    ? '本机分身已自动接单执行中…'
                    : '等待本机确认启动分身执行。'
                }`,
                payload: {
                  isTwin: true,
                  twinOwnerName: target.name,
                  twinMode: hubUser.twinMode,
                  twinIntent: classification.intent,
                  suggestedWorkflow: classification.suggestedWorkflow,
                  intentReason: classification.reason,
                } satisfies TwinMessagePayload,
                syncToIm: true,
              });
              this.emit({ type: 'message_created', requirementId: req.id, message: dispatchMsg });
              this.db.appendWorkflowLog(
                req.id,
                '[本机任务派发]',
                `已向 ${target.name} 本机派发 ${classification.suggestedWorkflow} 任务（${envelope.dispatchId}）`
              );
            } else {
              void this.triggerEmployeeTwin(req.id, target, hubUser, input.content, isOnline);
            }
          }
          continue;
        }
        void this.triggerBatonRun(req.id, target.id);
      }
      return msg;
    }

    let targetActorId = req.batonActorId;
    const preferredRoleActor =
      explicitRoleActor ??
      (input.preferredMode ? this.db.getActorByRole(input.preferredMode) : null);

    if (preferredRoleActor) {
      targetActorId = preferredRoleActor.id;
      const updated = this.db.updateRequirement(req.id, {
        batonActorId: preferredRoleActor.id,
        status: 'idle',
      });
      this.emit({ type: 'requirement_updated', requirement: updated });
    } else {
      const senderId = input.actorId ?? 'actor_human_local';
      const currentBaton = targetActorId ? this.db.getActor(targetActorId) : null;
      if (
        !currentBaton ||
        (currentBaton.kind !== 'agent' &&
          (req.kind === 'chat' ||
            currentBaton.id === 'actor_human_local' ||
            currentBaton.id === senderId))
      ) {
        const fallbackRole = STAGE_DEFAULT_ROLE[req.stage] ?? 'dev';
        const fallbackActor = this.db.getActorByRole(fallbackRole);
        if (fallbackActor) {
          targetActorId = fallbackActor.id;
          const updated = this.db.updateRequirement(req.id, {
            batonActorId: fallbackActor.id,
            status: 'idle',
          });
          this.emit({ type: 'requirement_updated', requirement: updated });
        }
      }
    }

    if (targetActorId) {
      void this.triggerBatonRun(req.id, targetActorId);
    }

    return msg;
  }

  /**
   * Accepts an execution result pushed back from an employee's local Kite Runner
   * after processing a `task_dispatch` envelope on their own machine.
   */
  recordRemoteRunnerResult(
    requirementId: string,
    input: {
      actorId: string;
      content: string;
      twinPayload: TwinMessagePayload;
      updatedSpecMd?: string;
      updatedAcChecklist?: AcItem[];
      changeSummary?: string;
      executedBy?: ExecutedBy;
      branchName?: string;
      dispatchId?: string;
      failed?: boolean;
    }
  ): Message {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const dispatch = input.dispatchId ? this.db.getRemoteDispatch(input.dispatchId) : null;
    if (dispatch && dispatch.requirementId !== requirementId) throw new Error('派发记录不属于这个需求');
    if (dispatch && (dispatch.status === 'cancelled' || dispatch.status === 'done')) {
      throw new RemoteDispatchClosedError(dispatch.status);
    }
    const authorId = dispatch?.modeActorId ?? input.actorId;

    if (input.updatedSpecMd && input.updatedSpecMd.trim()) {
      const savedSpec = this.db.createSpecVersion({
        requirementId,
        contentMd: input.updatedSpecMd,
        acChecklist: input.updatedAcChecklist ?? this.db.getLatestSpec(requirementId)?.acChecklist ?? [],
        authorActorId: authorId,
        changeSummary: input.changeSummary || `[${input.twinPayload.twinOwnerName} · 本机分身] 更新需求规格`,
      });
      this.emit({ type: 'spec_updated', requirementId, spec: savedSpec });
    }

    const isSelfModeRun =
      input.twinPayload.isTwin === false ||
      input.twinPayload.intentReason === '自由对话在发起人本机直接执行' ||
      /只在开发负责人本机执行$/.test(input.twinPayload.intentReason || '');

    const flushed = dispatch ? this.remoteFlushedSegments.get(dispatch.id) : undefined;
    if (dispatch) {
      this.remoteTextBuffers.delete(dispatch.id);
      this.remoteFlushedSegments.delete(dispatch.id);
    }

    let finalContent = input.content;
    if (flushed && flushed.rawPrefix && finalContent.startsWith(flushed.rawPrefix)) {
      finalContent = finalContent.slice(flushed.rawPrefix.length);
    }
    const trimmedContent = finalContent.trim();

    let msg: Message;
    if (!trimmedContent && flushed && !input.failed) {
      msg = flushed.lastMessage;
    } else {
      msg = this.db.createMessage({
        requirementId,
        actorId: authorId,
        msgType: 'text',
        content: trimmedContent || input.content || '已完成执行。',
        payload: isSelfModeRun
          ? input.executedBy
            ? { executedBy: input.executedBy }
            : null
          : input.executedBy
            ? { ...input.twinPayload, isTwin: true, executedBy: input.executedBy }
            : { ...input.twinPayload, isTwin: true },
        syncToIm: true,
      });
      this.emit({ type: 'message_created', requirementId, message: msg });
    }

    let flags = { waitingHuman: false, autoWake: false };
    if (dispatch) {
      flags = this.remoteRunFlags.get(dispatch.id) ?? flags;
      this.remoteRunFlags.delete(dispatch.id);
      if (dispatch.runId) {
        const finished = this.db.finishAgentRun(dispatch.runId, {
          status: input.failed ? 'failed' : 'completed',
          ...(input.failed ? { errorMessage: input.content.slice(0, 500) } : {}),
        });
        if (finished) this.emit({ type: 'run_finished', run: finished });
      }
      this.db.updateRemoteDispatch(dispatch.id, { status: 'done' });
    }

    const branchName = input.branchName ?? null;
    if (!this.hasActiveRun(requirementId)) {
      const updatedReq = this.db.updateRequirement(requirementId, {
        status: flags.waitingHuman ? 'waiting_human' : input.failed ? 'blocked' : 'idle',
        ...(branchName && !req.branchName?.startsWith('req/') ? { branchName } : {}),
      });
      this.emit({ type: 'requirement_updated', requirement: updatedReq });
    }
    this.db.appendWorkflowLog(
      requirementId,
      isSelfModeRun ? '[本机执行回传]' : '[本机分身回传]',
      `${input.twinPayload.twinOwnerName} 本机执行完成并已回传结果${input.twinPayload.executedOnHost ? ` (${input.twinPayload.executedOnHost})` : ''}`
    );
    if (flags.autoWake && !flags.waitingHuman) void this.triggerBatonRun(requirementId);
    return msg;
  }

  getRemoteDispatch(dispatchId: string): RemoteDispatch | null {
    return this.db.getRemoteDispatch(dispatchId);
  }

  /** Starts every dispatch that waited for this person to come online. */
  async flushQueuedDispatches(ownerActorId: string): Promise<number> {
    const queued = this.db.listRemoteDispatches({ ownerActorId, status: 'queued' });
    for (const d of queued) await this.startRemoteDispatch(d.id);
    return queued.length;
  }

  /** Streams what the owner's machine is doing into the Hub run so everyone watches the same trace. */
  recordRemoteRunEvents(dispatchId: string, events: RemoteRunEvent[]): void {
    const d = this.requireRunningDispatch(dispatchId);
    const runId = d.runId!;
    const requirementId = d.requirementId;
    const actorId = d.modeActorId;
    const owner = this.db.getActor(d.ownerActorId);
    const modeActor = this.db.getActor(actorId);

    const flushPreToolSegment = () => {
      const buf = this.remoteTextBuffers.get(dispatchId);
      const rawSeg = buf ? buf.toString() : '';
      const trimmedSeg = rawSeg.trim();
      this.remoteTextBuffers.delete(dispatchId);
      if (!trimmedSeg) return;
      const segMsg = this.db.createMessage({
        requirementId,
        actorId,
        msgType: 'text',
        content: trimmedSeg,
        payload: owner
          ? {
              executedBy: {
                ownerActorId: owner.id,
                ownerName: owner.name,
                mode: modeActor?.roleKey ?? null,
                location: 'hub',
              },
            }
          : null,
        syncToIm: false,
      });
      const prev = this.remoteFlushedSegments.get(dispatchId);
      this.remoteFlushedSegments.set(dispatchId, {
        rawPrefix: `${prev?.rawPrefix ?? ''}${rawSeg}`,
        lastMessage: segMsg,
      });
      this.emit({ type: 'message_created', requirementId, message: segMsg });
    };

    for (const event of events) {
      if (event.type === 'text_delta') {
        let buf = this.remoteTextBuffers.get(dispatchId);
        if (!buf) {
          buf = createBoundedRunText();
          this.remoteTextBuffers.set(dispatchId, buf);
        }
        buf.append(event.text);
        this.emit({ type: 'text_delta', requirementId, runId, actorId, text: event.text });
      } else if (event.type === 'tool_call') {
        flushPreToolSegment();
        this.remoteToolArgs.set(`${dispatchId}:${event.callId}`, event.args);
        this.emit({ type: 'tool_call', requirementId, runId, actorId, callId: event.callId, toolName: event.toolName, args: event.args });
      } else if (event.type === 'tool_result') {
        const key = `${dispatchId}:${event.callId}`;
        const args = this.remoteToolArgs.get(key) ?? {};
        this.remoteToolArgs.delete(key);
        const result = boundToolResult(event.result);
        this.emit({ type: 'tool_result', requirementId, runId, actorId, callId: event.callId, toolName: event.toolName, result, isError: event.isError });
        if (UI_CARD_TOOLS.has(event.toolName)) continue;
        const tracePayload: ToolTracePayload = { callId: event.callId, toolName: event.toolName, args, result, isError: event.isError };
        const traceMsg = this.db.createMessage({
          requirementId,
          actorId,
          msgType: 'tool_trace',
          content: `调用工具 ${event.toolName}`,
          payload: tracePayload,
          syncToIm: false,
        });
        this.emit({ type: 'message_created', requirementId, message: traceMsg });
      }
    }
  }

  /** Applies a Hub-record tool (spec, AC, evidence, clarification, handoff) that a run on the owner's machine called. */
  async applyRemoteTool(dispatchId: string, toolName: RemoteToolName, args: Record<string, unknown>): Promise<unknown> {
    const d = this.requireRunningDispatch(dispatchId);
    const requirementId = d.requirementId;
    const req = this.db.getRequirement(requirementId);
    const workspace = req ? this.db.getWorkspace(req.workspaceId) : null;
    const actor = this.db.getActor(d.modeActorId);
    if (!req || !workspace || !actor) throw new Error('派发对应的需求或模式已不存在');
    const flags = this.remoteRunFlags.get(dispatchId) ?? { waitingHuman: false, autoWake: false };
    this.remoteRunFlags.set(dispatchId, flags);

    switch (toolName) {
      case 'update_spec':
        return this.applySpecUpdate(requirementId, actor.id, workspace, {
          contentMd: String(args.contentMd ?? ''),
          acChecklist: Array.isArray(args.acChecklist) ? (args.acChecklist as AcItem[]) : [],
          changeSummary: String(args.changeSummary ?? ''),
        });
      case 'check_ac_item':
        return this.applyAcCheck(requirementId, actor.id, workspace, {
          acId: String(args.acId ?? ''),
          status: (args.status as AcStatus) ?? 'todo',
          evidence: String(args.evidence ?? ''),
        });
      case 'attach_evidence':
        return this.db.createEvidence({
          requirementId,
          acId: String(args.acId ?? ''),
          kind: (args.kind as EvidenceKind) ?? 'command_output',
          title: String(args.title ?? ''),
          content: String(args.content ?? ''),
          createdBy: `${actor.name} · ${this.db.getActor(d.ownerActorId)?.name ?? '持棒人'}本机`,
        });
      case 'ask_clarification':
        flags.waitingHuman = true;
        return this.applyClarificationCard(requirementId, actor.id, {
          title: String(args.title ?? ''),
          questions: Array.isArray(args.questions) ? (args.questions as ClarificationQuestion[]) : [],
        });
      case 'handoff_baton': {
        const res = await this.attemptVerifiedHandoff(
          requirementId,
          actor.id,
          {
            toRole: args.toRole as RoleKey,
            toStage: args.toStage as RequirementStage,
            summary: String(args.summary ?? ''),
            artifacts: Array.isArray(args.artifacts) ? (args.artifacts as string[]) : [],
            openRisks: Array.isArray(args.openRisks) ? (args.openRisks as string[]) : [],
          },
          { remoteAttestation: (args.harnessAttestation as HandoffCardPayload['harnessAttestation']) ?? undefined }
        );
        if (res.waitingHuman) flags.waitingHuman = true;
        if (res.autoWakeNextBaton) flags.autoWake = true;
        return res;
      }
      default:
        throw new Error(`本机不能转交这个工具给 Hub：${String(toolName)}`);
    }
  }

  /** Stores what the owner's machine reports about the requirement branch; this is all the Hub knows about unpushed work. */
  recordBranchReport(report: Omit<BranchReport, 'updatedAt'>): BranchReport {
    const req = this.db.getRequirement(report.requirementId);
    if (!req) throw new Error(`Requirement not found: ${report.requirementId}`);
    const saved = this.db.upsertBranchReport({ ...report, updatedAt: Date.now() });
    if (report.branchName.startsWith('req/') && req.branchName !== report.branchName) {
      const updated = this.db.updateRequirement(req.id, { branchName: report.branchName });
      this.emit({ type: 'requirement_updated', requirement: updated });
    }
    this.emit({ type: 'branch_report_updated', requirementId: req.id, report: saved });
    return saved;
  }

  private requireRunningDispatch(dispatchId: string): RemoteDispatch {
    const d = this.db.getRemoteDispatch(dispatchId);
    if (!d) throw new Error(`派发记录不存在：${dispatchId}`);
    if (d.status !== 'running' || !d.runId) throw new RemoteDispatchClosedError(d.status);
    return d;
  }

  private applySpecUpdate(
    requirementId: string,
    actorId: string,
    workspace: Workspace,
    input: { contentMd: string; acChecklist: AcItem[]; changeSummary: string }
  ): RequirementSpec {
    const spec = this.db.createSpecVersion({
      requirementId,
      contentMd: input.contentMd,
      acChecklist: input.acChecklist,
      authorActorId: actorId,
      changeSummary: input.changeSummary,
    });
    this.mirrorSpecToDisk(workspace, spec);
    this.emit({ type: 'spec_updated', requirementId, spec });
    const diffPayload: SpecDiffPayload = {
      version: spec.version,
      summary: spec.changeSummary,
      acCount: spec.acChecklist.length,
    };
    const msg = this.db.createMessage({
      requirementId,
      actorId,
      msgType: 'spec_diff',
      content: `更新了 Living Spec v${spec.version}：${spec.changeSummary}`,
      payload: diffPayload,
    });
    this.emit({ type: 'message_created', requirementId, message: msg });
    return spec;
  }

  private applyClarificationCard(
    requirementId: string,
    actorId: string,
    input: { title: string; questions: ClarificationQuestion[] }
  ): Message {
    const cardPayload: ClarificationCardPayload = {
      title: input.title,
      questions: input.questions,
      answered: false,
    };
    const msg = this.db.createMessage({
      requirementId,
      actorId,
      msgType: 'clarification_card',
      content: input.title,
      payload: cardPayload,
      syncToIm: true,
    });
    this.emit({ type: 'message_created', requirementId, message: msg });
    return msg;
  }

  private applyAcCheck(
    requirementId: string,
    actorId: string,
    workspace: Workspace,
    input: { acId: string; status: AcStatus; evidence: string }
  ): RequirementSpec | null {
    const latest = this.db.getLatestSpec(requirementId);
    if (!latest) return null;
    const updatedAc = latest.acChecklist.map((item) =>
      item.id === input.acId ? { ...item, status: input.status, evidence: input.evidence } : item
    );
    const spec = this.db.createSpecVersion({
      requirementId,
      contentMd: latest.contentMd,
      acChecklist: updatedAc,
      authorActorId: actorId,
      changeSummary: `更新 ${input.acId} 状态为 ${input.status}`,
      isLocked: latest.isLocked,
    });
    this.mirrorSpecToDisk(workspace, spec);
    this.emit({ type: 'spec_updated', requirementId, spec });
    return spec;
  }

  /**
   * Employee AI Digital Twin: when a colleague is @-mentioned, their personal AI Twin
   * classifies intent first (quick reply / task delegation / human decision) and either
   * responds/drafts a workflow artifact or explicitly escalates to the human owner.
   */
  async triggerEmployeeTwin(
    requirementId: string,
    targetActor: Actor,
    hubUser: HubUser,
    triggerText: string,
    isOwnerOnline: boolean
  ): Promise<Message | null> {
    const req = this.db.getRequirement(requirementId);
    if (!req) return null;
    const workspace = this.db.getWorkspace(req.workspaceId);
    if (!workspace) return null;

    const classification = classifyTwinIntent(triggerText, hubUser.roleTitle);
    const twinPayload: TwinMessagePayload = {
      isTwin: true,
      twinOwnerName: targetActor.name,
      twinMode: hubUser.twinMode,
      twinIntent: classification.intent,
      suggestedWorkflow: classification.suggestedWorkflow,
      intentReason: classification.reason,
    };

    const modeHint =
      hubUser.twinMode === 'copilot'
        ? `当前为「副驾起草」模式，以上内容待 ${targetActor.name} 本人确认。`
        : `当前为「自动托管」模式，已按授权自动推进。`;

    // 1) Decisions & approvals NEVER bypass the human owner
    if (classification.intent === 'human_decision') {
      const content = [
        `我已拦截并分析这条 @ 提及：**${classification.reason}**。`,
        '',
        `此类业务决策/审批不会由分身越权代答，已整理上下文并强提醒 **${targetActor.name}**（当前${isOwnerOnline ? '在线' : '离线'}）本人拍板。`,
      ].join('\n');
      const twinMsg = this.db.createMessage({
        requirementId,
        actorId: targetActor.id,
        msgType: 'text',
        content,
        payload: twinPayload,
        syncToIm: true,
      });
      this.emit({ type: 'message_created', requirementId, message: twinMsg });
      this.db.appendWorkflowLog(
        requirementId,
        '[员工分身]',
        `${targetActor.name} 的 AI 分身识别为「需本人拍板」，已保留等待真人确认`
      );
      return twinMsg;
    }

    // 2) Try real LLM execution via NativeRuntime when a real provider is configured on Hub
    const settings = this.db.getSettings();
    const activeProfile = settings.activeModelProfileId
      ? (settings.modelProfiles ?? []).find((p) => p.id === settings.activeModelProfileId)
      : undefined;
    const activeProvider = activeProfile?.provider ?? settings.provider;
    const activeApiKey = activeProfile?.apiKey || settings.apiKey;

    if (activeProvider !== 'demo' && activeApiKey) {
      const runtime = this.runtimes.get('native');
      if (runtime) {
        const cleanedRequest = triggerText.replace(/@\S+/g, '').trim() || triggerText;
        const workflowDirective =
          classification.suggestedWorkflow === 'spec_draft'
            ? '请先基于当前项目代码现状，直接起草一份结构化的需求方案与可验收 AC 清单草稿。'
            : classification.suggestedWorkflow === 'code_build'
              ? '请先检查相关代码文件，给出精准的改动方案、涉及文件清单与验证步骤。'
              : '请以简洁、礼貌、专业的中文直接回应这条轻咨询，不要启动重型流程。';

        const twinActor: Actor = {
          ...targetActor,
          kind: 'agent',
          name: `${targetActor.name} · AI分身`,
          runtimeType: 'native',
          allowedTools:
            hubUser.twinMode === 'autopilot' && classification.suggestedWorkflow !== 'chat_reply'
              ? ['list_dir', 'read_file', 'grep_search', 'update_spec', 'git_diff']
              : ['list_dir', 'read_file', 'grep_search'],
          systemPrompt: [
            `你是企业员工「${targetActor.name}」（岗位：${hubUser.roleTitle}）的专属 AI 数字分身。`,
            hubUser.twinPrompt ? `本人定制指令：${hubUser.twinPrompt}` : '',
            `本次意图识别结果：${classification.intent} → ${classification.suggestedWorkflow}（${classification.reason}）。`,
            workflowDirective,
            `注意：回复末尾用一句话注明「${modeHint}」。`,
          ]
            .filter(Boolean)
            .join('\n'),
        };

        const actorsById = new Map(this.db.listActors().map((a) => [a.id, a]));
        const latestSpec = this.db.getLatestSpec(requirementId);
        const ctx = compileRunContext({
          requirement: req,
          workspace,
          project: req.projectId ? this.db.getProject(req.projectId) : null,
          actor: twinActor,
          latestSpec,
          allMessages: this.db.listMessages(requirementId),
          actorsById,
          worktreeStatusSummary: 'Hub Twin context',
          settings,
        });

        const controller = new AbortController();
        const runText = createBoundedRunText();
        try {
          for await (const chunk of runtime.run(
            ctx,
            {
              updateSpec: async (specInput) => {
                const saved = this.db.createSpecVersion({
                  requirementId,
                  contentMd: specInput.contentMd,
                  acChecklist: specInput.acChecklist,
                  authorActorId: targetActor.id,
                  changeSummary: `[${targetActor.name} · AI分身] ${specInput.changeSummary}`,
                });
                this.emit({ type: 'spec_updated', requirementId, spec: saved });
                return saved;
              },
              askClarification: async () => {
                throw new Error('Twin quick run does not emit clarification cards');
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
            },
            controller.signal
          )) {
            if (chunk.type === 'text_delta') {
              runText.append(chunk.text);
              this.emit({
                type: 'text_delta',
                requirementId,
                runId: `twin_${Date.now()}`,
                actorId: targetActor.id,
                text: chunk.text,
              });
            }
          }
          const finalContent = runText.toString().trim();
          if (finalContent) {
            const twinMsg = this.db.createMessage({
              requirementId,
              actorId: targetActor.id,
              msgType: 'text',
              content: finalContent,
              payload: twinPayload,
              syncToIm: true,
            });
            this.emit({ type: 'message_created', requirementId, message: twinMsg });
            return twinMsg;
          }
        } catch (err) {
          this.db.appendWorkflowLog(
            requirementId,
            '[员工分身降级]',
            `模型调用失败（${err instanceof Error ? err.message : String(err)}），已回退本地意图模板`
          );
          // Fall through to deterministic fallback below
        }
        void cleanedRequest;
      }
    }

    // 3) Deterministic zero-key Twin response (works immediately on fresh Hub before API key is configured)
    const cleaned = triggerText.replace(/@\S+/g, '').trim() || triggerText;
    let replyBody: string;
    if (classification.suggestedWorkflow === 'spec_draft') {
      replyBody = [
        `收到！我是 **${targetActor.name}**（${hubUser.roleTitle}）的 AI 分身，已识别为 **需求/方案委派**（${classification.reason}）。`,
        '',
        `### 初步需求草案：${cleaned.slice(0, 60)}`,
        `- **背景目标**：${cleaned}`,
        `- **建议验收标准 (AC 草案)**：`,
        `  1. \`AC-1\`：明确入口迁移位置与原有入口的兼容/隐藏策略`,
        `  2. \`AC-2\`：覆盖核心交互（打开、保存、ESC 关闭）与边界状态`,
        `  3. \`AC-3\`：通过 \`pnpm typecheck\` 与相关单测回归验证`,
        '',
        `> 💡 ${modeHint} 可点击上方「转为正式需求」或继续补充细节，由 **@产品经理 / @研发** 接力落地。`,
      ].join('\n');
    } else if (classification.suggestedWorkflow === 'code_build') {
      replyBody = [
        `收到！我是 **${targetActor.name}**（${hubUser.roleTitle}）的 AI 分身，已识别为 **研发任务委派**（${classification.reason}）。`,
        '',
        `- **待办摘要**：${cleaned}`,
        `- **建议流转**：先由 **@研发** 在隔离 Worktree 内定位代码并提交修改计划，再由 **@评审** 跑验证门禁。`,
        '',
        `> 💡 ${modeHint}`,
      ].join('\n');
    } else {
      replyBody = [
        `你好！我是 **${targetActor.name}**（${hubUser.roleTitle}）的 AI 分身。`,
        '',
        `**${targetActor.name}** 当前状态为 **${isOwnerOnline ? '在线' : '离线'}**，我已将你的消息同步提醒给本人。`,
        `如果你有明确的需求或开发任务需要我先起草方案/拆解 AC，可以直接描述具体目标，我会自动进入对应工作流。`,
        '',
        `> 💡 ${modeHint}`,
      ].join('\n');
    }

    const twinMsg = this.db.createMessage({
      requirementId,
      actorId: targetActor.id,
      msgType: 'text',
      content: replyBody,
      payload: twinPayload,
      syncToIm: true,
    });
    this.emit({ type: 'message_created', requirementId, message: twinMsg });
    this.db.appendWorkflowLog(
      requirementId,
      '[员工分身]',
      `${targetActor.name} 的 AI 分身已响应（意图=${classification.intent} → ${classification.suggestedWorkflow}）`
    );
    return twinMsg;
  }

  async submitClarificationAnswers(input: {
    requirementId: string;
    messageId: string;
    answers: Record<string, string>;
    autoTriggerRun?: boolean;
  }): Promise<void> {
    const msg = this.db.getMessage(input.messageId);
    if (!msg || msg.msgType !== 'clarification_card' || !msg.payload) {
      throw new Error('Clarification card not found');
    }
    if (msg.requirementId !== input.requirementId) {
      throw new Error('Clarification card does not belong to this requirement');
    }

    const payload = msg.payload as ClarificationCardPayload;
    if (payload.answered) {
      throw new Error('Clarification card already answered');
    }
    const updatedQuestions = payload.questions.map((q) => ({
      ...q,
      answer: input.answers[q.id] ?? q.answer ?? '',
    }));

    const updatedPayload: ClarificationCardPayload = {
      ...payload,
      questions: updatedQuestions,
      answered: true,
    };
    this.db.updateMessagePayload(msg.id, updatedPayload);

    const tentativeQuestions = updatedQuestions.filter((q) =>
      (q.answer ?? '').includes('[暂定')
    );
    if (tentativeQuestions.length > 0) {
      const req = this.db.getRequirement(input.requirementId);
      const latest = this.db.getLatestSpec(input.requirementId);
      const baseMd = latest?.contentMd ?? `# ${req?.title ?? input.requirementId}\n`;
      const deferredBlock = [
        '\n## 暂定待决事项（留待方案阶段）',
        ...tentativeQuestions.map((q) => `- [ ] **${q.question}** — ${q.answer}`),
      ].join('\n');
      const nextMd = `${baseMd.trimEnd()}\n${deferredBlock}\n`;
      this.saveHumanSpecEdit({
        requirementId: input.requirementId,
        contentMd: nextMd,
        acChecklist: latest?.acChecklist ?? [],
        changeSummary: `记录 ${tentativeQuestions.length} 项暂定待决问题（留待方案阶段）`,
      });
      this.db.appendWorkflowLog(
        input.requirementId,
        '我',
        `[澄清暂定] 已将 ${tentativeQuestions.length} 项待决问题记录至 Living Spec，留待技术方案阶段定夺`
      );
    }

    const summaryLines = updatedQuestions.map(
      (q, idx) => `${idx + 1}. **${q.question}**\n   → ${q.answer || '（未填写）'}`
    );

    const reply = this.db.createMessage({
      requirementId: input.requirementId,
      actorId: 'actor_human_local',
      msgType: 'text',
      content: `已完成需求澄清回答：\n${summaryLines.join('\n')}`,
      sourceChannel: 'desktop',
    });
    this.emit({ type: 'message_created', requirementId: input.requirementId, message: reply });

    const updatedReq = this.db.updateRequirement(input.requirementId, { status: 'idle' });
    this.emit({ type: 'requirement_updated', requirement: updatedReq });

    if (input.autoTriggerRun !== false) {
      void this.triggerBatonRun(input.requirementId);
    }
  }

  async resolveGate(input: {
    requirementId: string;
    messageId: string;
    decision: 'approved' | 'rejected';
    feedback?: string;
    nextActorId?: string;
    decidedBy?: string;
    autoTriggerRun?: boolean;
  }): Promise<Requirement> {
    const msg = this.db.getMessage(input.messageId);
    if (!msg || msg.msgType !== 'gate_card' || !msg.payload) {
      throw new Error('Gate card not found');
    }
    if (msg.requirementId !== input.requirementId) {
      throw new Error('Gate card does not belong to this requirement');
    }

    const payload = msg.payload as GateCardPayload;
    if (payload.decision !== 'pending') {
      throw new Error(`Gate card already resolved: ${payload.decision}`);
    }
    const updatedPayload: GateCardPayload = {
      ...payload,
      decision: input.decision,
      decidedBy: input.decidedBy ?? 'actor_human_local',
      decidedAt: Date.now(),
      feedback: input.feedback,
    };
    this.db.updateMessagePayload(msg.id, updatedPayload);
    if (input.decidedBy) this.runInitiators.set(input.requirementId, input.decidedBy);

    if (input.decision === 'rejected') {
      const feedbackMsg = this.db.createMessage({
        requirementId: input.requirementId,
        actorId: 'actor_human_local',
        msgType: 'text',
        content: input.feedback?.trim()
          ? `未通过门控，请继续调整：${input.feedback.trim()}`
          : '暂不交棒，请按当前阶段继续完善。',
      });
      this.emit({ type: 'message_created', requirementId: input.requirementId, message: feedbackMsg });
      const updatedReq = this.db.updateRequirement(input.requirementId, { status: 'idle' });
      this.emit({ type: 'requirement_updated', requirement: updatedReq });
      if (input.feedback?.trim() && input.autoTriggerRun !== false) {
        void this.triggerBatonRun(input.requirementId);
      }
      return updatedReq;
    }

    if (payload.gateKind === 'execution_plan') {
      this.planModeRequirements.delete(input.requirementId);
      this.db.appendWorkflowLog(input.requirementId, '[计划获批]', '人类已批准执行计划，已解锁写文件权限');
      const updatedReq = this.db.updateRequirement(input.requirementId, { status: 'idle' });
      this.emit({ type: 'requirement_updated', requirement: updatedReq });
      if (input.autoTriggerRun !== false && updatedReq.batonActorId) {
        void this.triggerBatonRun(input.requirementId);
      }
      return updatedReq;
    }

    // Approved!
    if (payload.lockSpecOnApprove) {
      const locked = this.db.lockLatestSpec(input.requirementId);
      if (locked) {
        this.emit({ type: 'spec_updated', requirementId: input.requirementId, spec: locked });
      }
    }

    const nextRole = payload.nextRole ?? STAGE_DEFAULT_ROLE[payload.toStage];
    const nextActor = input.nextActorId
      ? this.db.getActor(input.nextActorId)
      : nextRole
        ? this.db.getActorByRole(nextRole)
        : null;

    let updatedReq = this.db.updateRequirement(input.requirementId, {
      stage: payload.toStage,
      batonActorId: payload.toStage === 'done' ? null : nextActor?.id ?? null,
      status:
        payload.toStage === 'done'
          ? 'idle'
          : nextActor && nextActor.kind !== 'agent'
            ? 'waiting_human'
            : 'idle',
    });

    // Entering build stage automatically provisions an isolated Git Worktree
    if (payload.toStage === 'build' && !updatedReq.worktreePath) {
      updatedReq = await this.ensureRequirementWorktree(input.requirementId);
    }

    this.emit({ type: 'requirement_updated', requirement: updatedReq });

    if (payload.toStage !== 'done' && nextActor) {
      if (nextActor.kind !== 'agent') {
        const presenceList = await this.getActorsPresence();
        const isOnline =
          presenceList.find((p) => p.actorId === nextActor.id)?.presence === 'online';
        const sender = this.db.getActor(input.decidedBy ?? 'actor_human_local');
        const handoffInstruction = `阶段已流转至「${STAGE_LABELS[payload.toStage]}」，已正式移交给你跟进：${payload.description}`;
        this.emit({
          type: 'human_mentioned',
          requirementId: updatedReq.id,
          requirementTitle: updatedReq.title,
          targetActor: nextActor,
          isOnline,
          previewText: handoffInstruction.slice(0, 120),
        });
        const noticeMsg = this.db.createMessage({
          requirementId: updatedReq.id,
          actorId: nextActor.id,
          msgType: 'text',
          content: isOnline
            ? `已通知在线成员「${nextActor.name}」并移交当前任务（${STAGE_LABELS[payload.toStage]}）。`
            : `成员「${nextActor.name}」当前离线，已将「${STAGE_LABELS[payload.toStage]}」任务记入待办并推送提醒。`,
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId: updatedReq.id, message: noticeMsg });

        const hubUser = this.db.getHubUserByActorId(nextActor.id);
        if (hubUser && hubUser.twinMode !== 'off' && isOnline) {
          const latestSpec = this.db.getLatestSpec(updatedReq.id);
          const actorsMap = new Map(this.db.listActors().map((a) => [a.id, a]));
          const recentDialogue = this.db
            .listMessages(updatedReq.id)
            .filter((m) => m.msgType === 'text')
            .slice(-12)
            .map((m) => ({
              actorName: actorsMap.get(m.actorId)?.name ?? m.actorId,
              content: m.content.slice(0, 600),
            }));
          const envelope: TaskDispatchEnvelope = {
            dispatchId: `disp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            requirementId: updatedReq.id,
            requirementTitle: updatedReq.title,
            requirementKind: updatedReq.kind,
            stage: updatedReq.stage,
            fromActorName: sender?.name ?? '同事',
            targetActorId: nextActor.id,
            targetActorName: nextActor.name,
            targetRoleTitle: hubUser.roleTitle,
            twinMode: hubUser.twinMode,
            twinPrompt: hubUser.twinPrompt,
            intent: 'task_delegate',
            suggestedWorkflow: payload.toStage === 'build' ? 'code_build' : 'spec_draft',
            intentReason: `门控放行移交至「${STAGE_LABELS[payload.toStage]}」`,
            triggerText: handoffInstruction,
            specMd: latestSpec?.contentMd ?? null,
            acChecklist: latestSpec?.acChecklist ?? [],
            recentDialogue,
            createdAt: Date.now(),
          };
          this.emit({ type: 'task_dispatch', envelope });
        }
      } else if (input.autoTriggerRun !== false) {
        void this.triggerBatonRun(input.requirementId);
      }
    }

    return updatedReq;
  }

  setPlanMode(requirementId: string, active: boolean): void {
    if (active) {
      this.planModeRequirements.add(requirementId);
    } else {
      this.planModeRequirements.delete(requirementId);
    }
  }

  isPlanModeActive(requirementId: string): boolean {
    return this.planModeRequirements.has(requirementId);
  }

  async submitExecutionPlan(
    requirementId: string,
    actorId: string,
    input: { title: string; planMd: string }
  ): Promise<Message> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const actor = this.db.getActor(actorId);
    const gatePayload: GateCardPayload = {
      gateTitle: `执行计划审批：${input.title}`,
      description: input.planMd,
      fromStage: req.stage,
      toStage: req.stage,
      nextRole: actor?.roleKey ?? 'dev',
      lockSpecOnApprove: false,
      decision: 'pending',
      gateKind: 'execution_plan',
      planMd: input.planMd,
    };
    const gateMsg = this.db.createMessage({
      requirementId,
      actorId,
      msgType: 'gate_card',
      content: gatePayload.gateTitle,
      payload: gatePayload,
      syncToIm: true,
    });
    this.emit({ type: 'message_created', requirementId, message: gateMsg });
    const waitingReq = this.db.updateRequirement(requirementId, { status: 'waiting_human' });
    this.emit({ type: 'requirement_updated', requirement: waitingReq });
    return gateMsg;
  }

  /**
   * Host-enforced deterministic handoff: runs `.kite/verify.json` + `preHandoff` hooks
   * inside the Seatbelt sandbox before letting @Dev hand off to @Reviewer or Done,
   * and stamps real git touched-files + command exit codes onto the HandoffCard.
   */
  async attemptVerifiedHandoff(
    requirementId: string,
    actorId: string,
    input: {
      toRole: RoleKey;
      toStage: RequirementStage;
      summary: string;
      artifacts: string[];
      openRisks: string[];
    },
    opts: { remoteAttestation?: HandoffCardPayload['harnessAttestation'] } = {}
  ): Promise<{
    ok: boolean;
    gateBlocked?: boolean;
    failedCommand?: string;
    failedExitCode?: number;
    output?: string;
    waitingHuman?: boolean;
    autoWakeNextBaton?: boolean;
    handedOffTo?: RoleKey;
    nextStage?: RequirementStage;
  }> {
    const currentReq = this.db.getRequirement(requirementId);
    if (!currentReq) throw new Error(`Requirement not found: ${requirementId}`);
    const workspace = this.db.getWorkspace(currentReq.workspaceId);
    if (!workspace) throw new Error(`Workspace not found: ${currentReq.workspaceId}`);
    const actor = this.db.getActor(actorId);
    const workingDir = currentReq.worktreePath ?? workspace.repoPath;

    if (currentReq.kind === 'chat') {
      this.db.appendWorkflowLog(
        requirementId,
        '[自由对话拦截]',
        `${actor?.name ?? actorId} 在自由对话中调用了 handoff_baton，已忽略阶段流转`
      );
      return {
        ok: false,
        output: '当前处于自由对话模式，无需调用 handoff_baton 交棒或推进阶段，请直接回复用户即可。',
      };
    }

    if (!canTransitionStage(currentReq.stage, input.toStage)) {
      this.db.appendWorkflowLog(
        requirementId,
        '[交接忽略]',
        `${actor?.name ?? actorId} 请求交棒至 ${STAGE_LABELS[input.toStage]}（${input.toRole}），当前阶段「${STAGE_LABELS[currentReq.stage]}」不允许该流转`
      );
      return { ok: false };
    }
    const targetStage = input.toStage;

    const shouldRunVerification =
      currentReq.stage === 'build' && (targetStage === 'verify' || targetStage === 'done');

    let attestation: HandoffCardPayload['harnessAttestation'];
    if (shouldRunVerification && this.executionLocation === 'hub') {
      // The Hub has no checkout to verify; the gate is "the owner's machine pushed exactly what it built".
      const report = this.db.getBranchReport(requirementId);
      const problem = !report
        ? '持棒人本机还没有上传需求分支状态'
        : !report.remoteHead
          ? `远程还没有分支 ${report.branchName}`
          : report.localHead !== report.remoteHead || report.unpushedCount > 0
            ? `${report.unpushedCount} 个提交还没推送到 ${report.branchName}`
            : report.dirtyCount > 0
              ? `${report.dirtyCount} 个文件改动还没提交`
              : null;
      if (problem) {
        this.db.appendWorkflowLog(requirementId, '[宿主门禁拦截]', `交棒被拦截：${problem}`);
        return {
          ok: false,
          gateBlocked: true,
          output: `交棒前必须把需求分支推送到远程（${problem}）。评审只读远程分支和本机上传的 diff。`,
        };
      }
      const remote = opts.remoteAttestation;
      if (remote) {
        const status = getVerificationStatus(remote);
        const runs = Array.isArray(remote.verificationRuns) ? remote.verificationRuns : [];
        if (status === 'failed') {
          const failure = runs.find((run) =>
            run?.exitCode === null || (typeof run?.exitCode === 'number' && run.exitCode !== 0)
          );
          const output = '持棒人本机校验未通过，请修复后重新执行。';
          this.db.appendWorkflowLog(requirementId, '[宿主门禁拦截]', output);
          return {
            ok: false,
            gateBlocked: true,
            failedCommand: failure?.command,
            ...(typeof failure?.exitCode === 'number' ? { failedExitCode: failure.exitCode } : {}),
            output,
          };
        }
        // Keep legacy clients from stamping an empty or contradictory report as verified.
        attestation = {
          ...remote,
          verifiedByHarness: status === 'passed',
          verificationStatus: status,
          verificationRuns: runs,
          touchedFiles: Array.isArray(remote.touchedFiles) ? remote.touchedFiles : [],
        };
        this.recordPassedVerification(requirementId, attestation, report!);
      }
    } else if (shouldRunVerification) {
      const gateRes = await runHarnessVerificationGate(
        workspace.repoPath,
        workingDir,
        requirementId,
        actor?.roleKey ?? undefined
      );
      if (!gateRes.passed) {
        const exitCode = gateRes.runs.at(-1)?.exitCode;
        this.db.appendWorkflowLog(
          requirementId,
          '[宿主门禁拦截]',
          `交棒被宿主拦截：校验命令 \`${gateRes.failedCommand}\` 未通过`
        );
        return {
          ok: false,
          gateBlocked: true,
          failedCommand: gateRes.failedCommand,
          ...(typeof exitCode === 'number' ? { failedExitCode: exitCode } : {}),
          output: `宿主强制验收门禁未通过（命令: ${gateRes.failedCommand}）。请先修复以下真实报错后再调用 handoff_baton：\n${gateRes.failureOutput ?? ''}`,
        };
      }
      attestation = gateRes.attestation;
      this.recordPassedVerification(requirementId, attestation);
    }

    const mergedArtifacts = Array.from(
      new Set([...(input.artifacts ?? []), ...(attestation?.touchedFiles ?? [])])
    );

    const handoffPayload: HandoffCardPayload = {
      fromRole: actor?.name ?? actorId,
      toRole: input.toRole,
      fromStage: currentReq.stage,
      toStage: targetStage,
      summary: input.summary,
      artifacts: mergedArtifacts,
      openRisks: input.openRisks,
      ...(attestation ? { harnessAttestation: attestation } : {}),
    };
    const handoffMsg = this.db.createMessage({
      requirementId,
      actorId,
      msgType: 'handoff_card',
      content: input.summary,
      payload: handoffPayload,
      syncToIm: true,
    });
    this.emit({ type: 'message_created', requirementId, message: handoffMsg });

    const gate = requiresHumanGate(currentReq.stage, targetStage, currentReq.workflowTier);
    if (gate.required) {
      const gatePayload: GateCardPayload = {
        gateTitle: gate.gateTitle,
        description: input.summary,
        fromStage: currentReq.stage,
        toStage: targetStage,
        nextRole: targetStage === 'done' ? null : input.toRole,
        lockSpecOnApprove: gate.lockSpecOnApprove,
        decision: 'pending',
        gateKind: 'stage_transition',
      };
      const gateMsg = this.db.createMessage({
        requirementId,
        actorId,
        msgType: 'gate_card',
        content: gate.gateTitle,
        payload: gatePayload,
        syncToIm: true,
      });
      this.emit({ type: 'message_created', requirementId, message: gateMsg });
      return {
        ok: true,
        waitingHuman: true,
        handedOffTo: input.toRole,
        nextStage: targetStage,
      };
    }

    const nextActor = this.db.getActorByRole(input.toRole);
    let nextReq = this.db.updateRequirement(requirementId, {
      stage: targetStage,
      batonActorId: nextActor?.id ?? null,
    });
    if (targetStage === 'build' && !nextReq.worktreePath) {
      nextReq = await this.ensureRequirementWorktree(requirementId);
    }
    this.emit({ type: 'requirement_updated', requirement: nextReq });
    return {
      ok: true,
      autoWakeNextBaton: Boolean(nextActor),
      handedOffTo: input.toRole,
      nextStage: targetStage,
    };
  }

  interruptAllRuns(): void {
    backgroundSessionManager.stopAll();
    for (const [key, controller] of this.activeControllers.entries()) {
      controller.abort();
      this.activeControllers.delete(key);
    }
  }

  /** Aborts every run and resolves once their final DB writes are done, so the DB can be closed safely. */
  async interruptAllRunsAndWait(): Promise<void> {
    this.interruptAllRuns();
    while (this.inflightRuns.size > 0) {
      await Promise.allSettled([...this.inflightRuns]);
    }
    await sharedMcpConnectionPool.closeAll();
  }

  interruptRun(requirementId: string): boolean {
    backgroundSessionManager.stopForRequirement(requirementId);
    let interrupted = false;
    for (const [key, controller] of this.activeControllers.entries()) {
      if (key === requirementId || key.startsWith(`${requirementId}:`)) {
        controller.abort();
        this.activeControllers.delete(key);
        interrupted = true;
      }
    }
    for (const d of this.db.listRemoteDispatches({ requirementId })) {
      if (d.status !== 'queued' && d.status !== 'running') continue;
      this.db.updateRemoteDispatch(d.id, { status: 'cancelled' });
      this.remoteRunFlags.delete(d.id);
      if (d.runId) {
        const finished = this.db.finishAgentRun(d.runId, { status: 'interrupted', errorMessage: '在 Hub 上被停止' });
        if (finished) this.emit({ type: 'run_finished', run: finished });
      }
      this.db.appendWorkflowLog(requirementId, '[本机执行派发]', `已取消派发 ${d.id}，持棒人本机会停止执行`);
      interrupted = true;
    }
    if (!interrupted) return false;
    const req = this.db.getRequirement(requirementId);
    if (req && req.status === 'running') {
      const updated = this.db.updateRequirement(requirementId, { status: 'idle' });
      this.emit({ type: 'requirement_updated', requirement: updated });
    }
    return true;
  }

  /**
   * Resumes the most recent interrupted, failed, or budget-paused run on a requirement
   * by injecting its distilled JSONL checkpoint trace into the next run context.
   */
  async resumeLastRun(requirementId: string): Promise<AgentRun | null> {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
    const ws = this.db.getWorkspace(req.workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${req.workspaceId}`);

    const runs = this.db.listAgentRuns(requirementId);
    const lastRun = runs[0];
    if (lastRun) {
      const resumeCtx = buildResumeContextFromTrace(ws.repoPath, lastRun.id);
      if (resumeCtx) {
        this.resumeContexts.set(requirementId, resumeCtx);
      }
    }
    this.db.appendWorkflowLog(requirementId, '[断点续跑]', `从上次运行 ${lastRun?.id ?? 'latest'} 恢复执行`);
    return this.triggerBatonRun(requirementId);
  }

  // --- Core Baton Execution Engine ---

  async triggerBatonRun(requirementId: string, overrideActorId?: string): Promise<AgentRun | null> {
    const run = this.executeBatonRun(requirementId, overrideActorId);
    this.inflightRuns.add(run);
    try {
      return await run;
    } finally {
      this.inflightRuns.delete(run);
    }
  }

  private async executeBatonRun(requirementId: string, overrideActorId?: string): Promise<AgentRun | null> {
    const req = this.db.getRequirement(requirementId);
    const targetActorId = overrideActorId ?? req?.batonActorId ?? null;
    if (!req || !targetActorId) return null;

    const actor = this.db.getActor(targetActorId);
    if (!actor) return null;

    // If the role is bound to a real human (e.g. a real PM), do NOT call LLM — hand the ball to the human!
    if (actor.kind !== 'agent') {
      const waitingReq = this.db.updateRequirement(requirementId, {
        batonActorId: actor.id,
        status: 'waiting_human',
      });
      this.db.appendWorkflowLog(
        requirementId,
        '[真人接棒]',
        `球已交到真人成员「${actor.name}」手里，等待人工处理`
      );
      this.emit({ type: 'requirement_updated', requirement: waitingReq });
      return null;
    }

    const workspace = this.db.getWorkspace(req.workspaceId);
    if (!workspace) return null;

    const onHub = this.executionLocation === 'hub';
    const isHubChatWithOwner =
      onHub && req.kind === 'chat' && Boolean(this.resolveRunOwner(req.id));
    if (onHub && (mustRunOnOwnerMachine(actor) || isHubChatWithOwner)) {
      await this.dispatchCodeModeToOwner(req, actor);
      return null;
    }
    const runActor = onHub ? restrictToHubReadOnly(actor) : actor;

    // Enforce per-(requirement, actor) lock to allow multi-role parallel sub-batons
    const lockKey = `${requirementId}:${actor.id}`;
    if (this.activeControllers.has(lockKey)) {
      return null;
    }

    const runtime = this.runtimes.get(actor.runtimeType) ?? this.runtimes.get('native');
    if (!runtime) throw new Error(`Runtime not registered: ${actor.runtimeType}`);

    const controller = new AbortController();
    this.activeControllers.set(lockKey, controller);

    // A stale run (interrupted/replaced) must not clobber the state owned by a newer run or human gate.
    const ownsController = () => this.activeControllers.get(lockKey) === controller;
    const canWriteRequirementStatus = () => {
      if (ownsController()) return true;
      const hasActiveRun = Array.from(this.activeControllers.keys()).some((k) =>
        k.startsWith(`${requirementId}:`)
      );
      return !hasActiveRun && this.db.getRequirement(requirementId)?.status === 'running';
    };

    const runningReq = this.db.updateRequirement(requirementId, { status: 'running' });
    this.emit({ type: 'requirement_updated', requirement: runningReq });

    const run = this.db.createAgentRun({
      requirementId,
      actorId: actor.id,
      stage: runningReq.stage,
    });
    this.emit({ type: 'run_started', run });

    // Auto-capture a real Git Checkpoint before @Dev starts editing code
    if (!onHub && (actor.roleKey === 'dev' || runningReq.stage === 'build')) {
      const sha = await this.worktreeManager.captureCheckpoint(
        runningReq.worktreePath ?? workspace.repoPath
      );
      if (sha) {
        this.db.createCheckpoint({
          requirementId,
          runId: run.id,
          actorId: actor.id,
          commitSha: sha,
          label: `${actor.name} 开跑前快照`,
        });
      }
    }

    const allActors = this.db.listActors();
    const actorsById = new Map(allActors.map((a) => [a.id, a]));
    const hubCodeView = onHub ? await this.prepareHubCodeView(runningReq, workspace) : null;
    const worktreeStatusSummary = hubCodeView
      ? hubCodeView.summary
      : await this.worktreeManager.getStatusSummary(runningReq.worktreePath ?? workspace.repoPath);

    const resumeContext = this.resumeContexts.get(requirementId);
    if (resumeContext) {
      this.resumeContexts.delete(requirementId);
    }
    const settings = this.db.getSettings();
    const allMessages = this.db.listMessages(requirementId);
    const effectiveAllowedTools = computeEffectiveAllowedTools({
      actorAllowedTools: runActor.allowedTools,
      allMessages,
      actorsById,
      settings,
    });
    const ctx = {
      ...compileRunContext({
        requirement: hubCodeView ? { ...runningReq, worktreePath: hubCodeView.dir } : runningReq,
        workspace,
        project: runningReq.projectId ? this.db.getProject(runningReq.projectId) : null,
        actor: runActor,
        latestSpec: this.db.getLatestSpec(requirementId),
        allMessages,
        actorsById,
        worktreeStatusSummary,
        settings,
      }),
      planMode: this.isPlanModeActive(requirementId),
      ...(effectiveAllowedTools !== undefined ? { effectiveAllowedTools } : {}),
      ...(resumeContext ? { resumeContext } : {}),
    };

    const effectiveProvider = actor.modelConfig?.provider ?? settings.provider;
    const effectiveModelName =
      effectiveProvider === 'demo'
        ? 'demo'
        : actor.modelConfig?.model || settings.defaultModel || effectiveProvider;

    appendRunTraceEvent(workspace.repoPath, run.id, {
      type: 'run_start',
      requirementId,
      actorId: actor.id,
      model: effectiveModelName,
      ts: Date.now(),
    });

    if (ctx.budget) this.lastContextBudgets.set(requirementId, ctx.budget);

    let waitingHuman = false;
    let autoWakeNextBaton = false;
    const executedByPayload = { executedBy: this.executedByFor(requirementId, actor) };

    const assertRunActive = () => {
      if (controller.signal.aborted) throw new Error('运行已被中止');
    };

    const callbacks: RuntimeToolCallbacks = {
      updateSpec: async (input: {
        contentMd: string;
        acChecklist: AcItem[];
        changeSummary: string;
      }) => {
        assertRunActive();
        return this.applySpecUpdate(requirementId, actor.id, workspace, input);
      },

      askClarification: async (input: { title: string; questions: ClarificationQuestion[] }) => {
        assertRunActive();
        waitingHuman = true;
        return this.applyClarificationCard(requirementId, actor.id, input);
      },

      checkAcItem: async (input: { acId: string; status: AcStatus; evidence: string }) => {
        assertRunActive();
        return this.applyAcCheck(requirementId, actor.id, workspace, input);
      },

      ...(onHub ? { readCodeDiff: async () => this.readUploadedDiff(requirementId) } : {}),

      createSubtask: async (input: {
        prefix: 'BE' | 'FE' | 'QA' | 'OP';
        type: SubtaskType;
        title: string;
        ownerRole?: RoleKey;
        acIds?: string[];
      }) => {
        assertRunActive();
        const ownerActor = input.ownerRole ? this.db.getActorByRole(input.ownerRole) : actor;
        return this.db.createSubtask({
          requirementId,
          prefix: input.prefix,
          type: input.type,
          title: input.title,
          ownerActorId: ownerActor?.id ?? null,
          acIds: input.acIds ?? [],
        });
      },

      updateSubtask: async (input: {
        subtaskId: string;
        status: SubtaskStatus;
        note?: string;
      }) => {
        assertRunActive();
        const res = this.transitionSubtaskWithGuard(
          requirementId,
          input.subtaskId,
          input.status,
          input.note,
          actor.id
        );
        if (res.escalated) {
          waitingHuman = true;
        }
        return res.subtask;
      },

      spawnSubagent: async (input: { roleName: string; task: string; readOnly?: boolean }) => {
        assertRunActive();
        const nativeRt = this.runtimes.get('native') as NativeRuntime;
        this.db.appendWorkflowLog(
          requirementId,
          `[Subagent:${input.roleName}]`,
          `派生独立子任务：${input.task.slice(0, 80)}`
        );
        const res = await nativeRt.runIsolatedSubagent(ctx, input, callbacks, controller.signal);
        this.db.appendWorkflowLog(
          requirementId,
          `[Subagent:${input.roleName}]`,
          `完成返回：${res.summary.slice(0, 80)}`
        );
        return res;
      },

      attachEvidence: async (input: {
        acId: string;
        kind: EvidenceKind;
        title: string;
        content: string;
      }) => {
        assertRunActive();
        return this.db.createEvidence({
          requirementId,
          acId: input.acId,
          kind: input.kind,
          title: input.title,
          content: input.content,
          createdBy: actor.name,
        });
      },

      submitPlan: async (input: { title: string; planMd: string }) => {
        assertRunActive();
        waitingHuman = true;
        return this.submitExecutionPlan(requirementId, actor.id, input);
      },

      drainSteerMessages: () => {
        const queued = this.steerQueues.get(requirementId);
        if (!queued || queued.length === 0) return [];
        const drained = [...queued];
        this.steerQueues.delete(requirementId);
        for (const text of drained) {
          appendRunTraceEvent(workspace.repoPath, run.id, {
            type: 'steer_injected',
            content: text,
            ts: Date.now(),
          });
        }
        return drained;
      },

      requestToolApproval: async (input: {
        toolName: string;
        title: string;
        detail: string;
        riskLevel?: 'normal' | 'caution';
      }) => {
        assertRunActive();
        // Honor live mid-run permission changes immediately (e.g. switching to full_access mid-run)
        const liveMode = this.db.getSettings().permissionMode ?? 'auto_approve';
        if (liveMode === 'full_access') return true;
        if (liveMode === 'auto_approve' && input.riskLevel !== 'caution') return true;
        const approvalId = `appr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const payload: ToolApprovalCardPayload = {
          approvalId,
          toolName: input.toolName,
          title: input.title,
          detail: input.detail,
          riskLevel: input.riskLevel ?? 'normal',
          decision: 'pending',
        };
        const msg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'tool_approval_card',
          content: input.title,
          payload,
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId, message: msg });

        const waitingReq = this.db.updateRequirement(requirementId, { status: 'waiting_human' });
        this.emit({ type: 'requirement_updated', requirement: waitingReq });

        const approved = await new Promise<boolean>((resolve) => {
          const onAbort = () => {
            this.pendingApprovals.delete(msg.id);
            this.db.updateMessagePayload(msg.id, {
              ...payload,
              decision: 'rejected',
              decidedAt: Date.now(),
            });
            resolve(false);
          };
          controller.signal.addEventListener('abort', onAbort, { once: true });
          this.pendingApprovals.set(msg.id, {
            requirementId,
            messageId: msg.id,
            resolve: (val) => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve(val);
            },
          });
        });

        if (!controller.signal.aborted && ownsController()) {
          const resumedReq = this.db.updateRequirement(requirementId, { status: 'running' });
          this.emit({ type: 'requirement_updated', requirement: resumedReq });
        }
        return approved;
      },

      reportNotice: async (text: string) => {
        this.db.appendWorkflowLog(requirementId, '[MCP]', text.slice(0, 300));
      },

      handoffBaton: async (input: {
        toRole: RoleKey;
        toStage: RequirementStage;
        summary: string;
        artifacts: string[];
        openRisks: string[];
      }) => {
        assertRunActive();
        const res = await this.attemptVerifiedHandoff(requirementId, actor.id, input);
        if (res.waitingHuman) waitingHuman = true;
        if (res.autoWakeNextBaton) autoWakeNextBaton = true;
        return res;
      },
    };

    let runText = createBoundedRunText();
    const emittedTextSegments: string[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let toolResultCount = 0;
    const pendingToolArgs = new Map<string, Record<string, unknown>>();

    const flushCurrentTextSegment = () => {
      const seg = runText.toString().trim();
      if (!seg) return;
      emittedTextSegments.push(seg);
      runText = createBoundedRunText();
      const segMsg = this.db.createMessage({
        requirementId,
        actorId: actor.id,
        msgType: 'text',
        content: seg,
        payload: executedByPayload,
        syncToIm: false,
      });
      this.emit({ type: 'message_created', requirementId, message: segMsg });
    };

    try {
      for await (const chunk of runtime.run(ctx, callbacks, controller.signal)) {
        if (chunk.type === 'text_delta') {
          runText.append(chunk.text);
          this.emit({
            type: 'text_delta',
            requirementId,
            runId: run.id,
            actorId: actor.id,
            text: chunk.text,
          });
        } else if (chunk.type === 'tool_call') {
          flushCurrentTextSegment();
          appendRunTraceEvent(workspace.repoPath, run.id, {
            type: 'tool_call',
            callId: chunk.callId,
            toolName: chunk.toolName,
            args: chunk.args,
            ts: Date.now(),
          });
          if (chunk.args && typeof chunk.args === 'object' && !Array.isArray(chunk.args)) {
            pendingToolArgs.set(chunk.callId, chunk.args as Record<string, unknown>);
          }
          this.emit({
            type: 'tool_call',
            requirementId,
            runId: run.id,
            actorId: actor.id,
            callId: chunk.callId,
            toolName: chunk.toolName,
            args: chunk.args,
          });
        } else if (chunk.type === 'tool_result') {
          const resultObj =
            chunk.result && typeof chunk.result === 'object'
              ? (chunk.result as Record<string, unknown>)
              : null;
          appendRunTraceEvent(workspace.repoPath, run.id, {
            type: 'tool_result',
            callId: chunk.callId,
            toolName: chunk.toolName,
            ok: !chunk.isError && resultObj?.ok !== false,
            summary: JSON.stringify(chunk.result ?? '').slice(0, 300),
            ts: Date.now(),
          });
          toolResultCount += 1;
          const capturedArgs = pendingToolArgs.get(chunk.callId) ?? {};
          pendingToolArgs.delete(chunk.callId);
          // Individual tools cap their own output; this is the generic guard so a new tool or a
          // third-party runtime cannot write a multi-megabyte row or broadcast one huge event.
          const boundedResult = boundToolResult(chunk.result);
          this.emit({
            type: 'tool_result',
            requirementId,
            runId: run.id,
            actorId: actor.id,
            callId: chunk.callId,
            toolName: chunk.toolName,
            result: boundedResult,
            isError: chunk.isError,
          });
          if (!UI_CARD_TOOLS.has(chunk.toolName)) {
            const tracePayload: ToolTracePayload = {
              callId: chunk.callId,
              toolName: chunk.toolName,
              args: capturedArgs,
              result: boundedResult,
              isError: chunk.isError,
            };
            const traceMsg = this.db.createMessage({
              requirementId,
              actorId: actor.id,
              msgType: 'tool_trace',
              content: `调用工具 ${chunk.toolName}`,
              payload: tracePayload,
              syncToIm: false,
            });
            this.emit({ type: 'message_created', requirementId, message: traceMsg });
          }
        } else if (chunk.type === 'usage') {
          inputTokens += chunk.inputTokens;
          outputTokens += chunk.outputTokens;
        }
      }

      const trailingText = runText.toString().trim();
      if (trailingText) {
        emittedTextSegments.push(trailingText);
        const textMsg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'text',
          content: trailingText,
          payload: executedByPayload,
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId, message: textMsg });
      }

      const finalText = emittedTextSegments.join('\n\n').trim();
      if (finalText) {
        // External CLIs (codex / claude_code) don't invoke native Kite tool callbacks;
        // detect explicit structured review directives so verify -> build / done relays automatically.
        if (
          runtime.type !== 'native' &&
          !controller.signal.aborted &&
          !waitingHuman &&
          !autoWakeNextBaton
        ) {
          const latestReq = this.db.getRequirement(requirementId);
          const trimmed = finalText;
          if (latestReq?.stage === 'verify') {
            if (/(?:打回|退回|返工)\s*(?:@?(?:dev|研发)|开发|build)/i.test(trimmed) || /stage:\s*build/i.test(trimmed)) {
              await callbacks.handoffBaton({
                toRole: 'dev',
                toStage: 'build',
                summary: `${actor.name} 评审发现需修复项，自动打回 @研发 修复`,
                artifacts: [],
                openRisks: ['请按上方评审意见修复并重新验证'],
              });
            } else if (
              /(?:结论|评审)[：:]\s*(?:LGTM|通过|核验通过)/i.test(trimmed) ||
              /推进至\s*`?done`?|触发最终人工验收/i.test(trimmed)
            ) {
              await callbacks.handoffBaton({
                toRole: 'reviewer',
                toStage: 'done',
                summary: `${actor.name} 评审核验通过，请人类最终验收放行`,
                artifacts: [],
                openRisks: [],
              });
            }
          }
        }
      } else if (!controller.signal.aborted && toolResultCount > 0 && !waitingHuman && !autoWakeNextBaton) {
        const fallbackMsg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'text',
          content: `已完成 ${toolResultCount} 步工具调用（可展开上方执行轨迹查看详情），但模型未生成文字总结；请再追问或指定下一步指令。`,
          payload: executedByPayload,
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId, message: fallbackMsg });
      }

      const finalStatus = controller.signal.aborted
        ? 'interrupted'
        : 'completed';
      const costUsd = calculateModelCostUsd(effectiveModelName, inputTokens, outputTokens);
      const hitBudgetPause = finalText.includes('⏸️ 预算触顶 · 续跑断点');
      if (hitBudgetPause) {
        waitingHuman = true;
      }
      appendRunTraceEvent(workspace.repoPath, run.id, {
        type: 'run_end',
        status: finalStatus,
        reason: hitBudgetPause ? 'budget_paused' : undefined,
        partialText: finalText.slice(-1500),
        inputTokens,
        outputTokens,
        costUsd,
        ts: Date.now(),
      });
      const finishedRun = this.db.finishAgentRun(run.id, {
        status: finalStatus,
        inputTokens,
        outputTokens,
        costUsd,
      })!;
      this.emit({ type: 'run_finished', run: finishedRun });

      const nextReqStatus = waitingHuman ? 'waiting_human' : 'idle';
      if (canWriteRequirementStatus()) {
        const updatedReq = this.db.updateRequirement(requirementId, { status: nextReqStatus });
        this.emit({ type: 'requirement_updated', requirement: updatedReq });
      }

      return finishedRun;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const failedRun = this.db.finishAgentRun(run.id, {
        status: controller.signal.aborted ? 'interrupted' : 'failed',
        inputTokens,
        outputTokens,
        errorMessage,
      })!;
      this.emit({ type: 'run_finished', run: failedRun });

      if (!controller.signal.aborted) {
        const errMsg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'text',
          content: `执行出错：${errorMessage}`,
          payload: executedByPayload,
          syncToIm: false,
        });
        this.emit({ type: 'message_created', requirementId, message: errMsg });
      }

      if (canWriteRequirementStatus()) {
        const updatedReq = this.db.updateRequirement(requirementId, {
          status: controller.signal.aborted ? 'idle' : 'blocked',
        });
        this.emit({ type: 'requirement_updated', requirement: updatedReq });
      }
      return failedRun;
    } finally {
      const stillOwner = ownsController();
      if (stillOwner) {
        this.activeControllers.delete(lockKey);
      }
      if (autoWakeNextBaton && stillOwner && !controller.signal.aborted) {
        void this.triggerBatonRun(requirementId);
      }
    }
  }

  private executedByFor(requirementId: string, actor: Actor): ExecutedBy {
    if (this.executionLocation === 'local') {
      return {
        ownerActorId: 'actor_human_local',
        ownerName: this.db.getSettings().userDisplayName || '我',
        mode: actor.roleKey,
        location: `host:${os.hostname()}`,
      };
    }
    const owner = this.resolveRunOwner(requirementId);
    return { ownerActorId: owner?.id ?? null, ownerName: owner?.name ?? '团队', mode: actor.roleKey, location: 'hub' };
  }

  private resolveRunOwner(requirementId: string): Actor | null {
    const initiator = this.runInitiators.get(requirementId);
    if (initiator && this.db.getHubUserByActorId(initiator)) return this.db.getActor(initiator);
    const messages = this.db.listMessages(requirementId);
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.msgType === 'text' && this.db.getHubUserByActorId(m.actorId)) return this.db.getActor(m.actorId);
    }
    return null;
  }

  private async remoteUrlFor(workspace: Workspace | null): Promise<string | null> {
    let remoteUrl = workspace?.remoteUrl ?? null;
    if (workspace && !remoteUrl && fs.existsSync(workspace.repoPath)) {
      remoteUrl = await this.worktreeManager.getRemoteUrl(workspace.repoPath);
      if (remoteUrl) this.db.setWorkspaceRemoteUrl(workspace.id, remoteUrl);
    }
    return remoteUrl;
  }

  /** Hub never writes code: the run goes to the owner's own machine, or is queued until they come online. */
  private async dispatchCodeModeToOwner(req: Requirement, agent: Actor): Promise<void> {
    const modeLabel = MODE_LABELS[agent.roleKey ?? 'dev'];
    const owner = this.resolveRunOwner(req.id);
    if (!owner) {
      this.notifyDispatch(
        req.id,
        agent.id,
        `${modeLabel}只在开发负责人自己的电脑上执行，Hub 不代写代码。请开发负责人在桌面端登录企业中台后再 @${agent.name}。`,
        'waiting_human'
      );
      return;
    }

    const pending = this.db
      .listRemoteDispatches({ requirementId: req.id, ownerActorId: owner.id })
      .find((d) => d.modeActorId === agent.id && (d.status === 'queued' || d.status === 'running'));
    if (pending) {
      this.requirementBaselines.delete(req.id);
      this.notifyDispatch(
        req.id,
        agent.id,
        pending.status === 'running'
          ? `${modeLabel}正在「${owner.name}」本机执行，等这一轮结束再继续。`
          : `${modeLabel}已在排队，「${owner.name}」上线后会自动在其本机开始。`,
        pending.status === 'running' ? 'running' : 'waiting_human'
      );
      return;
    }

    const workspace = this.db.getWorkspace(req.workspaceId);
    const baseline = this.requirementBaselines.get(req.id);
    this.requirementBaselines.delete(req.id);
    const dispatch = this.db.createRemoteDispatch({
      requirementId: req.id,
      ownerActorId: owner.id,
      modeActorId: agent.id,
      status: 'queued',
      baselineBranch: baseline?.branch ?? workspace?.defaultBranch ?? 'main',
      baselineCommit: baseline?.commit ?? null,
    });

    const presence = (await this.getActorsPresence()).find((p) => p.actorId === owner.id);
    if (presence?.presence !== 'online') {
      this.notifyDispatch(
        req.id,
        agent.id,
        `开发负责人「${owner.name}」当前离线，${modeLabel}不会在 Hub 上执行。已排队，${owner.name} 上线后自动在其本机开始。`,
        'waiting_human'
      );
      return;
    }
    await this.startRemoteDispatch(dispatch.id);
  }

  /** @同事 with a code task: the colleague becomes the owner and the dev mode runs on their machine. */
  private async dispatchToColleague(
    req: Requirement,
    devMode: Actor,
    colleague: Actor,
    opts: { fromActorName: string; triggerText: string; autoStart: boolean; isOnline: boolean }
  ): Promise<void> {
    const modeLabel = MODE_LABELS.dev;
    const active = this.db
      .listRemoteDispatches({ requirementId: req.id })
      .find((d) => d.modeActorId === devMode.id && (d.status === 'queued' || d.status === 'running'));
    if (active) {
      const holder = this.db.getActor(active.ownerActorId)?.name ?? '持棒人';
      this.notifyDispatch(
        req.id,
        devMode.id,
        `${modeLabel}已经派给「${holder}」（${active.status === 'running' ? '执行中' : '排队中'}），等这一轮结束再派给「${colleague.name}」。`,
        active.status === 'running' ? 'running' : 'waiting_human'
      );
      return;
    }
    const workspace = this.db.getWorkspace(req.workspaceId);
    const baseline = this.requirementBaselines.get(req.id);
    this.requirementBaselines.delete(req.id);
    const dispatch = this.db.createRemoteDispatch({
      requirementId: req.id,
      ownerActorId: colleague.id,
      modeActorId: devMode.id,
      status: 'queued',
      baselineBranch: baseline?.branch ?? workspace?.defaultBranch ?? 'main',
      baselineCommit: baseline?.commit ?? null,
    });
    this.db.appendWorkflowLog(req.id, '[本机任务派发]', `已向 ${colleague.name} 本机派发${modeLabel}任务（${dispatch.id}）`);
    if (!opts.isOnline) {
      this.notifyDispatch(
        req.id,
        devMode.id,
        `「${colleague.name}」当前离线，${modeLabel}不会在 Hub 上执行。已排队，${colleague.name} 上线后自动在其本机开始。`,
        'waiting_human'
      );
      return;
    }
    await this.startRemoteDispatch(dispatch.id, { ...opts, isTwinDelegation: true });
  }

  private async startRemoteDispatch(
    dispatchId: string,
    opts: {
      fromActorName?: string;
      triggerText?: string;
      autoStart?: boolean;
      isTwinDelegation?: boolean;
    } = {}
  ): Promise<void> {
    const d = this.db.getRemoteDispatch(dispatchId);
    if (!d || d.status !== 'queued') return;
    const req = this.db.getRequirement(d.requirementId);
    const agent = this.db.getActor(d.modeActorId);
    const owner = this.db.getActor(d.ownerActorId);
    if (!req || !agent || !owner) {
      this.db.updateRemoteDispatch(d.id, { status: 'cancelled' });
      return;
    }
    const mode: RoleKey = agent.roleKey ?? 'dev';
    const modeLabel = MODE_LABELS[mode];
    const workspace = this.db.getWorkspace(req.workspaceId);
    const repoRemoteUrl = await this.remoteUrlFor(workspace);
    const requirementBranch = req.branchName?.startsWith('req/') ? req.branchName : null;
    const baseBranch = d.baselineBranch ?? workspace?.defaultBranch ?? 'main';

    const hubUser = this.db.getHubUserByActorId(owner.id);
    const latestSpec = this.db.getLatestSpec(req.id);
    const actorsMap = new Map(this.db.listActors().map((a) => [a.id, a]));
    const textMessages = this.db.listMessages(req.id).filter((m) => m.msgType === 'text');
    const lastHumanText = [...textMessages].reverse().find((m) => actorsMap.get(m.actorId)?.kind !== 'agent');

    const run = this.db.createAgentRun({ requirementId: req.id, actorId: agent.id, stage: req.stage });
    this.db.updateRemoteDispatch(d.id, { status: 'running', runId: run.id });
    this.emit({ type: 'run_started', run });

    const autoStart = opts.autoStart ?? true;
    const isFreeChat = req.kind === 'chat';
    const envelope: TaskDispatchEnvelope = {
      dispatchId: d.id,
      requirementId: req.id,
      requirementTitle: req.title,
      requirementKind: req.kind,
      isTwinDelegation: Boolean(opts.isTwinDelegation),
      stage: req.stage,
      fromActorName: opts.fromActorName ?? owner.name,
      targetActorId: owner.id,
      targetActorName: owner.name,
      targetRoleTitle: hubUser?.roleTitle ?? '开发负责人',
      twinMode: autoStart ? 'autopilot' : (hubUser?.twinMode ?? 'copilot'),
      twinPrompt: hubUser?.twinPrompt ?? '',
      intent: isFreeChat ? 'quick_reply' : 'task_delegate',
      suggestedWorkflow: isFreeChat ? 'chat_reply' : 'code_build',
      intentReason: isFreeChat ? '自由对话在发起人本机直接执行' : `${modeLabel}只在开发负责人本机执行`,
      triggerText: opts.triggerText ?? lastHumanText?.content ?? `请按当前需求规格以${modeLabel}推进`,
      specMd: isFreeChat ? null : (latestSpec?.contentMd ?? null),
      acChecklist: isFreeChat ? [] : (latestSpec?.acChecklist ?? []),
      recentDialogue: textMessages.slice(-12).map((m) => ({
        actorName: actorsMap.get(m.actorId)?.name ?? m.actorId,
        content: m.content.slice(0, 600),
      })),
      createdAt: Date.now(),
      mode,
      autoStart,
      workspaceName: workspace?.name,
      repoRemoteUrl,
      baseBranch,
      baseCommit: isFreeChat ? null : d.baselineCommit,
      requirementBranch: isFreeChat ? null : requirementBranch,
      modeActorId: agent.id,
      hubRunId: run.id,
    };
    this.emit({ type: 'task_dispatch', envelope });
    if (isFreeChat) {
      const updated = this.db.updateRequirement(req.id, { status: 'running' });
      this.emit({ type: 'requirement_updated', requirement: updated });
      this.db.appendWorkflowLog(
        req.id,
        '[本机自由对话]',
        `已在「${owner.name}」本机直连执行自由对话（免建分支）`
      );
      return;
    }
    const base = requirementBranch
      ? `需求分支 ${requirementBranch}（远程已有则接着写，否则从 ${d.baselineCommit ? `${baseBranch}@${d.baselineCommit.slice(0, 8)}` : baseBranch} 新建）`
      : d.baselineCommit
        ? `${baseBranch}@${d.baselineCommit.slice(0, 8)}`
        : baseBranch;
    this.notifyDispatch(
      req.id,
      agent.id,
      `${modeLabel}不在 Hub 上执行，已派发到「${owner.name}」本机，基于 ${base} 建独立工作区${autoStart ? '' : '，等待本人确认开始'}。`,
      'running'
    );
  }

  private notifyDispatch(requirementId: string, actorId: string, content: string, status: Requirement['status']): void {
    const msg = this.db.createMessage({ requirementId, actorId, msgType: 'text', content, syncToIm: true });
    this.emit({ type: 'message_created', requirementId, message: msg });
    const updated = this.db.updateRequirement(requirementId, { status });
    this.emit({ type: 'requirement_updated', requirement: updated });
    this.db.appendWorkflowLog(requirementId, '[本机执行派发]', content);
  }

  /** What a read-only Hub mode reads code from: a mirror of the pushed branch, else the workspace folder if the Hub has one. */
  private async prepareHubCodeView(req: Requirement, workspace: Workspace): Promise<{ dir: string | null; summary: string }> {
    const report = this.db.getBranchReport(req.id);
    const branchLine = `需求分支：${req.branchName ?? '未建'} · ${formatBranchState(deriveBranchState(req, report), report)}`;
    const diffHint = '持棒人本机的改动（含未推送部分）用 git_diff 查看。';
    const remoteUrl = await this.remoteUrlFor(workspace);
    if (this.readOnlyMirrorsRoot && remoteUrl) {
      try {
        const mirror = await this.worktreeManager.ensureReadOnlyMirror({
          mirrorsRoot: this.readOnlyMirrorsRoot,
          remoteUrl,
          mirrorKey: normalizeRemoteUrl(remoteUrl) ?? workspace.id,
          checkoutKey: req.id,
          refs: [req.branchName?.startsWith('req/') ? req.branchName : null, workspace.defaultBranch, 'main'].filter(
            (r): r is string => Boolean(r)
          ),
        });
        return {
          dir: mirror.path,
          summary: `Hub 只读镜像：远程 ${mirror.ref}@${mirror.commit.slice(0, 8)}，只能读不能改。\n${branchLine}\n${diffHint}`,
        };
      } catch (err) {
        this.db.appendWorkflowLog(req.id, '[Hub 只读镜像]', err instanceof Error ? err.message : String(err));
      }
    }
    if (fs.existsSync(workspace.repoPath)) {
      return { dir: workspace.repoPath, summary: `Hub 上的工作区目录（只读）：${workspace.repoPath}\n${branchLine}\n${diffHint}` };
    }
    return { dir: null, summary: `Hub 上没有这个仓库的代码副本。\n${branchLine}\n${diffHint}` };
  }

  private readUploadedDiff(requirementId: string): string {
    const report = this.db.getBranchReport(requirementId);
    if (!report) return '持棒人本机还没有上传需求分支的改动（Hub 不保存代码，也不在 Hub 上写代码）。';
    const header = [
      `需求分支 ${report.branchName}，由 ${report.ownerName} 本机（${report.host}）于 ${new Date(report.updatedAt).toISOString()} 上传`,
      `本机 HEAD ${report.localHead?.slice(0, 8) ?? '无'} · 远程 ${report.remoteHead?.slice(0, 8) ?? '未推送'} · ${report.unpushedCount} 个提交未推送 · ${report.dirtyCount} 个文件未提交`,
      report.diffStat,
    ]
      .filter(Boolean)
      .join('\n');
    return `${header}\n\n${report.diff || '（相对分叉点没有改动）'}`;
  }
}
