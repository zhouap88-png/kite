import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { RelayDatabase } from './db/database.js';
import { compileRunContext } from './runtime/context-compiler.js';
import { runHarnessVerificationGate } from './runtime/harness-gate.js';
import { calculateModelCostUsd } from './runtime/model-pricing.js';
import { appendRunTraceEvent, buildResumeContextFromTrace } from './runtime/run-trace.js';
import {
  detectInstalledRuntimes,
  ExternalCliRuntime,
  type DetectedRuntimeInfo,
} from './runtime/external-cli-runtime.js';
import { NativeRuntime } from './runtime/native-runtime.js';
import {
  auditAcEvidenceReadiness,
  canTransitionStage,
  classifyRequirementIntent,
  parseMentionedRole,
  requiresHumanGate,
  STAGE_DEFAULT_ROLE,
  STAGE_LABELS,
} from './state-machine/relay-rules.js';
import { appendProjectMemory, loadProjectMemory } from './runtime/skills-memory.js';
import { WorktreeManager } from './worktree/worktree-manager.js';
import type {
  AcItem,
  AcStatus,
  Actor,
  ActorPresence,
  ActorPresenceInfo,
  AgentRun,
  AgentRuntime,
  AppSettings,
  ClarificationCardPayload,
  ClarificationQuestion,
  DefectSource,
  DerivedWorkflowState,
  EvidenceKind,
  GateCardPayload,
  GitCheckpoint,
  HandoffCardPayload,
  Message,
  Milestone,
  Project,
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
  ToolApprovalCardPayload,
  ToolTracePayload,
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
  private pendingToolApprovals = new Map<
    string,
    { requirementId: string; resolve: (res: { approved: boolean; feedback?: string }) => void }
  >();

  constructor(db: RelayDatabase, worktreeManager = new WorktreeManager()) {
    this.db = db;
    this.worktreeManager = worktreeManager;
    const native = new NativeRuntime(worktreeManager);
    this.runtimes.set(native.type, native);
    this.runtimes.set('claude_code', new ExternalCliRuntime('claude_code'));
    this.runtimes.set('codex', new ExternalCliRuntime('codex'));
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

  setActorPresence(actorId: string, presence: ActorPresence): void {
    this.humanPresenceOverrides.set(actorId, presence);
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
  }

  // --- Settings & Workspaces ---

  getSettings(): AppSettings {
    return this.db.getSettings();
  }

  saveSettings(patch: Partial<AppSettings>): AppSettings {
    return this.db.saveSettings(patch);
  }

  listWorkspaces(): Workspace[] {
    return this.db.listWorkspaces();
  }

  async createWorkspace(input: { name: string; repoPath: string }): Promise<Workspace> {
    const defaultBranch = await this.worktreeManager.getDefaultBranch(input.repoPath);
    return this.db.createWorkspace({
      name: input.name,
      repoPath: input.repoPath,
      defaultBranch,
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

  // --- Projects & Requirements ---

  listProjects(workspaceId?: string): Project[] {
    return this.db.listProjects(workspaceId);
  }

  createProject(input: {
    workspaceId: string;
    name: string;
    description?: string;
    targetDate?: string | null;
  }): Project {
    return this.db.createProject(input);
  }

  listMilestones(projectId?: string): Milestone[] {
    return this.db.listMilestones(projectId);
  }

  createMilestone(input: {
    projectId: string;
    name: string;
    targetDate?: string | null;
  }): Milestone {
    return this.db.createMilestone(input);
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
    const body = await this.buildDeliveryReportMarkdown(requirementId);
    const res = await this.worktreeManager.createPullRequest(
      req.worktreePath ?? ws.repoPath,
      `${req.id}: ${req.title}`,
      body
    );
    if (res.ok && res.prUrl) {
      const updated = this.db.updateRequirement(requirementId, { prUrl: res.prUrl });
      this.db.appendWorkflowLog(requirementId, '[PR]', `已创建 PR: ${res.prUrl}`);
      this.emit({ type: 'requirement_updated', requirement: updated });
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
    };
  }

  async createRequirement(input: {
    workspaceId: string;
    projectId?: string | null;
    milestoneId?: string | null;
    kind?: WorkItemKind;
    title: string;
    priority?: RequirementPriority;
    workflowTier?: WorkflowTier | 'auto';
    dueDate?: string | null;
    initialPrompt?: string;
    autoStartClarify?: boolean;
  }): Promise<Requirement> {
    const kind: WorkItemKind = input.kind ?? 'feature';
    const autoClassified = classifyRequirementIntent(input.title, input.initialPrompt ?? '');
    const resolvedTier: WorkflowTier =
      input.workflowTier && input.workflowTier !== 'auto'
        ? input.workflowTier
        : kind === 'bug'
          ? 'lite'
          : autoClassified.tier;

    let req = this.db.createRequirement({
      workspaceId: input.workspaceId,
      projectId: input.projectId ?? null,
      milestoneId: input.milestoneId ?? null,
      kind,
      title: input.title,
      priority: input.priority ?? (kind === 'bug' ? 'p0' : 'p2'),
      workflowTier: resolvedTier,
      dueDate: input.dueDate ?? null,
      initialStage: resolvedTier === 'lite' ? 'build' : 'clarify',
      initialBatonActorId: resolvedTier === 'lite' ? 'actor_dev' : 'actor_clarifier',
    });

    if (resolvedTier === 'lite') {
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

    // Intent-tier routing notice
    const tierMsg = this.db.createMessage({
      requirementId: req.id,
      actorId: resolvedTier === 'lite' ? 'actor_dev' : 'actor_clarifier',
      msgType: 'text',
      content:
        resolvedTier === 'lite'
          ? `已识别为「轻量直通」需求（${autoClassified.reason}），跳过澄清与方案设计，直接由研发在隔离工作区开干。如需升级为完整流程，可点顶部「升级全流程」。`
          : `已进入「标准全流程」（${autoClassified.reason}）：需求澄清 → 锁定 Spec → 方案拆解 → 编码 → 验收。`,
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

    if (input.autoStartClarify !== false) {
      void this.triggerBatonRun(req.id);
    }

    return req;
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

    // 1. Scan past workspace requirements
    const pastReqs = this.db
      .listRequirements(workspace.id)
      .filter((r) => r.id !== currentReqId);
    for (const r of pastReqs) {
      const hay = r.title.toLowerCase();
      if (tokens.some((t) => hay.includes(t))) {
        hits.push(`相似历史需求 ${r.id}「${r.title}」（当前阶段：${STAGE_LABELS[r.stage]}）`);
      }
      if (hits.length >= 3) break;
    }

    // 2. Scan .kite/memory.md entries
    const memory = loadProjectMemory(workspace.repoPath);
    if (memory) {
      const memHeaders = memory
        .split('\n')
        .filter((line) => line.startsWith('## '))
        .map((line) => line.replace(/^##\s+/, '').trim());
      for (const h of memHeaders) {
        if (tokens.length === 0 || tokens.some((t) => h.toLowerCase().includes(t))) {
          hits.push(`项目经验账本：${h}`);
        }
        if (hits.length >= 5) break;
      }
    }

    return hits;
  }

  upgradeToFullWorkflow(requirementId: string): Requirement {
    const req = this.db.getRequirement(requirementId);
    if (!req) throw new Error(`Requirement not found: ${requirementId}`);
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
      kind: WorkItemKind;
      title: string;
      priority: RequirementPriority;
      dueDate: string | null;
      stage: RequirementStage;
    }>
  ): Promise<Requirement> {
    let updated = this.db.updateRequirement(requirementId, patch);
    if (patch.stage) {
      const defaultRole = STAGE_DEFAULT_ROLE[patch.stage];
      const nextActor = defaultRole ? this.db.getActorByRole(defaultRole) : null;
      updated = this.db.updateRequirement(requirementId, {
        batonActorId: patch.stage === 'done' || patch.stage === 'archived' ? null : nextActor?.id ?? updated.batonActorId,
      });
      if (patch.stage === 'build' && !updated.worktreePath) {
        updated = await this.ensureRequirementWorktree(requirementId);
      }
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
    const latest = this.db.getLatestSpec(requirementId);
    const existingAc = latest?.acChecklist ?? [];
    const nextAc: AcItem = {
      id: `AC-${existingAc.length + 1}`,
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
    const author = this.db.getActor(msg.actorId)?.name ?? '团队成员';
    const memPath = appendProjectMemory(ws.repoPath, {
      title: `${req.id} ${req.title}`,
      detail: msg.content.trim(),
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
  }): Promise<Message> {
    const req = this.db.getRequirement(input.requirementId);
    if (!req) throw new Error(`Requirement not found: ${input.requirementId}`);

    // Support both single @mention and multi-role parallel @A @B relay (including Human roles!)
    const allRoleActors = this.db
      .listActors()
      .filter((a) => a.id !== 'actor_human_local');
    const matchedActors = allRoleActors.filter((a) =>
      input.content.toLowerCase().includes(`@${a.name.replace(/^@/, '').toLowerCase()}`)
    );
    const mentionedRole = matchedActors.length === 0 ? parseMentionedRole(input.content) : null;
    const explicitRoleActor = mentionedRole ? this.db.getActorByRole(mentionedRole) : null;

    // Mid-run Streaming Steer: if an agent is actively running and human didn't reassign to a different actor,
    // inject the message live into the running control loop instead of killing the run!
    const switchingActor =
      (matchedActors.length > 0 && (matchedActors.length > 1 || matchedActors[0].id !== req.batonActorId)) ||
      (explicitRoleActor && explicitRoleActor.id !== req.batonActorId);

    if (this.hasActiveRun(req.id) && !switchingActor) {
      const msg = this.db.createMessage({
        requirementId: req.id,
        actorId: input.actorId ?? 'actor_human_local',
        msgType: 'text',
        content: input.content,
        sourceChannel: input.sourceChannel ?? 'desktop',
      });
      this.emit({ type: 'message_created', requirementId: req.id, message: msg });
      const queue = this.steerQueues.get(req.id) ?? [];
      queue.push(input.content);
      this.steerQueues.set(req.id, queue);
      this.db.appendWorkflowLog(req.id, '[实时插话]', `已向运行中 Agent 注入实时纠偏指令：${input.content.slice(0, 80)}`);
      return msg;
    }

    // Human baton-switch or idle prompt: interrupt any running agent on reassignment
    this.interruptRun(req.id);

    const msg = this.db.createMessage({
      requirementId: req.id,
      actorId: input.actorId ?? 'actor_human_local',
      msgType: 'text',
      content: input.content,
      sourceChannel: input.sourceChannel ?? 'desktop',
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
            ? `已向在线成员「${target.name}」发送桌面提醒通知，球已交到对方手里。`
            : `成员「${target.name}」当前不在线（${info?.reason ?? '离线'}），已记入待办并推送离线提醒（飞书/下次上线提醒）。`;
          const noticeMsg = this.db.createMessage({
            requirementId: req.id,
            actorId: target.id,
            msgType: 'text',
            content: noticeText,
            syncToIm: true,
          });
          this.emit({ type: 'message_created', requirementId: req.id, message: noticeMsg });
        }
        void this.triggerBatonRun(req.id, target.id);
      }
      return msg;
    }

    let targetActorId = req.batonActorId;
    if (explicitRoleActor) {
      targetActorId = explicitRoleActor.id;
      const updated = this.db.updateRequirement(req.id, {
        batonActorId: explicitRoleActor.id,
        status: 'idle',
      });
      this.emit({ type: 'requirement_updated', requirement: updated });
    }

    if (targetActorId) {
      void this.triggerBatonRun(req.id, targetActorId);
    }

    return msg;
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

    const payload = msg.payload as ClarificationCardPayload;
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
    autoTriggerRun?: boolean;
  }): Promise<Requirement> {
    const msg = this.db.getMessage(input.messageId);
    if (!msg || msg.msgType !== 'gate_card' || !msg.payload) {
      throw new Error('Gate card not found');
    }

    const payload = msg.payload as GateCardPayload;
    const updatedPayload: GateCardPayload = {
      ...payload,
      decision: input.decision,
      decidedBy: 'actor_human_local',
      decidedAt: Date.now(),
      feedback: input.feedback,
    };
    this.db.updateMessagePayload(msg.id, updatedPayload);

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
    const nextActor = nextRole ? this.db.getActorByRole(nextRole) : null;

    let updatedReq = this.db.updateRequirement(input.requirementId, {
      stage: payload.toStage,
      batonActorId: payload.toStage === 'done' ? null : nextActor?.id ?? null,
      status: 'idle',
    });

    // Entering build stage automatically provisions an isolated Git Worktree
    if (payload.toStage === 'build' && !updatedReq.worktreePath) {
      updatedReq = await this.ensureRequirementWorktree(input.requirementId);
    }

    this.emit({ type: 'requirement_updated', requirement: updatedReq });

    if (input.autoTriggerRun !== false && payload.toStage !== 'done' && updatedReq.batonActorId) {
      void this.triggerBatonRun(input.requirementId);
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
    }
  ): Promise<{
    ok: boolean;
    gateBlocked?: boolean;
    failedCommand?: string;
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

    const targetStage = canTransitionStage(currentReq.stage, input.toStage)
      ? input.toStage
      : currentReq.stage;

    const shouldRunVerification =
      currentReq.stage === 'build' && (targetStage === 'verify' || targetStage === 'done');

    let attestation: HandoffCardPayload['harnessAttestation'];
    if (shouldRunVerification) {
      const gateRes = await runHarnessVerificationGate(
        workspace.repoPath,
        workingDir,
        requirementId,
        actor?.roleKey ?? undefined
      );
      if (!gateRes.passed) {
        this.db.appendWorkflowLog(
          requirementId,
          '[宿主门禁拦截]',
          `交棒被宿主拦截：校验命令 \`${gateRes.failedCommand}\` 未通过`
        );
        return {
          ok: false,
          gateBlocked: true,
          failedCommand: gateRes.failedCommand,
          output: `宿主强制验收门禁未通过（命令: ${gateRes.failedCommand}）。请先修复以下真实报错后再调用 handoff_baton：\n${gateRes.failureOutput ?? ''}`,
        };
      }
      attestation = gateRes.attestation;
      if (gateRes.configured && gateRes.runs.length > 0) {
        const latestSpec = this.db.getLatestSpec(requirementId);
        const firstAcId = latestSpec?.acChecklist[0]?.id ?? 'HARNESS-GATE';
        this.db.createEvidence({
          requirementId,
          acId: firstAcId,
          kind: 'test_log',
          title: `[宿主实测通过] ${gateRes.runs.map((r) => r.command).join(' && ')}`,
          content: gateRes.runs
            .map((r) => `$ ${r.command} (exit=${r.exitCode}, ${r.durationMs}ms)\n${r.outputSnippet}`)
            .join('\n\n'),
          createdBy: 'Kite Harness',
        });
      }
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
    for (const [msgId, pending] of this.pendingToolApprovals.entries()) {
      pending.resolve({ approved: false, feedback: 'Run interrupted' });
      this.pendingToolApprovals.delete(msgId);
    }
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
  }

  interruptRun(requirementId: string): boolean {
    for (const [msgId, pending] of this.pendingToolApprovals.entries()) {
      if (pending.requirementId === requirementId) {
        pending.resolve({ approved: false, feedback: 'Run interrupted' });
        this.pendingToolApprovals.delete(msgId);
      }
    }
    let interrupted = false;
    for (const [key, controller] of this.activeControllers.entries()) {
      if (key === requirementId || key.startsWith(`${requirementId}:`)) {
        controller.abort();
        this.activeControllers.delete(key);
        interrupted = true;
      }
    }
    if (!interrupted) return false;
    const req = this.db.getRequirement(requirementId);
    if (req && req.status === 'running') {
      const updated = this.db.updateRequirement(requirementId, { status: 'idle' });
      this.emit({ type: 'requirement_updated', requirement: updated });
    }
    return true;
  }

  async resolveToolApproval(input: {
    requirementId: string;
    messageId: string;
    approved: boolean;
    feedback?: string;
  }): Promise<void> {
    const msg = this.db.getMessage(input.messageId);
    if (!msg || msg.msgType !== 'tool_approval_card' || !msg.payload) {
      throw new Error('Tool approval card not found');
    }
    const payload = msg.payload as ToolApprovalCardPayload;
    const updatedPayload: ToolApprovalCardPayload = {
      ...payload,
      decision: input.approved ? 'approved' : 'rejected',
      decidedBy: 'actor_human_local',
      decidedAt: Date.now(),
      feedback: input.feedback,
    };
    this.db.updateMessagePayload(msg.id, updatedPayload);

    const runningReq = this.db.updateRequirement(input.requirementId, { status: 'running' });
    this.emit({ type: 'requirement_updated', requirement: runningReq });

    const pending = this.pendingToolApprovals.get(msg.id);
    if (pending) {
      this.pendingToolApprovals.delete(msg.id);
      pending.resolve({ approved: input.approved, feedback: input.feedback });
    }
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

    // Enforce per-(requirement, actor) lock to allow multi-role parallel sub-batons
    const lockKey = `${requirementId}:${actor.id}`;
    if (this.activeControllers.has(lockKey)) {
      return null;
    }

    const runtime = this.runtimes.get(actor.runtimeType) ?? this.runtimes.get('native');
    if (!runtime) throw new Error(`Runtime not registered: ${actor.runtimeType}`);

    const controller = new AbortController();
    this.activeControllers.set(lockKey, controller);

    const runningReq = this.db.updateRequirement(requirementId, { status: 'running' });
    this.emit({ type: 'requirement_updated', requirement: runningReq });

    const run = this.db.createAgentRun({
      requirementId,
      actorId: actor.id,
      stage: runningReq.stage,
    });
    this.emit({ type: 'run_started', run });

    // Auto-capture a real Git Checkpoint before @Dev starts editing code
    if (actor.roleKey === 'dev' || runningReq.stage === 'build') {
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
    const worktreeStatusSummary = await this.worktreeManager.getStatusSummary(
      runningReq.worktreePath ?? workspace.repoPath
    );

    const resumeContext = this.resumeContexts.get(requirementId);
    if (resumeContext) {
      this.resumeContexts.delete(requirementId);
    }
    const settings = this.db.getSettings();
    const ctx = {
      ...compileRunContext({
        requirement: runningReq,
        workspace,
        actor,
        latestSpec: this.db.getLatestSpec(requirementId),
        allMessages: this.db.listMessages(requirementId),
        actorsById,
        worktreeStatusSummary,
        settings,
      }),
      planMode: this.isPlanModeActive(requirementId),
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

    let waitingHuman = false;
    let autoWakeNextBaton = false;

    const callbacks: RuntimeToolCallbacks = {
      updateSpec: async (input: {
        contentMd: string;
        acChecklist: AcItem[];
        changeSummary: string;
      }) => {
        const spec = this.db.createSpecVersion({
          requirementId,
          contentMd: input.contentMd,
          acChecklist: input.acChecklist,
          authorActorId: actor.id,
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
          actorId: actor.id,
          msgType: 'spec_diff',
          content: `更新了 Living Spec v${spec.version}：${spec.changeSummary}`,
          payload: diffPayload,
        });
        this.emit({ type: 'message_created', requirementId, message: msg });
        return spec;
      },

      askClarification: async (input: { title: string; questions: ClarificationQuestion[] }) => {
        waitingHuman = true;
        const cardPayload: ClarificationCardPayload = {
          title: input.title,
          questions: input.questions,
          answered: false,
        };
        const msg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'clarification_card',
          content: input.title,
          payload: cardPayload,
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId, message: msg });
        return msg;
      },

      checkAcItem: async (input: { acId: string; status: AcStatus; evidence: string }) => {
        const latest = this.db.getLatestSpec(requirementId);
        if (!latest) return null;
        const updatedAc = latest.acChecklist.map((item) =>
          item.id === input.acId
            ? { ...item, status: input.status, evidence: input.evidence }
            : item
        );
        const spec = this.db.createSpecVersion({
          requirementId,
          contentMd: latest.contentMd,
          acChecklist: updatedAc,
          authorActorId: actor.id,
          changeSummary: `更新 ${input.acId} 状态为 ${input.status}`,
          isLocked: latest.isLocked,
        });
        this.emit({ type: 'spec_updated', requirementId, spec });
        return spec;
      },

      createSubtask: async (input: {
        prefix: 'BE' | 'FE' | 'QA' | 'OP';
        type: SubtaskType;
        title: string;
        ownerRole?: RoleKey;
        acIds?: string[];
      }) => {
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
        commandOrTarget: string;
        reason: string;
      }) => {
        const cardPayload: ToolApprovalCardPayload = {
          toolName: input.toolName,
          commandOrTarget: input.commandOrTarget,
          reason: input.reason,
          decision: 'pending',
        };
        const approvalMsg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'tool_approval_card',
          content: `请求执行审批：${input.commandOrTarget}`,
          payload: cardPayload,
          syncToIm: true,
        });
        const pauseReq = this.db.updateRequirement(requirementId, { status: 'waiting_human' });
        this.emit({ type: 'requirement_updated', requirement: pauseReq });
        this.emit({ type: 'message_created', requirementId, message: approvalMsg });

        return new Promise<{ approved: boolean; feedback?: string }>((resolve) => {
          this.pendingToolApprovals.set(approvalMsg.id, { requirementId, resolve });
        });
      },

      handoffBaton: async (input: {
        toRole: RoleKey;
        toStage: RequirementStage;
        summary: string;
        artifacts: string[];
        openRisks: string[];
      }) => {
        const res = await this.attemptVerifiedHandoff(requirementId, actor.id, input);
        if (res.waitingHuman) waitingHuman = true;
        if (res.autoWakeNextBaton) autoWakeNextBaton = true;
        return res;
      },
    };

    let accumulatedText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    try {
      for await (const chunk of runtime.run(ctx, callbacks, controller.signal)) {
        if (chunk.type === 'text_delta') {
          accumulatedText += chunk.text;
          this.emit({
            type: 'text_delta',
            requirementId,
            runId: run.id,
            actorId: actor.id,
            text: chunk.text,
          });
        } else if (chunk.type === 'tool_call') {
          appendRunTraceEvent(workspace.repoPath, run.id, {
            type: 'tool_call',
            callId: chunk.callId,
            toolName: chunk.toolName,
            args: chunk.args,
            ts: Date.now(),
          });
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
          this.emit({
            type: 'tool_result',
            requirementId,
            runId: run.id,
            actorId: actor.id,
            callId: chunk.callId,
            toolName: chunk.toolName,
            result: chunk.result,
            isError: chunk.isError,
          });
          const tracePayload: ToolTracePayload = {
            callId: chunk.callId,
            toolName: chunk.toolName,
            args: {},
            result: chunk.result,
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
        } else if (chunk.type === 'usage') {
          inputTokens += chunk.inputTokens;
          outputTokens += chunk.outputTokens;
        }
      }

      if (accumulatedText.trim()) {
        const textMsg = this.db.createMessage({
          requirementId,
          actorId: actor.id,
          msgType: 'text',
          content: accumulatedText.trim(),
          syncToIm: true,
        });
        this.emit({ type: 'message_created', requirementId, message: textMsg });
      }

      const finalStatus = controller.signal.aborted
        ? 'interrupted'
        : 'completed';
      const costUsd = calculateModelCostUsd(effectiveModelName, inputTokens, outputTokens);
      const hitBudgetPause = accumulatedText.includes('⏸️ 预算触顶 · 续跑断点');
      if (hitBudgetPause) {
        waitingHuman = true;
      }
      appendRunTraceEvent(workspace.repoPath, run.id, {
        type: 'run_end',
        status: finalStatus,
        reason: hitBudgetPause ? 'budget_paused' : undefined,
        partialText: accumulatedText.slice(-1500),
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
      const updatedReq = this.db.updateRequirement(requirementId, { status: nextReqStatus });
      this.emit({ type: 'requirement_updated', requirement: updatedReq });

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
          syncToIm: false,
        });
        this.emit({ type: 'message_created', requirementId, message: errMsg });
      }

      const updatedReq = this.db.updateRequirement(requirementId, {
        status: controller.signal.aborted ? 'idle' : 'blocked',
      });
      this.emit({ type: 'requirement_updated', requirement: updatedReq });
      return failedRun;
    } finally {
      this.activeControllers.delete(lockKey);
      if (autoWakeNextBaton && !controller.signal.aborted) {
        void this.triggerBatonRun(requirementId);
      }
    }
  }
}
