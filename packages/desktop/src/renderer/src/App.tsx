import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Bug,
  FolderKanban,
  FolderOpen,
  LayoutGrid,
  Plus,
  Settings,
  Square,
  Users,
} from 'lucide-react';
import {
  cyclePriority,
  estimateContextBudget,
  STAGE_LABELS,
  WORKFLOW_TIER_LABELS,
  type Actor,
  type ActorPresenceInfo,
  type AgentRun,
  type AppSettings,
  type GitCheckpoint,
  type Message,
  type Milestone,
  type Project,
  type Requirement,
  type RequirementPriority,
  type RequirementSpec,
  type RequirementStage,
  type RuntimeEvent,
  type Subtask,
  type VerificationEvidence,
  type WorkflowLogEntry,
  type WorkItemKind,
  type Workspace,
} from '@relay-space/core/shared';
import { MessageItem } from './components/MessageCards';
import { SpecRightPanel } from './components/SpecRightPanel';
import { ProjectBoardView } from './components/ProjectBoardView';
import { CommandPalette } from './components/CommandPalette';
import {
  FixForwardBugModal,
  NewProjectModal,
  NewRequirementModal,
  RolesManagerModal,
  SettingsModal,
} from './components/Modals';
import { RoleAvatarBadge, SFSidebarRightIcon } from './components/SFIcons';
import kiteLogoPng from './assets/kite-logo.png';

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null); // null = All
  const [mainMode, setMainMode] = useState<'board' | 'room'>('board');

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
  // Size of the sections every run injects regardless of the dialogue budget (skills / memory /
  // MCP). Only the Node side can read `.kite/*`, so it comes from the last compiled run.
  const [pinnedChars, setPinnedChars] = useState(0);
  const [pinnedKnown, setPinnedKnown] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const [streamingText, setStreamingText] = useState<{ actorId: string; text: string } | null>(null);
  const [composerText, setComposerText] = useState('');

  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newReqOpen, setNewReqOpen] = useState(false);
  const [bugModalOpen, setBugModalOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const chatBottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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
  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  // Boot
  useEffect(() => {
    const boot = async () => {
      const [wsList, actorList, appSettings, presence] = await Promise.all([
        window.relayApi.listWorkspaces(),
        window.relayApi.listActors(),
        window.relayApi.getSettings(),
        window.relayApi.getActorsPresence(),
      ]);
      setWorkspaces(wsList);
      setActors(actorList);
      setSettings(appSettings);
      setPresenceList(presence);
      if (wsList.length > 0) {
        setActiveWorkspaceId(wsList[0].id);
      }
    };
    void boot();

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
      offFocus();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Load workspace projects, milestones & requirements
  useEffect(() => {
    if (!activeWorkspaceId) return;
    void Promise.all([
      window.relayApi.listProjects(activeWorkspaceId),
      window.relayApi.listMilestones(),
      window.relayApi.listRequirements(activeWorkspaceId),
    ]).then(([projList, msList, reqList]) => {
      setProjects(projList);
      setMilestones(msList);
      setRequirements(reqList);
    });
  }, [activeWorkspaceId]);

  const reloadDetail = async (reqId: string) => {
    const detail = await window.relayApi.getRequirementDetail(reqId);
    setSpecs(detail.specs);
    setMessages(detail.messages);
    setRuns(detail.runs);
    setActors(detail.actors);
    setSubtasks(detail.subtasks);
    setLogs(detail.logs);
    setEvidences(detail.evidences);
    setCheckpoints(detail.checkpoints);
  };

  const reloadContextBudget = async (reqId: string) => {
    const budget = await window.relayApi.getContextBudget(reqId);
    setPinnedChars(budget?.pinnedChars ?? 0);
    setPinnedKnown(budget !== null);
  };

  useEffect(() => {
    if (!activeReqId) {
      setSpecs([]);
      setMessages([]);
      setRuns([]);
      setSubtasks([]);
      setLogs([]);
      setEvidences([]);
      setCheckpoints([]);
      setPinnedChars(0);
      setPinnedKnown(false);
      return;
    }
    setStreamingText(null);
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
      } else if (event.type === 'text_delta' && event.requirementId === activeReqId) {
        setStreamingText((prev) =>
          prev && prev.actorId === event.actorId
            ? { actorId: event.actorId, text: prev.text + event.text }
            : { actorId: event.actorId, text: event.text }
        );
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
        // The budget is compiled at run start, so this is when the pinned size can change.
        void reloadContextBudget(activeReqId);
      } else if (event.type === 'run_finished' && event.run.requirementId === activeReqId) {
        setStreamingText(null);
        setRuns((prev) => prev.map((r) => (r.id === event.run.id ? event.run : r)));
        if (activeReqId) void reloadDetail(activeReqId);
      }
    });
    return unsubscribe;
  }, [activeReqId]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText?.text]);

  const handlePickWorkspace = async () => {
    const created = await window.relayApi.pickAndCreateWorkspace();
    if (created) {
      setWorkspaces((prev) => [created, ...prev]);
      setActiveWorkspaceId(created.id);
      setSelectedProjectId(null);
      setMainMode('board');
    }
  };

  const handleCreateProject = async (input: {
    name: string;
    description: string;
    targetDate: string | null;
  }) => {
    if (!activeWorkspaceId) return;
    const proj = await window.relayApi.createProject({
      workspaceId: activeWorkspaceId,
      ...input,
    });
    setProjects((prev) => [proj, ...prev]);
    setSelectedProjectId(proj.id);
    setMainMode('board');
  };

  const handleCreateRequirement = async (input: {
    title: string;
    kind: WorkItemKind;
    initialPrompt: string;
    projectId: string | null;
    milestoneId: string | null;
    priority: RequirementPriority;
    workflowTier: 'auto' | 'lite' | 'full';
    dueDate: string | null;
  }) => {
    if (!activeWorkspaceId) return;
    const req = await window.relayApi.createRequirement({
      workspaceId: activeWorkspaceId,
      ...input,
    });
    setRequirements((prev) => [req, ...prev.filter((r) => r.id !== req.id)]);
    setActiveReqId(req.id);
    setMainMode('room');
  };

  const handleUpdateRequirementMeta = async (
    reqId: string,
    patch: Partial<{
      projectId: string | null;
      priority: RequirementPriority;
      stage: RequirementStage;
    }>
  ) => {
    const updated = await window.relayApi.updateRequirementMeta(reqId, patch);
    setRequirements((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleSendMessage = async () => {
    if (!activeReqId || !composerText.trim()) return;
    const text = composerText.trim();
    setComposerText('');
    await window.relayApi.sendHumanMessage({ requirementId: activeReqId, content: text });
  };

  const insertMention = (actorName: string) => {
    setComposerText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}@${actorName} `);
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
  };

  const handleResolveGate = async (
    messageId: string,
    decision: 'approved' | 'rejected',
    feedback?: string
  ) => {
    if (!activeReqId) return;
    await window.relayApi.resolveGate({
      requirementId: activeReqId,
      messageId,
      decision,
      feedback,
    });
    await reloadDetail(activeReqId);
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

  return (
    <div className="flex h-screen text-[#1D1D1F]">
      {/* Left Sidebar — macOS Native Translucent Vibrancy */}
      <aside className="flex w-[252px] shrink-0 flex-col border-r border-black/[0.06] bg-white/25">
        {/* Traffic-light drag header with High-Fidelity Kite App Icon */}
        <div className="drag-region flex h-12 items-center justify-between pl-20 pr-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-[#1D1D1F]">
            <img
              src={kiteLogoPng}
              alt="Kite"
              className="h-5 w-5 rounded-[6px] shadow-[0_1px_3px_rgba(0,0,0,0.18)]"
            />
            <span>Kite</span>
          </div>
          <div className="no-drag flex items-center gap-1.5">
            <button
              onClick={() => setCmdOpen(true)}
              title="全局命令面板 (⌘K)"
              className="rounded-full bg-white/80 px-2 py-0.5 font-mono text-[10px] text-zinc-400 ring-1 ring-black/[0.05] transition hover:text-[#1D1D1F]"
            >
              ⌘K
            </button>
            <button
              onClick={() => setNewReqOpen(true)}
              title="新建需求"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-zinc-700 shadow-[0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.04] transition-all duration-150 hover:bg-[#1D1D1F] hover:text-white active:scale-95"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Workspace Picker */}
        <div className="px-3 pb-3">
          <div className="flex items-center gap-1.5 rounded-xl bg-white/85 px-2.5 py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] ring-1 ring-black/[0.06]">
            <select
              value={activeWorkspaceId}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[12px] font-medium text-[#1D1D1F] outline-none"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
            <button
              onClick={handlePickWorkspace}
              title="打开本地仓库"
              className="rounded-lg p-1 text-zinc-400 transition hover:bg-black/[0.05] hover:text-zinc-800 active:scale-95"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Sidebar Scroll Area: Projects + Recent Requirement Rooms */}
        <div className="flex-1 overflow-y-auto px-2.5 pb-4">
          {/* Projects Section */}
          <div className="mb-4">
            <div className="flex items-center justify-between px-2.5 pb-1.5">
              <span className="text-[11px] font-medium text-zinc-400">项目管理</span>
              <button
                onClick={() => setNewProjectOpen(true)}
                title="新建项目"
                className="rounded p-0.5 text-zinc-400 transition hover:bg-black/[0.06] hover:text-[#1D1D1F]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              <button
                onClick={() => {
                  setSelectedProjectId(null);
                  setMainMode('board');
                }}
                className={`flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-[12px] font-medium transition active:scale-[0.985] ${
                  mainMode === 'board' && selectedProjectId === null
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.04]'
                    : 'text-zinc-600 hover:bg-black/[0.04]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <LayoutGrid className="h-3.5 w-3.5 text-zinc-400" />
                  <span>全部需求</span>
                </span>
                <span className="text-[11px] text-zinc-400">{requirements.length}</span>
              </button>

              {projects.map((proj) => {
                const projReqs = requirements.filter((r) => r.projectId === proj.id);
                const done = projReqs.filter((r) => r.stage === 'done').length;
                const active = mainMode === 'board' && selectedProjectId === proj.id;
                return (
                  <button
                    key={proj.id}
                    onClick={() => {
                      setSelectedProjectId(proj.id);
                      setMainMode('board');
                    }}
                    className={`flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-[12px] font-medium transition active:scale-[0.985] ${
                      active
                        ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.04]'
                        : 'text-zinc-600 hover:bg-black/[0.04]'
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <FolderKanban className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate">{proj.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                      {done}/{projReqs.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent Requirement Rooms */}
          <div>
            <div className="px-2.5 pb-1.5 text-[11px] font-medium text-zinc-400">最近作战群</div>
            <div className="space-y-1">
              {requirements.slice(0, 12).map((req) => {
                const holder = req.batonActorId ? actorsById.get(req.batonActorId) : null;
                const selected = mainMode === 'room' && req.id === activeReqId;
                return (
                  <button
                    key={req.id}
                    onClick={() => {
                      setActiveReqId(req.id);
                      setMainMode('room');
                    }}
                    className={`w-full rounded-[12px] px-2.5 py-2 text-left transition-all duration-150 active:scale-[0.985] ${
                      selected
                        ? 'bg-white text-[#1D1D1F] shadow-[0_1px_4px_rgba(0,0,0,0.07)] ring-1 ring-black/[0.04]'
                        : 'text-zinc-600 hover:bg-black/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12px] font-medium">{req.title}</span>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          req.status === 'running'
                            ? 'animate-pulse bg-[#1D1D1F]'
                            : req.status === 'waiting_human'
                              ? 'bg-amber-500'
                              : req.stage === 'done'
                                ? 'bg-emerald-500'
                                : 'bg-zinc-300'
                        }`}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-400">
                      <span>{holder ? holder.name : '已完成'}</span>
                      <span>{STAGE_LABELS[req.stage]}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sidebar Footer */}
        <div className="flex items-center justify-between border-t border-black/[0.06] px-3 py-2.5">
          <button
            onClick={() => setRolesOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-medium text-zinc-600 transition hover:bg-black/[0.05] hover:text-[#1D1D1F] active:scale-95"
          >
            <Users className="h-3.5 w-3.5" />
            <span>自定义角色</span>
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] text-zinc-500 transition hover:bg-black/[0.05] hover:text-[#1D1D1F] active:scale-95"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>设置</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        {mainMode === 'board' ? (
          <ProjectBoardView
            workspaceId={activeWorkspaceId}
            project={activeProject}
            projects={projects}
            milestones={milestones}
            requirements={requirements}
            actors={actors}
            actorsById={actorsById}
            onOpenRequirement={(reqId) => {
              setActiveReqId(reqId);
              setMainMode('room');
            }}
            onNewRequirement={() => setNewReqOpen(true)}
            onCreateMilestone={async (input) => {
              const ms = await window.relayApi.createMilestone(input);
              setMilestones((prev) => [ms, ...prev]);
            }}
            onExportReleaseNotes={async (milestoneId) => {
              await window.relayApi.generateReleaseNotes(milestoneId);
            }}
            onGenerateStandup={() => window.relayApi.generateStandupSummary(activeWorkspaceId)}
            onUpdateRequirement={handleUpdateRequirementMeta}
          />
        ) : (
          <>
            {/* Minimal macOS Room Top Header */}
            <header className="drag-region flex h-12 shrink-0 items-center justify-between border-b border-black/[0.05] px-5">
              {activeReq ? (
                <div className="no-drag flex min-w-0 items-center gap-2.5">
                  <button
                    onClick={() => setMainMode('board')}
                    className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[11px] font-medium text-zinc-600 transition hover:bg-zinc-200/70 hover:text-[#1D1D1F] active:scale-95"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    <span>看板</span>
                  </button>
                  <h1 className="truncate text-[14px] font-semibold text-[#1D1D1F]">
                    {activeReq.title}
                  </h1>
                  <button
                    type="button"
                    title="点击切换优先级 (P0 / P1 / P2)"
                    onClick={async () => {
                      const next = cyclePriority(activeReq.priority);
                      await window.relayApi.updateRequirementMeta(activeReq.id, {
                        priority: next,
                      });
                      await reloadDetail(activeReq.id);
                    }}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase transition active:scale-95 ${
                      activeReq.priority === 'p0'
                        ? 'bg-rose-50 text-rose-600 hover:bg-rose-100'
                        : activeReq.priority === 'p1'
                          ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                          : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/80'
                    }`}
                  >
                    {activeReq.priority.toUpperCase()}
                  </button>
                  <span className="rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-[11px] font-medium text-zinc-600">
                    {STAGE_LABELS[activeReq.stage]}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      activeReq.workflowTier === 'lite'
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {WORKFLOW_TIER_LABELS[activeReq.workflowTier]}
                  </span>
                  {activeReq.workflowTier === 'lite' && activeReq.stage !== 'done' && (
                    <button
                      onClick={async () => {
                        await window.relayApi.upgradeToFullWorkflow(activeReq.id);
                        await reloadDetail(activeReq.id);
                      }}
                      className="rounded-full border border-black/10 px-2 py-0.5 text-[10px] font-medium text-zinc-600 transition hover:bg-[#1D1D1F] hover:text-white"
                    >
                      升级全流程
                    </button>
                  )}
                  {activeReq.kind !== 'bug' && (
                    <button
                      onClick={() => setBugModalOpen(true)}
                      title="上线后发现缺陷，拉起修复前滚热修单"
                      className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-medium text-rose-600 transition hover:bg-rose-100 active:scale-95"
                    >
                      <Bug className="h-3 w-3" />
                      <span>报线上 Bug</span>
                    </button>
                  )}
                  {batonActor && (
                    <span className="text-[12px] text-zinc-400">
                      · 当前由 <strong className="font-medium text-zinc-700">{batonActor.name}</strong> 跟进
                    </span>
                  )}
                </div>
              ) : (
                <div />
              )}

              <div className="no-drag flex items-center gap-2">
                <button
                  onClick={() => setRolesOpen(true)}
                  title="查看或自定义群成员角色"
                  className="flex items-center -space-x-1 rounded-full px-1.5 py-1 transition hover:bg-[#F5F5F7] active:scale-95"
                >
                  {agentActors.slice(0, 5).map((a) => (
                    <span key={a.id} title={a.name} className="rounded-lg ring-2 ring-white">
                      <RoleAvatarBadge avatar={a.avatar} roleKey={a.roleKey} size="xs" />
                    </span>
                  ))}
                  <span className="ml-1.5 flex h-5 w-5 items-center justify-center rounded-md bg-[#1D1D1F] text-[11px] text-white">
                    +
                  </span>
                </button>

                {activeReq && (
                  <button
                    onClick={() => setRightPanelOpen(!rightPanelOpen)}
                    title={rightPanelOpen ? '收起需求文档' : '展开需求文档'}
                    className={`rounded-lg p-1.5 transition active:scale-95 ${
                      rightPanelOpen
                        ? 'bg-[#F5F5F7] text-[#1D1D1F]'
                        : 'text-zinc-400 hover:bg-[#F5F5F7] hover:text-zinc-700'
                    }`}
                  >
                    <SFSidebarRightIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
            </header>

            {/* Body: Center Chat + Right Spec/Subtasks Drawer */}
            <div className="flex min-h-0 flex-1">
              <main className="relative flex min-w-0 flex-1 flex-col bg-white">
                {activeReq ? (
                  <>
                    <div className="flex-1 overflow-y-auto px-8 py-5">
                      <div className="mx-auto max-w-2xl">
                        {messages.map((msg) => (
                          <MessageItem
                            key={msg.id}
                            message={msg}
                            actor={actorsById.get(msg.actorId)}
                            onSubmitClarification={handleSubmitClarification}
                            onResolveGate={handleResolveGate}
                            onPromoteToAc={async (msgId) => {
                              await window.relayApi.promoteMessageToAc(activeReq.id, msgId);
                              await reloadDetail(activeReq.id);
                            }}
                            onPromoteToMemory={async (msgId) => {
                              await window.relayApi.promoteMessageToMemory(activeReq.id, msgId);
                              await reloadDetail(activeReq.id);
                            }}
                          />
                        ))}

                        {streamingText && (
                          <div className="my-4 flex items-start gap-3">
                            <RoleAvatarBadge
                              avatar={actorsById.get(streamingText.actorId)?.avatar}
                              roleKey={actorsById.get(streamingText.actorId)?.roleKey}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="mb-1 flex items-center gap-2">
                                <span className="text-[13px] font-semibold text-[#1D1D1F]">
                                  {actorsById.get(streamingText.actorId)?.name}
                                </span>
                                <span className="animate-pulse text-[11px] text-zinc-400">
                                  正在思考...
                                </span>
                              </div>
                              <div className="whitespace-pre-wrap text-[14px] leading-[1.65] text-zinc-700">
                                {streamingText.text}
                              </div>
                            </div>
                          </div>
                        )}
                        <div ref={chatBottomRef} />
                      </div>
                    </div>

                    {/* Bottom Composer with Always-Visible Muse Quick-Mention Bar */}
                    <div className="px-8 pb-5 pt-2">
                      <div className="mx-auto max-w-2xl">
                        <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                          <span className="mr-0.5 text-[11px] font-medium text-zinc-400">
                            呼唤成员：
                          </span>
                          {agentActors.map((a) => {
                            const pres = presenceById.get(a.id);
                            const dotColor =
                              pres?.presence === 'online'
                                ? 'bg-emerald-500'
                                : pres?.presence === 'busy'
                                  ? 'bg-amber-500 animate-pulse'
                                  : 'bg-zinc-300';
                            return (
                              <button
                                key={a.id}
                                type="button"
                                title={pres?.reason ?? '在线'}
                                onClick={() => insertMention(a.name)}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] py-1 pl-1.5 pr-2.5 text-[12px] font-medium text-zinc-700 ring-1 ring-black/[0.04] transition-all duration-150 hover:bg-zinc-200/75 hover:text-[#1D1D1F] active:scale-[0.97]"
                              >
                                <span className="relative inline-flex">
                                  <RoleAvatarBadge avatar={a.avatar} roleKey={a.roleKey} size="xs" />
                                  <span
                                    className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-white ${dotColor}`}
                                  />
                                </span>
                                <span>@{a.name}</span>
                                {a.kind !== 'agent' && (
                                  <span className="rounded-full bg-white px-1.5 text-[9px] text-zinc-500">
                                    {pres?.presence === 'online' ? '真人·在线' : '真人·离线'}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => setRolesOpen(true)}
                            className="inline-flex items-center gap-1 rounded-full border border-dashed border-black/15 px-2.5 py-1 text-[11px] font-medium text-zinc-500 transition hover:border-black/30 hover:text-[#1D1D1F] active:scale-95"
                          >
                            <Plus className="h-3 w-3" />
                            <span>自定义</span>
                          </button>
                        </div>

                        <div className="flex items-end gap-2 rounded-[20px] bg-white p-2.5 shadow-[0_2px_10px_rgba(0,0,0,0.04),0_8px_28px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.08] transition focus-within:ring-black/20">
                          <textarea
                            ref={textareaRef}
                            rows={2}
                            value={composerText}
                            onChange={(e) => setComposerText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleSendMessage();
                              }
                            }}
                            placeholder="输入消息，或点上方成员直接呼唤接力（支持同时 @多位成员并行）..."
                            className="max-h-36 flex-1 resize-none bg-transparent px-2.5 py-1 text-[14px] text-[#1D1D1F] outline-none placeholder:text-zinc-400"
                          />

                          <div className="flex items-center gap-2 pb-0.5 pr-0.5">
                            {(() => {
                              const budget = estimateContextBudget(
                                specs[0] ?? null,
                                messages,
                                undefined,
                                undefined,
                                pinnedChars
                              );
                              const pct = Math.round(budget.usageRatio * 100);
                              const dotClass =
                                budget.level === 'compact_recommended'
                                  ? 'bg-rose-500'
                                  : budget.level === 'caution'
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500';
                              const pinnedNote = pinnedKnown
                                ? `固定注入段落（技能库 / 经验账本 / MCP 清单）${budget.pinnedChars} 字符，取自最近一次 Agent 运行。`
                                : '该需求尚未运行过，固定注入段落（技能库 / 经验账本 / MCP 清单）暂无数据，暂按 0 计。';
                              return (
                                <span
                                  title={`Living Spec ${budget.specChars} 字符 · 实际送入模型的群聊 ${budget.historyChars} 字符 · 预算 ${budget.maxBudgetChars} 字符（超出阈值时 ContextCompiler 会自动折叠旧消息）。${pinnedNote}`}
                                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1.5 text-[11px] text-zinc-400"
                                >
                                  <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                                  <span>{pct}%</span>
                                </span>
                              );
                            })()}
                            {activeReq.status === 'running' && (
                              <button
                                type="button"
                                onClick={() => void window.relayApi.interruptRun(activeReq.id)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-3 py-1.5 text-[12px] font-medium text-zinc-700 transition hover:bg-zinc-200/80 active:scale-95"
                              >
                                <Square className="h-3 w-3 fill-current" />
                                <span>暂停</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleSendMessage()}
                              disabled={!composerText.trim()}
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1D1D1F] text-white transition-all duration-150 hover:bg-zinc-800 active:scale-95 disabled:opacity-25"
                            >
                              <ArrowUp className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                    <button
                      onClick={() => setMainMode('board')}
                      className="rounded-full bg-[#1D1D1F] px-5 py-2 text-[12px] font-medium text-white"
                    >
                      返回项目看板
                    </button>
                  </div>
                )}
              </main>

              {activeReq && rightPanelOpen && (
                <SpecRightPanel
                  requirement={activeReq}
                  specs={specs}
                  runs={runs}
                  subtasks={subtasks}
                  logs={logs}
                  evidences={evidences}
                  checkpoints={checkpoints}
                  actorsById={actorsById}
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
                  onRollbackWorktree={() => window.relayApi.rollbackWorktree(activeReq.id)}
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
                  onSyncPrComments={async () => {
                    const res = await window.relayApi.syncPrComments(activeReq.id);
                    await reloadDetail(activeReq.id);
                    return res;
                  }}
                  onExportSpec={() => window.relayApi.exportSpecMarkdown(activeReq.id)}
                  onExportReport={() => window.relayApi.exportDeliveryReport(activeReq.id)}
                  onFetchDiff={() => window.relayApi.getWorktreeDiff(activeReq.id)}
                />
              )}
            </div>
          </>
        )}
      </div>

      {/* Global Cmd+K Command Palette */}
      <CommandPalette
        open={cmdOpen}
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
        onNewProject={() => setNewProjectOpen(true)}
        onExportReport={() => {
          if (activeReqId) void window.relayApi.exportDeliveryReport(activeReqId);
        }}
        onOpenRoles={() => setRolesOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Modals */}
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={handleCreateProject}
      />
      <NewRequirementModal
        open={newReqOpen}
        projects={projects}
        milestones={milestones}
        defaultProjectId={selectedProjectId}
        onClose={() => setNewReqOpen(false)}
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
      {settings && (
        <SettingsModal
          open={settingsOpen}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSave={async (patch) => {
            const updated = await window.relayApi.saveSettings(patch);
            setSettings(updated);
          }}
        />
      )}
    </div>
  );
}
