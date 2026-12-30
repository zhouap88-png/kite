import { desktop } from './utils/platform';
import { useTaskSidebar } from './utils/useTaskSidebar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bug,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Folder,
  GitFork,
  GitMerge,
  GitPullRequest,
  Home,
  Inbox,
  LayoutGrid,
  Loader2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Users,
  X,
} from 'lucide-react';
import {
  cyclePriority,
  deriveParallelMissionBadge,
  estimateContextBudget,
  MAX_IMAGE_ATTACHMENTS,
  MAX_IMAGE_DATA_URL_CHARS,
  STAGE_DEFAULT_ROLE,
  STAGE_LABELS,
  WORKFLOW_TIER_LABELS,
  type Actor,
  type ActorPresenceInfo,
  type AgentRun,
  type AppSettings,
  type BackgroundSessionInfo,
  type BranchReport,
  type Cycle,
  type CycleStatus,
  type ExternalAppOption,
  type ForkMode,
  type GitCheckpoint,
  type HubConnectionStatus,
  type ImageAttachment,
  type InboxItem,
  type Message,
  type Milestone,
  type Project,
  type ProjectHealth,
  type Requirement,
  type RequirementPriority,
  type RequirementSpec,
  type RequirementStage,
  type RoleKey,
  type RuntimeEvent,
  type Subtask,
  type TaskDispatchEnvelope,
  type TriageStatus,
  type VerificationEvidence,
  type WorkflowLogEntry,
  type WorkItemKind,
  type Workspace,
} from '@relay-space/core/shared';
import { ForkModeMenu, MessageItem } from './components/MessageCards';
import {
  AgentTraceCard,
  formatRunTelemetrySummary,
  InFlightToolRow,
  splitPathParts,
  TraceFileInspectorModal,
  type InFlightToolCall,
  type InspectedFileModalState,
} from './components/AgentTraceCard';
import {
  applyComposerSuggestion,
  buildComposerSuggestions,
  ComposerAutocomplete,
  detectComposerTrigger,
  type ComposerSuggestion,
} from './components/ComposerAutocomplete';
import { ComposerControls } from './components/ComposerControls';
import { MarkdownView } from './components/MarkdownView';
import { SettingsView } from './components/SettingsView';
import { PR_ACTION_HINT, SpecRightPanel } from './components/SpecRightPanel';
import { ProjectBoardView } from './components/ProjectBoardView';
import { InboxView } from './components/InboxView';
import { isImeComposingEvent, useImeComposition } from './utils/ime';
import { CommandPalette } from './components/CommandPalette';
import { HubAuthModal } from './components/HubAuthModal';
import { WorkspaceSwitcher } from './components/WorkspaceSwitcher';
import {
  OnboardingGuideCard,
  isDemoModeUnconfigured,
  type DetectedRuntimeOption,
} from './components/OnboardingGuideCard';
import {
  FixForwardBugModal,
  NewProjectModal,
  NewRequirementModal,
  RolesManagerModal,
} from './components/Modals';
import { RoleAvatarBadge, SFSidebarRightIcon } from './components/SFIcons';
import { PriorityPill, StagePill, StatusDot } from './components/ui';
import kiteLogoPng from './assets/kite-logo.png';

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null); // null = All
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [newReqDefaults, setNewReqDefaults] = useState<{
    cycleId?: string | null;
    triageStatus?: TriageStatus;
  }>({});
  const [mainMode, setMainMode] = useState<'inbox' | 'board' | 'room'>('board');
  const [inboxItems, setInboxItems] = useState<InboxItem[]>([]);
  const [pendingScrollMessageId, setPendingScrollMessageId] = useState<string | null>(null);

  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [activeReqId, setActiveReqId] = useState<string | null>(null);
  const [actors, setActors] = useState<Actor[]>([]);
  const [presenceList, setPresenceList] = useState<ActorPresenceInfo[]>([]);
  const [specs, setSpecs] = useState<RequirementSpec[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [logs, setLogs] = useState<WorkflowLogEntry[]>([]);
  const [evidences, setEvidences] = useState<VerificationEvidence[]>([]);
  const [checkpoints, setCheckpoints] = useState<GitCheckpoint[]>([]);
  const [branchReport, setBranchReport] = useState<BranchReport | null>(null);
  const [bgSessions, setBgSessions] = useState<BackgroundSessionInfo[]>([]);
  const [defaultDevCommand, setDefaultDevCommand] = useState('npm run dev');
  const [planModeActive, setPlanModeActive] = useState(false);
  // Size of the sections every run injects regardless of the dialogue budget (skills / memory /
  // MCP). Only the Node side can read `.kite/*`, so it comes from the last compiled run.
  const [pinnedChars, setPinnedChars] = useState(0);
  const [pinnedKnown, setPinnedKnown] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const [streamingText, setStreamingText] = useState<{ actorId: string; text: string } | null>(null);
  const [composerText, setComposerText] = useState('');
  const [pendingImages, setPendingImages] = useState<ImageAttachment[]>([]);
  const [imagePasteError, setImagePasteError] = useState<string | null>(null);
  const [composerCaret, setComposerCaret] = useState(0);
  const [composerFocused, setComposerFocused] = useState(false);
  const [acActiveIdx, setAcActiveIdx] = useState(0);
  const [acDismissedKey, setAcDismissedKey] = useState<string | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);
  const [workspaceSkills, setWorkspaceSkills] = useState<
    Array<{ name: string; description: string }>
  >([]);
  const [externalApps, setExternalApps] = useState<ExternalAppOption[]>([]);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);

  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [requestedRightTab, setRequestedRightTab] = useState<
    'overview' | 'spec' | 'tasks' | 'diff' | null
  >(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newReqOpen, setNewReqOpen] = useState(false);
  const [bugModalOpen, setBugModalOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [hubAuthOpen, setHubAuthOpen] = useState(false);
  const [hubStatus, setHubStatus] = useState<HubConnectionStatus | null>(null);
  const [updateState, setUpdateState] = useState<Awaited<ReturnType<typeof window.relayApi.getUpdateState>> | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [mentionToast, setMentionToast] = useState<{
    id: string;
    requirementId: string;
    requirementTitle: string;
    targetName: string;
    previewText: string;
  } | null>(null);
  const [pendingDispatch, setPendingDispatch] = useState<TaskDispatchEnvelope | null>(null);
  const [dispatchRunning, setDispatchRunning] = useState(false);
  const [unreadReqIds, setUnreadReqIds] = useState<Set<string>>(() => new Set());
  const [selectedWorkMode, setSelectedWorkMode] = useState<RoleKey>('dev');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'models' | 'workspace'>('general');
  const [detectedRuntimes, setDetectedRuntimes] = useState<DetectedRuntimeOption[]>([]);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kite_onboarding_dismissed') === '1';
    } catch {
      return false;
    }
  });

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const contextPopoverRef = useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);
  const [contextPopoverOpen, setContextPopoverOpen] = useState(false);
  const {
    isComposing: isComposerComposing,
    compositionProps: composerImeProps,
    isImeKeyEvent: isComposerImeKey,
  } = useImeComposition<HTMLTextAreaElement>();

  useEffect(() => {
    if (!contextPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (contextPopoverRef.current && !contextPopoverRef.current.contains(e.target as Node)) {
        setContextPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        setContextPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [contextPopoverOpen]);

  useEffect(() => {
    if (!updateModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e) && !e.defaultPrevented) {
        setUpdateModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [updateModalOpen]);
  const [deliveryActionMsg, setDeliveryActionMsg] = useState<string | null>(null);
  const [deliveryDetailOpen, setDeliveryDetailOpen] = useState(false);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [activeToolCall, setActiveToolCall] = useState<InFlightToolCall | null>(null);
  const [chatInspectedFile, setChatInspectedFile] = useState<InspectedFileModalState | null>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleDraft, setEditingTitleDraft] = useState('');
  const titleCommitLockRef = useRef(false);

  useEffect(() => {
    setActiveToolCall(null);
    setDeliveryActionMsg(null);
    setDeliveryDetailOpen(false);
    setEditingTitleId(null);
  }, [activeReqId]);

  const handleOpenFileFromChat = (filePath: string, startLine?: number, endLine?: number) => {
    const { basename } = splitPathParts(filePath);
    setChatInspectedFile({
      filePath,
      basename,
      actionVerb: 'Read',
      ...(startLine
        ? { highlightRange: { start: startLine, end: endLine ?? startLine } }
        : {}),
    });
  };

  const COMPOSER_PLACEHOLDERS = [
    '输入 @ 检索代码文件或成员，输入 / 调用技能，直接描述你要改什么...',
    '输入 @src/ 定位目标文件，或粘贴报错截图（' + desktop.paste + '）直接修复...',
    '试试输入：@研发 基于当前上下文直接编码并跑通测试门禁...',
    '按 ' + desktop.search + ' 搜索需求，或输入一句话回车创建任务...',
  ];

  useEffect(() => {
    if (composerText.length > 0 || composerFocused) return;
    const timer = window.setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % COMPOSER_PLACEHOLDERS.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [composerText.length, composerFocused]);

  const actorsById = useMemo(() => new Map(actors.map((a) => [a.id, a])), [actors]);
  const presenceById = useMemo(
    () => new Map(presenceList.map((p) => [p.actorId, p])),
    [presenceList]
  );
  const agentActors = useMemo(
    () => actors.filter((a) => a.id !== 'actor_human_local'),
    [actors]
  );
  const activeReq = useMemo(
    () => requirements.find((r) => r.id === activeReqId) ?? null,
    [requirements, activeReqId]
  );
  useEffect(() => {
    if (!activeReq) return;
    setSelectedWorkMode(STAGE_DEFAULT_ROLE[activeReq.stage] ?? 'dev');
  }, [activeReq?.id, activeReq?.stage]);
  const { sidebarCollapsed, setSidebarCollapsed, inspectorMounted, rightPanelOpen, setRightPanelOpen } =
    useTaskSidebar(mainMode === 'room' && !!activeReq && activeReq.kind !== 'chat');
  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  useEffect(() => {
    if (!activeWorkspaceId || mainMode !== 'room' || settingsOpen) return;
    let cancelled = false;
    void Promise.all([
      window.relayApi.listWorkspaceFiles({
        workspaceId: activeWorkspaceId,
        requirementId: activeReqId,
      }),
      window.relayApi.listWorkspaceSkills(activeWorkspaceId),
    ])
      .then(([files, skills]) => {
        if (cancelled) return;
        setWorkspaceFiles(files);
        setWorkspaceSkills(skills.map((s) => ({ name: s.name, description: s.description })));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId, activeReqId, mainMode, settingsOpen]);

  const rawComposerTrigger = useMemo(
    () => (composerFocused ? detectComposerTrigger(composerText, composerCaret) : null),
    [composerFocused, composerText, composerCaret]
  );
  const triggerKey = rawComposerTrigger
    ? `${rawComposerTrigger.kind}:${rawComposerTrigger.tokenStart}:${rawComposerTrigger.query}`
    : null;
  const activeComposerTrigger =
    rawComposerTrigger && triggerKey !== acDismissedKey ? rawComposerTrigger : null;
  const composerSuggestions = useMemo(
    () =>
      buildComposerSuggestions(
        activeComposerTrigger,
        agentActors,
        workspaceFiles,
        workspaceSkills
      ),
    [activeComposerTrigger, agentActors, workspaceFiles, workspaceSkills]
  );

  useEffect(() => {
    setAcActiveIdx(0);
  }, [triggerKey]);

  const handleSelectAutocomplete = (suggestion: ComposerSuggestion) => {
    if (!activeComposerTrigger) return;
    const { nextText, nextCaret } = applyComposerSuggestion(
      composerText,
      activeComposerTrigger,
      suggestion
    );
    setComposerText(nextText);
    setComposerCaret(nextCaret);
    setAcDismissedKey(null);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const reloadBootData = async () => {
    const [wsList, actorList, appSettings, presence, hub] = await Promise.all([
      window.relayApi.listWorkspaces(),
      window.relayApi.listActors(),
      window.relayApi.getSettings(),
      window.relayApi.getActorsPresence(),
      window.relayApi.getHubStatus(),
    ]);
    setWorkspaces(wsList);
    setActors(actorList);
    setSettings(appSettings);
    setPresenceList(presence);
    setHubStatus(hub);
    setActiveReqId(null);
    setSelectedProjectId(null);
    const preferredWs =
      hub.mode === 'hub' && hub.companyName
        ? (wsList.find((w) => w.name === hub.companyName) ?? wsList[0])
        : wsList[0];
    setActiveWorkspaceId(preferredWs?.id ?? '');
  };

  // Boot
  useEffect(() => {
    void reloadBootData();
    void window.relayApi.getUpdateState().then(setUpdateState);
    void window.relayApi.listExternalApps().then(setExternalApps).catch(() => {});
    void window.relayApi.detectRuntimes().then(setDetectedRuntimes).catch(() => {});

    const offHub = window.relayApi.onHubStatusChanged((nextStatus) => {
      setHubStatus(nextStatus);
      if (nextStatus.mode === 'hub' && nextStatus.connected) {
        void Promise.all([
          window.relayApi.listActors(),
          window.relayApi.getActorsPresence(),
          window.relayApi.listWorkspaces(),
        ]).then(([actorList, presence, wsList]) => {
          setActors(actorList);
          setPresenceList(presence);
          setWorkspaces(wsList);
          setActiveWorkspaceId((prev) => {
            if (wsList.some((w) => w.id === prev)) return prev;
            const preferred = nextStatus.companyName
              ? (wsList.find((w) => w.name === nextStatus.companyName) ?? wsList[0])
              : wsList[0];
            return preferred?.id ?? '';
          });
        });
      }
    });
    const offUpdate = window.relayApi.onUpdateStateChanged((nextUpdate) => {
      setUpdateState(nextUpdate);
    });

    const offFocus = window.relayApi.onFocusRequirement((reqId) => {
      setActiveReqId(reqId);
      setMainMode('room');
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      offHub();
      offUpdate();
      offFocus();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const refreshInbox = (wsId?: string) => {
    const targetWs = wsId ?? activeWorkspaceId;
    if (!targetWs || typeof window.relayApi.listInboxItems !== 'function') return;
    void window.relayApi
      .listInboxItems(targetWs)
      .then(setInboxItems)
      .catch(() => {});
  };

  // Load workspace projects, cycles, milestones & requirements
  useEffect(() => {
    if (!activeWorkspaceId) return;
    let current = true;
    void Promise.all([
      window.relayApi.listProjects(activeWorkspaceId),
      window.relayApi.listCycles({ workspaceId: activeWorkspaceId }),
      window.relayApi.listMilestones(),
      window.relayApi.listRequirements(activeWorkspaceId),
    ]).then(([projList, cycList, msList, reqList]) => {
      if (!current) return;
      setLoadedWorkspaceId(activeWorkspaceId);
      setProjects(projList);
      setCycles(cycList);
      setMilestones(msList);
      setRequirements(reqList);
    });
    refreshInbox(activeWorkspaceId);
    return () => { current = false; };
  }, [activeWorkspaceId]);

  const selectedRequirement = useRef(activeReqId);
  const detailRequest = useRef(0);
  const sessionRequest = useRef(0);
  const budgetRequest = useRef(0);
  React.useLayoutEffect(() => {
    selectedRequirement.current = activeReqId;
    // Keep drafts independent, but never paint the previous task's records under a new title.
    setSpecs([]);
    setMessages([]);
    setRuns([]);
    setSubtasks([]);
    setLogs([]);
    setEvidences([]);
    setCheckpoints([]);
    setBranchReport(null);
    setBgSessions([]);
    setDefaultDevCommand('npm run dev');
    setPlanModeActive(false);
    setPinnedChars(0);
    setPinnedKnown(false);
    setStreamingText(null);
    return () => {
      selectedRequirement.current = null;
      detailRequest.current++;
      sessionRequest.current++;
      budgetRequest.current++;
    };
  }, [activeReqId]);

  const reloadSessions = React.useCallback((reqId: string) => {
    if (selectedRequirement.current !== reqId) return;
    const request = ++sessionRequest.current;
    void window.relayApi.getBgSessionState(reqId).then((res) => {
      if (selectedRequirement.current !== reqId || request !== sessionRequest.current) return;
      setDefaultDevCommand(res.defaultCommand);
      setBgSessions(res.sessions);
    }).catch(() => {});
  }, []);

  useEffect(() => window.relayApi.onBgSessionChanged?.(reloadSessions), [reloadSessions]);

  const reloadDetail = async (reqId: string) => {
    if (selectedRequirement.current !== reqId) return;
    const request = ++detailRequest.current;
    const isCurrent = () => detailRequest.current === request && selectedRequirement.current === reqId;
    const detail = await window.relayApi.getRequirementDetail(reqId);
    if (!isCurrent()) return;
    if (detail.requirement.workspaceId && detail.requirement.workspaceId !== activeWorkspaceId) {
      setActiveWorkspaceId(detail.requirement.workspaceId);
    }
    setRequirements((prev) =>
      prev.some((r) => r.id === detail.requirement.id)
        ? prev.map((r) => (r.id === detail.requirement.id ? detail.requirement : r))
        : [detail.requirement, ...prev]
    );
    setSpecs(detail.specs);
    setMessages(detail.messages);
    setRuns(detail.runs);
    setActors(detail.actors);
    setSubtasks(detail.subtasks);
    setLogs(detail.logs);
    setEvidences(detail.evidences);
    setCheckpoints(detail.checkpoints);
    setBranchReport(detail.branchReport ?? null);
    setPlanModeActive(Boolean(detail.planModeActive));
    if (detail.requirement.branchName && detail.requirement.kind !== 'chat') {
      reloadSessions(reqId);
    } else {
      sessionRequest.current++;
      setBgSessions([]);
    }
  };

  const reloadContextBudget = async (reqId: string) => {
    if (selectedRequirement.current !== reqId) return;
    const request = ++budgetRequest.current;
    const budget = await window.relayApi.getContextBudget(reqId);
    if (request !== budgetRequest.current || selectedRequirement.current !== reqId) return;
    setPinnedChars(budget?.pinnedChars ?? 0);
    setPinnedKnown(budget !== null);
  };

  useEffect(() => {
    if (!activeReqId) return;
    setUnreadReqIds((prev) => {
      if (!prev.has(activeReqId)) return prev;
      const next = new Set(prev);
      next.delete(activeReqId);
      return next;
    });
    void reloadDetail(activeReqId);
    void reloadContextBudget(activeReqId);
  }, [activeReqId]);

  useEffect(() => {
    const unsubscribe = window.relayApi.onEvent((event: RuntimeEvent) => {
      if (event.type === 'requirement_updated') {
        setRequirements((prev) => {
          const exists = prev.some((r) => r.id === event.requirement.id);
          return exists
            ? prev.map((r) => (r.id === event.requirement.id ? event.requirement : r))
            : [event.requirement, ...prev];
        });
      } else if (event.type === 'project_updated') {
        setProjects((prev) =>
          prev.some((p) => p.id === event.project.id)
            ? prev.map((p) => (p.id === event.project.id ? event.project : p))
            : [event.project, ...prev]
        );
      } else if (event.type === 'project_deleted') {
        setProjects((prev) => prev.filter((p) => p.id !== event.projectId));
        setSelectedProjectId((prev) => (prev === event.projectId ? null : prev));
      } else if (event.type === 'cycle_updated') {
        setCycles((prev) =>
          prev.some((c) => c.id === event.cycle.id)
            ? prev.map((c) => (c.id === event.cycle.id ? event.cycle : c))
            : [event.cycle, ...prev]
        );
      } else if (event.type === 'cycle_deleted') {
        setCycles((prev) => prev.filter((c) => c.id !== event.cycleId));
      } else if (event.type === 'milestone_updated') {
        setMilestones((prev) =>
          prev.some((m) => m.id === event.milestone.id)
            ? prev.map((m) => (m.id === event.milestone.id ? event.milestone : m))
            : [event.milestone, ...prev]
        );
      } else if (event.type === 'text_delta' && event.requirementId === activeReqId) {
        setStreamingText((prev) =>
          prev && prev.actorId === event.actorId
            ? { actorId: event.actorId, text: prev.text + event.text }
            : { actorId: event.actorId, text: event.text }
        );
      } else if (event.type === 'tool_call' && event.requirementId === activeReqId) {
        setActiveToolCall({
          callId: event.callId,
          actorId: event.actorId,
          toolName: event.toolName,
          args:
            event.args && typeof event.args === 'object'
              ? (event.args as Record<string, unknown>)
              : {},
          startedAt: Date.now(),
        });
      } else if (event.type === 'tool_result' && event.requirementId === activeReqId) {
        setActiveToolCall((prev) => (prev?.callId === event.callId ? null : prev));
      } else if (event.type === 'message_created' && event.requirementId === activeReqId) {
        if (event.message.msgType === 'text') {
          setStreamingText(null);
        }
        setMessages((prev) =>
          prev.some((m) => m.id === event.message.id) ? prev : [...prev, event.message]
        );
      } else if (event.type === 'spec_updated' && event.requirementId === activeReqId) {
        setSpecs((prev) => [event.spec, ...prev.filter((s) => s.id !== event.spec.id)]);
      } else if (event.type === 'run_started' && event.run.requirementId === activeReqId) {
        setRuns((prev) => [event.run, ...prev]);
        void reloadContextBudget(activeReqId);
      } else if (event.type === 'run_finished') {
        if (activeWorkspaceId) {
          void window.relayApi.listProjects(activeWorkspaceId).then(setProjects).catch(() => {});
          void window.relayApi
            .listCycles({ workspaceId: activeWorkspaceId })
            .then(setCycles)
            .catch(() => {});
        }
        if (event.run.requirementId === activeReqId) {
          setStreamingText(null);
          setActiveToolCall(null);
          setRuns((prev) => prev.map((r) => (r.id === event.run.id ? event.run : r)));
          if (activeReqId) void reloadDetail(activeReqId);
        }
      } else if (event.type === 'branch_report_updated' && event.requirementId === activeReqId) {
        setBranchReport(event.report);
      } else if (event.type === 'actor_joined') {
        setActors((prev) =>
          prev.some((a) => a.id === event.actor.id) ? prev : [...prev, event.actor]
        );
      } else if (event.type === 'presence_changed') {
        setPresenceList((prev) => {
          const exists = prev.some((p) => p.actorId === event.actorId);
          return exists
            ? prev.map((p) =>
                p.actorId === event.actorId ? { ...p, presence: event.presence } : p
              )
            : [...prev, { actorId: event.actorId, presence: event.presence }];
        });
      } else if (event.type === 'task_dispatch') {
        const myActorId = hubStatus?.mode === 'hub' ? hubStatus.actor?.id : null;
        if (
          myActorId &&
          event.envelope.targetActorId === myActorId &&
          event.envelope.twinMode === 'copilot'
        ) {
          setPendingDispatch(event.envelope);
        }
      } else if (event.type === 'human_mentioned') {
        const myActorId = hubStatus?.mode === 'hub' ? hubStatus.actor?.id : null;
        if (!myActorId || event.targetActor.id === myActorId) {
          setMentionToast({
            id: `${Date.now()}`,
            requirementId: event.requirementId,
            requirementTitle: event.requirementTitle,
            targetName: event.targetActor.name,
            previewText: event.previewText,
          });
          if (event.requirementId !== activeReqId) {
            setUnreadReqIds((prev) => new Set(prev).add(event.requirementId));
          }
        }
      }
      if (
        event.type === 'requirement_updated' ||
        event.type === 'message_created' ||
        event.type === 'run_finished' ||
        event.type === 'human_mentioned'
      ) {
        refreshInbox();
      }
    });
    return unsubscribe;
  }, [activeReqId, activeWorkspaceId, hubStatus?.mode, hubStatus?.actor?.id]);

  useEffect(() => {
    if (!pendingScrollMessageId || mainMode !== 'room') return;
    const el = document.getElementById(`msg-${pendingScrollMessageId}`);
    if (el) {
      el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      setPendingScrollMessageId(null);
    }
  }, [pendingScrollMessageId, mainMode, messages]);

  useEffect(() => {
    if (settingsOpen || mainMode !== 'room') return;
    chatBottomRef.current?.scrollIntoView?.({ behavior: 'auto' });
    setShowScrollBottom(false);
  }, [settingsOpen, mainMode, activeReqId]);

  useEffect(() => {
    if (settingsOpen || mainMode !== 'room' || showScrollBottom) return;
    chatBottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length, streamingText?.text]);

  const handlePickWorkspace = async () => {
    const created = await window.relayApi.pickAndCreateWorkspace();
    if (created) {
      setWorkspaces((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
      setActiveWorkspaceId(created.id);
      setSelectedProjectId(null);
      setMainMode('board');
    }
  };

  const handleCreateProject = async (input: {
    keyPrefix?: string;
    name: string;
    description: string;
    goalMd?: string;
    leadActorId?: string | null;
    health?: ProjectHealth;
    startDate?: string | null;
    targetDate: string | null;
    budgetUsd?: number | null;
  }) => {
    const proj = await window.relayApi.createProject({
      workspaceId: activeWorkspaceId,
      ...input,
    });
    if (proj.workspaceId && proj.workspaceId !== activeWorkspaceId) {
      const wsList = await window.relayApi.listWorkspaces();
      setWorkspaces(wsList);
      setActiveWorkspaceId(proj.workspaceId);
    }
    setProjects((prev) => [proj, ...prev.filter((p) => p.id !== proj.id)]);
    setSelectedProjectId(proj.id);
    setMainMode('board');
  };

  const handleUpdateProject = async (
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
      status: Project['status'];
    }>
  ) => {
    const updated = await window.relayApi.updateProject(projectId, patch);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleDeleteProject = async (projectId: string) => {
    await window.relayApi.deleteProject(projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    setRequirements((prev) =>
      prev.map((r) => (r.projectId === projectId ? { ...r, projectId: null } : r))
    );
    if (selectedProjectId === projectId) {
      setSelectedProjectId(null);
    }
  };

  const handleCreateCycle = async (input: {
    projectId: string | null;
    name: string;
    goal: string;
    startDate: string | null;
    endDate: string | null;
    status: CycleStatus;
  }) => {
    const cyc = await window.relayApi.createCycle({
      workspaceId: activeWorkspaceId,
      ...input,
    });
    setCycles((prev) => [cyc, ...prev.filter((c) => c.id !== cyc.id)]);
  };

  const handleUpdateCycle = async (
    cycleId: string,
    patch: Partial<{
      name: string;
      goal: string;
      startDate: string | null;
      endDate: string | null;
      status: CycleStatus;
    }>
  ) => {
    const updated = await window.relayApi.updateCycle(cycleId, patch);
    setCycles((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleDeleteCycle = async (cycleId: string) => {
    await window.relayApi.deleteCycle(cycleId);
    setCycles((prev) => prev.filter((c) => c.id !== cycleId));
    setRequirements((prev) =>
      prev.map((r) => (r.cycleId === cycleId ? { ...r, cycleId: null } : r))
    );
  };

  const handleQuickCaptureTriage = async (input: {
    title: string;
    kind: WorkItemKind;
    projectId: string | null;
  }) => {
    const req = await window.relayApi.createRequirement({
      workspaceId: activeWorkspaceId,
      projectId: input.projectId,
      kind: input.kind,
      title: input.title,
      priority: input.kind === 'bug' ? 'p1' : 'p2',
      workflowTier: 'lite',
      triageStatus: 'triage',
      initialPrompt: input.title,
    });
    if (req.workspaceId && req.workspaceId !== activeWorkspaceId) {
      const wsList = await window.relayApi.listWorkspaces();
      setWorkspaces(wsList);
      setActiveWorkspaceId(req.workspaceId);
    }
    setRequirements((prev) => [req, ...prev.filter((r) => r.id !== req.id)]);
  };

  const handleStartQuickChat = async () => {
    if (!activeWorkspaceId) return;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const chat = await window.relayApi.createRequirement({
      workspaceId: activeWorkspaceId,
      kind: 'chat',
      title: `自由对话 ${nowLabel}`,
      priority: 'p2',
      workflowTier: 'lite',
      initialPrompt: '',
    });
    setRequirements((prev) => [chat, ...prev.filter((r) => r.id !== chat.id)]);
    setActiveReqId(chat.id);
    setMainMode('room');
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleQuickCreateLiteRequirement = async (rawTitle: string) => {
    const clean = rawTitle.trim();
    if (!clean || !activeWorkspaceId) return;
    await handleCreateRequirement({
      title: clean,
      kind: 'feature',
      initialPrompt: clean,
      projectId: selectedProjectId,
      milestoneId: null,
      priority: 'p1',
      workflowTier: 'lite',
      dueDate: null,
    });
  };

  const handleCreateRequirement = async (input: {
    title: string;
    kind: WorkItemKind;
    initialPrompt: string;
    projectId: string | null;
    milestoneId: string | null;
    cycleId?: string | null;
    priority: RequirementPriority;
    workflowTier: 'auto' | 'lite' | 'full';
    estimatePoints?: number | null;
    triageStatus?: TriageStatus;
    dueDate: string | null;
  }) => {
    const req = await window.relayApi.createRequirement({
      workspaceId: activeWorkspaceId,
      ...input,
    });
    if (req.workspaceId && req.workspaceId !== activeWorkspaceId) {
      const wsList = await window.relayApi.listWorkspaces();
      setWorkspaces(wsList);
      setActiveWorkspaceId(req.workspaceId);
    }
    setRequirements((prev) => [req, ...prev.filter((r) => r.id !== req.id)]);
    if (input.triageStatus !== 'triage') {
      setActiveReqId(req.id);
      setMainMode('room');
    }
  };

  const handleUpdateRequirementMeta = async (
    reqId: string,
    patch: Partial<{
      projectId: string | null;
      milestoneId: string | null;
      cycleId: string | null;
      title: string;
      priority: RequirementPriority;
      estimatePoints: number | null;
      triageStatus: TriageStatus;
      blockedByIds: string[];
      dueDate: string | null;
      stage: RequirementStage;
      batonActorId: string | null;
    }>
  ) => {
    const updated = await window.relayApi.updateRequirementMeta(reqId, patch);
    setRequirements((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleSendMessage = async () => {
    if (!activeReqId || (!composerText.trim() && pendingImages.length === 0)) return;
    const text = composerText.trim();
    const attachments = pendingImages;
    setComposerText('');
    setPendingImages([]);
    setImagePasteError(null);
    await window.relayApi.sendHumanMessage({
      requirementId: activeReqId,
      content: text,
      ...(activeReq?.kind !== 'chat' ? { preferredMode: selectedWorkMode } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    });
    refreshInbox();
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItems = items.filter((it) =>
      /^image\/(png|jpeg|webp|gif)$/i.test(it.type)
    );
    if (imageItems.length === 0) return;
    e.preventDefault();
    setImagePasteError(null);
    for (const item of imageItems) {
      const file = item.getAsFile();
      if (!file) continue;
      const mimeType = file.type.toLowerCase() as ImageAttachment['mimeType'];
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        if (dataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
          setImagePasteError('截图体积超过 1.5MB 上限，请裁剪局部区域后再粘贴');
          return;
        }
        setPendingImages((prev) => {
          if (prev.length >= MAX_IMAGE_ATTACHMENTS) {
            setImagePasteError(`单条消息最多附加 ${MAX_IMAGE_ATTACHMENTS} 张图片`);
            return prev;
          }
          const ext = mimeType.split('/')[1] || 'png';
          return [
            ...prev,
            {
              name: file.name || `paste-${Date.now()}.${ext}`,
              mimeType,
              dataUrl,
            },
          ];
        });
      };
      reader.readAsDataURL(file);
    }
  };

  const insertMention = (actorName: string) => {
    setComposerText((prev) => {
      const next = `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${actorName} `;
      setComposerCaret(next.length);
      return next;
    });
    textareaRef.current?.focus();
  };

  const insertDiffReference = (refToken: string) => {
    setComposerText((prev) => {
      const next = `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${refToken} `;
      setComposerCaret(next.length);
      return next;
    });
    textareaRef.current?.focus();
  };

  const handleSubmitClarification = async (messageId: string, answers: Record<string, string>) => {
    if (!activeReqId) return;
    await window.relayApi.submitClarificationAnswers({
      requirementId: activeReqId,
      messageId,
      answers,
    });
    await reloadDetail(activeReqId);
    refreshInbox();
  };

  const handleForkRequirement = async (mode: ForkMode, upToMessageId?: string | null) => {
    if (!activeReq) return;
    const forked = await window.relayApi.forkRequirement({
      sourceRequirementId: activeReq.id,
      upToMessageId: upToMessageId ?? null,
      mode,
    });
    setRequirements((prev) => [forked, ...prev.filter((r) => r.id !== forked.id)]);
    setActiveReqId(forked.id);
    setMainMode('room');
  };

  const handleResolveGate = async (
    messageId: string,
    decision: 'approved' | 'rejected',
    feedback?: string,
    nextActorId?: string
  ) => {
    if (!activeReqId) return;
    const updated = await window.relayApi.resolveGate({
      requirementId: activeReqId,
      messageId,
      decision,
      feedback,
      nextActorId,
    });
    if (updated && updated.id) {
      setRequirements((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    }
    await reloadDetail(activeReqId);
    refreshInbox();
  };

  const refreshActors = async () => {
    const [list, presence] = await Promise.all([
      window.relayApi.listActors(),
      window.relayApi.getActorsPresence(),
    ]);
    setActors(list);
    setPresenceList(presence);
  };

  const batonActor = activeReq?.batonActorId ? actorsById.get(activeReq.batonActorId) : null;
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  // Group consecutive tool_trace messages from the same actor into one Waterfall AgentTraceCard,
  // suppress redundant traces for UI-card tools, and place same-turn explanation text above its card.
  const groupedMessages = useMemo(() => {
    const UI_CARD_TOOLS = new Set(['update_spec', 'ask_clarification', 'handoff_baton']);
    const groups: Array<
      | { kind: 'message'; message: Message }
      | { kind: 'trace_group'; id: string; actorId: string; messages: Message[] }
    > = [];
    for (const msg of messages) {
      if (msg.msgType === 'tool_trace') {
        const toolName = (msg.payload as { toolName?: string } | null)?.toolName;
        if (toolName && UI_CARD_TOOLS.has(toolName)) continue;
        const prev = groups[groups.length - 1];
        if (prev && prev.kind === 'trace_group' && prev.actorId === msg.actorId) {
          prev.messages.push(msg);
        } else {
          groups.push({
            kind: 'trace_group',
            id: `trace_${msg.id}`,
            actorId: msg.actorId,
            messages: [msg],
          });
        }
      } else {
        // If the agent emitted a clarification/gate card during tool execution and then
        // emitted its text explanation at the end of the same turn, display text ABOVE the card.
        const prev = groups[groups.length - 1];
        if (
          msg.msgType === 'text' &&
          prev &&
          prev.kind === 'message' &&
          prev.message.actorId === msg.actorId &&
          (prev.message.msgType === 'clarification_card' || prev.message.msgType === 'gate_card')
        ) {
          groups.splice(groups.length - 1, 0, { kind: 'message', message: msg });
        } else {
          groups.push({ kind: 'message', message: msg });
        }
      }
    }
    return groups;
  }, [messages]);

  // Build quick-jump turn index (each human message + the first agent reply after it)
  const conversationTurns = useMemo(() => {
    const turns: Array<{ id: string; prompt: string; replyPreview: string }> = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      const sender = actorsById.get(m.actorId);
      const isHuman = sender?.kind === 'human_local' || sender?.kind === 'human_feishu';
      if (!isHuman || m.msgType !== 'text') continue;
      let replyPreview = '';
      for (let j = i + 1; j < messages.length; j++) {
        const next = messages[j];
        const nextSender = actorsById.get(next.actorId);
        if (nextSender?.kind === 'human_local' || nextSender?.kind === 'human_feishu') break;
        if (next.msgType === 'text' && next.content.trim()) {
          replyPreview = next.content.replace(/[#*`>|]/g, '').trim().slice(0, 72);
          break;
        }
        if (next.msgType === 'clarification_card' || next.msgType === 'gate_card') {
          replyPreview = next.content;
          break;
        }
      }
      turns.push({
        id: m.id,
        prompt: m.content.trim().slice(0, 48),
        replyPreview: replyPreview || '等待成员回复…',
      });
    }
    return turns;
  }, [messages, actorsById]);

  return (
    <div className="flex h-screen text-[#1D1D1F]">
      {settingsOpen && settings ? (
        <SettingsView
          settings={settings}
          actors={actors}
          activeWorkspace={activeWorkspace}
          initialTab={settingsTab}
          onSave={async (partial) => {
            const saved = await window.relayApi.saveSettings(partial);
            setSettings(saved);
          }}
          onOpenRolesModal={() => setRolesOpen(true)}
          onBack={() => setSettingsOpen(false)}
        />
      ) : (
        <>
          {/* Left Sidebar — Flush Native macOS Liquid Glass Expandable Sidebar */}
          <aside
            className={`flex h-full shrink-0 flex-col border-r border-black/[0.06] bg-white/44 backdrop-blur-2xl transition-[width] duration-300 ease-spring ${
              sidebarCollapsed ? 'w-[64px]' : 'w-[254px]'
            }`}
          >
        {/* macOS traffic-light drag clearance */}
        <div className="drag-region h-10 shrink-0" />

        {/* Workspace Brand Header + Collapse Toggle (|←) */}
        <div
          className={`flex items-center px-3 pb-2.5 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-white/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.06]">
                <img
                  src={kiteLogoPng}
                  alt="Kite"
                  className="h-5 w-5 rounded-[5px]"
                />
              </div>
              <span className="truncate text-[14px] font-semibold tracking-tight text-ink">
                Kite
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'}
            className="no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-all duration-150 hover:bg-white/60 hover:text-ink active:scale-90"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        </div>

        {/* Liquid Glass Search Pill ("Find a page") */}
        <div className="px-3 pb-3">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              title={'搜索需求与页面 (' + desktop.search + ')'}
              className="liquid-glass-search mx-auto flex h-9 w-9 items-center justify-center rounded-xl text-zinc-600 active:scale-95"
            >
              <Search className="h-4 w-4" strokeWidth={1.5} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="liquid-glass-search flex w-full items-center justify-between rounded-[14px] px-3 py-2 text-[13px] text-zinc-500 active:scale-[0.985]"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-4 w-4 text-zinc-500" strokeWidth={1.5} />
                <span>搜索需求或项目</span>
              </span>
              <span className="rounded-md bg-white/70 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 ring-1 ring-black/[0.05]">
                {desktop.search}
              </span>
            </button>
          )}
        </div>

        {/* Sidebar Scroll Area */}
        <div className="flex-1 overflow-y-auto px-2.5 pb-3">
          {/* Workspace Section */}
          <div className="mb-3.5">
            {!sidebarCollapsed && (
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-tight text-zinc-500/90">
                工作区
              </div>
            )}
            <div className="space-y-0.5">
              {/* Actionable Inbox ("待我处理") */}
              <button
                type="button"
                data-testid="sidebar-inbox-btn"
                onClick={() => {
                  setMainMode('inbox');
                }}
                title="待我处理 (Inbox)"
                className={`flex w-full items-center rounded-[14px] py-2 text-[13px] transition-all duration-200 ease-spring active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
                } ${
                  mainMode === 'inbox'
                    ? 'liquid-glass-pill font-semibold text-ink'
                    : 'liquid-glass-hover font-medium text-zinc-700'
                }`}
              >
                <span className="relative inline-flex items-center gap-2.5">
                  <Inbox
                    className={`h-[17px] w-[17px] shrink-0 ${
                      mainMode === 'inbox'
                        ? 'text-ink'
                        : inboxItems.length > 0
                          ? 'text-amber-600'
                          : 'text-zinc-600'
                    }`}
                    strokeWidth={1.5}
                  />
                  {sidebarCollapsed && inboxItems.length > 0 && (
                    <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />
                  )}
                  {!sidebarCollapsed && <span>待我处理</span>}
                </span>
                {!sidebarCollapsed &&
                  (inboxItems.length > 0 ? (
                    <span
                      data-testid="sidebar-inbox-count"
                      className="rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold leading-none text-white shadow-xs"
                    >
                      {inboxItems.length}
                    </span>
                  ) : mainMode === 'inbox' ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-ink" />
                  ) : (
                    <span className="text-[11px] tabular-nums text-zinc-400">0</span>
                  ))}
              </button>

              {/* Home / All Requirements */}
              <button
                type="button"
                onClick={() => {
                  setSelectedProjectId(null);
                  setMainMode('board');
                }}
                title="全部需求"
                className={`flex w-full items-center rounded-[14px] py-2 text-[13px] transition-all duration-200 ease-spring active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3'
                } ${
                  mainMode === 'board' && selectedProjectId === null
                    ? 'liquid-glass-pill font-semibold text-ink'
                    : 'liquid-glass-hover font-medium text-zinc-700'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Home
                    className={`h-[17px] w-[17px] shrink-0 ${
                      mainMode === 'board' && selectedProjectId === null
                        ? 'text-ink'
                        : 'text-zinc-600'
                    }`}
                    strokeWidth={1.5}
                  />
                  {!sidebarCollapsed && <span>首页看板</span>}
                </span>
                {!sidebarCollapsed &&
                  (mainMode === 'board' && selectedProjectId === null ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-ink" />
                  ) : (
                    <span className="text-[11px] tabular-nums text-zinc-400">
                      {requirements.length}
                    </span>
                  ))}
              </button>

              {/* Collapsible Projects Tree */}
              {!sidebarCollapsed ? (
                <div>
                  <div className="flex items-center justify-between rounded-[14px] px-3 py-2 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-white/35">
                    <button
                      type="button"
                      onClick={() => setProjectsExpanded((v) => !v)}
                      className="inline-flex flex-1 items-center gap-2.5 text-left"
                    >
                      <Folder className="h-[17px] w-[17px] text-zinc-600" strokeWidth={1.5} />
                      <span>项目</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProject(null);
                          setNewProjectOpen(true);
                        }}
                        title="新建项目"
                        className="rounded-md p-0.5 text-zinc-400 transition hover:bg-white/70 hover:text-ink"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setProjectsExpanded((v) => !v)}
                        className="rounded-md p-0.5 text-zinc-400 transition hover:bg-white/70 hover:text-ink"
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-200 ease-spring ${
                            projectsExpanded ? '' : '-rotate-90'
                          }`}
                          strokeWidth={1.5}
                        />
                      </button>
                    </div>
                  </div>

                  <div className={`collapse-grid ${projectsExpanded ? 'open' : ''}`}>
                    <div className="collapse-inner">
                      <div className="ml-[21px] mt-0.5 space-y-0.5 border-l border-black/[0.08] pl-2.5">
                        {projects.map((proj) => {
                          const projReqs = requirements.filter((r) => r.projectId === proj.id);
                          const done = projReqs.filter((r) => r.stage === 'done').length;
                          const active = mainMode === 'board' && selectedProjectId === proj.id;
                          return (
                            <button
                              key={proj.id}
                              type="button"
                              onClick={() => {
                                setSelectedProjectId(proj.id);
                                setMainMode('board');
                              }}
                              className={`flex w-full items-center justify-between rounded-[14px] px-2.5 py-2 text-[13px] transition-all duration-200 ease-spring active:scale-[0.98] ${
                                active
                                  ? 'liquid-glass-pill font-semibold text-ink'
                                  : 'liquid-glass-hover font-medium text-zinc-600'
                              }`}
                            >
                              <span className="inline-flex min-w-0 items-center gap-2">
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                    proj.health === 'off_track'
                                      ? 'bg-rose-500'
                                      : proj.health === 'at_risk'
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                  }`}
                                />
                                <span className="truncate">{proj.name}</span>
                              </span>
                              {active ? (
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink" />
                              ) : (
                                <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">
                                  {done}/{projReqs.length}
                                </span>
                              )}
                            </button>
                          );
                        })}
                        {projects.length === 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProject(null);
                              setNewProjectOpen(true);
                            }}
                            className="w-full rounded-xl px-2.5 py-1.5 text-left text-[12px] text-zinc-400 transition hover:bg-white/40 hover:text-zinc-700"
                          >
                            + 创建第一个项目
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCollapsed(false);
                    setProjectsExpanded(true);
                  }}
                  title="项目列表"
                  className="liquid-glass-hover flex w-full items-center justify-center rounded-[14px] py-2 text-zinc-600 transition active:scale-95"
                >
                  <Folder className="h-[17px] w-[17px]" strokeWidth={1.5} />
                </button>
              )}

              {/* Quick Chat (non-requirement assistant) */}
              <button
                type="button"
                onClick={() => void handleStartQuickChat()}
                title="新建自由对话（装 Skill/MCP、问代码、临时杂活，不进需求看板）"
                className={`liquid-glass-hover flex w-full items-center rounded-[14px] py-2 text-[13px] font-medium text-zinc-700 transition-all duration-150 active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                }`}
              >
                <MessageSquare className="h-[17px] w-[17px] text-zinc-600" strokeWidth={1.5} />
                {!sidebarCollapsed && <span>自由对话</span>}
              </button>

              {/* Quick Create Requirement (matches "+ Create") */}
              <button
                type="button"
                onClick={() => {
                  setNewReqDefaults({});
                  setNewReqOpen(true);
                }}
                title="新建需求"
                className={`liquid-glass-hover flex w-full items-center rounded-[14px] py-2 text-[13px] font-medium text-zinc-700 transition-all duration-150 active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                }`}
              >
                <Plus className="h-[17px] w-[17px] text-zinc-600" strokeWidth={1.5} />
                {!sidebarCollapsed && <span>新建需求</span>}
              </button>
            </div>
          </div>

          {/* Recent Requirement Rooms */}
          <div className="mb-3.5 border-t border-black/[0.06] pt-3">
            {!sidebarCollapsed && (
              <div className="flex items-center justify-between px-2.5 pb-1.5 text-[11px] font-semibold tracking-tight text-zinc-500/90">
                <span>需求列表</span>
                {(() => {
                  const parallelCount = requirements.filter(
                    (r) =>
                      r.kind !== 'chat' &&
                      (r.status === 'running' || r.status === 'waiting_human')
                  ).length;
                  if (parallelCount <= 0) return null;
                  return (
                    <span className="rounded-full bg-zinc-900/90 px-2 py-0.5 font-mono text-[9.5px] font-medium text-white">
                      {parallelCount} 活跃
                    </span>
                  );
                })()}
              </div>
            )}
            <div className="space-y-0.5">
              {requirements.slice(0, sidebarCollapsed ? 6 : 12).map((req) => {
                const holder = req.batonActorId ? actorsById.get(req.batonActorId) : null;
                const selected = mainMode === 'room' && req.id === activeReqId;
                const parallelBadge = deriveParallelMissionBadge(req);
                const tone =
                  req.status === 'running'
                    ? 'running'
                    : req.status === 'waiting_human'
                      ? 'waiting'
                      : req.status === 'blocked'
                        ? 'blocked'
                        : req.stage === 'done'
                          ? 'done'
                          : 'idle';
                return (
                  <button
                    key={req.id}
                    type="button"
                    title={`${req.title} · ${STAGE_LABELS[req.stage]}`}
                    onClick={() => {
                      setActiveReqId(req.id);
                      setMainMode('room');
                    }}
                    className={`w-full rounded-[14px] text-left transition-all duration-200 ease-spring active:scale-[0.98] ${
                      sidebarCollapsed ? 'flex justify-center py-2' : 'px-3 py-2'
                    } ${
                      selected
                        ? 'liquid-glass-pill text-ink'
                        : 'liquid-glass-hover text-zinc-700'
                    }`}
                  >
                    {sidebarCollapsed ? (
                      <div className="relative flex h-6 w-6 items-center justify-center rounded-lg bg-white/70 text-[11px] font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                        <MessageSquare className="h-3.5 w-3.5 text-zinc-600" strokeWidth={1.5} />
                        <span className="absolute -right-0.5 -top-0.5">
                          <StatusDot tone={tone} size="sm" />
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex min-w-0 items-center gap-1 text-[12.5px] ${
                              selected ? 'font-semibold text-ink' : 'font-medium text-zinc-700'
                            }`}
                          >
                            {req.forkedFromId && (
                              <span
                                title={`分叉自 ${req.forkedFromId}`}
                                className="inline-flex shrink-0"
                              >
                                <GitFork className="h-3 w-3 text-indigo-500" />
                              </span>
                            )}
                            <span className="truncate">{req.title}</span>
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1">
                            {unreadReqIds.has(req.id) && (
                              <span
                                title="有未读 @ 提醒"
                                className="h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-200"
                              />
                            )}
                            <StatusDot tone={tone} size="sm" />
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1.5 text-[10.5px] text-zinc-400">
                          <span className="truncate">{holder ? holder.name : '已完成'}</span>
                          <span className="inline-flex shrink-0 items-center gap-1">
                            {parallelBadge && (
                              <span
                                className={`rounded-full px-1.5 py-px text-[9.5px] font-medium ${
                                  parallelBadge.tone === 'warning'
                                    ? 'bg-amber-100/90 text-amber-800'
                                    : parallelBadge.tone === 'danger'
                                      ? 'bg-rose-100/90 text-rose-700'
                                      : parallelBadge.tone === 'running'
                                        ? 'bg-sky-100/90 text-sky-700'
                                        : 'bg-emerald-100/90 text-emerald-700'
                                }`}
                              >
                                {parallelBadge.label}
                              </span>
                            )}
                            <span>{STAGE_LABELS[req.stage]}</span>
                          </span>
                        </div>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* More Section (matches "More: Calendar / Settings") */}
          <div className="border-t border-black/[0.06] pt-3">
            {!sidebarCollapsed && (
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-tight text-zinc-500/90">
                更多
              </div>
            )}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  void window.relayApi.getHubStatus().then(setHubStatus);
                  setHubAuthOpen(true);
                }}
                title={
                  hubStatus?.mode === 'hub'
                    ? `企业中台：${hubStatus.companyName} (${hubStatus.user?.name ?? ''})`
                    : '连接企业协同中台'
                }
                className={`liquid-glass-hover flex w-full items-center rounded-[14px] py-2 text-[13px] font-medium transition-all duration-150 active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } ${hubStatus?.mode === 'hub' ? 'text-emerald-700' : 'text-zinc-700'}`}
              >
                <span className="relative flex shrink-0 items-center justify-center">
                  <Building2
                    className={`h-[17px] w-[17px] ${
                      hubStatus?.mode === 'hub' ? 'text-emerald-600' : 'text-zinc-600'
                    }`}
                    strokeWidth={1.5}
                  />
                  {hubStatus?.mode === 'hub' && (
                    <span
                      className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-white ${
                        hubStatus.connected ? 'bg-emerald-500' : 'bg-amber-400'
                      }`}
                    />
                  )}
                </span>
                {!sidebarCollapsed && (
                  <span className="truncate">
                    {hubStatus?.mode === 'hub'
                      ? `${hubStatus.user?.name ?? '已登录'} · 企业中台`
                      : '连接企业中台'}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setRolesOpen(true)}
                title="自定义角色"
                className={`liquid-glass-hover flex w-full items-center rounded-[14px] py-2 text-[13px] font-medium text-zinc-700 transition-all duration-150 active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                }`}
              >
                <Users className="h-[17px] w-[17px] text-zinc-600" strokeWidth={1.5} />
                {!sidebarCollapsed && <span>自定义角色</span>}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsTab('general');
                  setSettingsOpen(true);
                }}
                title="设置"
                className={`liquid-glass-hover flex w-full items-center rounded-[14px] py-2 text-[13px] font-medium text-zinc-700 transition-all duration-150 active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                }`}
              >
                <SlidersHorizontal className="h-[17px] w-[17px] text-zinc-600" strokeWidth={1.5} />
                {!sidebarCollapsed && <span>设置</span>}
              </button>
              <button
                type="button"
                onClick={() => {
                  setUpdateModalOpen(true);
                  if (updateState?.status !== 'downloading' && updateState?.status !== 'installing') {
                    void window.relayApi.checkForUpdates().then(setUpdateState);
                  }
                }}
                title={
                  updateState?.status === 'available'
                    ? `发现新版本 v${updateState.latestVersion}`
                    : `检查更新 (v${updateState?.currentVersion ?? ''})`
                }
                className={`liquid-glass-hover flex w-full items-center rounded-[14px] py-2 text-[13px] font-medium transition-all duration-150 active:scale-[0.98] ${
                  sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } ${updateState?.status === 'available' ? 'text-emerald-700' : 'text-zinc-700'}`}
              >
                <span className="relative flex shrink-0 items-center justify-center">
                  <Download
                    className={`h-[17px] w-[17px] ${
                      updateState?.status === 'available' ? 'text-emerald-600' : 'text-zinc-600'
                    }`}
                    strokeWidth={1.5}
                  />
                  {updateState?.status === 'available' && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" />
                  )}
                </span>
                {!sidebarCollapsed && (
                  <span className="flex flex-1 items-center justify-between truncate">
                    <span>
                      {updateState?.status === 'available'
                        ? `新版本 v${updateState.latestVersion}`
                        : '检查更新'}
                    </span>
                    {updateState?.currentVersion && updateState.status !== 'available' && (
                      <span className="text-[10px] text-zinc-400">
                        v{updateState.currentVersion}
                      </span>
                    )}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Repository Workspace Switcher */}
        <div className="border-t border-black/[0.06] p-2.5">
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            collapsed={sidebarCollapsed}
            onSelectWorkspace={(wsId) => {
              setActiveWorkspaceId(wsId);
              setSelectedProjectId(null);
            }}
            onPickWorkspace={handlePickWorkspace}
            onRevealInFinder={(wsId) => {
              void window.relayApi.openInExternalApp({
                workspaceId: wsId,
                appId: 'finder',
              });
            }}
          />
        </div>
      </aside>

      {/* Main Content Area — Full-Bleed Crisp White Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {mainMode === 'inbox' ? (
          <div key="inbox" className="flex min-h-0 flex-1 animate-fade-in flex-col">
            <InboxView
              items={inboxItems}
              onOpenItem={(reqId, msgId) => {
                setActiveReqId(reqId);
                setPendingScrollMessageId(msgId);
                setMainMode('room');
              }}
              onOpenBoard={() => setMainMode('board')}
              onNewRequirement={() => setNewReqOpen(true)}
            />
          </div>
        ) : mainMode === 'board' ? (
          <div key="board" className="flex min-h-0 flex-1 animate-fade-in flex-col">
            <ProjectBoardView
              workspaceId={activeWorkspaceId}
              onChooseRepository={
                loadedWorkspaceId === activeWorkspaceId && hubStatus?.mode === 'local' &&
                workspaces.length === 1 && activeWorkspace?.name === 'Kite Playground' &&
                requirements.length === 0 && cycles.length === 0
                  ? handlePickWorkspace
                  : undefined
              }
              project={activeProject}
              projects={projects}
              cycles={cycles}
              milestones={milestones}
              requirements={requirements.filter((r) => r.kind !== 'chat')}
              actors={actors}
              actorsById={actorsById}
              onSelectProject={(projId) => {
                setSelectedProjectId(projId);
                setMainMode('board');
              }}
              onNewProject={() => {
                setEditingProject(null);
                setNewProjectOpen(true);
              }}
              onEditProject={(proj) => {
                setEditingProject(proj);
                setNewProjectOpen(true);
              }}
              onUpdateProject={handleUpdateProject}
              onOpenRequirement={(reqId) => {
                setActiveReqId(reqId);
                setMainMode('room');
              }}
              onNewRequirement={(defaults) => {
                setNewReqDefaults(defaults ?? {});
                setNewReqOpen(true);
              }}
              onQuickCaptureTriage={handleQuickCaptureTriage}
              onCreateCycle={handleCreateCycle}
              onUpdateCycle={handleUpdateCycle}
              onDeleteCycle={handleDeleteCycle}
              onCreateMilestone={async (input) => {
                const ms = await window.relayApi.createMilestone(input);
                setMilestones((prev) => [ms, ...prev.filter((m) => m.id !== ms.id)]);
              }}
              onExportReleaseNotes={async (milestoneId) => {
                await window.relayApi.generateReleaseNotes(milestoneId);
              }}
              onGenerateStandup={() => window.relayApi.generateStandupSummary(activeWorkspaceId)}
              onUpdateRequirement={handleUpdateRequirementMeta}
            />
          </div>
        ) : (
          <div key="room" className="@container/room flex min-h-0 flex-1 animate-fade-in flex-col">
            {/* Minimal macOS Room Top Header */}
            <header className="drag-region flex h-12 shrink-0 items-center justify-between gap-2 border-b border-black/[0.05] px-3 @min-[850px]/room:gap-3 @min-[850px]/room:px-5">
              {activeReq ? (
                <div className="no-drag flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                  <button
                    onClick={() => setMainMode('board')}
                    className="btn-soft inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    <span>看板</span>
                  </button>
                  {editingTitleId === activeReq.id ? (
                    <input
                      type="text"
                      autoFocus
                      value={editingTitleDraft}
                      onChange={(e) => setEditingTitleDraft(e.target.value)}
                      onBlur={async () => {
                        if (titleCommitLockRef.current) return;
                        titleCommitLockRef.current = true;
                        const trimmed = editingTitleDraft.trim();
                        setEditingTitleId(null);
                        try {
                          if (trimmed && trimmed !== activeReq.title) {
                            await handleUpdateRequirementMeta(activeReq.id, { title: trimmed });
                          }
                        } finally {
                          titleCommitLockRef.current = false;
                        }
                      }}
                      onKeyDown={async (e) => {
                        if (isImeComposingEvent(e)) return;
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (titleCommitLockRef.current) return;
                          titleCommitLockRef.current = true;
                          const trimmed = editingTitleDraft.trim();
                          setEditingTitleId(null);
                          try {
                            if (trimmed && trimmed !== activeReq.title) {
                              await handleUpdateRequirementMeta(activeReq.id, { title: trimmed });
                            }
                          } finally {
                            titleCommitLockRef.current = false;
                          }
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          titleCommitLockRef.current = true;
                          setEditingTitleId(null);
                          setTimeout(() => {
                            titleCommitLockRef.current = false;
                          }, 0);
                        }
                      }}
                      className="min-w-0 max-w-[360px] flex-1 rounded-lg bg-inset px-2 py-0.5 text-[13.5px] font-semibold text-ink ring-1 ring-accent/40 outline-none"
                    />
                  ) : (
                    <h1
                      title={activeReq.title + ' · 双击可重命名标题'}
                      onDoubleClick={() => {
                        setEditingTitleId(activeReq.id);
                        setEditingTitleDraft(activeReq.title);
                      }}
                      className="min-w-0 max-w-[360px] cursor-text truncate rounded-md px-1 py-0.5 text-[14px] font-semibold tracking-tight text-ink transition-colors hover:bg-black/[0.03]"
                    >
                      {activeReq.title}
                    </h1>
                  )}
                  {activeReq.kind === 'chat' ? (
                    <>
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-inset px-2.5 py-0.5 text-[10.5px] font-medium text-zinc-600">
                        自由对话
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const promoted = await window.relayApi.promoteChatToRequirement(
                            activeReq.id
                          );
                          setRequirements((prev) =>
                            prev.map((r) => (r.id === promoted.id ? promoted : r))
                          );
                          await reloadDetail(activeReq.id);
                        }}
                        className="shrink-0 whitespace-nowrap rounded-full border border-black/10 px-2.5 py-0.5 text-[10.5px] font-medium text-zinc-600 transition-all duration-150 hover:border-ink hover:bg-ink hover:text-white active:scale-95"
                      >
                        转为正式需求
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="shrink-0">
                        <PriorityPill
                          priority={activeReq.priority}
                          title="点击切换优先级 (P0 / P1 / P2)"
                          onClick={async () => {
                            const next = cyclePriority(activeReq.priority);
                            await handleUpdateRequirementMeta(activeReq.id, {
                              priority: next,
                            });
                            await reloadDetail(activeReq.id);
                          }}
                        />
                      </span>
                      <span className="hidden shrink-0 @min-[840px]/room:inline">
                        <StagePill stage={activeReq.stage} />
                      </span>
                      <span
                        className={`hidden shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium @min-[620px]/room:inline ${
                          activeReq.workflowTier === 'lite'
                            ? 'bg-info-soft text-info'
                            : 'bg-inset text-zinc-500'
                        }`}
                      >
                        {WORKFLOW_TIER_LABELS[activeReq.workflowTier]}
                      </span>
                      {activeReq.workflowTier === 'lite' && activeReq.stage !== 'done' && (
                        <button
                          type="button"
                          onClick={async () => {
                            const upgraded = await window.relayApi.upgradeToFullWorkflow(
                              activeReq.id
                            );
                            if (upgraded && upgraded.id) {
                              setRequirements((prev) =>
                                prev.map((r) => (r.id === upgraded.id ? upgraded : r))
                              );
                            }
                            await reloadDetail(activeReq.id);
                          }}
                          className="shrink-0 whitespace-nowrap rounded-full border border-black/10 px-2 py-0.5 text-[10px] font-medium text-zinc-600 transition-all duration-150 hover:border-ink hover:bg-ink hover:text-white active:scale-95"
                        >
                          升级全流程
                        </button>
                      )}
                      {activeReq.kind !== 'bug' && (
                        <button
                          onClick={() => setBugModalOpen(true)}
                          title="上线后发现缺陷，拉起修复前滚热修单"
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-danger-soft px-2.5 py-0.5 text-[10px] font-medium text-danger transition-all duration-150 hover:bg-rose-100 active:scale-95"
                        >
                          <Bug className="h-3 w-3" />
                          <span className="sr-only @min-[816px]/room:not-sr-only">报线上 Bug</span>
                        </button>
                      )}
                    </>
                  )}
                  {batonActor && (
                    <span className="hidden max-w-[140px] shrink-0 truncate text-[12px] text-zinc-400 @min-[1200px]/room:inline">
                      · 当前由 <strong className="font-medium text-zinc-700">{batonActor.name}</strong> 跟进
                    </span>
                  )}
                </div>
              ) : (
                <div />
              )}

              <div className="no-drag flex shrink-0 items-center gap-2">
                {activeReq && (
                  <ForkModeMenu
                    align="right"
                    triggerLabel="分叉"
                    testId="header-fork-btn"
                    onSelect={(mode) => handleForkRequirement(mode, null)}
                  />
                )}
                {(() => {
                  const telemetry = formatRunTelemetrySummary(runs);
                  if (!telemetry) return null;
                  return (
                    <span
                      title={`本会话共运行 ${runs.length} 次 · 累计 Token 与估算模型成本`}
                      className="hidden rounded-full bg-zinc-100/90 px-2.5 py-1 font-mono text-[10.5px] tabular-nums text-zinc-600 ring-1 ring-inset ring-black/[0.05] @min-[1010px]/room:inline-flex"
                    >
                      {telemetry}
                    </span>
                  );
                })()}
                <button
                  onClick={() => setRolesOpen(true)}
                  title="查看或自定义群成员角色"
                  className="flex items-center -space-x-1 rounded-full px-1.5 py-1 transition-all duration-150 hover:bg-inset active:scale-95"
                >
                  {agentActors.slice(0, 5).map((a) => (
                    <span key={a.id} title={a.name} className="hidden rounded-[8px] ring-2 ring-white @min-[800px]/room:block">
                      <RoleAvatarBadge avatar={a.avatar} roleKey={a.roleKey} size="xs" />
                    </span>
                  ))}
                  <span className="ml-1.5 flex h-5 w-5 items-center justify-center rounded-md bg-ink text-[11px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                    +
                  </span>
                </button>

                {activeReq && activeReq.kind !== 'chat' && (
                  <button
                    onClick={() => setRightPanelOpen(!rightPanelOpen)}
                    aria-expanded={rightPanelOpen}
                    title={rightPanelOpen ? '收起需求文档' : '展开需求文档'}
                    className={`rounded-lg p-1.5 transition-all duration-150 active:scale-90 ${
                      rightPanelOpen
                        ? 'bg-inset text-ink'
                        : 'text-zinc-400 hover:bg-inset hover:text-zinc-700'
                    }`}
                  >
                    <SFSidebarRightIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
            </header>

            {/* Body: Center Chat + Right Spec/Subtasks Drawer */}
            <div className="flex min-h-0 flex-1">
              <main className="@container/chat relative flex min-w-0 flex-1 flex-col bg-white">
                {activeReq ? (
                  <>
                    {/* Minimal Horizontal Stage Progress Stepper (formal requirements only) */}
                    {activeReq.kind !== 'chat' &&
                      (() => {
                      const steps: Array<{
                        stage: RequirementStage;
                        label: string;
                        activeLabel?: string;
                      }> =
                        activeReq.workflowTier === 'lite'
                          ? [
                              { stage: 'build', label: '开发', activeLabel: '开发中' },
                              { stage: 'verify', label: '验收' },
                              { stage: 'done', label: '交付' },
                            ]
                          : [
                              { stage: 'clarify', label: '澄清' },
                              { stage: 'design', label: '方案' },
                              { stage: 'build', label: '开发', activeLabel: '开发中' },
                              { stage: 'verify', label: '验收' },
                              { stage: 'done', label: '交付' },
                            ];
                      const currentIdx = Math.max(
                        0,
                        steps.findIndex((s) => s.stage === activeReq.stage)
                      );
                      const isDone = activeReq.stage === 'done';
                      const isRunning =
                        activeReq.status === 'running' ||
                        runs.some((r) => r.status === 'running');
                      return (
                        <div className="@container flex shrink-0 flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 border-b border-black/[0.04] bg-white/90 px-4 py-2.5">
                          <div className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 py-1.5 @min-[430px]:gap-2 @min-[430px]:px-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.07]">
                            {steps.map((step, idx) => {
                              const completed = isDone || idx < currentIdx;
                              const active = !isDone && idx === currentIdx;
                              const label = active && step.activeLabel ? step.activeLabel : step.label;
                              return (
                                <React.Fragment key={step.stage}>
                                  {idx > 0 && (
                                    <span
                                      aria-hidden="true"
                                      className={`h-px w-2 transition-colors duration-300 @min-[430px]:w-5 ${
                                        idx <= currentIdx ? 'bg-black/20' : 'bg-black/[0.08]'
                                      }`}
                                    />
                                  )}
                                  <div className="inline-flex items-center gap-1.5">
                                    <span
                                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold transition-colors duration-200 ${
                                        active
                                          ? 'bg-ink text-white'
                                          : completed
                                            ? 'bg-inset text-ink ring-1 ring-inset ring-black/[0.08]'
                                            : 'bg-inset/70 text-zinc-400 ring-1 ring-inset ring-black/[0.06]'
                                      }`}
                                    >
                                      {completed ? (
                                        <Check className="h-3 w-3" strokeWidth={2.4} />
                                      ) : active && isRunning ? (
                                        <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2} />
                                      ) : (
                                        idx + 1
                                      )}
                                    </span>
                                    <span
                                      className={`text-[12px] tracking-tight transition-colors ${
                                        steps.length > 3 && !active ? 'sr-only @min-[430px]:not-sr-only' : ''
                                      } ${
                                        active
                                          ? 'font-semibold text-ink'
                                          : completed
                                            ? 'font-medium text-zinc-600'
                                            : 'font-medium text-zinc-400'
                                      }`}
                                    >
                                      {label}
                                    </span>
                                  </div>
                                </React.Fragment>
                              );
                            })}
                          </div>
                          {!isDone && activeReq.stage !== 'archived' && (
                            <button
                              type="button"
                              title="人工确认验收通过，将需求标记为已交付 (done)"
                              onClick={async () => {
                                await handleUpdateRequirementMeta(activeReq.id, { stage: 'done' });
                                await reloadDetail(activeReq.id);
                              }}
                              className="btn-primary inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] font-medium"
                            >
                              <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                              <span>确认交付</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    <div className="relative flex min-h-0 flex-1">
                      <div
                        ref={chatScrollRef}
                        onScroll={(e) => {
                          const el = e.currentTarget;
                          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                          setShowScrollBottom(distFromBottom > 120);
                        }}
                        className="min-w-0 flex-1 overflow-y-auto px-4 py-4 @min-[600px]/chat:px-8 @min-[600px]/chat:py-5"
                      >
                        <div className="mx-auto max-w-2xl">
                          {activeReq.forkedFromId && (() => {
                            const forkParent = requirements.find(
                              (r) => r.id === activeReq.forkedFromId
                            );
                            const hasIsolatedBranch = Boolean(
                              activeReq.branchName && activeReq.branchName !== 'local'
                            );
                            return (
                              <div
                                data-testid="fork-lineage-banner"
                                className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-indigo-50/65 px-3.5 py-2 text-[11.5px] text-indigo-950 ring-1 ring-inset ring-indigo-500/15"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <GitFork className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                                  <span className="truncate">
                                    分叉自{' '}
                                    <strong className="font-semibold">
                                      {activeReq.forkedFromId}
                                    </strong>
                                    {forkParent ? ` · ${forkParent.title}` : ''}
                                  </span>
                                  <span className="shrink-0 rounded-full bg-white/85 px-2 py-0.5 font-mono text-[10px] font-medium text-indigo-700 ring-1 ring-indigo-500/15">
                                    {hasIsolatedBranch
                                      ? `隔离分支 ${activeReq.branchName}`
                                      : '共享目录上下文'}
                                  </span>
                                </div>
                                {forkParent && (
                                  <button
                                    type="button"
                                    data-testid="fork-jump-parent-btn"
                                    onClick={() => setActiveReqId(forkParent.id)}
                                    className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-indigo-700 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-indigo-500/20 transition hover:bg-indigo-600 hover:text-white active:scale-95"
                                  >
                                    返回原会话
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                          {!onboardingDismissed &&
                            isDemoModeUnconfigured(
                              settings,
                              actors,
                              Boolean(hubStatus?.mode === 'hub' && hubStatus.connected)
                            ) && (
                              <OnboardingGuideCard
                                activeWorkspace={activeWorkspace}
                                detectedRuntimes={detectedRuntimes}
                                onPickWorkspace={handlePickWorkspace}
                                onBindCliToDev={async (runtimeType) => {
                                  await window.relayApi.updateActor('actor_dev', { runtimeType });
                                  await refreshActors();
                                }}
                                onOpenModelSettings={() => {
                                  setSettingsTab('models');
                                  setSettingsOpen(true);
                                }}
                                onOpenHubModal={() => setHubAuthOpen(true)}
                                onOpenWorkspaceSettings={() => {
                                  setSettingsTab('workspace');
                                  setSettingsOpen(true);
                                }}
                                onDismiss={() => {
                                  setOnboardingDismissed(true);
                                  try {
                                    window.localStorage.setItem('kite_onboarding_dismissed', '1');
                                  } catch {
                                    // ignore storage error
                                  }
                                }}
                              />
                            )}
                          {(() => {
                            const isAgentTurnGroup = (
                              g: (typeof groupedMessages)[number]
                            ): boolean => {
                              const gid = g.kind === 'trace_group' ? g.actorId : g.message.actorId;
                              const gActor = actorsById.get(gid);
                              if (gActor?.kind !== 'agent') return false;
                              if (g.kind === 'trace_group') return true;
                              if (g.message.msgType !== 'text') return false;
                              const p = g.message.payload as { isTwin?: boolean } | null;
                              return !p?.isTwin;
                            };

                            return groupedMessages.map((item, idx) => {
                              const isLastGroup = idx === groupedMessages.length - 1;
                              const itemActorId =
                                item.kind === 'trace_group' ? item.actorId : item.message.actorId;
                              const prevGroup = idx > 0 ? groupedMessages[idx - 1]! : null;
                              const prevActorId = prevGroup
                                ? prevGroup.kind === 'trace_group'
                                  ? prevGroup.actorId
                                  : prevGroup.message.actorId
                                : null;
                              const continuesPrevTurn =
                                prevGroup !== null &&
                                prevActorId === itemActorId &&
                                isAgentTurnGroup(prevGroup) &&
                                isAgentTurnGroup(item);

                              const attachedInFlight =
                                isLastGroup &&
                                item.kind === 'trace_group' &&
                                activeToolCall &&
                                activeToolCall.actorId === item.actorId
                                  ? activeToolCall
                                  : null;

                              return item.kind === 'trace_group' ? (
                                <AgentTraceCard
                                  key={item.id}
                                  messages={item.messages}
                                  actor={actorsById.get(item.actorId)}
                                  workspaceId={activeWorkspaceId}
                                  requirementId={activeReq?.id}
                                  inFlightStep={attachedInFlight}
                                  showActorHeader={!continuesPrevTurn}
                                  isChatMode={activeReq.kind === 'chat'}
                                  onQuoteFileRef={insertDiffReference}
                                />
                              ) : (
                                <div key={item.message.id} id={`msg-${item.message.id}`}>
                                  <MessageItem
                                    message={item.message}
                                    actor={actorsById.get(item.message.actorId)}
                                    currentActorId={
                                      hubStatus?.mode === 'hub' && hubStatus.actor
                                        ? hubStatus.actor.id
                                        : 'actor_human_local'
                                    }
                                    isChatMode={activeReq.kind === 'chat'}
                                    isContinuation={continuesPrevTurn}
                                    candidateActors={agentActors}
                                    presenceById={presenceById}
                                    onOpenSpec={() => {
                                      setRightPanelOpen(true);
                                      setRequestedRightTab('spec');
                                    }}
                                    onOpenFile={handleOpenFileFromChat}
                                    onSubmitClarification={handleSubmitClarification}
                                    onResolveGate={handleResolveGate}
                                    onResolveToolApproval={async (msgId, decision) => {
                                      await window.relayApi.resolveToolApproval({
                                        requirementId: activeReq.id,
                                        messageId: msgId,
                                        decision,
                                      });
                                      await reloadDetail(activeReq.id);
                                      refreshInbox();
                                    }}
                                    onPromoteToAc={async (msgId) => {
                                      await window.relayApi.promoteMessageToAc(activeReq.id, msgId);
                                      await reloadDetail(activeReq.id);
                                    }}
                                    onPromoteToMemory={async (msgId) => {
                                      await window.relayApi.promoteMessageToMemory(
                                        activeReq.id,
                                        msgId
                                      );
                                      await reloadDetail(activeReq.id);
                                    }}
                                    onForkFromMessage={(msgId, mode) =>
                                      handleForkRequirement(mode, msgId)
                                    }
                                  />
                                </div>
                              );
                            });
                          })()}

                          {/* Standalone live tool row when the first tool call of a turn is in-flight before any trace_group exists */}
                          {activeToolCall &&
                            !(
                              groupedMessages.length > 0 &&
                              groupedMessages[groupedMessages.length - 1]?.kind === 'trace_group' &&
                              (
                                groupedMessages[groupedMessages.length - 1] as {
                                  kind: 'trace_group';
                                  actorId: string;
                                }
                              ).actorId === activeToolCall.actorId
                            ) && <InFlightToolRow step={activeToolCall} />}

                          {streamingText ? (
                            (() => {
                              const lastGroup =
                                groupedMessages.length > 0
                                  ? groupedMessages[groupedMessages.length - 1]!
                                  : null;
                              const lastActorId = lastGroup
                                ? lastGroup.kind === 'trace_group'
                                  ? lastGroup.actorId
                                  : lastGroup.message.actorId
                                : null;
                              const streamingActor = actorsById.get(streamingText.actorId);
                              const streamingContinuesTurn =
                                Boolean(lastGroup) &&
                                lastActorId === streamingText.actorId &&
                                streamingActor?.kind === 'agent';

                              if (streamingContinuesTurn) {
                                return (
                                  <div
                                    className="my-2 pl-11 animate-msg-in"
                                    data-testid="streaming-continuation"
                                  >
                                    <MarkdownView
                                      content={streamingText.text}
                                      onOpenFile={handleOpenFileFromChat}
                                    />
                                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-400">
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div className="my-4 flex animate-msg-in items-start gap-3">
                                  <RoleAvatarBadge
                                    avatar={streamingActor?.avatar}
                                    roleKey={streamingActor?.roleKey}
                                    size="md"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="mb-1 flex items-center gap-2">
                                      <span className="text-[13px] font-semibold text-ink">
                                        {activeReq.kind === 'chat' &&
                                        streamingActor?.roleKey === 'dev' &&
                                        streamingActor.id === 'actor_dev'
                                          ? 'AI 助手'
                                          : streamingActor?.name}
                                      </span>
                                      <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />
                                    </div>
                                    <MarkdownView
                                      content={streamingText.text}
                                      onOpenFile={handleOpenFileFromChat}
                                    />
                                  </div>
                                </div>
                              );
                            })()
                          ) : (
                            activeReq.status === 'running' &&
                            !activeToolCall &&
                            (() => {
                              const runningRun = runs.find((r) => r.status === 'running');
                              const activeActor =
                                (runningRun ? actorsById.get(runningRun.actorId) : null) ??
                                batonActor;
                              if (!activeActor) return null;
                              return (
                                <div className="my-3 flex items-center gap-2 pl-11 text-[12.5px] text-zinc-500">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
                                  <span className="font-medium text-zinc-600">
                                    {activeActor.name}
                                  </span>
                                  <span className="text-zinc-400">
                                    {activeActor.runtimeType === 'native'
                                      ? '思考中…'
                                      : `正在通过 ${activeActor.runtimeType} 执行…`}
                                  </span>
                                </div>
                              );
                            })()
                          )}

                          {/* In-Chat Delivery & One-Click PR/MR Card when in verify / done */}
                          {(activeReq.stage === 'verify' || activeReq.stage === 'done') &&
                            activeReq.status !== 'running' &&
                            !streamingText &&
                            activeReq.branchName && (
                              <div className="my-4 animate-msg-in rounded-[20px] bg-white p-4 shadow-card ring-1 ring-black/[0.07]">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <div className="text-[13.5px] font-semibold text-ink">
                                      {activeReq.stage === 'done'
                                        ? '需求已交付 · 可直接提 PR / 合并代码'
                                        : '进入验收阶段 · 随时一键提 PR 或确认交付'}
                                    </div>
                                    <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                                      分支：{activeReq.branchName}
                                      {activeReq.prUrl && (
                                        <>
                                          {' · '}
                                          <a
                                            href={activeReq.prUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-info underline decoration-info/40 hover:decoration-info"
                                          >
                                            查看 PR/MR
                                          </a>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {activeReq.prUrl ? (
                                      <a
                                        href={activeReq.prUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                                      >
                                        <GitPullRequest className="h-3.5 w-3.5" />
                                        <span>打开已创建的 PR / MR</span>
                                      </a>
                                    ) : (
                                      <button
                                        type="button"
                                        title={PR_ACTION_HINT}
                                        disabled={deliveryBusy}
                                        onClick={async () => {
                                          setDeliveryBusy(true);
                                          setDeliveryActionMsg(null);
                                          try {
                                            const res = await window.relayApi.createPullRequest(
                                              activeReq.id
                                            );
                                            setDeliveryActionMsg(res.message);
                                            await reloadDetail(activeReq.id);
                                          } finally {
                                            setDeliveryBusy(false);
                                          }
                                        }}
                                        className="btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                                      >
                                        <GitPullRequest className="h-3.5 w-3.5" />
                                        <span>{deliveryBusy ? '处理中...' : '一键提 PR / MR'}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={deliveryBusy}
                                      onClick={async () => {
                                        setDeliveryBusy(true);
                                        setDeliveryActionMsg(null);
                                        try {
                                          const res = await window.relayApi.mergeToMain(
                                            activeReq.id
                                          );
                                          setDeliveryActionMsg(res.message);
                                          await reloadDetail(activeReq.id);
                                        } finally {
                                          setDeliveryBusy(false);
                                        }
                                      }}
                                      className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                                    >
                                      <GitMerge className="h-3.5 w-3.5" />
                                      <span>合并主分支</span>
                                    </button>
                                    {activeReq.stage !== 'done' && (
                                      <button
                                        type="button"
                                        disabled={deliveryBusy}
                                        onClick={async () => {
                                          await handleUpdateRequirementMeta(activeReq.id, {
                                            stage: 'done',
                                          });
                                          await reloadDetail(activeReq.id);
                                        }}
                                        className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium text-success"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>确认交付</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                                {deliveryActionMsg &&
                                  (() => {
                                    const embeddedUrl =
                                      deliveryActionMsg.match(/https?:\/\/[^\s)]+/)?.[0] ?? null;
                                    const cleanedSummary = deliveryActionMsg
                                      .replace(
                                        /Command failed:\s*gh\s+pr\s+create[\s\S]*$/i,
                                        '调用 gh pr create 失败（请检查分支是否已有关联 PR 或 gh 登录状态）'
                                      )
                                      .split(/\r?\n/)[0]!
                                      .slice(0, 160);
                                    const hasLongDetail =
                                      deliveryActionMsg.length > 160 ||
                                      deliveryActionMsg.includes('\n');
                                    return (
                                      <div className="mt-2.5 rounded-xl bg-inset px-3 py-2 text-[11.5px] text-zinc-600 ring-1 ring-inset ring-black/[0.04]">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="min-w-0 break-words">
                                            {cleanedSummary}
                                          </span>
                                          <div className="flex shrink-0 items-center gap-2">
                                            {embeddedUrl && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  void window.relayApi.openExternalUrl(embeddedUrl)
                                                }
                                                className="font-medium text-accent underline underline-offset-2"
                                              >
                                                打开链接
                                              </button>
                                            )}
                                            {hasLongDetail && (
                                              <button
                                                type="button"
                                                onClick={() => setDeliveryDetailOpen((v) => !v)}
                                                className="font-medium text-zinc-500 hover:text-ink"
                                              >
                                                {deliveryDetailOpen ? '收起详情' : '查看详情'}
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                        {hasLongDetail && deliveryDetailOpen && (
                                          <pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-white/80 p-2 font-mono text-[10.5px] whitespace-pre-wrap break-words text-zinc-500 ring-1 ring-black/[0.05]">
                                            {deliveryActionMsg}
                                          </pre>
                                        )}
                                      </div>
                                    );
                                  })()}
                              </div>
                            )}

                          {chatInspectedFile && (
                            <TraceFileInspectorModal
                              target={chatInspectedFile}
                              workspaceId={activeWorkspaceId}
                              requirementId={activeReq?.id}
                              onQuoteFileRef={insertDiffReference}
                              onClose={() => setChatInspectedFile(null)}
                            />
                          )}

                          <div ref={chatBottomRef} />
                        </div>
                      </div>

                      {/* Right-Edge Conversation Turn Minimap (quick jump to any prompt) */}
                      {conversationTurns.length > 1 && (
                        <div
                          className="absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-end gap-2 py-2"
                          onMouseLeave={() => setHoveredTurnId(null)}
                        >
                          {conversationTurns.map((turn, idx) => {
                            const isHovered = hoveredTurnId === turn.id;
                            const isLatest = idx === conversationTurns.length - 1;
                            return (
                              <div key={turn.id} className="relative flex items-center">
                                {isHovered && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      document
                                        .getElementById(`msg-${turn.id}`)
                                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                    }}
                                    className="glass-pop absolute right-7 z-30 w-[264px] animate-pop-in rounded-[16px] px-3.5 py-2.5 text-left"
                                  >
                                    <div className="truncate text-[13px] font-semibold text-ink">
                                      {turn.prompt}
                                    </div>
                                    <div className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-zinc-500">
                                      {turn.replyPreview}
                                    </div>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label={`跳转到：${turn.prompt}`}
                                  onMouseEnter={() => setHoveredTurnId(turn.id)}
                                  onClick={() => {
                                    document
                                      .getElementById(`msg-${turn.id}`)
                                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                  }}
                                  className="group flex h-3 items-center justify-end pl-3"
                                >
                                  <span
                                    className={`block h-[2px] rounded-full transition-all duration-200 ${
                                      isHovered
                                        ? 'w-5 bg-ink'
                                        : isLatest
                                          ? 'w-3.5 bg-zinc-400 group-hover:w-5 group-hover:bg-ink'
                                          : 'w-2.5 bg-zinc-300 group-hover:w-5 group-hover:bg-ink'
                                    }`}
                                  />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Floating Scroll-to-Bottom Button (jump to latest message) */}
                      {showScrollBottom && (
                        <button
                          type="button"
                          title="回到底部最新消息"
                          onClick={() => {
                            chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                            setShowScrollBottom(false);
                          }}
                          className="glass-pop absolute bottom-3 left-1/2 z-20 flex h-9 w-9 -translate-x-1/2 animate-pop-in items-center justify-center rounded-[12px] text-ink transition-transform hover:scale-105 active:scale-95"
                        >
                          <ArrowDown className="h-4 w-4" strokeWidth={1.85} />
                        </button>
                      )}
                    </div>

                    {/* Bottom 2-Tier Animated AI Chat Composer (Model + Permission + Quick @Mentions) */}
                    <div className="px-4 pb-3 pt-2 @min-[600px]/chat:px-8 @min-[600px]/chat:pb-5">
                      <div className="mx-auto max-w-2xl">
                        {/* Pending Stage-Completion Handoff Banner */}
                        {(() => {
                          const pendingGateMsg = [...messages]
                            .reverse()
                            .find(
                              (m) =>
                                m.msgType === 'gate_card' &&
                                (m.payload as { decision?: string } | null)?.decision === 'pending'
                            );
                          if (!pendingGateMsg) return null;
                          const gate = pendingGateMsg.payload as {
                            gateTitle: string;
                            fromStage: RequirementStage;
                            toStage: RequirementStage;
                          };
                          return (
                            <div className="mb-2.5 flex items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2 text-[12px] text-amber-950 shadow-xs">
                              <span className="flex min-w-0 items-center gap-2">
                                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500 animate-pulse" />
                                <span className="truncate font-medium">
                                  「{STAGE_LABELS[gate.fromStage] ?? gate.fromStage}」已完成 · 待确认移交至「
                                  {STAGE_LABELS[gate.toStage] ?? gate.toStage}」
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  document
                                    .getElementById(`msg-${pendingGateMsg.id}`)
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }}
                                className="shrink-0 rounded-full bg-amber-600 px-3 py-1 text-[11px] font-medium text-white transition hover:bg-amber-700"
                              >
                                选择接收人并移交
                              </button>
                            </div>
                          );
                        })()}
                        {/* Airy Quick-Mention Row above the composer */}
                        {(() => {
                          const latestRun = runs[0];
                          const canResume =
                            activeReq.status !== 'running' &&
                            !runs.some((r) => r.status === 'running') &&
                            latestRun &&
                            (latestRun.status === 'interrupted' || latestRun.status === 'failed');
                          if (!canResume) return null;
                          return (
                            <div className="mb-2 flex items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/75 px-3.5 py-2 text-[12px] text-amber-900">
                              <span className="truncate">
                                上次执行已{latestRun.status === 'interrupted' ? '暂停/中断' : '异常停止'}
                                {latestRun.errorMessage ? `：${latestRun.errorMessage}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => void window.relayApi.resumeLastRun(activeReq.id)}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 px-3 py-1 text-[11.5px] font-medium text-white shadow-xs transition hover:bg-zinc-800 active:scale-95"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>从检查点续跑</span>
                              </button>
                            </div>
                          );
                        })()}
                        <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
                          {(() => {
                            const builtinModeIds = new Set([
                              'actor_clarifier',
                              'actor_arch',
                              'actor_dev',
                              'actor_reviewer',
                            ]);
                            const myId = hubStatus?.actor?.id;
                            const colleagues = agentActors.filter(
                              (a) => a.kind !== 'agent' && a.id !== myId
                            );
                            const customSpecialists = agentActors.filter(
                              (a) => a.kind === 'agent' && !builtinModeIds.has(a.id)
                            );
                            const visibleList = [...colleagues, ...customSpecialists];
                            return (
                              <>
                                {visibleList.map((a) => {
                                  const pres = presenceById.get(a.id);
                                  const dotColor =
                                    pres?.presence === 'online'
                                      ? 'bg-success'
                                      : pres?.presence === 'busy'
                                        ? 'bg-amber-500 animate-pulse'
                                        : 'bg-zinc-300';
                                  return (
                                    <button
                                      key={a.id}
                                      type="button"
                                      title={pres?.reason ?? '在线'}
                                      onClick={() => insertMention(a.name)}
                                      className="inline-flex items-center gap-1.5 rounded-full bg-inset/90 py-1 pl-1.5 pr-2.5 text-[11.5px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[0.05] transition-all duration-200 ease-spring hover:-translate-y-px hover:bg-white hover:text-ink hover:shadow-[0_2px_8px_rgba(0,0,0,0.07)] active:scale-[0.96]"
                                    >
                                      <span className="relative inline-flex">
                                        <RoleAvatarBadge
                                          avatar={a.avatar}
                                          roleKey={a.roleKey}
                                          size="xs"
                                        />
                                        <span
                                          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-[1.5px] ring-white ${dotColor}`}
                                        />
                                      </span>
                                      <span>@{a.name}</span>
                                      {a.kind !== 'agent' && (
                                        <span className="rounded-full bg-white px-1.5 text-[9px] text-zinc-500">
                                          {pres?.presence === 'online' ? '在线' : '离线'}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => setRolesOpen(true)}
                            title="添加真实同事或自定义专家智能体"
                            className="inline-flex items-center gap-1 rounded-full border border-dashed border-black/15 px-2.5 py-1 text-[11px] font-medium text-zinc-500 transition-all duration-150 hover:border-accent/50 hover:bg-white hover:text-accent active:scale-95"
                          >
                            <Plus className="h-3 w-3" strokeWidth={1.75} />
                            <span>添加成员 / 专家</span>
                          </button>
                        </div>

                        <div className="ai-composer-shell relative rounded-[24px]">
                          <ComposerAutocomplete
                            suggestions={composerSuggestions}
                            activeIndex={acActiveIdx}
                            onHoverIndex={setAcActiveIdx}
                            onSelect={handleSelectAutocomplete}
                          />
                          {/* Top Tier: Input area with pasted screenshots + animated cycling placeholder */}
                          {pendingImages.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
                              {pendingImages.map((img, idx) => (
                                <div
                                  key={`${img.name}-${idx}`}
                                  className="group relative h-14 w-14 overflow-hidden rounded-xl bg-zinc-100 ring-1 ring-black/[0.08]"
                                >
                                  <img
                                    src={img.dataUrl}
                                    alt={img.name}
                                    className="h-full w-full object-cover"
                                  />
                                  <button
                                    type="button"
                                    title="移除图片"
                                    onClick={() =>
                                      setPendingImages((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white transition hover:bg-black"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          {imagePasteError && (
                            <div className="px-4 pt-2 text-[11px] text-rose-600">
                              {imagePasteError}
                            </div>
                          )}
                          <div className="relative px-4 pb-2 pt-3.5">
                            {!composerText && !isComposerComposing && pendingImages.length === 0 && (
                              <span
                                key={placeholderIdx}
                                aria-hidden="true"
                                className="pointer-events-none absolute left-4 right-4 top-3.5 truncate text-[14px] text-zinc-400 animate-placeholder-in"
                              >
                                {COMPOSER_PLACEHOLDERS[placeholderIdx]}
                              </span>
                            )}
                            <textarea
                              ref={textareaRef}
                              data-testid="chat-composer-textarea"
                              rows={2}
                              value={composerText}
                              {...composerImeProps}
                              onPaste={handleComposerPaste}
                              onFocus={(e) => {
                                setComposerFocused(true);
                                setComposerCaret(e.currentTarget.selectionStart ?? composerText.length);
                              }}
                              onBlur={() => setComposerFocused(false)}
                              onClick={(e) =>
                                setComposerCaret(e.currentTarget.selectionStart ?? composerText.length)
                              }
                              onKeyUp={(e) => {
                                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
                                  setComposerCaret(e.currentTarget.selectionStart ?? composerText.length);
                                }
                              }}
                              onChange={(e) => {
                                setComposerText(e.target.value);
                                setComposerCaret(e.target.selectionStart ?? e.target.value.length);
                                setAcDismissedKey(null);
                              }}
                              onKeyDown={(e) => {
                                if (isComposerImeKey(e)) {
                                  return;
                                }
                                if (composerSuggestions.length > 0) {
                                  if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    setAcActiveIdx((i) => (i + 1) % composerSuggestions.length);
                                    return;
                                  }
                                  if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    setAcActiveIdx(
                                      (i) => (i - 1 + composerSuggestions.length) % composerSuggestions.length
                                    );
                                    return;
                                  }
                                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey)) {
                                    e.preventDefault();
                                    const chosen = composerSuggestions[acActiveIdx] ?? composerSuggestions[0];
                                    if (chosen) handleSelectAutocomplete(chosen);
                                    return;
                                  }
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    if (triggerKey) setAcDismissedKey(triggerKey);
                                    return;
                                  }
                                }
                                const useCmdEnter = settings?.sendKey === 'cmd_enter';
                                const shouldSend = useCmdEnter
                                  ? e.key === 'Enter' && (e.metaKey || e.ctrlKey)
                                  : e.key === 'Enter' && !e.shiftKey;
                                if (shouldSend) {
                                  e.preventDefault();
                                  void handleSendMessage();
                                }
                              }}
                              className="relative z-10 max-h-36 w-full resize-none bg-transparent text-[14px] leading-relaxed text-ink outline-none"
                            />
                          </div>

                          {/* Bottom Tier: Model Selector + Permission Mode + Context Meter + Send */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-[24px] border-t border-black/[0.05] bg-zinc-50/60 px-3 py-2 @min-[404px]/chat:flex-nowrap">
                            <ComposerControls
                              settings={settings}
                              actors={actors}
                              onOpenRoles={() => setRolesOpen(true)}
                              workMode={activeReq.kind !== 'chat' ? selectedWorkMode : undefined}
                              onSelectWorkMode={
                                activeReq.kind !== 'chat' ? setSelectedWorkMode : undefined
                              }
                              onMenuOpen={() => setContextPopoverOpen(false)}
                              onUpdateSettings={async (partial) => {
                                const saved = await window.relayApi.saveSettings(partial);
                                setSettings(saved);
                              }}
                              onOpenFullSettings={() => {
                                setSettingsTab('models');
                                setSettingsOpen(true);
                              }}
                              planModeActive={planModeActive}
                              onTogglePlanMode={
                                activeReq.kind !== 'chat'
                                  ? async (next) => {
                                      const res = await window.relayApi.setPlanMode({
                                        requirementId: activeReq.id,
                                        active: next,
                                      });
                                      setPlanModeActive(res.planModeActive);
                                    }
                                  : undefined
                              }
                            />

                            <div className="ml-auto flex shrink-0 items-center gap-2">
                              {(() => {
                                const budget = estimateContextBudget(
                                  specs[0] ?? null,
                                  messages,
                                  undefined,
                                  undefined,
                                  pinnedChars
                                );
                                const pct = Math.min(100, Math.round(budget.usageRatio * 100));
                                const pinnedPct =
                                  budget.maxBudgetChars > 0
                                    ? Math.min(
                                        100,
                                        Math.round((budget.pinnedChars / budget.maxBudgetChars) * 100)
                                      )
                                    : 0;
                                const specPct =
                                  budget.maxBudgetChars > 0
                                    ? Math.min(
                                        100 - pinnedPct,
                                        Math.round((budget.specChars / budget.maxBudgetChars) * 100)
                                      )
                                    : 0;
                                const histPct =
                                  budget.maxBudgetChars > 0
                                    ? Math.min(
                                        100 - pinnedPct - specPct,
                                        Math.round(
                                          (budget.historyChars / budget.maxBudgetChars) * 100
                                        )
                                      )
                                    : 0;
                                const tone =
                                  budget.level === 'compact_recommended'
                                    ? 'blocked'
                                    : budget.level === 'caution'
                                      ? 'waiting'
                                      : 'done';
                                return (
                                  <div ref={contextPopoverRef} className="relative">
                                    <button
                                      type="button"
                                      onClick={() => setContextPopoverOpen((v) => !v)}
                                      title="查看上下文窗口占用明细"
                                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-[11px] tabular-nums text-zinc-500 ring-1 ring-inset ring-black/[0.06] transition hover:text-ink active:scale-95"
                                    >
                                      <StatusDot tone={tone} size="sm" />
                                      <span>{pct}%</span>
                                    </button>

                                    {contextPopoverOpen && (
                                      <div className="glass-pop absolute bottom-full right-0 z-40 mb-2 w-[312px] animate-pop-in rounded-[20px] p-4">
                                        <div className="flex items-center justify-between">
                                          <span className="text-[14px] font-semibold text-ink">
                                            上下文窗口
                                          </span>
                                          <span className="font-mono text-[13px] font-medium tabular-nums text-zinc-600">
                                            {pct}%
                                          </span>
                                        </div>
                                        <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
                                          展示当前需求群的上下文占用；超阈值时 ContextCompiler
                                          会自动折叠早期消息，始终锚定 Living Spec。
                                        </p>

                                        {/* Segmented usage bar */}
                                        <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
                                          {pinnedPct > 0 && (
                                            <div
                                              className="h-full bg-[#8f3818]"
                                              style={{ width: `${pinnedPct}%` }}
                                            />
                                          )}
                                          <div
                                            className="h-full bg-[#b8532a]"
                                            style={{ width: `${Math.max(specPct, 2)}%` }}
                                          />
                                          <div
                                            className="h-full bg-[#e6a488]"
                                            style={{ width: `${histPct}%` }}
                                          />
                                        </div>

                                        <div className="mt-3 space-y-1.5 text-[12px]">
                                          <div className="flex items-center justify-between">
                                            <span className="inline-flex items-center gap-2 text-zinc-700">
                                              <span className="h-2 w-2 rounded-full bg-[#8f3818]" />
                                              技能 / 记忆 / MCP 清单
                                            </span>
                                            <span className="font-mono text-[11.5px] tabular-nums text-zinc-500">
                                              {pinnedKnown ? `${pinnedPct}% (${budget.pinnedChars} 字)` : '未运行'}
                                            </span>
                                          </div>
                                          <div className="flex items-center justify-between">
                                            <span className="inline-flex items-center gap-2 text-zinc-700">
                                              <span className="h-2 w-2 rounded-full bg-[#b8532a]" />
                                              Living Spec 活文档
                                            </span>
                                            <span className="font-mono text-[11.5px] tabular-nums text-zinc-500">
                                              {specPct}% ({budget.specChars} 字)
                                            </span>
                                          </div>
                                          <div className="flex items-center justify-between">
                                            <span className="inline-flex items-center gap-2 text-zinc-700">
                                              <span className="h-2 w-2 rounded-full bg-[#e6a488]" />
                                              群聊对话历史
                                            </span>
                                            <span className="font-mono text-[11.5px] tabular-nums text-zinc-500">
                                              {histPct}% ({budget.historyChars} 字)
                                            </span>
                                          </div>
                                          <div className="flex items-center justify-between">
                                            <span className="inline-flex items-center gap-2 text-zinc-500">
                                              <span className="h-2 w-2 rounded-full bg-zinc-300" />
                                              已自动折叠消息
                                            </span>
                                            <span className="font-mono text-[11.5px] tabular-nums text-zinc-400">
                                              {budget.droppedMessages} 条
                                            </span>
                                          </div>
                                        </div>

                                        <button
                                          type="button"
                                          onClick={() => setContextPopoverOpen(false)}
                                          className="btn-soft mt-3.5 w-full rounded-xl py-2 text-[12px] font-medium"
                                        >
                                          知道了
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {(activeReq.status === 'running' ||
                                runs.some((r) => r.status === 'running')) && (
                                <button
                                  type="button"
                                  onClick={() => void window.relayApi.interruptRun(activeReq.id)}
                                  className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-medium"
                                >
                                  <Square className="h-3 w-3 fill-current" />
                                  <span>暂停</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleSendMessage()}
                                disabled={!composerText.trim() && pendingImages.length === 0}
                                title="发送 (Enter)"
                                className="btn-primary flex h-8 w-8 items-center justify-center rounded-full"
                              >
                                <ArrowUp className="h-4 w-4" strokeWidth={1.75} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 animate-fade-in flex-col items-center justify-center px-6 py-8 text-center">
                    <div className="w-full max-w-xl">
                      {isDemoModeUnconfigured(
                        settings,
                        actors,
                        Boolean(hubStatus?.mode === 'hub' && hubStatus.connected)
                      ) && (
                        <OnboardingGuideCard
                          activeWorkspace={activeWorkspace}
                          detectedRuntimes={detectedRuntimes}
                          onPickWorkspace={handlePickWorkspace}
                          onBindCliToDev={async (runtimeType) => {
                            await window.relayApi.updateActor('actor_dev', { runtimeType });
                            await refreshActors();
                          }}
                          onOpenModelSettings={() => {
                            setSettingsTab('models');
                            setSettingsOpen(true);
                          }}
                          onOpenHubModal={() => setHubAuthOpen(true)}
                          onOpenWorkspaceSettings={() => {
                            setSettingsTab('workspace');
                            setSettingsOpen(true);
                          }}
                        />
                      )}
                      <div className="flex items-center justify-center gap-2.5">
                        {activeWorkspaceId && (
                          <button
                            type="button"
                            onClick={() => setNewReqOpen(true)}
                            className="btn-primary rounded-full px-5 py-2 text-[12px] font-medium"
                          >
                            + 新建极速任务
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setMainMode('board')}
                          className="btn-soft rounded-full px-5 py-2 text-[12px] font-medium"
                        >
                          返回项目看板
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </main>

              {activeReq && inspectorMounted && (
                <SpecRightPanel
                  hidden={!rightPanelOpen}
                  requirement={activeReq}
                  messages={messages}
                  specs={specs}
                  runs={runs}
                  subtasks={subtasks}
                  logs={logs}
                  evidences={evidences}
                  checkpoints={checkpoints}
                  branchReport={branchReport}
                  onOpenFile={handleOpenFileFromChat}
                  onCheckMerge={() => window.relayApi.checkMergeClean(activeReq.id)}
                  bgSessions={bgSessions}
                  defaultDevCommand={defaultDevCommand}
                  onStartBgSession={async (cmd) => {
                    await window.relayApi.startBgSession({
                      requirementId: activeReq.id,
                      command: cmd,
                    });
                  }}
                  onStopBgSession={async (sessionId) => {
                    await window.relayApi.stopBgSession(sessionId);
                  }}
                  onReadBgSession={async (sessionId) => {
                    const res = await window.relayApi.readBgSession(sessionId);
                    return { output: res.output };
                  }}
                  onOpenPreviewUrl={(url) => window.relayApi.openExternalUrl(url).then(() => {})}
                  myActorId={hubStatus?.mode === 'hub' ? (hubStatus.actor?.id ?? null) : null}
                  actorsById={actorsById}
                  externalTab={requestedRightTab}
                  onExternalTabHandled={() => setRequestedRightTab(null)}
                  onSaveSpec={async (input) => {
                    await window.relayApi.saveSpecEdit({
                      requirementId: activeReq.id,
                      ...input,
                    });
                    await reloadDetail(activeReq.id);
                  }}
                  onAttachEvidence={async (input) => {
                    await window.relayApi.attachEvidence({
                      requirementId: activeReq.id,
                      ...input,
                    });
                    await reloadDetail(activeReq.id);
                  }}
                  onEnsureWorktree={async () => {
                    await window.relayApi.ensureWorktree(activeReq.id);
                  }}
                  availableApps={externalApps}
                  onOpenInApp={(appId) =>
                    window.relayApi.openInExternalApp({
                      workspaceId: activeWorkspaceId,
                      requirementId: activeReq.id,
                      appId,
                    })
                  }
                  onRollbackWorktree={() => window.relayApi.rollbackWorktree(activeReq.id)}
                  onDiscardFile={(filePath) =>
                    window.relayApi.discardWorktreeFile({
                      requirementId: activeReq.id,
                      filePath,
                    })
                  }
                  onQuoteDiffRef={insertDiffReference}
                  onRestoreCheckpoint={async (cpId) => {
                    const res = await window.relayApi.restoreCheckpoint(activeReq.id, cpId);
                    await reloadDetail(activeReq.id);
                    return res;
                  }}
                  onCreatePr={async () => {
                    const res = await window.relayApi.createPullRequest(activeReq.id);
                    await reloadDetail(activeReq.id);
                    return res;
                  }}
                  onMergeToMain={async () => {
                    const res = await window.relayApi.mergeToMain(activeReq.id);
                    await reloadDetail(activeReq.id);
                    return res;
                  }}
                  onSyncPrComments={async () => {
                    const res = await window.relayApi.syncPrComments(activeReq.id);
                    await reloadDetail(activeReq.id);
                    return res;
                  }}
                  onRunVerificationGate={async () => {
                    const res = await window.relayApi.runVerificationGate(activeReq.id);
                    // A slow check can finish after the user switches tasks. Keep its
                    // verdict independent of the best-effort evidence refresh.
                    void reloadDetail(activeReq.id)
                      .catch(() => console.warn('无法刷新检查证据，请重新打开任务。'));
                    return res;
                  }}
                  onExportSpec={() => window.relayApi.exportSpecMarkdown(activeReq.id)}
                  onExportReport={() => window.relayApi.exportDeliveryReport(activeReq.id)}
                  onFetchDiff={() => window.relayApi.getWorktreeDiff(activeReq.id)}
                  codeIsRemote={hubStatus?.mode === 'hub'}
                />
              )}
            </div>
          </div>
        )}
      </div>
        </>
      )}

      {/* Modals */}
      <NewProjectModal
        open={newProjectOpen}
        actors={actors}
        editingProject={editingProject}
        onClose={() => {
          setNewProjectOpen(false);
          setEditingProject(null);
        }}
        onCreate={handleCreateProject}
        onUpdate={handleUpdateProject}
        onDelete={handleDeleteProject}
      />
      <NewRequirementModal
        open={newReqOpen}
        actors={actors}
        projects={projects}
        cycles={cycles}
        milestones={milestones}
        defaultProjectId={selectedProjectId}
        defaultCycleId={newReqDefaults.cycleId ?? null}
        defaultTriageStatus={newReqDefaults.triageStatus ?? 'accepted'}
        onClose={() => {
          setNewReqOpen(false);
          setNewReqDefaults({});
        }}
        onCreate={handleCreateRequirement}
      />
      {activeReq && (
        <FixForwardBugModal
          open={bugModalOpen}
          parentReqId={activeReq.id}
          parentTitle={activeReq.title}
          onClose={() => setBugModalOpen(false)}
          onCreate={async (input) => {
            const bug = await window.relayApi.createFixForwardBug({
              parentRequirementId: activeReq.id,
              ...input,
            });
            setRequirements((prev) => [bug, ...prev.filter((r) => r.id !== bug.id)]);
            setActiveReqId(bug.id);
            setMainMode('room');
          }}
        />
      )}
      {pendingDispatch && (
        <div className="fixed bottom-6 right-5 z-50 w-[390px] animate-pop-in rounded-2xl bg-white/95 p-4 text-zinc-900 shadow-[0_18px_48px_rgba(124,58,237,0.2)] ring-1 ring-violet-200 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-violet-900">
              <span className="h-2 w-2 rounded-full bg-violet-500 animate-pulse" />
              收到本机任务移交 · {pendingDispatch.requirementId}
            </span>
            <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700">
              {pendingDispatch.suggestedWorkflow === 'code_build' ? '研发编码 (Dev)' : '方案起草 (Spec)'}
            </span>
          </div>
          <div className="mt-1.5 text-[12px] text-zinc-600">
            <span className="font-medium text-zinc-900">{pendingDispatch.fromActorName}</span> 移交了「
            {pendingDispatch.requirementTitle}」
          </div>
          <div className="mt-1.5 rounded-xl bg-zinc-50 px-3 py-2 text-[12px] text-zinc-700 ring-1 ring-black/[0.04]">
            {pendingDispatch.triggerText}
          </div>
          <div className="mt-1.5 text-[11px] text-zinc-400">
            已随单携带：{pendingDispatch.specMd ? `Living Spec + ${pendingDispatch.acChecklist.length} 条 AC` : '当前对话上下文'}
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            {pendingDispatch.hubRunId && (
              <button
                type="button"
                disabled={dispatchRunning}
                onClick={async () => {
                  setDispatchRunning(true);
                  try {
                    await window.relayApi.declineDispatchedTask(pendingDispatch);
                    setPendingDispatch(null);
                  } finally {
                    setDispatchRunning(false);
                  }
                }}
                className="rounded-xl px-3 py-1.5 text-[11.5px] font-medium text-rose-600 hover:bg-rose-50"
              >
                拒绝
              </button>
            )}
            <button
              type="button"
              disabled={dispatchRunning}
              onClick={() => setPendingDispatch(null)}
              className="rounded-xl px-3 py-1.5 text-[11.5px] font-medium text-zinc-500 hover:bg-zinc-100"
            >
              稍后处理
            </button>
            <button
              type="button"
              disabled={dispatchRunning}
              onClick={async () => {
                setDispatchRunning(true);
                try {
                  setActiveReqId(pendingDispatch.requirementId);
                  setMainMode('room');
                  await window.relayApi.executeDispatchedTask(pendingDispatch);
                  setPendingDispatch(null);
                } finally {
                  setDispatchRunning(false);
                }
              }}
              className="rounded-xl bg-violet-600 px-3.5 py-1.5 text-[11.5px] font-medium text-white shadow-xs transition hover:bg-violet-700 disabled:opacity-50"
            >
              {dispatchRunning ? '本机分身执行中...' : '在本机启动分身执行'}
            </button>
          </div>
        </div>
      )}
      {mentionToast && (
        <div className="fixed right-5 top-12 z-50 flex max-w-[360px] animate-pop-in items-start gap-3 rounded-2xl bg-zinc-900/95 px-4 py-3 text-white shadow-[0_14px_40px_rgba(0,0,0,0.28)] ring-1 ring-white/10 backdrop-blur-md">
          <span className="mt-0.5 flex h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold">
              有人在 {mentionToast.requirementId} 中 @ 了你
            </div>
            <div className="mt-0.5 truncate text-[11px] text-white/70">
              {mentionToast.requirementTitle}
            </div>
            <div className="mt-1 line-clamp-2 text-[12px] text-white/90">
              {mentionToast.previewText}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveReqId(mentionToast.requirementId);
                  setMainMode('room');
                  setUnreadReqIds((prev) => {
                    const next = new Set(prev);
                    next.delete(mentionToast.requirementId);
                    return next;
                  });
                  setMentionToast(null);
                }}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-900 transition hover:bg-zinc-100"
              >
                立即查看
              </button>
              <button
                type="button"
                onClick={() => setMentionToast(null)}
                className="rounded-lg px-2 py-1 text-[11px] text-white/60 hover:text-white"
              >
                忽略
              </button>
            </div>
          </div>
        </div>
      )}
      {updateModalOpen && updateState && (
        <div
          data-modal-backdrop="true"
          onClick={() => setUpdateModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[440px] overflow-hidden rounded-[22px] bg-white/95 p-5 shadow-[0_24px_60px_rgba(0,0,0,0.18)] ring-1 ring-black/[0.08]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-900 text-white">
                  <Download className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-[14px] font-semibold text-zinc-900">软件更新</h3>
                  <p className="text-[11px] text-zinc-500">
                    当前版本 v{updateState.currentVersion}
                    {updateState.latestVersion ? ` · 最新版本 v${updateState.latestVersion}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUpdateModalOpen(false)}
                className="rounded-lg px-2 py-1 text-[12px] text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                关闭
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {updateState.status === 'checking' && (
                <div className="flex items-center gap-2 rounded-xl bg-zinc-50 px-3.5 py-3 text-[12.5px] text-zinc-600">
                  <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
                  <span>正在检查 GitHub Releases 最新版本...</span>
                </div>
              )}

              {updateState.status === 'up_to_date' && (
                <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3.5 py-3 text-[12.5px] text-emerald-800">
                  当前已是最新版本（v{updateState.currentVersion}）。
                </div>
              )}

              {updateState.status === 'available' && (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-3 text-[12.5px] text-emerald-900">
                    发现新版本 <strong>v{updateState.latestVersion}</strong>。
                    {!updateState.assetName
                      ? '请在 GitHub 发布页查看适合本机的版本。'
                      : desktop.windows
                        ? '安装包将通过浏览器下载。请退出 Kite 后运行安装程序。'
                        : '请先保存工作，再开始更新。'}
                  </div>
                  {updateState.releaseNotes && (
                    <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl bg-zinc-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-zinc-700">
                      {updateState.releaseNotes}
                    </div>
                  )}
                </div>
              )}

              {(updateState.status === 'downloading' || updateState.status === 'installing') && (
                <div className="space-y-2 rounded-xl bg-zinc-50 px-3.5 py-3">
                  <div className="flex items-center justify-between text-[12px] text-zinc-700">
                    <span>
                      {updateState.status === 'installing'
                        ? '正在解压替换并重启 Kite...'
                        : `正在下载 ${updateState.assetName ?? '更新包'}...`}
                    </span>
                    <span className="tabular-nums font-medium">{updateState.progress}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-200">
                    <div
                      className="h-full rounded-full bg-zinc-900 transition-all duration-200"
                      style={{ width: `${updateState.progress}%` }}
                    />
                  </div>
                </div>
              )}

              {updateState.status === 'error' && (
                <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12px] text-rose-700">
                  {updateState.error || '检查更新失败'}
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => void window.relayApi.openReleasesPage()}
                className="text-[12px] text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline"
              >
                打开 GitHub Releases
              </button>
              <div className="flex items-center gap-2">
                {updateState.status !== 'downloading' && updateState.status !== 'installing' && (
                  <button
                    type="button"
                    onClick={() => void window.relayApi.checkForUpdates().then(setUpdateState)}
                    className="rounded-xl border border-zinc-200 px-3 py-1.5 text-[12px] font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    重新检查
                  </button>
                )}
                {updateState.status === 'available' && (
                  <button
                    type="button"
                    onClick={() => void window.relayApi.downloadAndInstallUpdate()}
                    className="rounded-xl bg-zinc-900 px-4 py-1.5 text-[12px] font-medium text-white shadow-xs transition hover:bg-zinc-800"
                  >
                    {updateState.assetName ? desktop.install : '查看发布页'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <HubAuthModal
        open={hubAuthOpen}
        status={hubStatus}
        onClose={() => setHubAuthOpen(false)}
        onConnected={async (next) => {
          setHubStatus(next);
          await reloadBootData();
        }}
        onDisconnected={async (next) => {
          setHubStatus(next);
          await reloadBootData();
        }}
      />
      <RolesManagerModal
        open={rolesOpen}
        actors={actors}
        onClose={() => setRolesOpen(false)}
        onCreate={async (input) => {
          await window.relayApi.createActor(input);
          await refreshActors();
        }}
        onUpdate={async (id, patch) => {
          await window.relayApi.updateActor(id, patch);
          await refreshActors();
        }}
        onDelete={async (id) => {
          await window.relayApi.deleteActor(id);
          await refreshActors();
        }}
      />

      {/* Global Cmd+K Command Palette — rendered last at z-[70] so it always floats above all modals & settings */}
      <CommandPalette
        open={cmdOpen}
        actors={actors}
        onClose={() => setCmdOpen(false)}
        projects={projects}
        requirements={requirements}
        activeReqId={activeReqId}
        onSelectRequirement={(reqId) => {
          setActiveReqId(reqId);
          setMainMode('room');
        }}
        onSelectProject={(projId) => {
          setSelectedProjectId(projId);
          setMainMode('board');
        }}
        onNewRequirement={() => setNewReqOpen(true)}
        onQuickCreateRequirement={(title) => {
          void handleQuickCreateLiteRequirement(title);
        }}
        onNewProject={() => {
          setEditingProject(null);
          setNewProjectOpen(true);
        }}
        onExportReport={() => {
          if (activeReqId) void window.relayApi.exportDeliveryReport(activeReqId);
        }}
        onOpenRoles={() => setRolesOpen(true)}
        onOpenInbox={() => setMainMode('inbox')}
        inboxCount={inboxItems.length}
        onOpenSettings={() => {
          setSettingsTab('general');
          setSettingsOpen(true);
        }}
      />
    </div>
  );
}
