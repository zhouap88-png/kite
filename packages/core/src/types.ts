export type RequirementStage = 'clarify' | 'design' | 'build' | 'verify' | 'done' | 'archived';

export type RequirementStatus = 'idle' | 'running' | 'waiting_human' | 'blocked';

export type RequirementPriority = 'p0' | 'p1' | 'p2';

export type WorkflowTier = 'lite' | 'full';

export type WorkItemKind = 'feature' | 'bug' | 'chore' | 'chat';

export type DefectSource = 'prod' | 'qa' | 'uat' | 'user';

export type EvidenceKind = 'test_log' | 'api_snapshot' | 'screenshot' | 'command_output';

export type ProjectHealth = 'on_track' | 'at_risk' | 'off_track';

export type CycleStatus = 'upcoming' | 'active' | 'completed';

export type TriageStatus = 'triage' | 'accepted' | 'declined';

export interface Cycle {
  id: string;
  workspaceId: string;
  projectId: string | null;
  name: string;
  goal: string;
  startDate: string | null;
  endDate: string | null;
  status: CycleStatus;
  createdAt: number;
  spentUsd?: number;
  spentTokens?: number;
}

export interface Milestone {
  id: string;
  projectId: string;
  name: string;
  targetDate: string | null;
  status: 'open' | 'released';
  createdAt: number;
}

export interface VerificationEvidence {
  id: string;
  requirementId: string;
  acId: string;
  kind: EvidenceKind;
  title: string;
  content: string;
  createdBy: string;
  createdAt: number;
}

export interface GitCheckpoint {
  id: string;
  requirementId: string;
  runId: string | null;
  actorId: string | null;
  commitSha: string;
  label: string;
  createdAt: number;
}

export interface StandupSummary {
  generatedAt: number;
  totalActive: number;
  waitingHuman: Array<{ id: string; title: string; waitingHours: number; batonName: string }>;
  openBugs: Array<{ id: string; defectCode: string | null; title: string; stage: RequirementStage }>;
  recentlyCompleted: Array<{ id: string; title: string }>;
  markdown: string;
}

export type SubtaskType = 'dev' | 'verify' | 'ops';

export type SubtaskStatus =
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'rework'
  | 'waiting_human'
  | 'done';

export type BallInCourt = 'human' | 'agent' | 'idle';

export interface Project {
  id: string;
  workspaceId: string;
  keyPrefix?: string;
  name: string;
  description: string;
  goalMd?: string;
  leadActorId?: string | null;
  health?: ProjectHealth;
  startDate?: string | null;
  targetDate: string | null;
  budgetUsd?: number | null;
  spentUsd?: number;
  spentTokens?: number;
  status: 'active' | 'completed' | 'archived';
  createdAt: number;
}

export interface Subtask {
  id: string; // e.g. BE-1, FE-1, QA-1, OP-1
  requirementId: string;
  type: SubtaskType;
  title: string;
  status: SubtaskStatus;
  ownerActorId: string | null;
  acIds: string[];
  reviewRounds: number;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface WorkflowLogEntry {
  id: string;
  requirementId: string;
  tag: string; // e.g. [BE-1], [G1], [需求]
  text: string;
  createdAt: number;
}

export interface DerivedWorkflowState {
  ballInCourt: BallInCourt;
  ballLabel: string;
  totalSubtasks: number;
  doneSubtasks: number;
  devDone: boolean;
  verifyDone: boolean;
}

export type ActorKind = 'human_local' | 'human_feishu' | 'agent';

export type RoleKey = 'clarifier' | 'arch' | 'dev' | 'reviewer';

export type RuntimeType =
  | 'native'
  | 'claude_code'
  | 'codex'
  | 'qoder'
  | 'qwen_code'
  | 'workbuddy'
  | 'codebuddy'
  | 'acp';

export type MessageType =
  | 'text'
  | 'clarification_card'
  | 'handoff_card'
  | 'gate_card'
  | 'tool_approval_card'
  | 'tool_trace'
  | 'spec_diff';

export type SourceChannel = 'desktop' | 'feishu';

export type AcStatus = 'todo' | 'passed' | 'failed';

export interface AcItem {
  id: string;
  text: string;
  status: AcStatus;
  evidence?: string;
}

export interface Workspace {
  id: string;
  name: string;
  repoPath: string;
  defaultBranch: string;
  /** `origin` of the repo; identifies the same repository across machines, unlike repoPath. */
  remoteUrl: string | null;
  createdAt: number;
}

export type ForkMode = 'context_only' | 'new_worktree';

export interface Requirement {
  id: string;
  workspaceId: string;
  projectId: string | null;
  milestoneId: string | null;
  cycleId?: string | null;
  kind: WorkItemKind;
  parentRequirementId: string | null;
  forkedFromId?: string | null;
  forkedFromMessageId?: string | null;
  defectCode: string | null;
  defectSource: DefectSource | null;
  title: string;
  priority: RequirementPriority;
  workflowTier: WorkflowTier;
  estimatePoints?: number | null;
  triageStatus?: TriageStatus;
  blockedByIds?: string[];
  dueDate: string | null;
  stage: RequirementStage;
  batonActorId: string | null;
  status: RequirementStatus;
  worktreePath: string | null;
  branchName: string | null;
  prUrl: string | null;
  feishuChatId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface RequirementSpec {
  id: string;
  requirementId: string;
  version: number;
  contentMd: string;
  acChecklist: AcItem[];
  isLocked: boolean;
  authorActorId: string;
  changeSummary: string;
  createdAt: number;
}

export interface RunBudget {
  maxSteps?: number;
  maxTokens?: number;
  maxDurationMs?: number;
}

export interface ModelConfig {
  provider: 'demo' | 'anthropic' | 'openai' | 'openai_compatible';
  model: string;
  fallbackModel?: string;
  baseUrl?: string;
  apiKey?: string;
  temperature?: number;
  budget?: RunBudget;
}

export interface Actor {
  id: string;
  kind: ActorKind;
  name: string;
  roleKey: RoleKey | null;
  avatar: string;
  runtimeType: RuntimeType;
  modelConfig: ModelConfig | null;
  systemPrompt: string | null;
  allowedTools: string[];
  skillsPaths: string[];
  externalId: string | null;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  options?: string[];
  multiSelect?: boolean;
  answer?: string;
}

export interface ClarificationCardPayload {
  title: string;
  questions: ClarificationQuestion[];
  answered: boolean;
}

export interface HarnessCommandRun {
  command: string;
  /** Null when the command failed without a numeric exit status. */
  exitCode: number | null;
  durationMs: number;
  outputSnippet: string;
}

export type VerificationStatus = 'unverified' | 'invalid_config' | 'passed' | 'failed';

export interface HarnessAttestation {
  /** Optional for handoffs recorded before verification states were introduced. */
  verificationStatus?: VerificationStatus;
  verifiedByHarness: boolean;
  touchedFiles: string[];
  diffStat: string;
  verificationRuns: HarnessCommandRun[];
  attestedAt: number;
}

export interface PreviewProbeResult {
  url: string;
  ok: boolean;
  status: number;
  title: string;
  screenshotPath?: string;
  screenshotDataUrl?: string;
  consoleErrors?: string[];
  pageErrors?: string[];
  error?: string;
}

export interface ManualVerificationResult {
  ok: boolean;
  configured: boolean;
  failedCommand?: string;
  failureOutput?: string;
  runs: HarnessCommandRun[];
  previewChecks: PreviewProbeResult[];
  message: string;
}

export interface HandoffCardPayload {
  fromRole: string;
  toRole: RoleKey;
  fromStage: RequirementStage;
  toStage: RequirementStage;
  summary: string;
  artifacts: string[];
  openRisks: string[];
  harnessAttestation?: HarnessAttestation;
}

export interface GateCardPayload {
  gateTitle: string;
  description: string;
  fromStage: RequirementStage;
  toStage: RequirementStage;
  nextRole: RoleKey | null;
  lockSpecOnApprove: boolean;
  decision: 'pending' | 'approved' | 'rejected';
  gateKind?: 'stage_transition' | 'escalation' | 'execution_plan';
  planMd?: string;
  decidedBy?: string;
  decidedAt?: number;
  feedback?: string;
}

export interface ToolApprovalCardPayload {
  approvalId: string;
  toolName: string;
  title: string;
  detail: string;
  riskLevel: 'normal' | 'caution';
  decision: 'pending' | 'approved' | 'rejected';
  decidedAt?: number;
}

export interface ToolTracePayload {
  callId: string;
  toolName: string;
  args: unknown;
  result?: unknown;
  isError?: boolean;
}

export interface SpecDiffPayload {
  version: number;
  summary: string;
  acCount: number;
}

export interface ImageAttachment {
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  dataUrl: string;
}

export type ExternalAppId =
  | 'cursor'
  | 'vscode'
  | 'qoder'
  | 'trae'
  | 'iterm'
  | 'warp'
  | 'terminal'
  | 'finder';

export interface ExternalAppOption {
  id: ExternalAppId;
  label: string;
  kind: 'ide' | 'terminal' | 'file_manager';
}

export interface MergePreflightResult {
  ok: boolean;
  clean: boolean;
  alreadyMerged?: boolean;
  /** Local edits excluded from the committed branch comparison. */
  uncommittedFiles?: number;
  conflictingFiles: string[];
  message?: string;
}

export type InboxItemKind =
  | 'tool_approval'
  | 'gate_approval'
  | 'clarification'
  | 'baton_assigned';

export interface InboxItem {
  id: string;
  kind: InboxItemKind;
  requirementId: string;
  requirementTitle: string;
  requirementKind: WorkItemKind;
  stage: RequirementStage;
  priority: RequirementPriority;
  messageId: string | null;
  title: string;
  summary: string;
  fromActorName: string;
  createdAt: number;
}

export interface BackgroundSessionInfo {
  sessionId: string;
  requirementId: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: 'running' | 'exited' | 'stopped';
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
  previewUrls?: string[];
}

export type StarterTemplateId =
  | 'fullstack-ts'
  | 'python-service'
  | 'go-rust-service'
  | 'tencent-memory-pack';

export interface StarterTemplateMeta {
  id: StarterTemplateId;
  name: string;
  badge: string;
  description: string;
  files: string[];
}

export interface StarterTemplateApplyResult {
  ok: boolean;
  templateId: StarterTemplateId;
  writtenFiles: string[];
  skippedFiles: string[];
  message: string;
}

export interface Message {
  id: string;
  requirementId: string;
  actorId: string;
  msgType: MessageType;
  content: string;
  payload: unknown | null;
  sourceChannel: SourceChannel;
  externalMsgId: string | null;
  syncToIm: boolean;
  createdAt: number;
}

export interface AgentRun {
  id: string;
  requirementId: string;
  actorId: string;
  stage: RequirementStage;
  status: 'running' | 'completed' | 'interrupted' | 'failed';
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  errorMessage?: string;
  startedAt: number;
  finishedAt: number | null;
}

export type PermissionMode = 'ask_every_time' | 'auto_approve' | 'full_access';

export type OrgSecurityPosture = 'strict' | 'auto';

export type ModelTier = 'frontier' | 'standard' | 'flash';

export interface MemoryProxyConfig {
  enabled?: boolean;
  userKey?: string;
  teamId?: string;
  agentId?: string;
}

export interface ModelProfile {
  id: string;
  name: string;
  provider: 'demo' | 'anthropic' | 'openai' | 'openai_compatible';
  modelId: string;
  apiKey: string;
  baseUrl: string;
  tierOverride?: ModelTier;
  memoryProxy?: MemoryProxyConfig;
}

export interface AppSettings {
  provider: 'demo' | 'anthropic' | 'openai' | 'openai_compatible';
  apiKey: string;
  baseUrl: string;
  defaultModel: string;
  modelProfiles?: ModelProfile[];
  activeModelProfileId?: string;
  permissionMode?: PermissionMode;
  orgSecurityPosture?: OrgSecurityPosture;
  piiRedactionEnabled?: boolean;
  memoryProxy?: MemoryProxyConfig;
  sendKey?: 'enter' | 'cmd_enter';
  notifyOnTurnComplete?: boolean;
  notifyOnHumanWait?: boolean;
  feishuAppId: string;
  feishuAppSecret: string;
  feishuWebhookUrl?: string;
  feishuSignSecret?: string;
  feishuVerificationToken?: string;
  feishuConnectionMode?: 'webhook' | 'websocket';
  feishuGroupOwnerToolsOnly?: boolean;
  feishuEnabled: boolean;
  syncServerUrl: string;
  userDisplayName: string;
}

export interface ContextBudgetEstimate {
  specChars: number;
  historyChars: number;
  /** Always-injected sections outside the dialogue budget: skills, memory ledger, MCP list, AC lines, handoff card. */
  pinnedChars: number;
  totalChars: number;
  maxBudgetChars: number;
  usageRatio: number;
  level: 'healthy' | 'caution' | 'compact_recommended';
  droppedMessages: number;
}

export interface CompiledRunContext {
  requirement: Requirement;
  workspace: Workspace;
  project?: Project | null;
  actor: Actor;
  latestSpec: RequirementSpec | null;
  lastHandoff: HandoffCardPayload | null;
  recentMessages: Array<{
    actorName: string;
    actorKind: ActorKind;
    msgType: MessageType;
    content: string;
    payload: unknown | null;
  }>;
  worktreeStatusSummary: string;
  settings: AppSettings;
  budget?: ContextBudgetEstimate;
  planMode?: boolean;
  runBudget?: RunBudget;
  resumeContext?: string;
  /** Per-invocation tool ceiling (e.g. non-owner IM group messages restricted to read-only tools). */
  effectiveAllowedTools?: string[];
  /** Dynamic per-turn context (recalled memory, live git status, repo map, @file slices) appended to user turn tail to preserve System Prompt KV cache. */
  dynamicTurnContext?: string;
}

export type ActorPresence = 'online' | 'busy' | 'offline';

export interface ActorPresenceInfo {
  actorId: string;
  presence: ActorPresence;
  reason?: string;
}

export type TwinMode = 'off' | 'copilot' | 'autopilot';

export type TwinIntent = 'quick_reply' | 'task_delegate' | 'human_decision';

export interface TwinMessagePayload {
  isTwin: boolean;
  twinOwnerName: string;
  twinMode: TwinMode;
  twinIntent: TwinIntent;
  suggestedWorkflow: 'chat_reply' | 'spec_draft' | 'code_build' | 'human_gate';
  intentReason: string;
  executedOnHost?: string;
}

/** `hub` or `host:<hostname>` */
export type ExecutionLocation = 'hub' | `host:${string}`;

export interface ExecutedBy {
  ownerActorId: string | null;
  ownerName: string;
  mode: RoleKey | null;
  location: ExecutionLocation;
}

export interface DispatchBaseline {
  branch: string;
  commit: string;
}

export interface TaskDispatchEnvelope {
  dispatchId: string;
  requirementId: string;
  requirementTitle: string;
  requirementKind?: WorkItemKind;
  isTwinDelegation?: boolean;
  stage: RequirementStage;
  fromActorName: string;
  targetActorId: string;
  targetActorName: string;
  targetRoleTitle: string;
  twinMode: TwinMode;
  twinPrompt: string;
  intent: TwinIntent;
  suggestedWorkflow: 'chat_reply' | 'spec_draft' | 'code_build' | 'human_gate';
  intentReason: string;
  triggerText: string;
  specMd: string | null;
  acChecklist: AcItem[];
  recentDialogue: Array<{ actorName: string; content: string }>;
  createdAt: number;
  /** Set when the Hub hands a work mode (e.g. dev) to the owner's machine instead of running it itself. */
  mode?: RoleKey;
  autoStart?: boolean;
  workspaceName?: string;
  repoRemoteUrl?: string | null;
  baseBranch?: string;
  baseCommit?: string | null;
  /** The requirement's branch name as recorded on the Hub; receivers must reuse it so everyone pushes to one branch. */
  requirementBranch?: string | null;
  /** Hub-side mode actor whose run this is; forwarded tool calls and events are attributed to it. */
  modeActorId?: string;
  /** Hub-side run record that streamed events and the final result attach to. */
  hubRunId?: string;
}

export type RemoteDispatchStatus = 'queued' | 'running' | 'done' | 'cancelled';

export interface RemoteDispatch {
  id: string;
  requirementId: string;
  ownerActorId: string;
  modeActorId: string;
  status: RemoteDispatchStatus;
  runId: string | null;
  baselineBranch: string | null;
  baselineCommit: string | null;
  createdAt: number;
  updatedAt: number;
}

/** What the baton holder's machine reports about the requirement branch; never includes file contents beyond the diff. */
export interface BranchReport {
  requirementId: string;
  ownerActorId: string;
  ownerName: string;
  host: string;
  branchName: string;
  baseCommit: string | null;
  localHead: string | null;
  remoteHead: string | null;
  unpushedCount: number;
  dirtyCount: number;
  merged: boolean;
  diffStat: string;
  diff: string;
  updatedAt: number;
}

export type BranchState = 'no_branch' | 'local_dev' | 'pushed' | 'mr_open' | 'merged';

export type RemoteToolName =
  | 'update_spec'
  | 'check_ac_item'
  | 'attach_evidence'
  | 'ask_clarification'
  | 'handoff_baton';

export type RemoteRunEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; callId: string; toolName: string; args: unknown }
  | { type: 'tool_result'; callId: string; toolName: string; result: unknown; isError?: boolean };

export interface HubUser {
  id: string;
  email: string;
  name: string;
  roleTitle: string;
  actorId: string;
  authProvider: 'local' | 'feishu' | 'oidc';
  twinMode: TwinMode;
  twinPrompt: string;
  createdAt: number;
}

export interface HubSessionRecord {
  tokenHash: string;
  userId: string;
  deviceName: string;
  expiresAt: number;
  createdAt: number;
}

export interface HubAuthInfo {
  companyName: string;
  inviteRequired: boolean;
  allowedEmailDomains: string[];
}

export interface HubConnectionStatus {
  /** A local session can be unlocked by an explicit desktop action. */
  canRestoreSession?: boolean;
  sessionSaved?: boolean;
  mode: 'local' | 'hub';
  connected: boolean;
  serverUrl: string | null;
  companyName: string | null;
  user: HubUser | null;
  actor: Actor | null;
  error?: string | null;
}

export type RuntimeEvent =
  | { type: 'text_delta'; requirementId: string; runId: string; actorId: string; text: string }
  | { type: 'tool_call'; requirementId: string; runId: string; actorId: string; callId: string; toolName: string; args: unknown }
  | { type: 'tool_result'; requirementId: string; runId: string; actorId: string; callId: string; toolName: string; result: unknown; isError?: boolean }
  | { type: 'message_created'; requirementId: string; message: Message }
  | { type: 'spec_updated'; requirementId: string; spec: RequirementSpec }
  | { type: 'requirement_updated'; requirement: Requirement }
  | { type: 'project_updated'; project: Project }
  | { type: 'project_deleted'; projectId: string }
  | { type: 'cycle_updated'; cycle: Cycle }
  | { type: 'cycle_deleted'; cycleId: string }
  | { type: 'milestone_updated'; milestone: Milestone }
  | { type: 'run_started'; run: AgentRun }
  | { type: 'run_finished'; run: AgentRun }
  | { type: 'actor_joined'; actor: Actor; user?: HubUser }
  | { type: 'presence_changed'; actorId: string; presence: ActorPresence }
  | { type: 'task_dispatch'; envelope: TaskDispatchEnvelope }
  | { type: 'branch_report_updated'; requirementId: string; report: BranchReport }
  | {
      type: 'human_mentioned';
      requirementId: string;
      requirementTitle: string;
      targetActor: Actor;
      isOnline: boolean;
      previewText: string;
    };

export interface AgentRuntime {
  readonly type: RuntimeType;
  run(
    ctx: CompiledRunContext,
    toolContext: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk>;
}

export interface RuntimeToolCallbacks {
  updateSpec: (input: {
    contentMd: string;
    acChecklist: AcItem[];
    changeSummary: string;
  }) => Promise<RequirementSpec>;
  askClarification: (input: {
    title: string;
    questions: ClarificationQuestion[];
  }) => Promise<Message>;
  handoffBaton: (input: {
    toRole: RoleKey;
    toStage: RequirementStage;
    summary: string;
    artifacts: string[];
    openRisks: string[];
  }) => Promise<{
    ok: boolean;
    gateBlocked?: boolean;
    failedCommand?: string;
    output?: string;
    handedOffTo?: RoleKey;
    nextStage?: RequirementStage;
  } | void>;
  submitPlan?: (input: { title: string; planMd: string }) => Promise<Message>;
  drainSteerMessages?: () => string[];
  checkAcItem: (input: {
    acId: string;
    status: AcStatus;
    evidence: string;
  }) => Promise<RequirementSpec | null>;
  createSubtask: (input: {
    prefix: 'BE' | 'FE' | 'QA' | 'OP';
    type: SubtaskType;
    title: string;
    ownerRole?: RoleKey;
    acIds?: string[];
  }) => Promise<Subtask>;
  updateSubtask: (input: {
    subtaskId: string;
    status: SubtaskStatus;
    note?: string;
  }) => Promise<Subtask | null>;
  spawnSubagent: (input: {
    roleName: string;
    task: string;
    readOnly?: boolean;
  }) => Promise<{ summary: string; roleName: string }>;
  attachEvidence: (input: {
    acId: string;
    kind: EvidenceKind;
    title: string;
    content: string;
  }) => Promise<VerificationEvidence>;
  requestToolApproval?: (input: {
    toolName: string;
    title: string;
    detail: string;
    riskLevel?: 'normal' | 'caution';
  }) => Promise<boolean>;
  reportNotice?: (text: string) => Promise<void> | void;
  /** When set, git_diff returns this instead of reading the local worktree (the Hub reads the owner's uploaded diff). */
  readCodeDiff?: () => Promise<string>;
}

export type InternalRuntimeChunk =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; callId: string; toolName: string; args: unknown }
  | { type: 'tool_result'; callId: string; toolName: string; result: unknown; isError?: boolean }
  | { type: 'usage'; inputTokens: number; outputTokens: number };
