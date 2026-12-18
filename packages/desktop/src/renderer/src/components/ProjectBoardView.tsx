import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Calendar,
  ChevronRight,
  Download,
  Flag,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  focusGroupOf,
  isActiveWorkItem,
  isOpenBug,
  STAGE_LABELS,
  STAGE_ORDER,
  type FocusGroupKey,
  type Actor,
  type Milestone,
  type Project,
  type Requirement,
  type RequirementPriority,
  type RequirementStage,
  type StandupSummary,
  type WorkItemKind,
} from '@relay-space/core/shared';
import { RoleAvatarBadge } from './SFIcons';
import { PriorityPill, SegmentedControl, SpotlightDiv, StagePill, StatusDot, type StatusTone } from './ui';
import { MarkdownView } from './MarkdownView';

interface ProjectBoardViewProps {
  workspaceId: string;
  project: Project | null;
  projects: Project[];
  milestones: Milestone[];
  requirements: Requirement[];
  actors: Actor[];
  actorsById: Map<string, Actor>;
  onOpenRequirement: (reqId: string) => void;
  onNewRequirement: () => void;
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
      priority: RequirementPriority;
      stage: RequirementStage;
    }>
  ) => Promise<void>;
}

const KIND_BADGE: Record<WorkItemKind, { label: string; cls: string }> = {
  feature: { label: '需求', cls: 'bg-inset text-zinc-600' },
  bug: { label: '缺陷', cls: 'bg-danger-soft text-danger' },
  chore: { label: '优化', cls: 'bg-info-soft text-info' },
  chat: { label: '对话', cls: 'bg-inset text-zinc-500' },
};

const VIEW_OPTIONS = [
  { key: 'focus', label: '聚焦视图' },
  { key: 'kanban', label: '阶段看板' },
  { key: 'milestones', label: '版本里程碑' },
  { key: 'overview', label: '概览与站会' },
] as const;

type ViewMode = (typeof VIEW_OPTIONS)[number]['key'];

export const ProjectBoardView: React.FC<ProjectBoardViewProps> = ({
  project,
  projects,
  milestones,
  requirements,
  actors,
  actorsById,
  onOpenRequirement,
  onNewRequirement,
  onCreateMilestone,
  onExportReleaseNotes,
  onGenerateStandup,
  onUpdateRequirement,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('focus');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | WorkItemKind>('all');
  const [draggedReqId, setDraggedReqId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<RequirementStage | null>(null);
  const lastDragEndedAtRef = useRef(0);

  // Milestone quick creator
  const [msName, setMsName] = useState('');
  const [msDate, setMsDate] = useState('');
  const [standup, setStandup] = useState<StandupSummary | null>(null);
  const [loadingStandup, setLoadingStandup] = useState(false);

  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const scoped = useMemo(
    () => requirements.filter((r) => !project || r.projectId === project.id),
    [requirements, project]
  );

  const filtered = useMemo(() => {
    return scoped.filter((r) => {
      if (kindFilter !== 'all' && r.kind !== kindFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!r.title.toLowerCase().includes(q) && !r.id.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [scoped, kindFilter, search]);

  const totalCount = scoped.length;
  const doneCount = scoped.filter((r) => r.stage === 'done').length;
  const openBugsCount = scoped.filter(isOpenBug).length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const visibleMilestones = useMemo(
    () => milestones.filter((m) => !project || m.projectId === project.id),
    [milestones, project]
  );

  const focusGroups = useMemo(() => {
    const inGroup = (key: FocusGroupKey) => filtered.filter((r) => focusGroupOf(r) === key);
    const waitingHuman = inGroup('human');
    const agentRunning = inGroup('agent');
    const openBugs = inGroup('bugs');
    const inFlow = inGroup('flow');
    const completed = inGroup('done');
    return [
      { key: 'human', title: '等你拍板 · 球在你手里', tone: 'waiting' as StatusTone, items: waitingHuman },
      { key: 'agent', title: 'Agent 正在推进', tone: 'running' as StatusTone, items: agentRunning },
      { key: 'bugs', title: '待修复线上缺陷', tone: 'bug' as StatusTone, items: openBugs },
      { key: 'flow', title: '推进中 / 待继续', tone: 'idle' as StatusTone, items: inFlow },
      { key: 'done', title: '已交付', tone: 'done' as StatusTone, items: completed },
    ];
  }, [filtered]);

  const workload = useMemo(() => {
    const roleActors = actors.filter((a) => a.id !== 'actor_human_local');
    return roleActors.map((a) => {
      const assigned = scoped.filter((r) => r.batonActorId === a.id && isActiveWorkItem(r));
      return { actor: a, count: assigned.length, items: assigned };
    });
  }, [actors, scoped]);

  const cyclePriority = async (req: Requirement, e: React.MouseEvent) => {
    e.stopPropagation();
    const order: RequirementPriority[] = ['p0', 'p1', 'p2'];
    const next = order[(order.indexOf(req.priority) + 1) % order.length];
    await onUpdateRequirement(req.id, { priority: next });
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

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas">
      {/* Calm Muse Project Header */}
      <div className="border-b border-black/[0.05] bg-white px-8 py-5">
        <div className="mx-auto max-w-5xl">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <h1 className="truncate text-[20px] font-semibold tracking-tight text-ink">
                  {project ? project.name : '全部需求与缺陷'}
                </h1>
                {project?.targetDate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-inset px-2.5 py-0.5 text-[11px] text-zinc-500">
                    <Calendar className="h-3 w-3" />
                    {project.targetDate}
                  </span>
                )}
                {openBugsCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-medium text-danger">
                    <Bug className="h-3 w-3" />
                    {openBugsCount} 个未闭环缺陷
                  </span>
                )}
              </div>
              {project?.description && (
                <p className="mt-1 text-[13px] text-zinc-400">{project.description}</p>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2.5 rounded-full bg-inset px-3.5 py-1.5 text-[11px] text-zinc-500">
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-black/[0.08]">
                  <div
                    className="h-full rounded-full bg-ink transition-all duration-500 ease-spring"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="font-semibold tabular-nums text-ink">
                  {doneCount}/{totalCount}
                </span>
              </div>

              <button
                onClick={onNewRequirement}
                className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建工作项</span>
              </button>
            </div>
          </div>

          {/* 4-Tab Project Segmented Control + Type Filters */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              options={VIEW_OPTIONS.map((v) => ({
                key: v.key,
                label: v.key === 'milestones' ? `版本 (${visibleMilestones.length})` : v.label,
              }))}
              value={viewMode}
              onChange={setViewMode}
              className="w-[380px]"
            />

            {(viewMode === 'focus' || viewMode === 'kanban') && (
              <div className="flex animate-fade-in items-center gap-2">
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
                    placeholder="搜索..."
                    className="w-32 bg-transparent text-[12px] text-ink outline-none placeholder:text-zinc-400"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tab 1: Focus Ball-in-Court Stream */}
      {viewMode === 'focus' && (
        <div key="focus" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-5xl space-y-6">
            {filtered.length === 0 ? (
              <div className="flex h-64 animate-rise-in flex-col items-center justify-center rounded-[24px] border border-dashed border-black/[0.08] bg-white/70 text-center">
                <p className="text-[14px] font-medium text-zinc-700">这里还很安静</p>
                <p className="mt-1 text-[12px] text-zinc-400">
                  点击右上角「新建工作项」，开启一场人机接力协作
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
                      <span className="text-[11px] tabular-nums text-zinc-400">{group.items.length}</span>
                    </div>
                    <div className="space-y-2">
                      {group.items.map((req, idx) => {
                        const holder = req.batonActorId ? actorsById.get(req.batonActorId) : null;
                        const proj = req.projectId ? projectsById.get(req.projectId) : null;
                        const kindInfo = KIND_BADGE[req.kind] ?? KIND_BADGE.feature;
                        return (
                          <SpotlightDiv
                            key={req.id}
                            onClick={() => onOpenRequirement(req.id)}
                            className="group flex cursor-pointer animate-rise-in items-center justify-between gap-4 rounded-[16px] bg-white px-4 py-3.5 shadow-card ring-1 ring-black/[0.05] transition-all duration-200 ease-spring hover:-translate-y-px hover:shadow-card-hover active:scale-[0.995]"
                            style={{ animationDelay: `${Math.min(idx, 8) * 45}ms` }}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <PriorityPill
                                priority={req.priority}
                                title="点击切换优先级"
                                onClick={(e) => void cyclePriority(req, e)}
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
                              {!project && proj && (
                                <span className="hidden rounded-full bg-inset px-2 py-0.5 text-[10px] text-zinc-500 sm:inline">
                                  {proj.name}
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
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

      {/* Tab 2: Drag-and-Drop Stage Kanban */}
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
                className={`flex min-w-[210px] flex-1 flex-col rounded-[18px] p-2.5 transition-all duration-250 ease-spring ${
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
                          // Prevent synthetic click immediately following a cancelled/completed drag gesture
                          if (Date.now() - lastDragEndedAtRef.current < 180) return;
                          onOpenRequirement(req.id);
                        }}
                        className={`cursor-pointer rounded-[14px] bg-white p-3.5 shadow-card ring-1 ring-black/[0.05] transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:shadow-card-hover active:scale-[0.985] ${
                          isDragging ? 'rotate-1 scale-[0.97] opacity-60 shadow-card-hover' : ''
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${kindInfo.cls}`}>
                            {kindInfo.label} · {req.id}
                          </span>
                          <PriorityPill
                            priority={req.priority}
                            title="点击切换优先级"
                            onClick={(e) => void cyclePriority(req, e)}
                          />
                        </div>
                        <div className="text-[13px] font-medium leading-snug text-ink">
                          {req.title}
                        </div>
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

      {/* Tab 3: Milestones & Release Notes */}
      {viewMode === 'milestones' && (
        <div key="milestones" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-5xl space-y-5">
            {projects.length > 0 && (
              <form
                onSubmit={handleAddMilestone}
                className="flex flex-wrap items-center gap-2 rounded-[18px] bg-white p-3.5 shadow-card ring-1 ring-black/[0.05]"
              >
                <Flag className="ml-1 h-4 w-4 text-zinc-400" />
                <input
                  value={msName}
                  onChange={(e) => setMsName(e.target.value)}
                  placeholder="新建版本里程碑（如 v1.2 支付上线）"
                  className="flex-1 bg-transparent px-2 text-[13px] text-ink outline-none placeholder:text-zinc-400"
                />
                <input
                  type="date"
                  value={msDate}
                  onChange={(e) => setMsDate(e.target.value)}
                  className="input-field rounded-xl px-2.5 py-1.5 text-[12px] text-zinc-700 outline-none"
                />
                <button
                  type="submit"
                  disabled={!msName.trim()}
                  className="btn-primary rounded-full px-4 py-1.5 text-[12px] font-medium"
                >
                  添加版本
                </button>
              </form>
            )}

            {visibleMilestones.length === 0 ? (
              <div className="rounded-[20px] border border-dashed border-black/[0.08] bg-white/70 p-12 text-center text-[12px] text-zinc-400">
                {projects.length === 0
                  ? '请先在左侧创建一个项目，即可规划版本里程碑与发版说明'
                  : '暂无版本里程碑，在上方输入版本号即可创建'}
              </div>
            ) : (
              <div className="space-y-3">
                {visibleMilestones.map((ms, idx) => {
                  const items = requirements.filter((r) => r.milestoneId === ms.id);
                  const done = items.filter((r) => r.stage === 'done').length;
                  const blockers = items.filter(isOpenBug).length;
                  const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;
                  return (
                    <SpotlightDiv
                      key={ms.id}
                      className="animate-rise-in rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05] transition-shadow duration-300 hover:shadow-card-hover"
                      style={{ animationDelay: `${Math.min(idx, 6) * 60}ms` }}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <h3 className="text-[15px] font-semibold text-ink">{ms.name}</h3>
                          {ms.targetDate && (
                            <span className="rounded-full bg-inset px-2.5 py-0.5 text-[11px] text-zinc-500">
                              目标 {ms.targetDate}
                            </span>
                          )}
                          {blockers > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-medium text-danger">
                              <AlertTriangle className="h-3 w-3" /> {blockers} 个 Bug 阻断
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => void onExportReleaseNotes(ms.id)}
                          className="btn-soft inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>导出发版说明</span>
                        </button>
                      </div>
                      <div className="mt-3 flex items-center gap-3 text-[12px] text-zinc-500">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.06]">
                          <div
                            className="h-full rounded-full bg-ink transition-all duration-500 ease-spring"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="tabular-nums">
                          {done}/{items.length} ({pct}%)
                        </span>
                      </div>
                    </SpotlightDiv>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Project Overview, Member Workload & Proactive AI Daily Standup */}
      {viewMode === 'overview' && (
        <div key="overview" className="flex-1 animate-fade-in overflow-y-auto px-8 py-6">
          <div className="mx-auto max-w-5xl space-y-6">
            {/* Key Metrics */}
            <div className="grid grid-cols-4 gap-3.5">
              {[
                { label: '工作项总数', value: totalCount, sub: `完成率 ${progressPct}%` },
                { label: '已交付', value: doneCount, sub: '可一键提线上热修' },
                { label: '未闭环缺陷', value: openBugsCount, sub: openBugsCount > 0 ? '需优先修复' : '质量健康' },
                {
                  label: '等你拍板',
                  value: scoped.filter((r) => focusGroupOf(r) === 'human').length,
                  sub: '球在你手里',
                },
              ].map((m, idx) => (
                <SpotlightDiv
                  key={m.label}
                  className="animate-rise-in rounded-[18px] bg-white p-4 shadow-card ring-1 ring-black/[0.05] transition-shadow duration-300 hover:shadow-card-hover"
                  style={{ animationDelay: `${idx * 60}ms` }}
                >
                  <div className="text-[11px] font-medium text-zinc-400">{m.label}</div>
                  <div className="mt-1 text-[24px] font-semibold tracking-tight tabular-nums text-ink">
                    {m.value}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{m.sub}</div>
                </SpotlightDiv>
              ))}
            </div>

            {/* Member Workload */}
            <div className="rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.05]">
              <h3 className="mb-3.5 text-[13px] font-semibold text-ink">
                成员当前工作负载（真人 + AI）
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
                        {w.actor.name}
                      </span>
                      <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink">
                        {w.count}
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
                  <h3 className="text-[13px] font-semibold text-ink">
                    主动型 AI · 每日站会摘要与卡点巡检
                  </h3>
                </div>
                <button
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
                  点击右上角按钮，自动巡检所有项目中的超时卡点、未闭环线上 Bug 与近 48h 交付情况。
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};