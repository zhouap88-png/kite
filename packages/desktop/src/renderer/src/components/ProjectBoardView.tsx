import React, { useMemo, useRef, useState } from 'react';
import '../utils/ime';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bug,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Coins,
  Compass,
  Download,
  Flag,
  FolderPlus,
  Inbox,
  Layers,
  Play,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Target,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  focusGroupOf,
  isActiveWorkItem,
  isOpenBug,
  STAGE_LABELS,
  STAGE_ORDER,
  type Actor,
  type Cycle,
  type CycleStatus,
  type FocusGroupKey,
  type Milestone,
  type Project,
  type ProjectHealth,
  type Requirement,
  type RequirementPriority,
  type RequirementStage,
  type StandupSummary,
  type TriageStatus,
  type WorkItemKind,
} from '@relay-space/core/shared';
import { RoleAvatarBadge } from './SFIcons';
import {
  PriorityPill,
  SegmentedControl,
  SpotlightDiv,
  StagePill,
  StatusDot,
  type StatusTone,
} from './ui';
import { PlaygroundWelcome } from './PlaygroundWelcome';
import { MarkdownView } from './MarkdownView';

export interface ProjectBoardViewProps {
  workspaceId: string;
  project: Project | null;
  projects: Project[];
  cycles?: Cycle[];
  milestones: Milestone[];
  requirements: Requirement[];
  actors: Actor[];
  actorsById: Map<string, Actor>;
  onSelectProject?: (projectId: string | null) => void;
  onNewProject?: () => void;
  onChooseRepository?: () => void;
  onEditProject?: (project: Project) => void;
  onUpdateProject?: (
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
  ) => Promise<void>;
  onOpenRequirement: (reqId: string) => void;
  onNewRequirement: (defaults?: { cycleId?: string | null; triageStatus?: TriageStatus }) => void;
  onQuickCaptureTriage?: (input: {
    title: string;
    kind: WorkItemKind;
    projectId: string | null;
  }) => Promise<void>;
  onCreateCycle?: (input: {
    projectId: string | null;
    name: string;
    goal: string;
    startDate: string | null;
    endDate: string | null;
    status: CycleStatus;
  }) => Promise<void>;
  onUpdateCycle?: (
    cycleId: string,
    patch: Partial<{
      name: string;
      goal: string;
      startDate: string | null;
      endDate: string | null;
      status: CycleStatus;
    }>
  ) => Promise<void>;
  onDeleteCycle?: (cycleId: string) => Promise<void>;
  onCreateMilestone: (input: {
    projectId: string;
    name: string;
    targetDate: string | null;
  }) => Promise<void>;
  onExportReleaseNotes: (milestoneId: string) => Promise<void>;
  onGenerateStandup: () => Promise<StandupSummary>;
  onUpdateRequirement: (
    reqId: string,
    patch: Partial<{
      projectId: string | null;
      milestoneId: string | null;
      cycleId: string | null;
      priority: RequirementPriority;
      estimatePoints: number | null;
      triageStatus: TriageStatus;
      blockedByIds: string[];
      dueDate: string | null;
      stage: RequirementStage;
      batonActorId: string | null;
    }>
  ) => Promise<void>;
}

const KIND_BADGE: Record<WorkItemKind, { label: string; cls: string }> = {
  feature: { label: '需求', cls: 'bg-inset text-zinc-600' },
  bug: { label: '缺陷', cls: 'bg-danger-soft text-danger' },
  chore: { label: '优化', cls: 'bg-info-soft text-info' },
  chat: { label: '对话', cls: 'bg-inset text-zinc-500' },
};

const HEALTH_META: Record<
  ProjectHealth,
  { label: string; cls: string; dot: string; next: ProjectHealth }
> = {
  on_track: {
    label: '正常推进',
    cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/70',
    dot: 'bg-emerald-500',
    next: 'at_risk',
  },
  at_risk: {
    label: '存在风险',
    cls: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/70',
    dot: 'bg-amber-500',
    next: 'off_track',
  },
  off_track: {
    label: '延期阻塞',
    cls: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/70',
    dot: 'bg-rose-500',
    next: 'on_track',
  },
};

const VIEW_KEYS = ['focus', 'table', 'kanban', 'triage', 'cycles', 'roadmap'] as const;
type ViewMode = (typeof VIEW_KEYS)[number];

type TableGroupBy = 'stage' | 'priority' | 'owner' | 'cycle' | 'none';

function formatUsd(val: number | undefined | null): string {
  const n = Number(val ?? 0);
  if (n <= 0) return '$0.00';
  if (n < 0.01) return `<$0.01`;
  return `$${n.toFixed(2)}`;
}

function daysUntil(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T23:59:59`).getTime();
  if (!Number.isFinite(target)) return null;
  return Math.ceil((target - Date.now()) / 86_400_000);
}

export const ProjectBoardView: React.FC<ProjectBoardViewProps> = ({
  project,
  projects,
  cycles = [],
  milestones,
  requirements,
  actors,
  actorsById,
  onSelectProject,
  onNewProject,
  onChooseRepository,
  onEditProject,
  onUpdateProject,
  onOpenRequirement,
  onNewRequirement,
  onQuickCaptureTriage,
  onCreateCycle,
  onUpdateCycle,
  onDeleteCycle,
  onCreateMilestone,
  onExportReleaseNotes,
  onGenerateStandup,
  onUpdateRequirement,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('focus');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | WorkItemKind>('all');
  const [cycleFilter, setCycleFilter] = useState<string>('all');
  const [tableGroupBy, setTableGroupBy] = useState<TableGroupBy>('stage');
  const [draggedReqId, setDraggedReqId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<RequirementStage | null>(null);
  const lastDragEndedAtRef = useRef(0);

  // Quick intake capture
  const [triageTitle, setTriageTitle] = useState('');
  const [triageKind, setTriageKind] = useState<WorkItemKind>('feature');
  const [capturingTriage, setCapturingTriage] = useState(false);

  // Cycle creator
  const [cycName, setCycName] = useState('');
  const [cycGoal, setCycGoal] = useState('');
  const [cycStart, setCycStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [cycEnd, setCycEnd] = useState(() =>
    new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
  );

  // Blocker editor in table view
  const [editingBlockerReqId, setEditingBlockerReqId] = useState<string | null>(null);

  // Milestone quick creator
  const [msName, setMsName] = useState('');
  const [msDate, setMsDate] = useState('');
  const [standup, setStandup] = useState<StandupSummary | null>(null);
  const [loadingStandup, setLoadingStandup] = useState(false);

  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const cyclesById = useMemo(() => new Map(cycles.map((c) => [c.id, c])), [cycles]);
  const reqsById = useMemo(() => new Map(requirements.map((r) => [r.id, r])), [requirements]);

  const scopedAll = useMemo(
    () => requirements.filter((r) => !project || r.projectId === project.id),
    [requirements, project]
  );

  const triageItems = useMemo(
    () =>
      scopedAll.filter(
        (r) => r.triageStatus === 'triage' && r.stage !== 'archived' && r.stage !== 'done'
      ),
    [scopedAll]
  );

  // Active delivery board excludes unscreened triage & declined items
  const scopedAccepted = useMemo(
    () =>
      scopedAll.filter(
        (r) => r.triageStatus !== 'triage' && r.triageStatus !== 'declined'
      ),
    [scopedAll]
  );

  const filtered = useMemo(() => {
    return scopedAccepted.filter((r) => {
      if (kindFilter !== 'all' && r.kind !== kindFilter) return false;
      if (cycleFilter !== 'all') {
        if (cycleFilter === 'none' && r.cycleId) return false;
        if (cycleFilter !== 'none' && r.cycleId !== cycleFilter) return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!r.title.toLowerCase().includes(q) && !r.id.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [scopedAccepted, kindFilter, cycleFilter, search]);

  const activeItems = useMemo(
    () => scopedAccepted.filter((r) => r.stage !== 'archived'),
    [scopedAccepted]
  );
  const totalCount = activeItems.length;
  const doneCount = activeItems.filter((r) => r.stage === 'done').length;
  const openBugsCount = activeItems.filter(isOpenBug).length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const totalPoints = useMemo(
    () => activeItems.reduce((sum, r) => sum + (r.estimatePoints ?? 0), 0),
    [activeItems]
  );
  const donePoints = useMemo(
    () =>
      activeItems
        .filter((r) => r.stage === 'done')
        .reduce((sum, r) => sum + (r.estimatePoints ?? 0), 0),
    [activeItems]
  );

  const visibleCycles = useMemo(
    () => cycles.filter((c) => !project || !c.projectId || c.projectId === project.id),
    [cycles, project]
  );
  const activeCycle = useMemo(
    () => visibleCycles.find((c) => c.status === 'active') ?? null,
    [visibleCycles]
  );

  const visibleMilestones = useMemo(
    () => milestones.filter((m) => !project || m.projectId === project.id),
    [milestones, project]
  );

  const totalSpentUsd = useMemo(() => {
    if (project) return project.spentUsd ?? 0;
    return projects.reduce((s, p) => s + (p.spentUsd ?? 0), 0);
  }, [project, projects]);

  const unresolvedBlockersOf = (req: Requirement): Requirement[] => {
    const ids = req.blockedByIds ?? [];
    if (ids.length === 0) return [];
    return ids
      .map((id) => reqsById.get(id))
      .filter((b): b is Requirement => Boolean(b && b.stage !== 'done' && b.stage !== 'archived'));
  };

  const focusGroups = useMemo(() => {
    const inGroup = (key: FocusGroupKey) => filtered.filter((r) => focusGroupOf(r) === key);
    return [
      {
        key: 'human',
        title: '等你拍板 · 球在你手里',
        tone: 'waiting' as StatusTone,
        items: inGroup('human'),
      },
      {
        key: 'agent',
        title: 'Agent 正在推进',
        tone: 'running' as StatusTone,
        items: inGroup('agent'),
      },
      {
        key: 'bugs',
        title: '待修复线上缺陷',
        tone: 'bug' as StatusTone,
        items: inGroup('bugs'),
      },
      {
        key: 'flow',
        title: '推进中 / 待继续',
        tone: 'idle' as StatusTone,
        items: inGroup('flow'),
      },
      {
        key: 'done',
        title: '已交付',
        tone: 'done' as StatusTone,
        items: inGroup('done'),
      },
    ];
  }, [filtered]);

  const tableGroups = useMemo(() => {
    const activeFiltered = filtered.filter((r) => r.stage !== 'archived');
    if (tableGroupBy === 'none') {
      return [{ key: 'all', label: `全部工作项 (${activeFiltered.length})`, items: activeFiltered }];
    }
    if (tableGroupBy === 'stage') {
      return STAGE_ORDER.map((st) => ({
        key: st,
        label: STAGE_LABELS[st],
        items: activeFiltered.filter((r) => r.stage === st),
      })).filter((g) => g.items.length > 0);
    }
    if (tableGroupBy === 'priority') {
      return (
        [
          { key: 'p0', label: 'P0 紧急阻断' },
          { key: 'p1', label: 'P1 核心优先' },
          { key: 'p2', label: 'P2 常规排期' },
        ] as const
      )
        .map((p) => ({
          key: p.key,
          label: p.label,
          items: activeFiltered.filter((r) => r.priority === p.key),
        }))
        .filter((g) => g.items.length > 0);
    }
    if (tableGroupBy === 'cycle') {
      const groups = visibleCycles.map((c) => ({
        key: c.id,
        label: `${c.status === 'active' ? '⚡ ' : ''}${c.name}`,
        items: activeFiltered.filter((r) => r.cycleId === c.id),
      }));
      const unscheduled = activeFiltered.filter((r) => !r.cycleId);
      if (unscheduled.length > 0) {
        groups.push({ key: 'backlog', label: '待排期 Backlog', items: unscheduled });
      }
      return groups.filter((g) => g.items.length > 0);
    }
    // owner
    const byOwner = new Map<string, Requirement[]>();
    for (const r of activeFiltered) {
      const k = r.batonActorId ?? '__none__';
      const arr = byOwner.get(k) ?? [];
      arr.push(r);
      byOwner.set(k, arr);
    }
    return Array.from(byOwner.entries()).map(([actorId, items]) => ({
      key: actorId,
      label:
        actorId === '__none__'
          ? '已归档 / 无持棒人'
          : (actorsById.get(actorId)?.name ?? actorId),
      items,
    }));
  }, [filtered, tableGroupBy, visibleCycles, actorsById]);

  const workload = useMemo(() => {
    const roleActors = actors.filter((a) => a.id !== 'actor_human_local');
    return roleActors.map((a) => {
      const assigned = scopedAccepted.filter((r) => r.batonActorId === a.id && isActiveWorkItem(r));
      const pts = assigned.reduce((s, r) => s + (r.estimatePoints ?? 0), 0);
      return { actor: a, count: assigned.length, points: pts, items: assigned };
    });
  }, [actors, scopedAccepted]);

  const cyclePriorityClick = async (req: Requirement, e: React.MouseEvent) => {
    e.stopPropagation();
    const order: RequirementPriority[] = ['p0', 'p1', 'p2'];
    const next = order[(order.indexOf(req.priority) + 1) % order.length];
    await onUpdateRequirement(req.id, { priority: next });
  };

  const handleQuickTriageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!triageTitle.trim() || !onQuickCaptureTriage) return;
    setCapturingTriage(true);
    try {
      await onQuickCaptureTriage({
        title: triageTitle.trim(),
        kind: triageKind,
        projectId: project?.id ?? null,
      });
      setTriageTitle('');
    } finally {
      setCapturingTriage(false);
    }
  };

  const handleAddCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cycName.trim() || !onCreateCycle) return;
    const hasActive = visibleCycles.some((c) => c.status === 'active');
    await onCreateCycle({
      projectId: project?.id ?? null,
      name: cycName.trim(),
      goal: cycGoal.trim(),
      startDate: cycStart || null,
      endDate: cycEnd || null,
      status: hasActive ? 'upcoming' : 'active',
    });
    setCycName('');
    setCycGoal('');
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = project?.id ?? projects[0]?.id;
    if (!msName.trim() || !targetProjectId) return;
    await onCreateMilestone({
      projectId: targetProjectId,
      name: msName.trim(),
      targetDate: msDate || null,
    });
    setMsName('');
    setMsDate('');
  };

  const welcome = onChooseRepository && !project && projects.length === 0 && requirements.length === 0 &&
    viewMode === 'focus' && !search.trim() && kindFilter === 'all';
  const projectHealth = project?.health ?? 'on_track';
  const healthInfo = HEALTH_META[projectHealth] ?? HEALTH_META.on_track;
  const projectLead = project?.leadActorId ? actorsById.get(project.leadActorId) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Top Governance Header */}
      <div className="border-b border-black/[0.05] bg-white px-8 py-5">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {project?.keyPrefix && (
                  <span className="rounded-lg bg-zinc-900 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-white">
                    {project.keyPrefix}
                  </span>
                )}
                <h1 className="truncate text-[20px] font-semibold tracking-tight text-ink">
                  {project ? project.name : welcome ? '欢迎使用 Kite' : '研发项目集与工程台账'}
                </h1>

                {project && (
                  <button
                    type="button"
                    title="点击切换项目健康度"
                    onClick={() => {
                      if (onUpdateProject) {
                        void onUpdateProject(project.id, { health: healthInfo.next });
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition hover:opacity-85 ${healthInfo.cls}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${healthInfo.dot}`} />
                    <span>{healthInfo.label}</span>
                  </button>
                )}

                {projectLead && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-inset px-2.5 py-0.5 text-[11px] text-zinc-600">
                    <RoleAvatarBadge
                      avatar={projectLead.avatar}
                      roleKey={projectLead.roleKey}
                      size="xs"
                    />
                    <span>负责人: {projectLead.name}</span>
                  </span>
                )}

                {project && (project.startDate || project.targetDate) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-inset px-2.5 py-0.5 text-[11px] text-zinc-500">
                    <Calendar className="h-3 w-3" />
                    <span>
                      {project.startDate ? `${project.startDate} → ` : ''}
                      {project.targetDate ?? '持续迭代'}
                    </span>
                  </span>
                )}

                {activeCycle && (
                  <button
                    type="button"
                    onClick={() => setViewMode('cycles')}
                    className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-inset ring-violet-200/60 transition hover:bg-violet-100"
                  >
                    <Zap className="h-3 w-3" />
                    <span>当前冲刺: {activeCycle.name}</span>
                  </button>
                )}

                {openBugsCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-medium text-danger">
                    <Bug className="h-3 w-3" />
                    {openBugsCount} 个未闭环缺陷
                  </span>
                )}
              </div>

              {project ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[12.5px] text-zinc-500">
                  {project.description && <span>{project.description}</span>}
                  {project.goalMd && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50/70 px-2 py-0.5 text-[11px] text-amber-800 ring-1 ring-inset ring-amber-200/60">
                      <Target className="h-3 w-3" />
                      <span className="max-w-md truncate">北极星已对齐 Agent：{project.goalMd}</span>
                    </span>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-[12.5px] text-zinc-400">
                  {welcome
                    ? '在本机使用 Claude Code、Codex 或你配置的模型。'
                    : '融合项目集治理（Portfolio）、需求分诊池（Intake）、周期冲刺（Cycles）与人机接力台账'}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {/* Completion + Points + AI Spend Pill */}
              <div className="hidden items-center gap-3 rounded-full bg-inset px-3.5 py-1.5 text-[11px] text-zinc-500 sm:flex">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-black/[0.08]">
                    <div
                      className="h-full rounded-full bg-ink transition-all duration-500 ease-spring"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <span className="font-semibold tabular-nums text-ink">
                    {doneCount}/{totalCount}
                  </span>
                </div>
                {totalPoints > 0 && (
                  <>
                    <span className="text-zinc-300">|</span>
                    <span className="tabular-nums">
                      {donePoints}/{totalPoints} pts
                    </span>
                  </>
                )}
                {(totalSpentUsd > 0 || (project?.budgetUsd ?? 0) > 0) && (
                  <>
                    <span className="text-zinc-300">|</span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                        project?.budgetUsd && totalSpentUsd > project.budgetUsd
                          ? 'font-semibold text-rose-600'
                          : 'text-zinc-600'
                      }`}
                    >
                      <Coins className="h-3 w-3" />
                      {formatUsd(totalSpentUsd)}
                      {project?.budgetUsd ? ` / $${project.budgetUsd}` : ''}
                    </span>
                  </>
                )}
              </div>

              {project && onEditProject && (
                <button
                  type="button"
                  onClick={() => onEditProject(project)}
                  title="项目治理设置"
                  className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>项目设置</span>
                </button>
              )}

              {!project && onNewProject && (
                <button
                  type="button"
                  onClick={onNewProject}
                  className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>新建项目</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onNewRequirement({
                    cycleId: activeCycle?.id ?? null,
                    triageStatus: viewMode === 'triage' ? 'triage' : 'accepted',
                  })
                }
                className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建工作项</span>
              </button>
            </div>
          </div>

          {/* 6-View Systematic PM Switcher + Filters */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              options={[
                { key: 'focus' as ViewMode, label: '聚焦视图' },
                { key: 'table' as ViewMode, label: '列表台账' },
                { key: 'kanban' as ViewMode, label: '阶段看板' },
                {
                  key: 'triage' as ViewMode,
                  label: triageItems.length > 0 ? `分诊池 (${triageItems.length})` : '分诊池',
                },
                {
                  key: 'cycles' as ViewMode,
                  label: visibleCycles.length > 0 ? `迭代 (${visibleCycles.length})` : '迭代冲刺',
                },
                { key: 'roadmap' as ViewMode, label: '路线图与站会' },
              ]}
              value={viewMode}
              onChange={setViewMode}
              textClass="text-[11.5px]"
              className="w-full max-w-[560px]"
            />

            {(viewMode === 'focus' || viewMode === 'table' || viewMode === 'kanban') && (
              <div className="flex animate-fade-in flex-wrap items-center gap-2">
                {viewMode === 'table' && (
                  <select
                    value={tableGroupBy}
                    onChange={(e) => setTableGroupBy(e.target.value as TableGroupBy)}
                    className="rounded-full bg-inset px-3 py-1.5 text-[11px] font-medium text-zinc-600 outline-none ring-1 ring-inset ring-black/[0.04]"
                  >
                    <option value="stage">分组：按阶段</option>
                    <option value="priority">分组：按优先级</option>
                    <option value="cycle">分组：按迭代冲刺</option>
                    <option value="owner">分组：按持棒人</option>
                    <option value="none">不分组</option>
                  </select>
                )}

                {visibleCycles.length > 0 && (
                  <select
                    value={cycleFilter}
                    onChange={(e) => setCycleFilter(e.target.value)}
                    className="rounded-full bg-inset px-3 py-1.5 text-[11px] font-medium text-zinc-600 outline-none ring-1 ring-inset ring-black/[0.04]"
                  >
                    <option value="all">全部迭代</option>
                    {visibleCycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.status === 'active' ? '⚡ ' : ''}
                        {c.name}
                      </option>
                    ))}
                    <option value="none">未排入迭代</option>
                  </select>
                )}

                <div className="flex items-center gap-1 rounded-full bg-inset p-0.5 text-[11px]">
                  {(
                    [
                      { k: 'all', l: '全部' },
                      { k: 'feature', l: '需求' },
                      { k: 'bug', l: '缺陷' },
                      { k: 'chore', l: '优化' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.k}
                      type="button"
                      onClick={() => setKindFilter(item.k)}
                      className={`rounded-full px-2.5 py-1 font-medium transition-all duration-200 ease-spring active:scale-95 ${
                        kindFilter === item.k
                          ? 'bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.1)]'
                          : 'text-zinc-500 hover:text-zinc-800'
                      }`}
                    >
                      {item.l}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 rounded-full bg-inset px-3 py-1.5 ring-1 ring-inset ring-black/[0.04] transition-shadow duration-200 focus-within:bg-white focus-within:shadow-[0_1px_4px_rgba(0,0,0,0.08)]">
                  <Search className="h-3.5 w-3.5 text-zinc-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="搜索编号或标题..."
                    className="w-32 bg-transparent text-[12px] text-ink outline-none placeholder:text-zinc-400"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* View 1: Focus + Project Portfolio Overview */}
      {viewMode === 'focus' && (
        <div key="focus" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-6xl space-y-6">
            {/* Project Portfolio Cards when viewing Workspace Root */}
            {!project && !welcome && (
              <section>
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <Compass className="h-3.5 w-3.5 text-zinc-500" />
                    <h2 className="text-[12px] font-semibold text-zinc-600">
                      项目集总览 (Portfolio)
                    </h2>
                    <span className="text-[11px] tabular-nums text-zinc-400">{projects.length}</span>
                  </div>
                  {onNewProject && (
                    <button
                      type="button"
                      onClick={onNewProject}
                      className="text-[11.5px] font-medium text-zinc-500 transition hover:text-ink"
                    >
                      + 创建新项目
                    </button>
                  )}
                </div>

                {projects.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-dashed border-black/[0.09] bg-white/80 px-5 py-4">
                    <div>
                      <div className="text-[13.5px] font-semibold text-ink">
                        按项目建立研发治理体系
                      </div>
                      <div className="mt-0.5 text-[12px] text-zinc-400">
                        创建项目后可配置专属代号、负责人、北极星目标（自动注入 AI 上下文）、迭代冲刺与 AI 预算水位
                      </div>
                    </div>
                    {onNewProject && (
                      <button
                        type="button"
                        onClick={onNewProject}
                        className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-medium"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        <span>立即创建第一个项目</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {projects.map((p) => {
                      const pReqs = requirements.filter(
                        (r) =>
                          r.projectId === p.id &&
                          r.stage !== 'archived' &&
                          r.triageStatus !== 'declined'
                      );
                      const pDone = pReqs.filter((r) => r.stage === 'done').length;
                      const pBugs = pReqs.filter(isOpenBug).length;
                      const pPct = pReqs.length > 0 ? Math.round((pDone / pReqs.length) * 100) : 0;
                      const hMeta = HEALTH_META[p.health ?? 'on_track'] ?? HEALTH_META.on_track;
                      const lead = p.leadActorId ? actorsById.get(p.leadActorId) : null;
                      const remainDays = daysUntil(p.targetDate);
                      return (
                        <SpotlightDiv
                          key={p.id}
                          onClick={() => onSelectProject?.(p.id)}
                          className="group cursor-pointer rounded-[18px] bg-white p-4 shadow-card ring-1 ring-black/[0.05] transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:shadow-card-hover"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              {p.keyPrefix && (
                                <span className="shrink-0 rounded-md bg-inset px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-600">
                                  {p.keyPrefix}
                                </span>
                              )}
                              <h3 className="truncate text-[14px] font-semibold text-ink">
                                {p.name}
                              </h3>
                            </div>
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${hMeta.cls}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${hMeta.dot}`} />
                              {hMeta.label}
                            </span>
                          </div>

                          <p className="mt-1.5 line-clamp-1 text-[11.5px] text-zinc-400">
                            {p.description || p.goalMd || '点击进入项目工作台管理需求与迭代'}
                          </p>

                          <div className="mt-3.5 flex items-center gap-2.5 text-[11px] text-zinc-500">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.06]">
                              <div
                                className="h-full rounded-full bg-ink transition-all duration-500"
                                style={{ width: `${pPct}%` }}
                              />
                            </div>
                            <span className="font-mono font-medium tabular-nums text-ink">
                              {pDone}/{pReqs.length} ({pPct}%)
                            </span>
                          </div>

                          <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-400">
                            <div className="flex items-center gap-2">
                              {lead ? (
                                <span className="inline-flex items-center gap-1 text-zinc-600">
                                  <RoleAvatarBadge
                                    avatar={lead.avatar}
                                    roleKey={lead.roleKey}
                                    size="xs"
                                  />
                                  <span>{lead.name}</span>
                                </span>
                              ) : (
                                <span>未设负责人</span>
                              )}
                              {pBugs > 0 && (
                                <span className="font-medium text-danger">{pBugs} 缺陷</span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {(p.spentUsd ?? 0) > 0 || p.budgetUsd ? (
                                <span className="font-mono text-[10.5px] text-zinc-500">
                                  {formatUsd(p.spentUsd)}
                                  {p.budgetUsd ? `/$${p.budgetUsd}` : ''}
                                </span>
                              ) : null}
                              {remainDays !== null && (
                                <span
                                  className={
                                    remainDays < 0 ? 'font-medium text-rose-600' : 'text-zinc-400'
                                  }
                                >
                                  {remainDays < 0
                                    ? `超期 ${Math.abs(remainDays)} 天`
                                    : `剩 ${remainDays} 天`}
                                </span>
                              )}
                            </div>
                          </div>
                        </SpotlightDiv>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Triage Banner if unscreened items are waiting */}
            {triageItems.length > 0 && (
              <div className="flex items-center justify-between rounded-[16px] bg-amber-50/80 px-4 py-2.5 text-[12px] text-amber-900 ring-1 ring-inset ring-amber-200/70">
                <div className="flex items-center gap-2">
                  <Inbox className="h-4 w-4 text-amber-600" />
                  <span>
                    分诊池中有 <strong>{triageItems.length}</strong> 条待评估需求/缺陷尚未排入迭代
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setViewMode('triage')}
                  className="inline-flex items-center gap-1 font-semibold text-amber-800 hover:underline"
                >
                  <span>前往分诊排期</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Ball-in-Court Actionable Focus Stream */}
            {welcome ? (
              <PlaygroundWelcome onChooseRepository={onChooseRepository} />
            ) : filtered.length === 0 ? (
              <div className="flex h-56 animate-rise-in flex-col items-center justify-center rounded-[24px] border border-dashed border-black/[0.08] bg-white/70 text-center">
                <p className="text-[14px] font-medium text-zinc-700">当前筛选下暂无工作项</p>
                <p className="mt-1 text-[12px] text-zinc-400">
                  点击右上角「新建工作项」，或切到「分诊池」快速收集想法与线上问题
                </p>
              </div>
            ) : (
              focusGroups.map((group) => {
                if (group.items.length === 0) return null;
                return (
                  <section key={group.key}>
                    <div className="mb-2.5 flex items-center gap-2 px-1">
                      <StatusDot tone={group.tone} />
                      <h2 className="text-[12px] font-semibold text-zinc-600">{group.title}</h2>
                      <span className="text-[11px] tabular-nums text-zinc-400">
                        {group.items.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {group.items.map((req, idx) => {
                        const holder = req.batonActorId ? actorsById.get(req.batonActorId) : null;
                        const proj = req.projectId ? projectsById.get(req.projectId) : null;
                        const cyc = req.cycleId ? cyclesById.get(req.cycleId) : null;
                        const blockers = unresolvedBlockersOf(req);
                        const kindInfo = KIND_BADGE[req.kind] ?? KIND_BADGE.feature;
                        return (
                          <SpotlightDiv
                            key={req.id}
                            onClick={() => onOpenRequirement(req.id)}
                            className="group flex cursor-pointer animate-rise-in items-center justify-between gap-4 rounded-[16px] bg-white px-4 py-3.5 shadow-card ring-1 ring-black/[0.05] transition-all duration-200 ease-spring hover:-translate-y-px hover:shadow-card-hover active:scale-[0.995]"
                            style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PriorityPill
                                priority={req.priority}
                                title="点击切换优先级"
                                onClick={(e) => void cyclePriorityClick(req, e)}
                              />
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${kindInfo.cls}`}
                              >
                                {kindInfo.label}
                              </span>
                              <span className="font-mono text-[11px] text-zinc-400">{req.id}</span>
                              <span className="truncate text-[14px] font-medium text-ink">
                                {req.title}
                              </span>
                              {blockers.length > 0 && (
                                <span
                                  title={`被未完成项阻塞：${blockers.map((b) => b.id).join(', ')}`}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-600 ring-1 ring-inset ring-rose-200/70"
                                >
                                  <Ban className="h-2.5 w-2.5" />
                                  阻塞 ({blockers.length})
                                </span>
                              )}
                              {!project && proj && (
                                <span className="hidden rounded-full bg-inset px-2 py-0.5 text-[10px] text-zinc-500 sm:inline">
                                  {proj.keyPrefix ? `${proj.keyPrefix} · ` : ''}
                                  {proj.name}
                                </span>
                              )}
                              {cyc && (
                                <span className="hidden rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700 md:inline">
                                  {cyc.name}
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
                              {req.estimatePoints ? (
                                <span className="rounded-md bg-inset px-1.5 py-0.5 font-mono text-[10.5px] text-zinc-500">
                                  {req.estimatePoints}pt
                                </span>
                              ) : null}
                              {req.dueDate && (
                                <span className="hidden font-mono text-[11px] text-zinc-400 lg:inline">
                                  {req.dueDate}
                                </span>
                              )}
                              <StagePill stage={req.stage} />
                              {holder && (
                                <span className="inline-flex items-center gap-1.5 text-[12px] text-zinc-600">
                                  <RoleAvatarBadge
                                    avatar={holder.avatar}
                                    roleKey={holder.roleKey}
                                    size="xs"
                                  />
                                  <span>{holder.name}</span>
                                </span>
                              )}
                              <ChevronRight className="h-4 w-4 text-zinc-300 transition-all duration-200 ease-spring group-hover:translate-x-0.5 group-hover:text-zinc-600" />
                            </div>
                          </SpotlightDiv>
                        );
                      })}
                    </div>
                  </section>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* View 2: High-Density Engineering Table / Spreadsheet Ledger */}
      {viewMode === 'table' && (
        <div key="table" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-6xl space-y-5">
            {tableGroups.length === 0 ? (
              <div className="rounded-[20px] border border-dashed border-black/[0.08] bg-white/70 p-12 text-center text-[12px] text-zinc-400">
                暂无工作项，点击右上角「新建工作项」开始排期
              </div>
            ) : (
              tableGroups.map((group) => (
                <div
                  key={group.key}
                  className="overflow-hidden rounded-[18px] bg-white shadow-card ring-1 ring-black/[0.05]"
                >
                  <div className="flex items-center justify-between border-b border-black/[0.04] bg-inset/60 px-4 py-2.5 text-[12px]">
                    <div className="flex items-center gap-2 font-semibold text-zinc-700">
                      <Layers className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{group.label}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10.5px] text-zinc-500">
                        {group.items.length}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400">
                      合计 {group.items.reduce((s, r) => s + (r.estimatePoints ?? 0), 0)} pts
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-black/[0.04] text-[11px] font-medium text-zinc-400">
                          <th className="py-2 pl-4 pr-2">优先级</th>
                          <th className="px-2 py-2">编号 / 标题</th>
                          {!project && <th className="px-2 py-2">所属项目</th>}
                          <th className="px-2 py-2">阶段</th>
                          <th className="px-2 py-2">当前持棒</th>
                          <th className="px-2 py-2">迭代冲刺</th>
                          <th className="px-2 py-2">点数</th>
                          <th className="px-2 py-2">截止日</th>
                          <th className="py-2 pl-2 pr-4">依赖阻塞</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.035]">
                        {group.items.map((req) => {
                          const blockers = unresolvedBlockersOf(req);
                          const kindInfo = KIND_BADGE[req.kind] ?? KIND_BADGE.feature;
                          const isEditingBlocker = editingBlockerReqId === req.id;
                          return (
                            <tr
                              key={req.id}
                              onClick={() => onOpenRequirement(req.id)}
                              className="cursor-pointer transition-colors hover:bg-zinc-50/90"
                            >
                              <td className="py-2.5 pl-4 pr-2" onClick={(e) => e.stopPropagation()}>
                                <PriorityPill
                                  priority={req.priority}
                                  title="点击切换优先级"
                                  onClick={(e) => void cyclePriorityClick(req, e)}
                                />
                              </td>
                              <td className="max-w-[300px] px-2 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${kindInfo.cls}`}
                                  >
                                    {kindInfo.label}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                                    {req.id}
                                  </span>
                                  <span className="truncate font-medium text-ink">{req.title}</span>
                                </div>
                              </td>
                              {!project && (
                                <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                                  <select
                                    value={req.projectId ?? ''}
                                    onChange={(e) =>
                                      void onUpdateRequirement(req.id, {
                                        projectId: e.target.value || null,
                                      })
                                    }
                                    className="max-w-[120px] truncate rounded-lg bg-inset/80 px-2 py-1 text-[11px] text-zinc-700 outline-none hover:bg-inset"
                                  >
                                    <option value="">未归属</option>
                                    {projects.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.keyPrefix ? `[${p.keyPrefix}] ` : ''}
                                        {p.name}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                              )}
                              <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                                <select
                                  value={req.stage}
                                  onChange={(e) =>
                                    void onUpdateRequirement(req.id, {
                                      stage: e.target.value as RequirementStage,
                                    })
                                  }
                                  className="rounded-lg bg-inset/80 px-2 py-1 text-[11px] font-medium text-zinc-700 outline-none hover:bg-inset"
                                >
                                  {STAGE_ORDER.map((st) => (
                                    <option key={st} value={st}>
                                      {STAGE_LABELS[st]}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                                <select
                                  value={req.batonActorId ?? ''}
                                  onChange={(e) =>
                                    void onUpdateRequirement(req.id, {
                                      batonActorId: e.target.value || null,
                                    })
                                  }
                                  className="max-w-[110px] truncate rounded-lg bg-inset/80 px-2 py-1 text-[11px] text-zinc-700 outline-none hover:bg-inset"
                                >
                                  <option value="">无</option>
                                  {actors.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                                <select
                                  value={req.cycleId ?? ''}
                                  onChange={(e) =>
                                    void onUpdateRequirement(req.id, {
                                      cycleId: e.target.value || null,
                                    })
                                  }
                                  className="max-w-[120px] truncate rounded-lg bg-inset/80 px-2 py-1 text-[11px] text-zinc-700 outline-none hover:bg-inset"
                                >
                                  <option value="">待排期</option>
                                  {visibleCycles.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                                <select
                                  value={
                                    req.estimatePoints !== null && req.estimatePoints !== undefined
                                      ? String(req.estimatePoints)
                                      : ''
                                  }
                                  onChange={(e) =>
                                    void onUpdateRequirement(req.id, {
                                      estimatePoints:
                                        e.target.value !== '' ? Number(e.target.value) : null,
                                    })
                                  }
                                  className="rounded-lg bg-inset/80 px-1.5 py-1 font-mono text-[11px] text-zinc-700 outline-none hover:bg-inset"
                                >
                                  <option value="">—</option>
                                  {[1, 2, 3, 5, 8, 13].map((pt) => (
                                    <option key={pt} value={pt}>
                                      {pt}pt
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="date"
                                  value={req.dueDate ?? ''}
                                  onChange={(e) =>
                                    void onUpdateRequirement(req.id, {
                                      dueDate: e.target.value || null,
                                    })
                                  }
                                  className="rounded-lg bg-inset/80 px-2 py-1 font-mono text-[11px] text-zinc-600 outline-none hover:bg-inset"
                                />
                              </td>
                              <td className="py-2.5 pl-2 pr-4" onClick={(e) => e.stopPropagation()}>
                                {isEditingBlocker ? (
                                  <select
                                    autoFocus
                                    value=""
                                    onBlur={() => setEditingBlockerReqId(null)}
                                    onChange={(e) => {
                                      const picked = e.target.value;
                                      setEditingBlockerReqId(null);
                                      if (!picked) return;
                                      const existing = req.blockedByIds ?? [];
                                      const next = existing.includes(picked)
                                        ? existing.filter((x) => x !== picked)
                                        : [...existing, picked];
                                      void onUpdateRequirement(req.id, { blockedByIds: next });
                                    }}
                                    className="max-w-[130px] rounded-lg bg-white px-2 py-1 text-[11px] ring-1 ring-zinc-300"
                                  >
                                    <option value="">选择前置依赖...</option>
                                    {scopedAccepted
                                      .filter((other) => other.id !== req.id && other.stage !== 'done')
                                      .map((other) => {
                                        const has = (req.blockedByIds ?? []).includes(other.id);
                                        return (
                                          <option key={other.id} value={other.id}>
                                            {has ? '✓ 移除 ' : '+ '}
                                            {other.id} {other.title.slice(0, 14)}
                                          </option>
                                        );
                                      })}
                                  </select>
                                ) : blockers.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => setEditingBlockerReqId(req.id)}
                                    title={`点击编辑依赖：${blockers.map((b) => `${b.id} ${b.title}`).join('；')}`}
                                    className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-600 ring-1 ring-inset ring-rose-200/70"
                                  >
                                    <Ban className="h-3 w-3" />
                                    <span>{blockers.map((b) => b.id).join(', ')}</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setEditingBlockerReqId(req.id)}
                                    className="rounded-lg px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-inset hover:text-zinc-600"
                                  >
                                    + 依赖
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* View 3: Drag-and-Drop Stage Kanban */}
      {viewMode === 'kanban' && (
        <div key="kanban" className="flex min-h-0 flex-1 animate-fade-in gap-3 overflow-x-auto p-6">
          {STAGE_ORDER.map((stage) => {
            const colItems = filtered.filter((r) => r.stage === stage);
            const isOver = dragOverStage === stage;
            return (
              <div
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverStage(stage);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverStage(null);
                }}
                onDrop={async (e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const reqId = draggedReqId || e.dataTransfer.getData('text/plain');
                  setDraggedReqId(null);
                  if (reqId) await onUpdateRequirement(reqId, { stage });
                }}
                className={`flex min-w-[220px] flex-1 flex-col rounded-[18px] p-2.5 transition-all duration-250 ease-spring ${
                  isOver
                    ? 'bg-accent-soft/60 ring-2 ring-accent/40'
                    : 'bg-well/75 ring-1 ring-black/[0.04]'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between px-2 pt-1">
                  <span className="text-[12px] font-semibold text-zinc-700">
                    {STAGE_LABELS[stage]}
                  </span>
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-500">
                    {colItems.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto">
                  {colItems.map((req) => {
                    const holder = req.batonActorId ? actorsById.get(req.batonActorId) : null;
                    const cyc = req.cycleId ? cyclesById.get(req.cycleId) : null;
                    const blockers = unresolvedBlockersOf(req);
                    const kindInfo = KIND_BADGE[req.kind] ?? KIND_BADGE.feature;
                    const isDragging = draggedReqId === req.id;
                    return (
                      <SpotlightDiv
                        key={req.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedReqId(req.id);
                          e.dataTransfer.setData('text/plain', req.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          lastDragEndedAtRef.current = Date.now();
                          setDraggedReqId(null);
                          setDragOverStage(null);
                        }}
                        onClick={() => {
                          if (Date.now() - lastDragEndedAtRef.current < 180) return;
                          onOpenRequirement(req.id);
                        }}
                        className={`cursor-pointer rounded-[14px] bg-white p-3.5 shadow-card ring-1 ring-black/[0.05] transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:shadow-card-hover active:scale-[0.985] ${
                          isDragging ? 'rotate-1 scale-[0.97] opacity-60 shadow-card-hover' : ''
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${kindInfo.cls}`}
                          >
                            {kindInfo.label} · {req.id}
                          </span>
                          <PriorityPill
                            priority={req.priority}
                            title="点击切换优先级"
                            onClick={(e) => void cyclePriorityClick(req, e)}
                          />
                        </div>
                        <div className="text-[13px] font-medium leading-snug text-ink">
                          {req.title}
                        </div>
                        {(cyc || req.estimatePoints || blockers.length > 0) && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {cyc && (
                              <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">
                                {cyc.name}
                              </span>
                            )}
                            {req.estimatePoints ? (
                              <span className="rounded-md bg-inset px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                                {req.estimatePoints}pt
                              </span>
                            ) : null}
                            {blockers.length > 0 && (
                              <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-600">
                                ⛔ 被阻塞
                              </span>
                            )}
                          </div>
                        )}
                        <div className="mt-3 flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-1.5 text-zinc-500">
                            {holder ? (
                              <>
                                <RoleAvatarBadge
                                  avatar={holder.avatar}
                                  roleKey={holder.roleKey}
                                  size="xs"
                                />
                                <span>{holder.name}</span>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-success">
                                <StatusDot tone="done" size="sm" />
                                已交付
                              </span>
                            )}
                          </span>
                          {req.dueDate && (
                            <span className="font-mono text-[10px] text-zinc-400">
                              {req.dueDate.slice(5)}
                            </span>
                          )}
                        </div>
                      </SpotlightDiv>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View 4: Intake / Triage Inbox (Plane & Linear Triage Pattern) */}
      {viewMode === 'triage' && (
        <div key="triage" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-5xl space-y-5">
            {onQuickCaptureTriage && (
              <form
                onSubmit={handleQuickTriageSubmit}
                className="flex flex-wrap items-center gap-2 rounded-[18px] bg-white p-3.5 shadow-card ring-1 ring-black/[0.05]"
              >
                <Inbox className="ml-1.5 h-4 w-4 text-zinc-400" />
                <select
                  value={triageKind}
                  onChange={(e) => setTriageKind(e.target.value as WorkItemKind)}
                  className="rounded-xl bg-inset px-2.5 py-1.5 text-[12px] font-medium text-zinc-700 outline-none"
                >
                  <option value="feature">需求想法</option>
                  <option value="bug">问题反馈</option>
                  <option value="chore">体验优化</option>
                </select>
                <input
                  value={triageTitle}
                  onChange={(e) => setTriageTitle(e.target.value)}
                  placeholder="随手记录新需求、客户反馈或线上小问题（不立即消耗 AI Token，待评审后一键纳入迭代）..."
                  className="min-w-[220px] flex-1 bg-transparent px-2 text-[13px] text-ink outline-none placeholder:text-zinc-400"
                />
                <button
                  type="submit"
                  disabled={capturingTriage || !triageTitle.trim()}
                  className="btn-primary rounded-full px-4 py-1.5 text-[12px] font-medium"
                >
                  {capturingTriage ? '收集中...' : '收入分诊池'}
                </button>
              </form>
            )}

            {triageItems.length === 0 ? (
              <div className="rounded-[20px] border border-dashed border-black/[0.08] bg-white/70 p-12 text-center">
                <div className="text-[13.5px] font-medium text-zinc-700">分诊池已清空 (Inbox Zero)</div>
                <div className="mt-1 text-[12px] text-zinc-400">
                  所有收集的需求想法与缺陷均已完成评估排期；可在上方快速记录新条目
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {triageItems.map((req) => {
                  const kindInfo = KIND_BADGE[req.kind] ?? KIND_BADGE.feature;
                  return (
                    <SpotlightDiv
                      key={req.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-white px-4 py-3.5 shadow-card ring-1 ring-black/[0.05]"
                    >
                      <div
                        onClick={() => onOpenRequirement(req.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
                      >
                        <PriorityPill
                          priority={req.priority}
                          onClick={(e) => void cyclePriorityClick(req, e)}
                        />
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${kindInfo.cls}`}
                        >
                          {kindInfo.label}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-400">{req.id}</span>
                        <span className="truncate text-[13.5px] font-medium text-ink">
                          {req.title}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {!project && projects.length > 0 && (
                          <select
                            value={req.projectId ?? ''}
                            onChange={(e) =>
                              void onUpdateRequirement(req.id, {
                                projectId: e.target.value || null,
                              })
                            }
                            className="rounded-lg bg-inset px-2.5 py-1 text-[11px] text-zinc-700 outline-none"
                          >
                            <option value="">归属项目...</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateRequirement(req.id, {
                              triageStatus: 'accepted',
                              cycleId: activeCycle?.id ?? req.cycleId ?? null,
                            })
                          }
                          className="btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {activeCycle ? `纳入「${activeCycle.name}」` : '纳入正式排期'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateRequirement(req.id, {
                              triageStatus: 'declined',
                              stage: 'archived',
                            })
                          }
                          className="rounded-full px-3 py-1 text-[11.5px] text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600"
                        >
                          暂不采纳
                        </button>
                      </div>
                    </SpotlightDiv>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* View 5: Cycles / Sprints (Plane Time-Boxed Sprints) */}
      {viewMode === 'cycles' && (
        <div key="cycles" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-5xl space-y-6">
            {onCreateCycle && (
              <form
                onSubmit={handleAddCycle}
                className="flex flex-wrap items-center gap-2.5 rounded-[18px] bg-white p-3.5 shadow-card ring-1 ring-black/[0.05]"
              >
                <Zap className="ml-1 h-4 w-4 text-violet-600" />
                <input
                  value={cycName}
                  onChange={(e) => setCycName(e.target.value)}
                  placeholder="新建迭代周期（如 Sprint 24 / 双周冲刺）"
                  className="min-w-[180px] flex-1 bg-transparent px-2 text-[13px] text-ink outline-none placeholder:text-zinc-400"
                />
                <input
                  value={cycGoal}
                  onChange={(e) => setCycGoal(e.target.value)}
                  placeholder="本轮冲刺核心目标（可选）"
                  className="min-w-[180px] flex-1 rounded-xl bg-inset/70 px-3 py-1.5 text-[12px] text-ink outline-none"
                />
                <input
                  type="date"
                  value={cycStart}
                  onChange={(e) => setCycStart(e.target.value)}
                  className="input-field rounded-xl px-2.5 py-1.5 text-[11.5px] text-zinc-700 outline-none"
                />
                <span className="text-[11px] text-zinc-400">至</span>
                <input
                  type="date"
                  value={cycEnd}
                  onChange={(e) => setCycEnd(e.target.value)}
                  className="input-field rounded-xl px-2.5 py-1.5 text-[11.5px] text-zinc-700 outline-none"
                />
                <button
                  type="submit"
                  disabled={!cycName.trim()}
                  className="btn-primary rounded-full px-4 py-1.5 text-[12px] font-medium"
                >
                  创建迭代
                </button>
              </form>
            )}

            {visibleCycles.length === 0 ? (
              <div className="rounded-[20px] border border-dashed border-black/[0.08] bg-white/70 p-12 text-center text-[12px] text-zinc-400">
                尚未创建迭代周期；建议按 1～2 周建立冲刺，聚焦本轮交付范围并追踪点数速率与 AI 成本消耗
              </div>
            ) : (
              <div className="space-y-4">
                {visibleCycles.map((cyc) => {
                  const cycItems = scopedAccepted.filter(
                    (r) => r.cycleId === cyc.id && r.stage !== 'archived'
                  );
                  const cycDone = cycItems.filter((r) => r.stage === 'done');
                  const pct =
                    cycItems.length > 0 ? Math.round((cycDone.length / cycItems.length) * 100) : 0;
                  const scopePts = cycItems.reduce((s, r) => s + (r.estimatePoints ?? 0), 0);
                  const donePts = cycDone.reduce((s, r) => s + (r.estimatePoints ?? 0), 0);
                  const leftDays = daysUntil(cyc.endDate);

                  return (
                    <SpotlightDiv
                      key={cyc.id}
                      className="rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                              cyc.status === 'active'
                                ? 'bg-violet-100 text-violet-800'
                                : cyc.status === 'completed'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-inset text-zinc-600'
                            }`}
                          >
                            {cyc.status === 'active'
                              ? '⚡ 进行中'
                              : cyc.status === 'completed'
                                ? '✓ 已结项'
                                : '待启动'}
                          </span>
                          <h3 className="text-[15px] font-semibold text-ink">{cyc.name}</h3>
                          {(cyc.startDate || cyc.endDate) && (
                            <span className="font-mono text-[11.5px] text-zinc-400">
                              {cyc.startDate ?? ''} → {cyc.endDate ?? ''}
                            </span>
                          )}
                          {cyc.status === 'active' && leftDays !== null && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                                leftDays < 0
                                  ? 'bg-rose-50 text-rose-600'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {leftDays < 0 ? `已超期 ${Math.abs(leftDays)} 天` : `剩余 ${leftDays} 天`}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-zinc-500">
                            AI 消耗 {formatUsd(cyc.spentUsd)}
                          </span>
                          {onUpdateCycle && cyc.status === 'upcoming' && (
                            <button
                              type="button"
                              onClick={() => void onUpdateCycle(cyc.id, { status: 'active' })}
                              className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium"
                            >
                              <Play className="h-3 w-3" />
                              <span>启动冲刺</span>
                            </button>
                          )}
                          {onUpdateCycle && cyc.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void onUpdateCycle(cyc.id, { status: 'completed' })}
                              className="btn-soft inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>完成结项</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onNewRequirement({ cycleId: cyc.id })}
                            className="btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium"
                          >
                            <Plus className="h-3 w-3" />
                            <span>加工作项</span>
                          </button>
                          {onDeleteCycle && (
                            <button
                              type="button"
                              onClick={() => void onDeleteCycle(cyc.id)}
                              title="删除迭代（工作项保留回 Backlog）"
                              className="rounded-full p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {cyc.goal && (
                        <p className="mt-1.5 text-[12px] text-zinc-500">冲刺目标：{cyc.goal}</p>
                      )}

                      <div className="mt-3.5 flex items-center gap-3 text-[12px] text-zinc-500">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/[0.06]">
                          <div
                            className="h-full rounded-full bg-violet-600 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-ink">
                          {cycDone.length}/{cycItems.length} 项 ({pct}%)
                          {scopePts > 0 ? ` · ${donePts}/${scopePts} pts` : ''}
                        </span>
                      </div>

                      {cycItems.length > 0 && (
                        <div className="mt-3.5 divide-y divide-black/[0.04] rounded-xl bg-canvas/70 px-3 ring-1 ring-inset ring-black/[0.04]">
                          {cycItems.map((item) => {
                            const holder = item.batonActorId
                              ? actorsById.get(item.batonActorId)
                              : null;
                            return (
                              <div
                                key={item.id}
                                onClick={() => onOpenRequirement(item.id)}
                                className="flex cursor-pointer items-center justify-between gap-3 py-2 text-[12px] hover:opacity-80"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <PriorityPill priority={item.priority} />
                                  <span className="font-mono text-[11px] text-zinc-400">
                                    {item.id}
                                  </span>
                                  <span className="truncate font-medium text-ink">
                                    {item.title}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-2.5">
                                  {item.estimatePoints ? (
                                    <span className="font-mono text-[10.5px] text-zinc-400">
                                      {item.estimatePoints}pt
                                    </span>
                                  ) : null}
                                  <StagePill stage={item.stage} />
                                  {holder && (
                                    <span className="text-[11px] text-zinc-500">{holder.name}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </SpotlightDiv>
                  );
                })}
              </div>
            )}

            {/* Unscheduled Backlog Pool for 1-click Sprint planning */}
            {activeCycle && (
              <section className="rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-ink">
                    待排期需求池 (Backlog) — 一键拉入当前冲刺「{activeCycle.name}」
                  </h3>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {
                      scopedAccepted.filter(
                        (r) => !r.cycleId && r.stage !== 'done' && r.stage !== 'archived'
                      ).length
                    }{' '}
                    项待排期
                  </span>
                </div>
                <div className="space-y-1.5">
                  {scopedAccepted
                    .filter((r) => !r.cycleId && r.stage !== 'done' && r.stage !== 'archived')
                    .slice(0, 12)
                    .map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-inset/60 px-3.5 py-2 text-[12px]"
                      >
                        <div
                          onClick={() => onOpenRequirement(r.id)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                        >
                          <PriorityPill priority={r.priority} />
                          <span className="font-mono text-[11px] text-zinc-400">{r.id}</span>
                          <span className="truncate font-medium text-ink">{r.title}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onUpdateRequirement(r.id, { cycleId: activeCycle.id })}
                          className="rounded-full bg-white px-3 py-1 text-[11px] font-medium text-violet-700 shadow-2xs ring-1 ring-black/[0.05] transition hover:bg-violet-50"
                        >
                          + 排入 {activeCycle.name}
                        </button>
                      </div>
                    ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* View 6: Roadmap Milestones, AI Cost Governance, Workload & Standup */}
      {viewMode === 'roadmap' && (
        <div key="roadmap" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-6xl space-y-6">
            {/* Key Metrics + AI Budget Governance */}
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-5">
              {[
                { label: '活跃工作项', value: totalCount, sub: `完成率 ${progressPct}%` },
                {
                  label: '故事点进度',
                  value: totalPoints > 0 ? `${donePoints}/${totalPoints}` : '—',
                  sub: totalPoints > 0 ? '已完成 / 总估算点数' : '可在列表台账估点',
                },
                {
                  label: '未闭环缺陷',
                  value: openBugsCount,
                  sub: openBugsCount > 0 ? '需优先修复闭环' : '零缺陷积压',
                },
                {
                  label: '等你拍板',
                  value: scopedAccepted.filter((r) => focusGroupOf(r) === 'human').length,
                  sub: '门控或澄清待决',
                },
                {
                  label: 'AI 累计消耗',
                  value: formatUsd(totalSpentUsd),
                  sub: project?.budgetUsd
                    ? `预算上限 $${project.budgetUsd}`
                    : '按真实 Token 计量',
                },
              ].map((m, idx) => (
                <SpotlightDiv
                  key={m.label}
                  className="animate-rise-in rounded-[18px] bg-white p-4 shadow-card ring-1 ring-black/[0.05]"
                  style={{ animationDelay: `${idx * 45}ms` }}
                >
                  <div className="text-[11px] font-medium text-zinc-400">{m.label}</div>
                  <div className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-ink">
                    {m.value}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{m.sub}</div>
                </SpotlightDiv>
              ))}
            </div>

            {/* Version Milestones & Release Roadmap */}
            <div className="rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[13.5px] font-semibold text-ink">
                    版本里程碑与发版路线图 (Milestones & Release Notes)
                  </h3>
                  <p className="mt-0.5 text-[11.5px] text-zinc-400">
                    绑定里程碑的工作项自动汇总完成度、缺陷阻断项，支持一键导出标准 Release Notes
                  </p>
                </div>
              </div>

              {projects.length > 0 ? (
                <form
                  onSubmit={handleAddMilestone}
                  className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-inset/70 p-2.5 ring-1 ring-inset ring-black/[0.04]"
                >
                  <Flag className="ml-1.5 h-4 w-4 text-zinc-400" />
                  <input
                    value={msName}
                    onChange={(e) => setMsName(e.target.value)}
                    placeholder="新建版本里程碑（如 v1.2 支付上线）"
                    className="flex-1 bg-transparent px-2 text-[12.5px] text-ink outline-none placeholder:text-zinc-400"
                  />
                  <input
                    type="date"
                    value={msDate}
                    onChange={(e) => setMsDate(e.target.value)}
                    className="rounded-xl bg-white px-2.5 py-1 text-[11.5px] text-zinc-700 outline-none ring-1 ring-black/[0.06]"
                  />
                  <button
                    type="submit"
                    disabled={!msName.trim()}
                    className="btn-primary rounded-full px-3.5 py-1 text-[11.5px] font-medium"
                  >
                    添加里程碑
                  </button>
                </form>
              ) : (
                <div className="mb-3 rounded-xl bg-inset/60 px-3.5 py-2.5 text-[12px] text-zinc-500">
                  先点击右上角「新建项目」，即可为项目规划版本里程碑与发版时间线。
                </div>
              )}

              {visibleMilestones.length > 0 && (
                <div className="space-y-2.5">
                  {visibleMilestones.map((ms) => {
                    const items = requirements.filter(
                      (r) => r.milestoneId === ms.id && r.stage !== 'archived'
                    );
                    const done = items.filter((r) => r.stage === 'done').length;
                    const blockers = items.filter(isOpenBug).length;
                    const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;
                    const p = projectsById.get(ms.projectId);
                    return (
                      <div
                        key={ms.id}
                        className="rounded-2xl bg-canvas/80 p-4 ring-1 ring-inset ring-black/[0.04]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2.5">
                            {!project && p && (
                              <span className="rounded-md bg-white px-2 py-0.5 text-[10.5px] font-medium text-zinc-600 ring-1 ring-black/[0.05]">
                                {p.name}
                              </span>
                            )}
                            <span className="text-[14px] font-semibold text-ink">{ms.name}</span>
                            {ms.targetDate && (
                              <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] text-zinc-500 ring-1 ring-black/[0.05]">
                                目标 {ms.targetDate}
                              </span>
                            )}
                            {blockers > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-medium text-danger">
                                <AlertTriangle className="h-3 w-3" /> {blockers} 个 Bug 阻断发版
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void onExportReleaseNotes(ms.id)}
                            className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>导出发版说明</span>
                          </button>
                        </div>
                        <div className="mt-3 flex items-center gap-3 text-[11.5px] text-zinc-500">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/[0.06]">
                            <div
                              className="h-full rounded-full bg-ink transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums">
                            {done}/{items.length} ({pct}%)
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Member + Agent Hybrid Workload */}
            <div className="rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
              <h3 className="mb-3.5 text-[13.5px] font-semibold text-ink">
                团队持棒负载（员工 + 角色 AI）
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {workload.map((w) => (
                  <div
                    key={w.actor.id}
                    className="rounded-[14px] bg-inset/80 p-3 ring-1 ring-inset ring-black/[0.04] transition-all duration-200 ease-spring hover:-translate-y-px hover:bg-white hover:shadow-[0_2px_8px_rgba(0,0,0,0.06)]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-[12px] font-medium text-ink">
                        <RoleAvatarBadge
                          avatar={w.actor.avatar}
                          roleKey={w.actor.roleKey}
                          size="xs"
                        />
                        <span className="truncate">{w.actor.name}</span>
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink">
                        {w.count}
                        {w.points > 0 ? ` · ${w.points}pt` : ''}
                      </span>
                    </div>
                    <div className="mt-2 truncate text-[11px] text-zinc-400">
                      {w.items[0]?.title ?? '当前空闲'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Proactive AI Daily Standup Digest */}
            <div className="rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-zinc-500" />
                  <h3 className="text-[13.5px] font-semibold text-ink">
                    主动型 AI · 每日站会摘要与卡点巡检
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={loadingStandup}
                  onClick={async () => {
                    setLoadingStandup(true);
                    try {
                      const s = await onGenerateStandup();
                      setStandup(s);
                    } finally {
                      setLoadingStandup(false);
                    }
                  }}
                  className="btn-primary rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                >
                  {loadingStandup ? '巡检中...' : '生成今日站会摘要'}
                </button>
              </div>
              {standup ? (
                <div className="animate-rise-in rounded-2xl bg-canvas p-4 ring-1 ring-inset ring-black/[0.04]">
                  <MarkdownView content={standup.markdown} />
                </div>
              ) : (
                <p className="text-[12px] text-zinc-400">
                  点击右上角按钮，自动巡检所有项目中的超时门控卡点、未闭环线上缺陷与近 48h 交付产出。
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
