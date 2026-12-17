import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FolderKanban,
  Plus,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import {
  STAGE_LABELS,
  type Project,
  type Requirement,
} from '@relay-space/core/shared';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  requirements: Requirement[];
  activeReqId: string | null;
  onSelectRequirement: (reqId: string) => void;
  onSelectProject: (projectId: string | null) => void;
  onNewRequirement: () => void;
  onNewProject: () => void;
  onExportReport: () => void;
  onOpenRoles: () => void;
  onOpenSettings: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  projects,
  requirements,
  activeReqId,
  onSelectRequirement,
  onSelectProject,
  onNewRequirement,
  onNewProject,
  onExportReport,
  onOpenRoles,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const q = query.trim().toLowerCase();

  const matchedReqs = useMemo(
    () =>
      requirements
        .filter((r) => !q || r.title.toLowerCase().includes(q) || r.id.toLowerCase().includes(q))
        .slice(0, 6),
    [requirements, q]
  );

  const matchedProjects = useMemo(
    () => projects.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 4),
    [projects, q]
  );

  if (!open) return null;

  const runAndClose = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[14vh] backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[540px] overflow-hidden rounded-[22px] bg-white/95 shadow-[0_24px_70px_rgba(0,0,0,0.18)] ring-1 ring-black/[0.08] backdrop-blur-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-black/[0.06] px-4 py-3.5">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // 输入法组合态按 ESC 是取消候选词，不视为关闭命令面板
              if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
              // 阻止冒泡到 window：避免命令面板与下层弹层（如设置弹窗）的 ESC 监听同时触发
              e.stopPropagation();
              onClose();
            }}
            placeholder="搜索需求、项目或输入操作命令..."
            className="flex-1 bg-transparent text-[14px] text-[#1D1D1F] outline-none placeholder:text-zinc-400"
          />
          <kbd className="rounded-md bg-[#F5F5F7] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2 text-[12px]">
          {/* Quick Actions */}
          <div className="mb-2">
            <div className="px-2.5 py-1 text-[10px] font-semibold text-zinc-400">快捷操作</div>
            <button
              onClick={() => runAndClose(onNewRequirement)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
            >
              <Plus className="h-3.5 w-3.5 text-zinc-500" />
              <span>新建需求作战群</span>
            </button>
            <button
              onClick={() => runAndClose(onNewProject)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
            >
              <FolderKanban className="h-3.5 w-3.5 text-zinc-500" />
              <span>新建项目</span>
            </button>
            {activeReqId && (
              <button
                onClick={() => runAndClose(onExportReport)}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
              >
                <Download className="h-3.5 w-3.5 text-zinc-500" />
                <span>下载当前需求完整交付报告 (.md)</span>
              </button>
            )}
            <button
              onClick={() => runAndClose(onOpenRoles)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
            >
              <Users className="h-3.5 w-3.5 text-zinc-500" />
              <span>管理自定义角色与真人成员</span>
            </button>
            <button
              onClick={() => runAndClose(onOpenSettings)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
            >
              <Settings className="h-3.5 w-3.5 text-zinc-500" />
              <span>打开模型与联机设置</span>
            </button>
          </div>

          {/* Requirements */}
          {matchedReqs.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[10px] font-semibold text-zinc-400">需求作战群</div>
              {matchedReqs.map((r) => (
                <button
                  key={r.id}
                  onClick={() => runAndClose(() => onSelectRequirement(r.id))}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[#F5F5F7]"
                >
                  <span className="truncate font-medium text-[#1D1D1F]">
                    <span className="mr-2 font-mono text-[11px] text-zinc-400">{r.id}</span>
                    {r.title}
                  </span>
                  <span className="shrink-0 rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] text-zinc-500">
                    {STAGE_LABELS[r.stage]}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Projects */}
          {matchedProjects.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold text-zinc-400">项目</div>
              {matchedProjects.map((p) => (
                <button
                  key={p.id}
                  onClick={() => runAndClose(() => onSelectProject(p.id))}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                >
                  <FolderKanban className="h-3.5 w-3.5 text-zinc-400" />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
