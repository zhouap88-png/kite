import { desktop } from '../utils/platform';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposingEvent } from '../utils/ime';
import {
  Check,
  ChevronsUpDown,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Plus,
} from 'lucide-react';
import type { Workspace } from '@relay-space/core/shared';

function shortenHomePath(rawPath: string | undefined | null): string {
  if (!rawPath) return '';
  return rawPath.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~');
}

export interface WorkspaceSwitcherProps {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  collapsed: boolean;
  onSelectWorkspace: (workspaceId: string) => void;
  onPickWorkspace: () => void;
  onRevealInFinder?: (workspaceId: string) => void;
}

export const WorkspaceSwitcher: React.FC<WorkspaceSwitcherProps> = ({
  workspaces,
  activeWorkspaceId,
  collapsed,
  onSelectWorkspace,
  onPickWorkspace,
  onRevealInFinder,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const uniqueWorkspaces = useMemo(
    () => Array.from(new Map(workspaces.map((w) => [w.id, w])).values()),
    [workspaces]
  );

  const activeWorkspace = useMemo(
    () => uniqueWorkspaces.find((w) => w.id === activeWorkspaceId) ?? uniqueWorkspaces[0] ?? null,
    [uniqueWorkspaces, activeWorkspaceId]
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const handleTriggerClick = () => {
    if (uniqueWorkspaces.length === 0) {
      onPickWorkspace();
      return;
    }
    setOpen((prev) => !prev);
  };

  return (
    <div ref={containerRef} className="relative">
      {collapsed ? (
        <button
          type="button"
          data-testid="workspace-switcher-trigger"
          onClick={handleTriggerClick}
          title={
            activeWorkspace
              ? `当前仓库：${activeWorkspace.name}\n${activeWorkspace.repoPath}`
              : '点击选择本地代码仓库'
          }
          className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-white/80 text-ink shadow-[0_1px_3px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.07] transition hover:bg-white active:scale-95"
        >
          {activeWorkspace ? (
            <FolderGit2 className="h-4 w-4 text-[#007AFF]" strokeWidth={1.65} />
          ) : (
            <FolderOpen className="h-4 w-4 text-zinc-500" strokeWidth={1.65} />
          )}
        </button>
      ) : activeWorkspace ? (
        <button
          type="button"
          data-testid="workspace-switcher-trigger"
          onClick={handleTriggerClick}
          title={`切换或添加本地代码仓库\n当前路径：${activeWorkspace.repoPath}`}
          className={`flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left transition-all duration-150 active:scale-[0.99] ${
            open
              ? 'bg-white shadow-[0_2px_10px_rgba(0,0,0,0.07)] ring-1 ring-black/[0.08]'
              : 'bg-white/60 ring-1 ring-black/[0.05] hover:bg-white/90 hover:shadow-[0_1px_4px_rgba(0,0,0,0.05)]'
          }`}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF2FF] text-[#007AFF] ring-1 ring-[#007AFF]/15">
            <FolderGit2 className="h-4 w-4" strokeWidth={1.7} />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold tracking-tight text-ink">
                {activeWorkspace.name}
              </span>
              {activeWorkspace.defaultBranch && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-black/[0.05] px-1.5 py-px font-mono text-[10px] text-zinc-600">
                  <GitBranch className="h-2.5 w-2.5 text-zinc-400" strokeWidth={1.75} />
                  <span>{activeWorkspace.defaultBranch}</span>
                </span>
              )}
            </span>
            <span className="mt-0.5 block truncate font-mono text-[10.5px] text-zinc-500">
              {shortenHomePath(activeWorkspace.repoPath) || '企业共享代码仓库'}
            </span>
          </span>

          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.75} />
        </button>
      ) : (
        <button
          type="button"
          data-testid="workspace-switcher-trigger"
          onClick={onPickWorkspace}
          className="flex w-full items-center gap-2.5 rounded-[14px] border border-dashed border-black/15 bg-white/55 px-2.5 py-2 text-left transition hover:border-[#007AFF]/45 hover:bg-white active:scale-[0.99]"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-zinc-100 text-zinc-500">
            <FolderOpen className="h-4 w-4" strokeWidth={1.65} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-semibold text-ink">
              选择本地代码仓库…
            </span>
            <span className="mt-0.5 block truncate text-[10.5px] text-zinc-500">
              点击绑定 Git 目录开始协作
            </span>
          </span>
          <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.75} />
        </button>
      )}

      {open && uniqueWorkspaces.length > 0 && (
        <div
          className={`glass-pop absolute bottom-full z-50 mb-2 animate-pop-in rounded-[18px] p-1.5 ${
            collapsed ? 'left-0 w-[268px]' : 'left-0 right-0 min-w-[244px]'
          }`}
        >
          <div className="flex items-center justify-between px-2.5 pb-1 pt-1">
            <span className="text-[10.5px] font-semibold tracking-wide text-zinc-400">
              已绑定的代码仓库
            </span>
            <span className="font-mono text-[10px] text-zinc-400">{uniqueWorkspaces.length}</span>
          </div>

          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {uniqueWorkspaces.map((ws) => {
              const selected = activeWorkspace?.id === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  data-testid={`workspace-option-${ws.id}`}
                  onClick={() => {
                    onSelectWorkspace(ws.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                    selected ? 'bg-[#EAF2FF]/80 text-ink' : 'text-zinc-700 hover:bg-black/[0.04]'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <FolderGit2
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        selected ? 'text-[#007AFF]' : 'text-zinc-400'
                      }`}
                      strokeWidth={1.7}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-semibold text-ink">
                          {ws.name}
                        </span>
                        {ws.defaultBranch && (
                          <span className="shrink-0 rounded bg-black/[0.05] px-1 font-mono text-[9.5px] text-zinc-500">
                            {ws.defaultBranch}
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-zinc-500">
                        {shortenHomePath(ws.repoPath) || '企业共享仓库'}
                      </div>
                    </div>
                  </div>
                  {selected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#007AFF]" strokeWidth={2.2} />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 space-y-0.5 border-t border-black/[0.06] pt-1.5">
            <button
              type="button"
              data-testid="workspace-add-btn"
              onClick={() => {
                setOpen(false);
                onPickWorkspace();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-[12px] font-medium text-zinc-700 transition hover:bg-black/[0.04] hover:text-ink"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#007AFF]" strokeWidth={1.7} />
              <span>打开其他本地 Git 仓库…</span>
            </button>

            {activeWorkspace && onRevealInFinder && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onRevealInFinder(activeWorkspace.id);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11.5px] text-zinc-500 transition hover:bg-black/[0.04] hover:text-ink"
              >
                <ExternalLink className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.65} />
                <span>在{desktop.fileManager}中查看当前目录</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
