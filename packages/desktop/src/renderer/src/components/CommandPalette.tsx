import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FolderKanban,
  Inbox,
  Plus,
  Search,
  Settings,
  Users,
  Zap,
} from 'lucide-react';
import {
  STAGE_LABELS,
  type Actor,
  type Project,
  type Requirement,
} from '@relay-space/core/shared';
import { Kbd, StagePill } from './ui';
import { isImeComposingEvent } from '../utils/ime';
import { RoleRuntimeNotice } from './RoleRuntimeNotice';

interface CommandPaletteProps {
  open: boolean;
  actors?: Actor[];
  onClose: () => void;
  projects: Project[];
  requirements: Requirement[];
  activeReqId: string | null;
  onSelectRequirement: (reqId: string) => void;
  onSelectProject: (projectId: string | null) => void;
  onNewRequirement: () => void;
  onQuickCreateRequirement?: (title: string) => void;
  onNewProject: () => void;
  onExportReport: () => void;
  onOpenRoles: () => void;
  onOpenSettings: () => void;
  onOpenInbox?: () => void;
  inboxCount?: number;
}

interface PaletteItem {
  key: string;
  icon?: React.FC<{ className?: string }>;
  mono?: string;
  label: string;
  stage?: Requirement['stage'];
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  actors = [],
  onClose,
  projects,
  requirements,
  activeReqId,
  onSelectRequirement,
  onSelectProject,
  onNewRequirement,
  onQuickCreateRequirement,
  onNewProject,
  onExportReport,
  onOpenRoles,
  onOpenSettings,
  onOpenInbox,
  inboxCount = 0,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Capture-phase ESC interception ensures CommandPalette closes cleanly even if focus moved
    // via Tab onto a result button, without leaking ESC to underlying modals/settings.
    const onCaptureKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isImeComposingEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener('keydown', onCaptureKeyDown, true);
    return () => window.removeEventListener('keydown', onCaptureKeyDown, true);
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

  const sections = useMemo(() => {
    const trimmed = query.trim();
    const quick: PaletteItem[] = [
      ...(trimmed && onQuickCreateRequirement
        ? [
            {
              key: 'quick-lite-req',
              icon: Zap,
              label: `极速直出：「${trimmed}」（隔离分支立即开工）`,
              run: () => onQuickCreateRequirement(trimmed),
            } as PaletteItem,
          ]
        : []),
      ...(onOpenInbox
        ? [
            {
              key: 'open-inbox',
              icon: Inbox,
              label:
                inboxCount > 0
                  ? `打开待我处理收件箱（${inboxCount} 项待拍板）`
                  : '打开待我处理收件箱 (Inbox)',
              run: onOpenInbox,
            } as PaletteItem,
          ]
        : []),
      { key: 'new-req', icon: Plus, label: '新建需求（完整表单）', run: onNewRequirement },
      { key: 'new-proj', icon: FolderKanban, label: '新建项目', run: onNewProject },
      ...(activeReqId
        ? [
            {
              key: 'export',
              icon: Download,
              label: '下载当前需求完整交付报告 (.md)',
              run: onExportReport,
            } as PaletteItem,
          ]
        : []),
      { key: 'roles', icon: Users, label: '管理自定义角色与真人成员', run: onOpenRoles },
      { key: 'settings', icon: Settings, label: '打开模型与联机设置', run: onOpenSettings },
    ];
    const reqItems: PaletteItem[] = matchedReqs.map((r) => ({
      key: `req-${r.id}`,
      mono: r.id,
      label: r.title,
      stage: r.stage,
      run: () => onSelectRequirement(r.id),
    }));
    const projItems: PaletteItem[] = matchedProjects.map((p) => ({
      key: `proj-${p.id}`,
      icon: FolderKanban,
      label: p.name,
      run: () => onSelectProject(p.id),
    }));
    return [
      ...(reqItems.length > 0 ? [{ title: '需求列表', items: reqItems }] : []),
      { title: '快捷操作', items: quick },
      ...(projItems.length > 0 ? [{ title: '项目', items: projItems }] : []),
    ];
  }, [
    query,
    matchedReqs,
    matchedProjects,
    activeReqId,
    onNewRequirement,
    onQuickCreateRequirement,
    onNewProject,
    onExportReport,
    onOpenRoles,
    onOpenSettings,
    onOpenInbox,
    inboxCount,
    onSelectRequirement,
    onSelectProject,
  ]);

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  useEffect(() => {
    setActiveIdx(0);
  }, [q]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIdx]);

  if (!open) return null;

  const runAndClose = (fn: () => void) => {
    onClose();
    fn();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (isImeComposingEvent(e)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (flat.length ? (i + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = flat[activeIdx];
      if (item) runAndClose(item.run);
    }
  };

  let idx = -1;

  return (
    <div
      data-testid="command-palette-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-[70] flex animate-fade-in items-start justify-center bg-black/20 pt-[14vh] backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-pop w-[540px] animate-pop-in overflow-hidden rounded-[22px]"
      >
        <div className="flex items-center gap-2.5 border-b border-black/[0.06] px-4 py-3.5">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="搜索需求、项目，或输入一句话回车极速直出..."
            className="flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-zinc-400"
          />
          <Kbd>ESC</Kbd>
        </div>

        {query.trim() && onQuickCreateRequirement && <RoleRuntimeNotice actors={actors} />}
        <div ref={listRef} className="max-h-[380px] overflow-y-auto p-2 text-[12px]">
          {flat.length === 0 && (
            <div className="px-2.5 py-8 text-center text-[12px] text-zinc-400">
              没有匹配「{query}」的需求或项目
            </div>
          )}
          {sections.map((section) => (
            <div key={section.title} className="mb-2 last:mb-0">
              <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wide text-zinc-400">
                {section.title}
              </div>
              {section.items.map((item) => {
                idx += 1;
                const myIdx = idx;
                const isActive = myIdx === activeIdx;
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    data-idx={myIdx}
                    onClick={() => runAndClose(item.run)}
                    onMouseMove={() => setActiveIdx(myIdx)}
                    className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors duration-100 ${
                      isActive ? 'bg-accent-soft' : ''
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {Icon && (
                        <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-accent' : 'text-zinc-500'}`} />
                      )}
                      {item.mono && (
                        <span className="shrink-0 font-mono text-[11px] text-zinc-400">{item.mono}</span>
                      )}
                      <span className={`truncate font-medium ${isActive ? 'text-ink' : 'text-zinc-700'}`}>
                        {item.label}
                      </span>
                    </span>
                    {item.stage && <StagePill stage={item.stage} className="ml-2 shrink-0" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-black/[0.05] px-4 py-2 text-[10px] text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            导航
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>↵</Kbd>
            打开
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>esc</Kbd>
            关闭
          </span>
        </div>
      </div>
    </div>
  );
};
