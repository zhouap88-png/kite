import { contextBridge, ipcRenderer } from 'electron';
import type {
  BranchReport,
  Actor,
  ActorPresenceInfo,
  AgentRun,
  AppSettings,
  ContextBudgetEstimate,
  Cycle,
  CycleStatus,
  DefectSource,
  DerivedWorkflowState,
  EvidenceKind,
  GitCheckpoint,
  HubAuthInfo,
  HubConnectionStatus,
  InboxItem,
  ManualVerificationResult,
  MergePreflightResult,
  Message,
  Milestone,
  Project,
  ProjectHealth,
  Requirement,
  RequirementPriority,
  RequirementSpec,
  RequirementStage,
  RoleKey,
  RuntimeEvent,
  StandupSummary,
  StarterTemplateApplyResult,
  StarterTemplateId,
  StarterTemplateMeta,
  Subtask,
  TaskDispatchEnvelope,
  TriageStatus,
  VerificationEvidence,
  WorkflowLogEntry,
  WorkItemKind,
  Workspace,
} from '@relay-space/core';

export interface UpdateState {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'up_to_date'
    | 'downloading'
    | 'installing'
    | 'error';
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string;
  releaseUrl: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  progress: number;
  error: string | null;
  checkedAt: number | null;
}

export interface RelayDesktopApi {
  readonly platform: NodeJS.Platform;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  listWorkspaces: () => Promise<Workspace[]>;
  pickAndCreateWorkspace: () => Promise<Workspace | null>;
  listProjects: (workspaceId?: string) => Promise<Project[]>;
  createProject: (input: {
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
  }) => Promise<Project>;
  updateProject: (
    projectId: string,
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
      status: 'active' | 'completed' | 'archived';
    }>
  ) => Promise<Project>;
  deleteProject: (projectId: string) => Promise<boolean>;
  listCycles: (input?: { workspaceId?: string; projectId?: string }) => Promise<Cycle[]>;
  createCycle: (input: {
    workspaceId: string;
    projectId?: string | null;
    name: string;
    goal?: string;
    startDate?: string | null;
    endDate?: string | null;
    status?: CycleStatus;
  }) => Promise<Cycle>;
  updateCycle: (
    cycleId: string,
    patch: Partial<{
      projectId: string | null;
      name: string;
      goal: string;
      startDate: string | null;
      endDate: string | null;
      status: CycleStatus;
    }>
  ) => Promise<Cycle>;
  deleteCycle: (cycleId: string) => Promise<boolean>;
  listMilestones: (projectId?: string) => Promise<Milestone[]>;
  createMilestone: (input: {
    projectId: string;
    name: string;
    targetDate?: string | null;
  }) => Promise<Milestone>;
  generateReleaseNotes: (
    milestoneId: string
  ) => Promise<{ saved: boolean; filePath?: string; content: string }>;
  createFixForwardBug: (input: {
    parentRequirementId: string;
    title: string;
    defectSource: DefectSource;
    reproSteps?: string;
  }) => Promise<Requirement>;
  attachEvidence: (input: {
    requirementId: string;
    acId: string;
    kind: EvidenceKind;
    title: string;
    content: string;
  }) => Promise<VerificationEvidence>;
  restoreCheckpoint: (
    requirementId: string,
    checkpointId: string
  ) => Promise<{ ok: boolean; message: string }>;
  generateStandupSummary: (workspaceId?: string) => Promise<StandupSummary>;
  listInboxItems: (workspaceId?: string) => Promise<InboxItem[]>;
  createPullRequest: (
    requirementId: string
  ) => Promise<{ ok: boolean; prUrl?: string; message: string }>;
  mergeToMain: (requirementId: string) => Promise<{ ok: boolean; message: string }>;
  syncPrComments: (
    requirementId: string
  ) => Promise<{ ok: boolean; syncedCount: number; message: string }>;
  listRequirements: (workspaceId?: string) => Promise<Requirement[]>;
  updateRequirementMeta: (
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
  ) => Promise<Requirement>;
  listActors: () => Promise<Actor[]>;
  detectRuntimes: () => Promise<
    Array<{ type: import('@relay-space/core').RuntimeType; label: string; available: boolean; binaryPath?: string }>
  >;
  getActorsPresence: () => Promise<ActorPresenceInfo[]>;
  createActor: (input: {
    name: string;
    kind?: 'agent' | 'human_local' | 'human_feishu';
    avatar: string;
    systemPrompt: string;
    allowedTools: string[];
    runtimeType?: import('@relay-space/core').RuntimeType;
  }) => Promise<Actor>;
  updateActor: (
    id: string,
    patch: Partial<{
      name: string;
      kind: 'agent' | 'human_local' | 'human_feishu';
      avatar: string;
      systemPrompt: string;
      allowedTools: string[];
      runtimeType: import('@relay-space/core').RuntimeType;
    }>
  ) => Promise<Actor>;
  deleteActor: (id: string) => Promise<boolean>;
  createRequirement: (input: {
    workspaceId: string;
    projectId?: string | null;
    milestoneId?: string | null;
    cycleId?: string | null;
    kind?: WorkItemKind;
    title: string;
    priority?: RequirementPriority;
    workflowTier?: 'lite' | 'full' | 'auto';
    estimatePoints?: number | null;
    triageStatus?: TriageStatus;
    blockedByIds?: string[];
    dueDate?: string | null;
    initialPrompt?: string;
  }) => Promise<Requirement>;
  upgradeToFullWorkflow: (requirementId: string) => Promise<Requirement>;
  promoteChatToRequirement: (requirementId: string) => Promise<Requirement>;
  forkRequirement: (input: {
    sourceRequirementId: string;
    upToMessageId?: string | null;
    mode?: 'context_only' | 'new_worktree';
    title?: string;
  }) => Promise<Requirement>;
  rollbackWorktree: (requirementId: string) => Promise<{ ok: boolean; message: string }>;
  discardWorktreeFile: (input: {
    requirementId: string;
    filePath: string;
  }) => Promise<{ ok: boolean; message: string }>;
  exportSpecMarkdown: (requirementId: string) => Promise<{ saved: boolean; filePath?: string }>;
  exportDeliveryReport: (requirementId: string) => Promise<{ saved: boolean; filePath?: string }>;
  getRequirementDetail: (requirementId: string) => Promise<{
    requirement: Requirement;
    specs: RequirementSpec[];
    messages: Message[];
    runs: AgentRun[];
    actors: Actor[];
    subtasks: Subtask[];
    logs: WorkflowLogEntry[];
    evidences: VerificationEvidence[];
    checkpoints: GitCheckpoint[];
    branchReport?: BranchReport | null;
    planModeActive?: boolean;
    derived: DerivedWorkflowState;
  }>;
  promoteMessageToAc: (requirementId: string, messageId: string) => Promise<RequirementSpec>;
  promoteMessageToMemory: (requirementId: string, messageId: string) => Promise<string>;
  saveSpecEdit: (input: {
    requirementId: string;
    contentMd: string;
    acChecklist: Array<{ id: string; text: string; status: 'todo' | 'passed' | 'failed'; evidence?: string }>;
    changeSummary?: string;
  }) => Promise<RequirementSpec>;
  sendHumanMessage: (input: {
    requirementId: string;
    content: string;
    preferredMode?: RoleKey;
    attachments?: Array<{
      name: string;
      mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      dataUrl: string;
    }>;
  }) => Promise<Message>;
  submitClarificationAnswers: (input: {
    requirementId: string;
    messageId: string;
    answers: Record<string, string>;
  }) => Promise<{ ok: boolean }>;
  resolveGate: (input: {
    requirementId: string;
    messageId: string;
    decision: 'approved' | 'rejected';
    feedback?: string;
    nextActorId?: string;
  }) => Promise<Requirement>;
  resolveToolApproval: (input: {
    requirementId: string;
    messageId: string;
    decision: 'approved' | 'rejected';
  }) => Promise<{ ok: boolean }>;
  interruptRun: (requirementId: string) => Promise<boolean>;
  setPlanMode: (input: {
    requirementId: string;
    active: boolean;
  }) => Promise<{ ok: boolean; planModeActive: boolean }>;
  resumeLastRun: (requirementId: string) => Promise<{ ok: boolean }>;
  ensureWorktree: (requirementId: string) => Promise<Requirement>;
  runVerificationGate: (requirementId: string) => Promise<ManualVerificationResult>;
  getWorktreeDiff: (requirementId: string) => Promise<string>;
  checkMergeClean: (requirementId: string) => Promise<MergePreflightResult>;
  getBgSessionState: (requirementId: string) => Promise<{
    defaultCommand: string;
    sessions: Array<{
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
    }>;
  }>;
  startBgSession: (input: { requirementId: string; command?: string }) => Promise<{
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
  }>;
  readBgSession: (sessionId: string) => Promise<{
    ok: boolean;
    error?: string;
    output?: string;
    previewUrls?: string[];
  }>;
  stopBgSession: (sessionId: string) => Promise<{ ok: boolean; error?: string }>;
  openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  listExternalApps: () => Promise<
    Array<{
      id: 'cursor' | 'vscode' | 'qoder' | 'trae' | 'iterm' | 'warp' | 'terminal' | 'finder';
      label: string;
      kind: 'ide' | 'terminal' | 'file_manager';
    }>
  >;
  openInExternalApp: (input: {
    workspaceId: string;
    requirementId?: string | null;
    appId: 'cursor' | 'vscode' | 'qoder' | 'trae' | 'iterm' | 'warp' | 'terminal' | 'finder';
    filePath?: string;
    line?: number;
  }) => Promise<{ ok: boolean; message: string }>;
  getContextBudget: (requirementId: string) => Promise<ContextBudgetEstimate | null>;
  listWorkspaceFiles: (input: {
    workspaceId: string;
    requirementId?: string | null;
  }) => Promise<string[]>;
  inspectTraceFile: (input: {
    workspaceId?: string | null;
    requirementId?: string | null;
    filePath: string;
  }) => Promise<{
    ok: boolean;
    displayPath: string;
    resolvedPath?: string;
    content?: string;
    totalLines?: number;
    truncated?: boolean;
    gitDiff?: string;
    error?: string;
  }>;
  listStarterTemplates: () => Promise<StarterTemplateMeta[]>;
  applyStarterTemplate: (input: {
    workspaceId: string;
    templateId: StarterTemplateId;
    overwrite?: boolean;
  }) => Promise<StarterTemplateApplyResult>;
  listWorkspaceSkills: (workspaceId: string) => Promise<
    Array<{
      name: string;
      description: string;
      filePath: string;
      content: string;
      baseDir: string;
      sourceDir: string;
      resources: string[];
      originUrl?: string;
      canRefresh?: boolean;
    }>
  >;
  saveWorkspaceSkill: (input: {
    workspaceId: string;
    name: string;
    description: string;
    content: string;
    scope?: 'workspace' | 'global';
  }) => Promise<
    Array<{
      name: string;
      description: string;
      filePath: string;
      content: string;
      baseDir: string;
      sourceDir: string;
      resources: string[];
      originUrl?: string;
      canRefresh?: boolean;
    }>
  >;
  deleteWorkspaceSkill: (input: { workspaceId: string; filePath: string }) => Promise<
    Array<{
      name: string;
      description: string;
      filePath: string;
      content: string;
      baseDir: string;
      sourceDir: string;
      resources: string[];
      originUrl?: string;
      canRefresh?: boolean;
    }>
  >;
  pickAndImportSkill: (input: {
    workspaceId: string;
    mode: 'directory' | 'archive';
    scope?: 'workspace' | 'global';
  }) => Promise<{
    imported: boolean;
    skillName?: string;
    skills: Array<{
      name: string;
      description: string;
      filePath: string;
      content: string;
      baseDir: string;
      sourceDir: string;
      resources: string[];
      originUrl?: string;
      canRefresh?: boolean;
    }>;
  }>;
  importSkillFromUrl: (input: {
    workspaceId: string;
    url: string;
    scope?: 'workspace' | 'global';
  }) => Promise<{
    skillName: string;
    skills: Array<{
      name: string;
      description: string;
      filePath: string;
      content: string;
      baseDir: string;
      sourceDir: string;
      resources: string[];
      originUrl?: string;
      canRefresh?: boolean;
    }>;
  }>;
  refreshWorkspaceSkill: (input: { workspaceId: string; filePath: string }) => Promise<{
    skillName: string;
    skills: Array<{
      name: string;
      description: string;
      filePath: string;
      content: string;
      baseDir: string;
      sourceDir: string;
      resources: string[];
      originUrl?: string;
      canRefresh?: boolean;
    }>;
  }>;
  listWorkspaceMcpConfigs: (workspaceId: string) => Promise<
    Array<{
      name: string;
      sourceFile: string;
      transport: 'stdio' | 'http';
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
    }>
  >;
  saveWorkspaceMcpServer: (input: {
    workspaceId: string;
    name: string;
    scope?: 'workspace' | 'global';
    transport: 'stdio' | 'http';
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
  }) => Promise<
    Array<{
      name: string;
      sourceFile: string;
      transport: 'stdio' | 'http';
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
    }>
  >;
  deleteWorkspaceMcpServer: (input: {
    workspaceId: string;
    name: string;
    scope?: 'workspace' | 'global';
    sourceFile?: string;
  }) => Promise<
    Array<{
      name: string;
      sourceFile: string;
      transport: 'stdio' | 'http';
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
    }>
  >;
  testMcpServer: (input: {
    workspaceId: string;
    name: string;
    sourceFile?: string;
  }) => Promise<{
    ok: boolean;
    tools: Array<{ name: string; description: string }>;
    error?: string;
  }>;
  onEvent: (listener: (event: RuntimeEvent) => void) => () => void;
  onBgSessionChanged: (listener: (requirementId: string) => void) => () => void;
  onFocusRequirement: (listener: (requirementId: string) => void) => () => void;
  getHubStatus: () => Promise<HubConnectionStatus>;
  restoreHubSession: () => Promise<HubConnectionStatus>;
  hubProbe: (serverUrl: string) => Promise<HubAuthInfo & { serverUrl: string }>;
  hubRegister: (input: {
    serverUrl: string;
    inviteCode?: string;
    email: string;
    name: string;
    roleTitle?: string;
    password: string;
  }) => Promise<HubConnectionStatus>;
  hubLogin: (input: {
    serverUrl: string;
    email: string;
    password: string;
  }) => Promise<HubConnectionStatus>;
  hubUpdateTwin: (input: {
    twinMode?: 'off' | 'copilot' | 'autopilot';
    twinPrompt?: string;
  }) => Promise<HubConnectionStatus>;
  executeDispatchedTask: (
    envelope: TaskDispatchEnvelope
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  declineDispatchedTask: (envelope: TaskDispatchEnvelope) => Promise<void>;
  hubLogout: () => Promise<HubConnectionStatus>;
  onHubStatusChanged: (listener: (status: HubConnectionStatus) => void) => () => void;
  getUpdateState: () => Promise<UpdateState>;
  checkForUpdates: () => Promise<UpdateState>;
  downloadAndInstallUpdate: () => Promise<UpdateState>;
  openReleasesPage: () => Promise<void>;
  onUpdateStateChanged: (listener: (state: UpdateState) => void) => () => void;
}

const api: RelayDesktopApi = {
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('relay:getSettings'),
  saveSettings: (patch) => ipcRenderer.invoke('relay:saveSettings', patch),
  listWorkspaces: () => ipcRenderer.invoke('relay:listWorkspaces'),
  pickAndCreateWorkspace: () => ipcRenderer.invoke('relay:pickAndCreateWorkspace'),
  listProjects: (workspaceId) => ipcRenderer.invoke('relay:listProjects', workspaceId),
  createProject: (input) => ipcRenderer.invoke('relay:createProject', input),
  updateProject: (projectId, patch) =>
    ipcRenderer.invoke('relay:updateProject', projectId, patch),
  deleteProject: (projectId) => ipcRenderer.invoke('relay:deleteProject', projectId),
  listCycles: (input) => ipcRenderer.invoke('relay:listCycles', input),
  createCycle: (input) => ipcRenderer.invoke('relay:createCycle', input),
  updateCycle: (cycleId, patch) => ipcRenderer.invoke('relay:updateCycle', cycleId, patch),
  deleteCycle: (cycleId) => ipcRenderer.invoke('relay:deleteCycle', cycleId),
  listMilestones: (projectId) => ipcRenderer.invoke('relay:listMilestones', projectId),
  createMilestone: (input) => ipcRenderer.invoke('relay:createMilestone', input),
  generateReleaseNotes: (milestoneId) =>
    ipcRenderer.invoke('relay:generateReleaseNotes', milestoneId),
  createFixForwardBug: (input) => ipcRenderer.invoke('relay:createFixForwardBug', input),
  attachEvidence: (input) => ipcRenderer.invoke('relay:attachEvidence', input),
  restoreCheckpoint: (requirementId, checkpointId) =>
    ipcRenderer.invoke('relay:restoreCheckpoint', requirementId, checkpointId),
  generateStandupSummary: (workspaceId) =>
    ipcRenderer.invoke('relay:generateStandupSummary', workspaceId),
  listInboxItems: (workspaceId) =>
    ipcRenderer.invoke('relay:listInboxItems', workspaceId),
  createPullRequest: (requirementId) => ipcRenderer.invoke('relay:createPullRequest', requirementId),
  mergeToMain: (requirementId) => ipcRenderer.invoke('relay:mergeToMain', requirementId),
  syncPrComments: (requirementId) => ipcRenderer.invoke('relay:syncPrComments', requirementId),
  listRequirements: (workspaceId) => ipcRenderer.invoke('relay:listRequirements', workspaceId),
  updateRequirementMeta: (requirementId, patch) =>
    ipcRenderer.invoke('relay:updateRequirementMeta', requirementId, patch),
  listActors: () => ipcRenderer.invoke('relay:listActors'),
  detectRuntimes: () => ipcRenderer.invoke('relay:detectRuntimes'),
  getActorsPresence: () => ipcRenderer.invoke('relay:getActorsPresence'),
  createActor: (input) => ipcRenderer.invoke('relay:createActor', input),
  updateActor: (id, patch) => ipcRenderer.invoke('relay:updateActor', id, patch),
  deleteActor: (id) => ipcRenderer.invoke('relay:deleteActor', id),
  createRequirement: (input) => ipcRenderer.invoke('relay:createRequirement', input),
  upgradeToFullWorkflow: (requirementId) =>
    ipcRenderer.invoke('relay:upgradeToFullWorkflow', requirementId),
  promoteChatToRequirement: (requirementId) =>
    ipcRenderer.invoke('relay:promoteChatToRequirement', requirementId),
  forkRequirement: (input) => ipcRenderer.invoke('relay:forkRequirement', input),
  rollbackWorktree: (requirementId) => ipcRenderer.invoke('relay:rollbackWorktree', requirementId),
  discardWorktreeFile: (input) => ipcRenderer.invoke('relay:discardWorktreeFile', input),
  exportSpecMarkdown: (requirementId) =>
    ipcRenderer.invoke('relay:exportSpecMarkdown', requirementId),
  exportDeliveryReport: (requirementId) =>
    ipcRenderer.invoke('relay:exportDeliveryReport', requirementId),
  getRequirementDetail: (requirementId) =>
    ipcRenderer.invoke('relay:getRequirementDetail', requirementId),
  promoteMessageToAc: (requirementId, messageId) =>
    ipcRenderer.invoke('relay:promoteMessageToAc', requirementId, messageId),
  promoteMessageToMemory: (requirementId, messageId) =>
    ipcRenderer.invoke('relay:promoteMessageToMemory', requirementId, messageId),
  saveSpecEdit: (input) => ipcRenderer.invoke('relay:saveSpecEdit', input),
  sendHumanMessage: (input) => ipcRenderer.invoke('relay:sendHumanMessage', input),
  submitClarificationAnswers: (input) =>
    ipcRenderer.invoke('relay:submitClarificationAnswers', input),
  resolveGate: (input) => ipcRenderer.invoke('relay:resolveGate', input),
  resolveToolApproval: (input) => ipcRenderer.invoke('relay:resolveToolApproval', input),
  interruptRun: (requirementId) => ipcRenderer.invoke('relay:interruptRun', requirementId),
  setPlanMode: (input) => ipcRenderer.invoke('relay:setPlanMode', input),
  resumeLastRun: (requirementId) => ipcRenderer.invoke('relay:resumeLastRun', requirementId),
  ensureWorktree: (requirementId) => ipcRenderer.invoke('relay:ensureWorktree', requirementId),
  runVerificationGate: (requirementId) =>
    ipcRenderer.invoke('relay:runVerificationGate', requirementId),
  getWorktreeDiff: (requirementId) => ipcRenderer.invoke('relay:getWorktreeDiff', requirementId),
  checkMergeClean: (requirementId) => ipcRenderer.invoke('relay:checkMergeClean', requirementId),
  getBgSessionState: (requirementId) =>
    ipcRenderer.invoke('relay:getBgSessionState', requirementId),
  startBgSession: (input) => ipcRenderer.invoke('relay:startBgSession', input),
  readBgSession: (sessionId) => ipcRenderer.invoke('relay:readBgSession', sessionId),
  stopBgSession: (sessionId) => ipcRenderer.invoke('relay:stopBgSession', sessionId),
  openExternalUrl: (url) => ipcRenderer.invoke('relay:openExternalUrl', url),
  listExternalApps: () => ipcRenderer.invoke('relay:listExternalApps'),
  openInExternalApp: (input) => ipcRenderer.invoke('relay:openInExternalApp', input),
  getContextBudget: (requirementId) => ipcRenderer.invoke('relay:getContextBudget', requirementId),
  listWorkspaceFiles: (input) => ipcRenderer.invoke('relay:listWorkspaceFiles', input),
  inspectTraceFile: (input) => ipcRenderer.invoke('relay:inspectTraceFile', input),
  listStarterTemplates: () => ipcRenderer.invoke('relay:listStarterTemplates'),
  applyStarterTemplate: (input) => ipcRenderer.invoke('relay:applyStarterTemplate', input),
  listWorkspaceSkills: (workspaceId) =>
    ipcRenderer.invoke('relay:listWorkspaceSkills', workspaceId),
  saveWorkspaceSkill: (input) => ipcRenderer.invoke('relay:saveWorkspaceSkill', input),
  deleteWorkspaceSkill: (input) => ipcRenderer.invoke('relay:deleteWorkspaceSkill', input),
  pickAndImportSkill: (input) => ipcRenderer.invoke('relay:pickAndImportSkill', input),
  importSkillFromUrl: (input) => ipcRenderer.invoke('relay:importSkillFromUrl', input),
  refreshWorkspaceSkill: (input) => ipcRenderer.invoke('relay:refreshWorkspaceSkill', input),
  listWorkspaceMcpConfigs: (workspaceId) =>
    ipcRenderer.invoke('relay:listWorkspaceMcpConfigs', workspaceId),
  saveWorkspaceMcpServer: (input) => ipcRenderer.invoke('relay:saveWorkspaceMcpServer', input),
  deleteWorkspaceMcpServer: (input) => ipcRenderer.invoke('relay:deleteWorkspaceMcpServer', input),
  testMcpServer: (input) => ipcRenderer.invoke('relay:testMcpServer', input),
  onEvent: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: RuntimeEvent) => listener(payload);
    ipcRenderer.on('relay:event', wrapped);
    return () => ipcRenderer.removeListener('relay:event', wrapped);
  },
  onBgSessionChanged: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, reqId: string) => listener(reqId);
    ipcRenderer.on('relay:bgSessionChanged', wrapped);
    return () => ipcRenderer.removeListener('relay:bgSessionChanged', wrapped);
  },
  onFocusRequirement: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, reqId: string) => listener(reqId);
    ipcRenderer.on('relay:focusRequirement', wrapped);
    return () => ipcRenderer.removeListener('relay:focusRequirement', wrapped);
  },
  getHubStatus: () => ipcRenderer.invoke('relay:getHubStatus'),
  restoreHubSession: () => ipcRenderer.invoke('relay:restoreHubSession'),
  hubProbe: (serverUrl) => ipcRenderer.invoke('relay:hubProbe', serverUrl),
  hubRegister: (input) => ipcRenderer.invoke('relay:hubRegister', input),
  hubLogin: (input) => ipcRenderer.invoke('relay:hubLogin', input),
  hubUpdateTwin: (input) => ipcRenderer.invoke('relay:hubUpdateTwin', input),
  executeDispatchedTask: (envelope) => ipcRenderer.invoke('relay:executeDispatchedTask', envelope),
  declineDispatchedTask: (envelope) => ipcRenderer.invoke('relay:declineDispatchedTask', envelope),
  hubLogout: () => ipcRenderer.invoke('relay:hubLogout'),
  onHubStatusChanged: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, status: HubConnectionStatus) =>
      listener(status);
    ipcRenderer.on('relay:hubStatus', wrapped);
    return () => ipcRenderer.removeListener('relay:hubStatus', wrapped);
  },
  getUpdateState: () => ipcRenderer.invoke('relay:getUpdateState'),
  checkForUpdates: () => ipcRenderer.invoke('relay:checkForUpdates'),
  downloadAndInstallUpdate: () => ipcRenderer.invoke('relay:downloadAndInstallUpdate'),
  openReleasesPage: () => ipcRenderer.invoke('relay:openReleasesPage'),
  onUpdateStateChanged: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, state: UpdateState) => listener(state);
    ipcRenderer.on('relay:updateState', wrapped);
    return () => ipcRenderer.removeListener('relay:updateState', wrapped);
  },
};

contextBridge.exposeInMainWorld('relayApi', api);
