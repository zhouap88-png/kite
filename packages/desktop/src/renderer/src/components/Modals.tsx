import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type {
  Actor,
  AppSettings,
  DefectSource,
  Milestone,
  Project,
  RequirementPriority,
  RuntimeType,
  WorkItemKind,
} from '@relay-space/core/shared';
import { ROLE_ICON_PRESETS, resolveRoleIconKey, RoleAvatarBadge } from './SFIcons';

const ALL_TOOL_OPTIONS = [
  { key: 'list_dir', label: '浏览目录' },
  { key: 'read_file', label: '读取代码' },
  { key: 'grep_search', label: '搜索代码' },
  { key: 'update_spec', label: '编辑需求文档' },
  { key: 'ask_clarification', label: '发起澄清卡片' },
  { key: 'handoff_baton', label: '交接棒' },
  { key: 'check_ac_item', label: '勾选验收项' },
  { key: 'save_memory', label: '沉淀经验账本' },
  { key: 'spawn_subagent', label: '派生隔离 Subagent' },
  { key: 'mcp', label: '外部 MCP 工具' },
  { key: 'edit_file', label: '修改代码' },
  { key: 'write_file', label: '新建文件' },
  { key: 'run_command', label: '执行命令' },
  { key: 'git_diff', label: '查看 Diff' },
];

const ModalShell: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClose?: () => void;
  onSubmit?: (e: React.FormEvent) => void;
}> = ({ children, className = '', onClose, onSubmit }) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!onCloseRef.current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      onCloseRef.current?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const inner = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`glass-pop animate-pop-in ${className}`}
    >
      {children}
    </div>
  );
  return (
    <div
      data-modal-backdrop="true"
      onClick={() => onClose?.()}
      className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-black/20 backdrop-blur-xs"
    >
      {onSubmit ? (
        <form onSubmit={onSubmit} className="contents">
          {inner}
        </form>
      ) : (
        inner
      )}
    </div>
  );
};

const CloseButton: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <button
    type="button"
    onClick={onClose}
    className="rounded-full p-1 text-zinc-400 transition-all duration-150 hover:bg-black/[0.05] hover:text-zinc-700 active:scale-90"
  >
    <X className="h-4 w-4" />
  </button>
);

export const NewProjectModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreate: (input: { name: string; description: string; targetDate: string | null }) => Promise<void>;
}> = ({ open, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        targetDate: targetDate || null,
      });
      setName('');
      setDescription('');
      setTargetDate('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} className="w-[440px] rounded-[24px] p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-ink">新建项目</h2>
        <CloseButton onClose={onClose} />
      </div>

      <div className="space-y-3.5 text-[12px]">
        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">项目名称</label>
          <input
            autoFocus
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：v1.2 支付重构 / Q4 性能优化"
            className="input-field w-full rounded-xl px-3.5 py-2.5 text-[14px] text-ink outline-none"
          />
        </div>
        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">目标截止日期（可选）</label>
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="input-field w-full rounded-xl px-3.5 py-2 text-[13px] text-ink outline-none"
          />
        </div>
        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">一句话目标（可选）</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="这个阶段要交付什么核心目标..."
            className="input-field w-full rounded-xl px-3.5 py-2 text-[13px] text-ink outline-none"
          />
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 transition-colors duration-150 hover:bg-black/[0.05]"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={submitting || !name.trim()}
          className="btn-primary rounded-full px-5 py-2 text-[12px] font-medium"
        >
          {submitting ? '创建中...' : '创建项目'}
        </button>
      </div>
    </ModalShell>
  );
};

export const FixForwardBugModal: React.FC<{
  open: boolean;
  parentReqId: string;
  parentTitle: string;
  onClose: () => void;
  onCreate: (input: {
    title: string;
    defectSource: DefectSource;
    reproSteps: string;
  }) => Promise<void>;
}> = ({ open, parentReqId, parentTitle, onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [defectSource, setDefectSource] = useState<DefectSource>('prod');
  const [reproSteps, setReproSteps] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({ title: title.trim(), defectSource, reproSteps: reproSteps.trim() });
      setTitle('');
      setReproSteps('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} className="w-[460px] rounded-[24px] p-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-ink">线上缺陷 · 修复前滚</h2>
        <CloseButton onClose={onClose} />
      </div>
      <p className="mb-4 text-[12px] text-zinc-400">
        关联原需求 {parentReqId}「{parentTitle}」，自动拉起热修 Worktree，不破坏原交付记录。
      </p>

      <div className="space-y-3.5 text-[12px]">
        <div>
          <label className="mb-1 block font-medium text-zinc-500">缺陷描述</label>
          <input
            autoFocus
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：并发支付回调偶发重复扣减库存"
            className="input-field w-full rounded-xl px-3.5 py-2.5 text-[13px] text-ink outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-zinc-500">缺陷来源</label>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { k: 'prod', l: '线上监控' },
              { k: 'user', l: '业务/用户' },
              { k: 'qa', l: '测试团队' },
              { k: 'uat', l: 'UAT 验收' },
            ].map((s) => (
              <button
                key={s.k}
                type="button"
                onClick={() => setDefectSource(s.k as DefectSource)}
                className={`rounded-xl py-1.5 text-[11px] font-medium transition-all duration-200 ease-spring active:scale-95 ${
                  defectSource === s.k
                    ? 'btn-danger'
                    : 'bg-inset text-zinc-600 hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                }`}
              >
                {s.l}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="mb-1 block font-medium text-zinc-500">复现步骤 / 报错日志</label>
          <textarea
            rows={3}
            value={reproSteps}
            onChange={(e) => setReproSteps(e.target.value)}
            placeholder="贴入报错堆栈或复现路径，@研发 将直接复现并补回归测试..."
            className="input-field w-full rounded-xl px-3.5 py-2 text-[13px] text-ink outline-none"
          />
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-4 py-2 text-[12px] text-zinc-600 transition-colors duration-150 hover:bg-black/[0.05]"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={submitting || !title.trim()}
          className="btn-danger rounded-full px-5 py-2 text-[12px] font-medium"
        >
          {submitting ? '创建修复单中...' : '创建修复单'}
        </button>
      </div>
    </ModalShell>
  );
};

export const NewRequirementModal: React.FC<{
  open: boolean;
  projects: Project[];
  milestones: Milestone[];
  defaultProjectId: string | null;
  onClose: () => void;
  onCreate: (input: {
    title: string;
    kind: WorkItemKind;
    initialPrompt: string;
    projectId: string | null;
    milestoneId: string | null;
    priority: RequirementPriority;
    workflowTier: 'auto' | 'lite' | 'full';
    dueDate: string | null;
  }) => Promise<void>;
}> = ({ open, projects, milestones, defaultProjectId, onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<WorkItemKind>('feature');
  const [prompt, setPrompt] = useState('');
  const [projectId, setProjectId] = useState<string>(defaultProjectId ?? '');
  const [milestoneId, setMilestoneId] = useState<string>('');
  const [priority, setPriority] = useState<RequirementPriority>('p1');
  const [workflowTier, setWorkflowTier] = useState<'auto' | 'lite' | 'full'>('lite');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setProjectId(defaultProjectId ?? '');
      setMilestoneId('');
      setKind('feature');
      setWorkflowTier('lite');
    }
  }, [open, defaultProjectId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({
        title: title.trim(),
        kind,
        initialPrompt: prompt.trim() || title.trim(),
        projectId: projectId || null,
        milestoneId: milestoneId || null,
        priority,
        workflowTier,
        dueDate: dueDate || null,
      });
      setTitle('');
      setPrompt('');
      setDueDate('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell onClose={onClose} onSubmit={handleSubmit} className="w-[480px] rounded-[24px] p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-ink">新建需求</h2>
        <CloseButton onClose={onClose} />
      </div>

      <div className="space-y-3.5 text-[12px]">
        <div className="flex items-center gap-1.5">
          {(
            [
              { k: 'feature', l: '需求 Feature' },
              { k: 'bug', l: '缺陷 Bug' },
              { k: 'chore', l: '优化 Chore' },
            ] as const
          ).map((item) => (
            <button
              key={item.k}
              type="button"
              onClick={() => setKind(item.k)}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition-all duration-200 ease-spring active:scale-95 ${
                kind === item.k
                  ? item.k === 'bug'
                    ? 'btn-danger'
                    : 'btn-primary'
                  : 'bg-inset text-zinc-600 hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
              }`}
            >
              {item.l}
            </button>
          ))}
        </div>

        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">标题</label>
          <input
            autoFocus
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：订单 30 分钟未支付自动关单"
            className="input-field w-full rounded-xl px-3.5 py-2.5 text-[14px] text-ink outline-none"
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="mb-1 block font-medium text-zinc-500">所属项目</label>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="input-field w-full cursor-pointer rounded-xl px-2.5 py-2 text-[12px] text-ink outline-none"
            >
              <option value="">需求池</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-zinc-500">版本里程碑</label>
            <select
              value={milestoneId}
              onChange={(e) => setMilestoneId(e.target.value)}
              className="input-field w-full cursor-pointer rounded-xl px-2.5 py-2 text-[12px] text-ink outline-none"
            >
              <option value="">未规划版本</option>
              {milestones
                .filter((m) => !projectId || m.projectId === projectId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-zinc-500">优先级</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as RequirementPriority)}
              className="input-field w-full cursor-pointer rounded-xl px-2.5 py-2 text-[12px] text-ink outline-none"
            >
              <option value="p0">P0 紧急</option>
              <option value="p1">P1 高</option>
              <option value="p2">P2 普通</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">
            推进模式（默认极速直出，复杂跨角色任务可选规格接力）
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { key: 'lite', label: '极速直出', desc: '单 Agent 直接编码跑门禁' },
              { key: 'full', label: '规格接力', desc: '澄清→方案→编码→验收' },
              { key: 'auto', label: '自动分级', desc: '按意图自动识别' },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setWorkflowTier(t.key as 'auto' | 'lite' | 'full')}
                className={`rounded-xl px-2.5 py-2 text-left transition-all duration-200 ease-spring active:scale-[0.97] ${
                  workflowTier === t.key
                    ? 'btn-primary'
                    : 'bg-inset text-zinc-700 hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                }`}
              >
                <div className="text-[11px] font-medium">{t.label}</div>
                <div
                  className={`mt-0.5 text-[10px] ${
                    workflowTier === t.key ? 'text-white/70' : 'text-zinc-400'
                  }`}
                >
                  {t.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">
            补充描述（可选，留空即按标题直接启动）
          </label>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              workflowTier === 'lite'
                ? '补充报错栈、目标文件或验收条件，研发 Agent 将在独立 Worktree 直接开工...'
                : '描述你想实现的效果与边界，产品经理与架构师将协同拆解 Living Spec...'
            }
            className="input-field w-full rounded-xl px-3.5 py-2.5 text-[14px] text-ink outline-none"
          />
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 transition-colors duration-150 hover:bg-black/[0.05]"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={submitting || !title.trim()}
          className="btn-primary rounded-full px-5 py-2 text-[12px] font-medium"
        >
          {submitting ? '创建中...' : workflowTier === 'lite' ? '立即开工' : '开始推进'}
        </button>
      </div>
    </ModalShell>
  );
};

export const RolesManagerModal: React.FC<{
  open: boolean;
  actors: Actor[];
  onClose: () => void;
  onCreate: (input: {
    name: string;
    kind: Actor['kind'];
    avatar: string;
    systemPrompt: string;
    allowedTools: string[];
    runtimeType: RuntimeType;
  }) => Promise<void>;
  onUpdate: (
    id: string,
    patch: {
      name: string;
      kind: Actor['kind'];
      avatar: string;
      systemPrompt: string;
      allowedTools: string[];
      runtimeType: RuntimeType;
    }
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}> = ({ open, actors, onClose, onCreate, onUpdate, onDelete }) => {
  const agents = actors.filter((a) => a.id !== 'actor_human_local');
  const [selectedId, setSelectedId] = useState<string | 'new'>(agents[0]?.id ?? 'new');
  const [detectedRuntimes, setDetectedRuntimes] = useState<
    Array<{ type: RuntimeType; label: string; available: boolean }>
  >([
    { type: 'native', label: 'Kite 内置原生 Runtime（推荐）', available: true },
    { type: 'workbuddy', label: 'WorkBuddy (ACP 协议)', available: false },
    { type: 'codebuddy', label: 'CodeBuddy CLI (ACP 协议)', available: false },
    { type: 'claude_code', label: 'Claude Code CLI', available: false },
    { type: 'codex', label: 'Codex CLI', available: false },
    { type: 'qoder', label: 'Qoder CN CLI', available: false },
    { type: 'acp', label: '通用 ACP 引擎', available: false },
  ]);

  const selected = selectedId === 'new' ? null : agents.find((a) => a.id === selectedId) ?? null;

  const [name, setName] = useState(selected?.name ?? '');
  const [kind, setKind] = useState<Actor['kind']>(selected?.kind ?? 'agent');
  const [avatar, setAvatar] = useState(
    selected ? resolveRoleIconKey(selected.avatar, selected.roleKey) : 'sparkle'
  );
  const [runtimeType, setRuntimeType] = useState<RuntimeType>(selected?.runtimeType ?? 'native');
  const [systemPrompt, setSystemPrompt] = useState(selected?.systemPrompt ?? '');
  const [allowedTools, setAllowedTools] = useState<string[]>(
    selected?.allowedTools ?? ['list_dir', 'read_file', 'grep_search', 'handoff_baton']
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    void window.relayApi.detectRuntimes().then(setDetectedRuntimes);
    const list = actors.filter((a) => a.id !== 'actor_human_local');
    const target =
      (selectedId !== 'new' ? list.find((a) => a.id === selectedId) : null) ?? list[0] ?? null;
    if (target) {
      setSelectedId(target.id);
      setName(target.name);
      setKind(target.kind);
      setAvatar(resolveRoleIconKey(target.avatar, target.roleKey));
      setRuntimeType(target.runtimeType ?? 'native');
      setSystemPrompt(target.systemPrompt ?? '');
      setAllowedTools(target.allowedTools);
    } else {
      setSelectedId('new');
      setName('');
      setKind('agent');
      setAvatar('sparkle');
      setRuntimeType('native');
      setSystemPrompt('');
      setAllowedTools(['list_dir', 'read_file', 'grep_search', 'handoff_baton']);
    }
  }, [open, actors]);

  if (!open) return null;

  const selectRole = (role: Actor | 'new') => {
    if (role === 'new') {
      setSelectedId('new');
      setName('');
      setKind('agent');
      setAvatar('sparkle');
      setRuntimeType('native');
      setSystemPrompt('');
      setAllowedTools(['list_dir', 'read_file', 'grep_search', 'handoff_baton']);
    } else {
      setSelectedId(role.id);
      setName(role.name);
      setKind(role.kind);
      setAvatar(resolveRoleIconKey(role.avatar, role.roleKey));
      setRuntimeType(role.runtimeType ?? 'native');
      setSystemPrompt(role.systemPrompt ?? '');
      setAllowedTools(role.allowedTools);
    }
  };

  const toggleTool = (key: string) => {
    setAllowedTools((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (selectedId === 'new') {
        await onCreate({ name: name.trim(), kind, avatar, systemPrompt, allowedTools, runtimeType });
      } else {
        await onUpdate(selectedId, {
          name: name.trim(),
          kind,
          avatar,
          systemPrompt,
          allowedTools,
          runtimeType,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell onClose={onClose} className="flex h-[580px] w-[740px] overflow-hidden rounded-[24px]">
      {/* Left Role List */}
      <div className="flex w-52 flex-col border-r border-black/[0.06] bg-inset/70 p-3">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[12px] font-semibold text-zinc-700">群成员角色</span>
          <button
            type="button"
            onClick={() => selectRole('new')}
            className="rounded-full p-1 text-zinc-500 transition-all duration-150 hover:bg-black/[0.06] hover:text-zinc-900 active:scale-90"
            title="新增自定义角色"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {agents.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => selectRole(a)}
              className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12px] font-medium transition-all duration-200 ease-spring active:scale-[0.98] ${
                selectedId === a.id
                  ? 'bg-white text-ink shadow-[0_1px_3px_rgba(0,0,0,0.07)]'
                  : 'text-zinc-600 hover:bg-black/[0.04]'
              }`}
            >
              <span
                className={`absolute left-[3px] top-1/2 h-4 w-[2.5px] -translate-y-1/2 rounded-full bg-accent transition-all duration-250 ease-spring ${
                  selectedId === a.id ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
                }`}
              />
              <RoleAvatarBadge avatar={a.avatar} roleKey={a.roleKey} size="xs" />
              <span className="truncate">{a.name}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => selectRole('new')}
          className="mt-2 flex items-center justify-center gap-1 rounded-xl border border-dashed border-black/15 py-2 text-[12px] font-medium text-zinc-600 transition-all duration-150 hover:border-accent/50 hover:bg-white hover:text-accent active:scale-[0.98]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>自定义新角色</span>
        </button>
      </div>

      {/* Right Role Editor */}
      <form onSubmit={handleSave} className="flex flex-1 flex-col p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-ink">
            {selectedId === 'new' ? '新建自定义角色' : `编辑「${selected?.name}」`}
          </h2>
          <CloseButton onClose={onClose} />
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto pr-1 text-[12px]">
          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">
              角色名称（会直接出现在快捷 @ 呼唤栏中）
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：前端、测试、UI设计、安全审计"
              className="input-field w-full rounded-xl px-3.5 py-2 text-[13px] text-ink outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">选择图标</label>
            <div className="grid grid-cols-4 gap-2">
              {ROLE_ICON_PRESETS.map((preset) => {
                const Icon = preset.Icon;
                const active = avatar === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => setAvatar(preset.key)}
                    className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-[11px] font-medium ring-1 ring-inset transition-all duration-200 ease-spring active:scale-[0.96] ${
                      active
                        ? `${preset.bg} ring-2 ring-ink/50`
                        : 'bg-inset text-zinc-700 ring-black/[0.04] hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">执行主体类型（岗位与人解耦）</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind('agent')}
                className={`rounded-xl px-3 py-2 text-left text-[11px] font-medium transition-all duration-200 ease-spring active:scale-[0.98] ${
                  kind === 'agent'
                    ? 'btn-primary'
                    : 'bg-inset text-zinc-700 hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                }`}
              >
                <div>AI 智能体</div>
                <div className={`text-[10px] ${kind === 'agent' ? 'text-white/70' : 'text-zinc-400'}`}>
                  接棒后自动运行 Runtime
                </div>
              </button>
              <button
                type="button"
                onClick={() => setKind('human_feishu')}
                className={`rounded-xl px-3 py-2 text-left text-[11px] font-medium transition-all duration-200 ease-spring active:scale-[0.98] ${
                  kind !== 'agent'
                    ? 'btn-primary'
                    : 'bg-inset text-zinc-700 hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                }`}
              >
                <div>真实成员（真人）</div>
                <div className={`text-[10px] ${kind !== 'agent' ? 'text-white/70' : 'text-zinc-400'}`}>
                  接棒后暂停等真人回复/改文档
                </div>
              </button>
            </div>
          </div>

          {kind === 'agent' && (
          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">运行引擎 (Agent Runtime)</label>
            <div className="grid grid-cols-3 gap-2">
              {detectedRuntimes.map((rt) => {
                const active = runtimeType === rt.type;
                return (
                  <button
                    key={rt.type}
                    type="button"
                    onClick={() => setRuntimeType(rt.type)}
                    className={`rounded-xl px-2.5 py-2 text-left text-[11px] font-medium transition-all duration-200 ease-spring active:scale-[0.97] ${
                      active
                        ? 'btn-primary'
                        : 'bg-inset text-zinc-700 hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                    }`}
                  >
                    <div className="truncate">{rt.label.replace('（推荐）', '')}</div>
                    <div
                      className={`mt-0.5 text-[10px] ${
                        active
                          ? 'text-white/70'
                          : rt.available
                            ? 'text-success'
                            : 'text-zinc-400'
                      }`}
                    >
                      {rt.available ? '已就绪' : '未检测到 CLI'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          )}

          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">职责与指令（Prompt）</label>
            <textarea
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="描述这个角色在群里负责什么、怎么协作、产出什么..."
              className="input-field w-full rounded-xl px-3.5 py-2.5 leading-relaxed text-zinc-800 outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">允许使用的能力</label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_TOOL_OPTIONS.map((t) => {
                const active = allowedTools.includes(t.key);
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => toggleTool(t.key)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-all duration-200 ease-spring active:scale-95 ${
                      active
                        ? 'btn-primary'
                        : 'bg-inset text-zinc-600 ring-1 ring-inset ring-black/[0.04] hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-black/[0.06] pt-4">
          {selectedId !== 'new' && !selected?.roleKey ? (
            <button
              type="button"
              onClick={async () => {
                await onDelete(selectedId);
                selectRole(agents[0] ?? 'new');
              }}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] text-danger transition-colors duration-150 hover:bg-danger-soft active:scale-95"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>删除角色</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 transition-colors duration-150 hover:bg-black/[0.05]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="btn-primary rounded-full px-5 py-2 text-[12px] font-medium"
            >
              {saving ? '保存中...' : '保存角色'}
            </button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
};

export const SettingsModal: React.FC<{
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
}> = ({ open, settings, onClose, onSave }) => {
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm(settings);
  }, [open, settings]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell onClose={onClose} onSubmit={handleSave} className="w-[480px] rounded-[24px] p-6">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-ink">模型与通道设置</h2>
        <CloseButton onClose={onClose} />
      </div>

      <div className="space-y-4 text-[12px]">
        <div>
          <label className="mb-1.5 block font-medium text-zinc-500">模型服务</label>
          <select
            value={form.provider}
            onChange={(e) =>
              setForm({ ...form, provider: e.target.value as AppSettings['provider'] })
            }
            className="input-field w-full cursor-pointer rounded-xl px-3 py-2.5 text-ink outline-none"
          >
            <option value="demo">Demo 模拟模式（无需 API Key）</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="openai">OpenAI</option>
            <option value="openai_compatible">OpenAI 兼容接口（DeepSeek / OpenRouter / Ollama）</option>
          </select>
        </div>

        {form.provider !== 'demo' && (
          <>
            <div>
              <label className="mb-1.5 block font-medium text-zinc-500">API Key</label>
              <input
                type="password"
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder="sk-..."
                className="input-field w-full rounded-xl px-3 py-2.5 text-ink outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-zinc-500">模型名称</label>
                <input
                  value={form.defaultModel}
                  onChange={(e) => setForm({ ...form, defaultModel: e.target.value })}
                  placeholder="claude-sonnet-4-20250514"
                  className="input-field w-full rounded-xl px-3 py-2.5 text-ink outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-zinc-500">Base URL（可选）</label>
                <input
                  value={form.baseUrl}
                  onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                  className="input-field w-full rounded-xl px-3 py-2.5 text-ink outline-none"
                />
              </div>
            </div>
          </>
        )}

        <div className="rounded-2xl bg-inset p-3.5 ring-1 ring-inset ring-black/[0.04]">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium text-zinc-800">多客户端联机协同 (kite-server)</span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-zinc-500">
              留空为纯单机模式
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={form.syncServerUrl ?? ''}
              onChange={(e) => setForm({ ...form, syncServerUrl: e.target.value })}
              placeholder="http://127.0.0.1:7878"
              className="input-field rounded-xl bg-white px-2.5 py-2 text-zinc-800 outline-none"
            />
            <input
              value={form.userDisplayName ?? ''}
              onChange={(e) => setForm({ ...form, userDisplayName: e.target.value })}
              placeholder="我的显示昵称（如 王PM）"
              className="input-field rounded-xl bg-white px-2.5 py-2 text-zinc-800 outline-none"
            />
          </div>
        </div>

        <div className="rounded-2xl bg-inset p-3.5 ring-1 ring-inset ring-black/[0.04]">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium text-zinc-800">飞书长连接投影（v0.2）</span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-zinc-500">
              无需公网
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={form.feishuAppId}
              onChange={(e) => setForm({ ...form, feishuAppId: e.target.value })}
              placeholder="App ID"
              className="input-field rounded-xl bg-white px-2.5 py-2 text-zinc-800 outline-none"
            />
            <input
              type="password"
              value={form.feishuAppSecret}
              onChange={(e) => setForm({ ...form, feishuAppSecret: e.target.value })}
              placeholder="App Secret"
              className="input-field rounded-xl bg-white px-2.5 py-2 text-zinc-800 outline-none"
            />
          </div>
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 transition-colors duration-150 hover:bg-black/[0.05]"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={saving}
          className="btn-primary rounded-full px-5 py-2 text-[12px] font-medium"
        >
          {saving ? '保存中...' : '保存'}
        </button>
      </div>
    </ModalShell>
  );
};