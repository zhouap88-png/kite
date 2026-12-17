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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-[440px] rounded-[24px] bg-white p-6 shadow-[0_24px_64px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.08]"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#1D1D1F]">新建项目</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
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
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 text-[14px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">目标截止日期（可选）</label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2 text-[13px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">一句话目标（可选）</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="这个阶段要交付什么核心目标..."
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2 text-[13px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="rounded-full bg-[#1D1D1F] px-5 py-2 text-[12px] font-medium text-white transition hover:bg-zinc-800 active:scale-[0.97] disabled:opacity-40"
          >
            {submitting ? '创建中...' : '创建项目'}
          </button>
        </div>
      </form>
    </div>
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-[460px] rounded-[24px] bg-white p-6 shadow-[0_24px_64px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.08]"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#1D1D1F]">线上缺陷 · 修复前滚</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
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
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 text-[13px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none focus:bg-white focus:ring-black/20"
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
                  className={`rounded-xl py-1.5 text-[11px] font-medium transition ${
                    defectSource === s.k
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#F5F5F7] text-zinc-600 hover:bg-zinc-200/70'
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
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2 text-[13px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none focus:bg-white focus:ring-black/20"
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[12px] text-zinc-600 hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="rounded-full bg-rose-600 px-5 py-2 text-[12px] font-medium text-white hover:bg-rose-500 active:scale-95 disabled:opacity-40"
          >
            {submitting ? '创建热修中...' : '拉起热修作战群'}
          </button>
        </div>
      </form>
    </div>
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
  const [workflowTier, setWorkflowTier] = useState<'auto' | 'lite' | 'full'>('auto');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setProjectId(defaultProjectId ?? '');
      setMilestoneId('');
      setKind('feature');
      setWorkflowTier('auto');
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
        initialPrompt: prompt.trim(),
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-[480px] rounded-[24px] bg-white p-6 shadow-[0_24px_64px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.08]"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#1D1D1F]">新建需求</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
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
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                  kind === item.k
                    ? item.k === 'bug'
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#1D1D1F] text-white'
                    : 'bg-[#F5F5F7] text-zinc-600 hover:bg-zinc-200/70'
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
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 text-[14px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block font-medium text-zinc-500">所属项目</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-xl bg-[#F5F5F7] px-2.5 py-2 text-[12px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none"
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
                className="w-full rounded-xl bg-[#F5F5F7] px-2.5 py-2 text-[12px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none"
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
                className="w-full rounded-xl bg-[#F5F5F7] px-2.5 py-2 text-[12px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none"
              >
                <option value="p0">P0 紧急</option>
                <option value="p1">P1 高</option>
                <option value="p2">P2 普通</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">
              工作流分级（按需求复杂度自动分流）
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { key: 'auto', label: '自动识别', desc: '按意图智能判断' },
                { key: 'lite', label: '轻量直通', desc: '跳过澄清直达研发' },
                { key: 'full', label: '标准全流程', desc: 'Spec→Task→编码验收' },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setWorkflowTier(t.key as 'auto' | 'lite' | 'full')}
                  className={`rounded-xl px-2.5 py-2 text-left transition active:scale-[0.98] ${
                    workflowTier === t.key
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/70'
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
              背景与想法（可选）
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="随便聊聊你想实现的效果，产品经理会结合你的代码库开始澄清..."
              className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 text-[14px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
            />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 transition hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="rounded-full bg-[#1D1D1F] px-5 py-2 text-[12px] font-medium text-white transition-all duration-150 hover:bg-zinc-800 active:scale-[0.97] disabled:opacity-40"
          >
            {submitting ? '创建中...' : '开始讨论'}
          </button>
        </div>
      </form>
    </div>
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
    { type: 'claude_code', label: 'Claude Code CLI', available: false },
    { type: 'codex', label: 'Codex CLI', available: false },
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-xs">
      <div className="flex h-[580px] w-[740px] overflow-hidden rounded-[24px] bg-white shadow-[0_24px_64px_rgba(0,0,0,0.16)] ring-1 ring-black/[0.08]">
        {/* Left Role List */}
        <div className="flex w-52 flex-col border-r border-black/[0.06] bg-[#F5F5F7] p-3">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-[12px] font-semibold text-zinc-700">群成员角色</span>
            <button
              type="button"
              onClick={() => selectRole('new')}
              className="rounded-full p-1 text-zinc-500 transition hover:bg-black/[0.06] hover:text-zinc-900"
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
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12px] font-medium transition ${
                  selectedId === a.id
                    ? 'bg-white text-[#1D1D1F] shadow-[0_1px_3px_rgba(0,0,0,0.07)]'
                    : 'text-zinc-600 hover:bg-black/[0.04]'
                }`}
              >
                <RoleAvatarBadge avatar={a.avatar} roleKey={a.roleKey} size="xs" />
                <span className="truncate">{a.name}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => selectRole('new')}
            className="mt-2 flex items-center justify-center gap-1 rounded-xl border border-dashed border-black/15 py-2 text-[12px] font-medium text-zinc-600 transition hover:bg-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>自定义新角色</span>
          </button>
        </div>

        {/* Right Role Editor */}
        <form onSubmit={handleSave} className="flex flex-1 flex-col p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
              {selectedId === 'new' ? '新建自定义角色' : `编辑「${selected?.name}」`}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="h-4 w-4" />
            </button>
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
                className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2 text-[13px] text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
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
                      className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-[11px] font-medium transition active:scale-[0.98] ${
                        active
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/70'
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
                  className={`rounded-xl px-3 py-2 text-left text-[11px] font-medium transition ${
                    kind === 'agent'
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/70'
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
                  className={`rounded-xl px-3 py-2 text-left text-[11px] font-medium transition ${
                    kind !== 'agent'
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/70'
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
                      className={`rounded-xl px-2.5 py-2 text-left text-[11px] font-medium transition active:scale-[0.98] ${
                        active
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/70'
                      }`}
                    >
                      <div className="truncate">{rt.label.replace('（推荐）', '')}</div>
                      <div
                        className={`mt-0.5 text-[10px] ${
                          active
                            ? 'text-white/70'
                            : rt.available
                              ? 'text-emerald-600'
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
                className="w-full rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 leading-relaxed text-zinc-800 ring-1 ring-inset ring-black/[0.06] outline-none transition focus:bg-white focus:ring-black/20"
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
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition active:scale-95 ${
                        active
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-[#F5F5F7] text-zinc-600 hover:bg-zinc-200/70'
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
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] text-rose-600 hover:bg-rose-50"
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
                className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="rounded-full bg-[#1D1D1F] px-5 py-2 text-[12px] font-medium text-white transition-all duration-150 hover:bg-zinc-800 active:scale-[0.97] disabled:opacity-40"
              >
                {saving ? '保存中...' : '保存角色'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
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

  // 按 ESC 关闭设置弹窗（仅弹窗打开时挂载全局监听；用 ref 保存 onClose 避免父级重渲染导致反复解绑）
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // isComposing：中文/日文输入法组合态按 ESC 是取消候选词，不应关闭弹窗
      // defaultPrevented：上层弹层（如 CommandPalette）已处理该 ESC，不再重复响应
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-xs">
      <form
        onSubmit={handleSave}
        className="w-[480px] rounded-[24px] bg-white p-6 shadow-[0_24px_64px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.08]"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#1D1D1F]">模型与通道设置</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-[12px]">
          <div>
            <label className="mb-1.5 block font-medium text-zinc-500">模型服务</label>
            <select
              value={form.provider}
              onChange={(e) =>
                setForm({ ...form, provider: e.target.value as AppSettings['provider'] })
              }
              className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2.5 text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none focus:bg-white focus:ring-black/20"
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
                  className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2.5 text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none focus:bg-white focus:ring-black/20"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block font-medium text-zinc-500">模型名称</label>
                  <input
                    value={form.defaultModel}
                    onChange={(e) => setForm({ ...form, defaultModel: e.target.value })}
                    placeholder="claude-sonnet-4-20250514"
                    className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2.5 text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none focus:bg-white focus:ring-black/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-zinc-500">Base URL（可选）</label>
                  <input
                    value={form.baseUrl}
                    onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                    placeholder="https://api.deepseek.com/v1"
                    className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2.5 text-[#1D1D1F] ring-1 ring-inset ring-black/[0.06] outline-none focus:bg-white focus:ring-black/20"
                  />
                </div>
              </div>
            </>
          )}

          <div className="rounded-2xl bg-[#F5F5F7] p-3.5 ring-1 ring-black/[0.04]">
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
                className="rounded-xl bg-white px-2.5 py-2 text-zinc-800 ring-1 ring-black/[0.05] outline-none"
              />
              <input
                value={form.userDisplayName ?? ''}
                onChange={(e) => setForm({ ...form, userDisplayName: e.target.value })}
                placeholder="我的显示昵称（如 王PM）"
                className="rounded-xl bg-white px-2.5 py-2 text-zinc-800 ring-1 ring-black/[0.05] outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[#F5F5F7] p-3.5 ring-1 ring-black/[0.04]">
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
                className="rounded-xl bg-white px-2.5 py-2 text-zinc-800 ring-1 ring-black/[0.05] outline-none"
              />
              <input
                type="password"
                value={form.feishuAppSecret}
                onChange={(e) => setForm({ ...form, feishuAppSecret: e.target.value })}
                placeholder="App Secret"
                className="rounded-xl bg-white px-2.5 py-2 text-zinc-800 ring-1 ring-black/[0.05] outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[12px] font-medium text-zinc-600 hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-[#1D1D1F] px-5 py-2 text-[12px] font-medium text-white transition-all duration-150 hover:bg-zinc-800 active:scale-[0.97]"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </form>
    </div>
  );
};
