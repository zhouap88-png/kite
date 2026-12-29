import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, ChevronRight, Copy, FolderGit2, GitFork, Loader2, ShieldAlert, Terminal, Wrench, X } from 'lucide-react';
import type {
  Actor,
  ActorPresenceInfo,
  ClarificationCardPayload,
  ForkMode,
  GateCardPayload,
  HandoffCardPayload,
  Message,
  RequirementStage,
  SpecDiffPayload,
  ToolApprovalCardPayload,
  ToolTracePayload,
  TwinMessagePayload,
} from '@relay-space/core/shared';
import {
  formatExecutedBy,
  getHandoffVerificationStatus,
  HANDOFF_VERIFICATION_LABELS,
  readExecutedBy,
  readImageAttachments,
  STAGE_LABELS,
} from '@relay-space/core/shared';
import { RoleAvatarBadge, SFDocIcon, SFShieldCheckIcon, SFSparkleIcon } from './SFIcons';
import { MarkdownView, type OpenFileCallback } from './MarkdownView';
import { isImeComposingEvent } from '../utils/ime';
import { parseFileReferenceToken } from './AgentTraceCard';

interface MessageCardProps {
  message: Message;
  actor?: Actor;
  currentActorId?: string;
  isChatMode?: boolean;
  isContinuation?: boolean;
  candidateActors?: Actor[];
  presenceById?: Map<string, ActorPresenceInfo>;
  onOpenSpec?: () => void;
  onOpenFile?: OpenFileCallback;
  onSubmitClarification: (messageId: string, answers: Record<string, string>) => Promise<void>;
  onResolveGate: (
    messageId: string,
    decision: 'approved' | 'rejected',
    feedback?: string,
    nextActorId?: string
  ) => Promise<void>;
  onResolveToolApproval?: (
    messageId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  onPromoteToAc?: (messageId: string) => Promise<void>;
  onPromoteToMemory?: (messageId: string) => Promise<void>;
  onForkFromMessage?: (messageId: string, mode: ForkMode) => Promise<void>;
}

const ExecutedByBadge: React.FC<{ payload: unknown; currentActorId: string }> = ({ payload, currentActorId }) => {
  const executedBy = readExecutedBy(payload);
  if (!executedBy) return null;
  const label = formatExecutedBy(
    executedBy.ownerActorId === currentActorId ? { ...executedBy, ownerName: '我' } : executedBy
  );
  return (
    <span
      title="谁的 AI · 工作模式 · 在哪台机器上执行"
      className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600"
    >
      {label}
    </span>
  );
};

export const ForkModeMenu: React.FC<{
  onSelect: (mode: ForkMode) => Promise<void>;
  align?: 'left' | 'right';
  compact?: boolean;
  triggerLabel?: string;
  testId?: string;
  onOpenChange?: (open: boolean) => void;
}> = ({
  onSelect,
  align = 'left',
  compact = false,
  triggerLabel,
  testId,
  onOpenChange,
}) => {
  const [open, setOpen] = useState(false);
  const [busyMode, setBusyMode] = useState<ForkMode | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    top?: number;
    bottom?: number;
  }>({ left: 12, top: 48 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const setMenuOpen = useCallback(
    (next: boolean) => {
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange]
  );

  const recomputePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 272;
    const estHeight = menuRef.current?.offsetHeight || 152;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    const desiredLeft = align === 'right' ? rect.right - menuWidth : rect.left;
    const left = Math.max(12, Math.min(desiredLeft, Math.max(12, vw - menuWidth - 12)));

    const spaceBelow = vh - rect.bottom;
    if (spaceBelow < estHeight + 24 && rect.top > estHeight + 24) {
      setCoords({ left, bottom: vh - rect.top + 6 });
    } else {
      setCoords({ left, top: rect.bottom + 6 });
    }
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    recomputePosition();
  }, [open, recomputePosition]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e)) {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    const onScrollOrResize = () => {
      recomputePosition();
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, recomputePosition, setMenuOpen]);

  const handleChoose = async (mode: ForkMode) => {
    if (busyMode) return;
    setBusyMode(mode);
    try {
      await onSelect(mode);
      setMenuOpen(false);
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId ?? (compact ? 'fork-message-btn' : 'header-fork-btn')}
        disabled={busyMode !== null}
        title="从此处分叉出一个独立会话或隔离 Git Worktree"
        onClick={() => setMenuOpen(!open)}
        className={
          compact
            ? 'inline-flex items-center gap-1 rounded-full bg-inset px-2 py-0.5 text-[10px] font-medium text-zinc-500 ring-1 ring-inset ring-black/[0.04] transition-all duration-150 hover:bg-white hover:text-ink hover:shadow-[0_1px_4px_rgba(0,0,0,0.08)] active:scale-95 disabled:opacity-50'
            : 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-black/10 px-2.5 py-0.5 text-[10.5px] font-medium text-zinc-600 transition-all duration-150 hover:border-ink hover:bg-white hover:text-ink active:scale-95 disabled:opacity-50'
        }
      >
        {busyMode ? (
          <Loader2 className={compact ? 'h-2.5 w-2.5 animate-spin' : 'h-3 w-3 animate-spin'} />
        ) : (
          <GitFork className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
        )}
        <span>{triggerLabel ?? (compact ? '从此处分叉' : '分叉')}</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid="fork-mode-menu"
            style={{
              position: 'fixed',
              left: coords.left,
              ...(coords.bottom !== undefined ? { bottom: coords.bottom } : { top: coords.top }),
            }}
            className="z-[90] w-[272px] rounded-[16px] bg-white p-1.5 text-left shadow-[0_16px_38px_rgba(0,0,0,0.16)] ring-1 ring-black/[0.08]"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold tracking-tight text-zinc-400">
              选择会话分叉方式
            </div>
            <button
              type="button"
              role="menuitem"
              data-testid="fork-mode-context"
              disabled={busyMode !== null}
              onClick={() => void handleChoose('context_only')}
              className="flex w-full items-start gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-colors hover:bg-zinc-100/90 disabled:opacity-50"
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 ring-1 ring-black/[0.05]">
                {busyMode === 'context_only' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitFork className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-semibold text-ink">在此目录分叉对话</span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-zinc-500">
                  复制截至此处的对话与 Spec，共享当前目录
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="fork-mode-worktree"
              disabled={busyMode !== null}
              onClick={() => void handleChoose('new_worktree')}
              className="mt-0.5 flex w-full items-start gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-colors hover:bg-indigo-50/70 disabled:opacity-50"
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/15">
                {busyMode === 'new_worktree' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderGit2 className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-semibold text-ink">
                  分叉到新建隔离 Worktree
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-snug text-zinc-500">
                  新建独立分支并同步未提交改动，互不干扰
                </span>
              </span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};

const QuickActions: React.FC<{
  copyText?: string;
  promotedLabel: string | null;
  onPromoteToAc?: () => Promise<void>;
  onPromoteToMemory?: () => Promise<void>;
  onFork?: (mode: ForkMode) => Promise<void>;
  alignRight?: boolean;
  onPromoted: (label: string) => void;
}> = ({
  copyText,
  promotedLabel,
  onPromoteToAc,
  onPromoteToMemory,
  onFork,
  alignRight = false,
  onPromoted,
}) => {
  const [forkMenuOpen, setForkMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!copyText && !onPromoteToAc && !onPromoteToMemory && !onFork) return null;

  const keepVisible = forkMenuOpen || Boolean(promotedLabel) || copied;

  return (
    <div
      className={`quick-actions mt-1.5 flex items-center gap-1 transition-opacity duration-150 ${
        alignRight ? 'justify-end' : ''
      } ${keepVisible ? '!translate-y-0 !opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}
    >
      {copyText && (
        <button
          type="button"
          title="复制消息内容"
          onClick={() => {
            void navigator.clipboard?.writeText(copyText);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex items-center gap-1 rounded-full bg-inset px-2 py-0.5 text-[10px] font-medium text-zinc-500 ring-1 ring-inset ring-black/[0.04] transition-all duration-150 hover:bg-white hover:text-ink hover:shadow-[0_1px_4px_rgba(0,0,0,0.08)] active:scale-95"
        >
          {copied ? (
            <>
              <Check className="h-2.5 w-2.5 text-emerald-600" />
              <span className="text-emerald-600">已复制</span>
            </>
          ) : (
            <>
              <Copy className="h-2.5 w-2.5" />
              <span>复制</span>
            </>
          )}
        </button>
      )}

      {promotedLabel ? (
        <span className="inline-flex items-center gap-1 px-1.5 text-[10px] font-medium text-success">
          <Check className="h-3 w-3" />
          {promotedLabel}
        </span>
      ) : (
        <>
          {onPromoteToAc && (
            <button
              type="button"
              onClick={async () => {
                await onPromoteToAc();
                onPromoted('已转为 AC');
              }}
              className="rounded-full bg-inset px-2 py-0.5 text-[10px] font-medium text-zinc-500 ring-1 ring-inset ring-black/[0.04] transition-all duration-150 hover:bg-white hover:text-ink hover:shadow-[0_1px_4px_rgba(0,0,0,0.08)] active:scale-95"
            >
              + 转为 AC
            </button>
          )}
          {onPromoteToMemory && (
            <button
              type="button"
              onClick={async () => {
                await onPromoteToMemory();
                onPromoted('已存经验账本');
              }}
              className="rounded-full bg-inset px-2 py-0.5 text-[10px] font-medium text-zinc-500 ring-1 ring-inset ring-black/[0.04] transition-all duration-150 hover:bg-white hover:text-ink hover:shadow-[0_1px_4px_rgba(0,0,0,0.08)] active:scale-95"
            >
              + 存经验
            </button>
          )}
        </>
      )}
      {onFork && (
        <ForkModeMenu
          compact
          align={alignRight ? 'right' : 'left'}
          onOpenChange={setForkMenuOpen}
          onSelect={onFork}
        />
      )}
    </div>
  );
};

export const MessageItem: React.FC<MessageCardProps> = ({
  message,
  actor,
  currentActorId = 'actor_human_local',
  isChatMode = false,
  isContinuation = false,
  candidateActors = [],
  presenceById,
  onOpenSpec,
  onOpenFile,
  onSubmitClarification,
  onResolveGate,
  onResolveToolApproval,
  onPromoteToAc,
  onPromoteToMemory,
  onForkFromMessage,
}) => {
  const [promotedLabel, setPromotedLabel] = useState<string | null>(null);
  if (message.msgType === 'tool_trace') {
    return <ToolTracePill message={message} actor={actor} />;
  }

  if (message.msgType === 'spec_diff') {
    const payload = message.payload as SpecDiffPayload | null;
    return (
      <div className="my-3 flex animate-msg-in justify-start">
        <button
          type="button"
          onClick={onOpenSpec}
          className="group flex w-full max-w-[460px] items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-card ring-1 ring-black/[0.07] transition hover:-translate-y-px hover:shadow-card-hover hover:ring-black/[0.12] active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 ring-1 ring-black/[0.05]">
              <SFDocIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-ink">
                  Living Spec v{payload?.version ?? 1}
                </span>
                {typeof payload?.acCount === 'number' && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    {payload.acCount} 条 AC
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[11.5px] text-zinc-500">
                {actor?.name ?? '产品经理'} 更新 · {payload?.summary || '点击查看与编辑文档'}
              </div>
            </div>
          </div>
          <span className="flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium text-zinc-400 transition group-hover:text-ink">
            <span>查看</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>
    );
  }

  const rawTwinPayload =
    message.payload &&
    typeof message.payload === 'object' &&
    (message.payload as { isTwin?: unknown }).isTwin === true
      ? (message.payload as TwinMessagePayload)
      : null;
  const twinPayload =
    rawTwinPayload &&
    rawTwinPayload.intentReason !== '自由对话在发起人本机直接执行' &&
    !/只在开发负责人本机执行$/.test(rawTwinPayload.intentReason || '')
      ? rawTwinPayload
      : null;

  if (twinPayload && message.msgType === 'text') {
    const workflowBadge: Record<TwinMessagePayload['suggestedWorkflow'], string> = {
      spec_draft: '意图：需求/方案委派',
      code_build: '意图：研发任务委派',
      chat_reply: '意图：轻咨询代答',
      human_gate: '意图：需本人拍板',
    };
    return (
      <div className="group my-3.5 flex animate-msg-in items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700 ring-1 ring-violet-200/80">
          <SFSparkleIcon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 max-w-[82%] flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] font-semibold text-violet-900">
              {twinPayload.twinOwnerName} · AI分身
            </span>
            <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700 ring-1 ring-violet-200/70">
              {workflowBadge[twinPayload.suggestedWorkflow]}
            </span>
            <ExecutedByBadge payload={message.payload} currentActorId={currentActorId} />
            <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-600">
              {twinPayload.executedOnHost
                ? `本机执行 · ${twinPayload.executedOnHost}`
                : twinPayload.twinMode === 'autopilot'
                  ? '自动托管'
                  : '副驾待确认'}
            </span>
            <span className="text-[10px] tabular-nums text-zinc-400">
              {new Date(message.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
          <div className="rounded-[18px] rounded-tl-[6px] bg-gradient-to-br from-violet-50/70 via-white to-white px-4 py-3 text-[13.5px] leading-[1.65] text-zinc-900 shadow-[0_2px_10px_rgba(124,58,237,0.06)] ring-1 ring-violet-200/70">
            <MarkdownView content={message.content} onOpenFile={onOpenFile} />
          </div>
          <QuickActions
            copyText={message.content}
            promotedLabel={promotedLabel}
            onPromoteToAc={
              !isChatMode && onPromoteToAc ? () => onPromoteToAc(message.id) : undefined
            }
            onPromoteToMemory={onPromoteToMemory ? () => onPromoteToMemory(message.id) : undefined}
            onFork={
              onForkFromMessage ? (mode) => onForkFromMessage(message.id, mode) : undefined
            }
            onPromoted={setPromotedLabel}
          />
        </div>
      </div>
    );
  }

  const isSystemNotice =
    /^已向(?:在线|离线)成员「.+」发送/.test(message.content) ||
    /^已通知在线成员「.+」/.test(message.content) ||
    /^成员「.+」当前(?:不在线|离线)/.test(message.content);

  if (isSystemNotice && message.msgType === 'text') {
    return (
      <div className="my-2 flex justify-center">
        <span className="rounded-full bg-zinc-100/90 px-3 py-1 text-[11px] text-zinc-500 ring-1 ring-black/[0.04]">
          {message.content}
        </span>
      </div>
    );
  }

  const isHuman = actor?.kind === 'human_local' || actor?.kind === 'human_feishu';
  const isMe = message.actorId === currentActorId;
  const imageAttachments = message.msgType === 'text' ? readImageAttachments(message.payload) : [];

  if (isHuman && isMe && message.msgType === 'text') {
    return (
      <div className="group my-3.5 flex animate-msg-in flex-col items-end">
        <div
          data-testid="my-message-bubble"
          className="max-w-[76%] select-text rounded-[18px] rounded-br-[6px] bg-[#EAF2FF] px-4 py-2.5 text-[14px] leading-[1.6] text-[#1D1D1F] shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_2px_8px_rgba(0,122,255,0.08)] ring-1 ring-[#007AFF]/18"
        >
          {imageAttachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {imageAttachments.map((img, i) => (
                <img
                  key={`${img.name}-${i}`}
                  src={img.dataUrl}
                  alt={img.name}
                  className="max-h-52 max-w-full rounded-xl object-contain ring-1 ring-black/[0.08]"
                />
              ))}
            </div>
          )}
          <div className="whitespace-pre-wrap">{message.content}</div>
          <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-zinc-500">
            {message.sourceChannel === 'feishu' && <span>飞书</span>}
            <span className="tabular-nums">
              {new Date(message.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        </div>
        <QuickActions
          copyText={message.content}
          promotedLabel={promotedLabel}
          onPromoteToAc={
            !isChatMode && onPromoteToAc ? () => onPromoteToAc(message.id) : undefined
          }
          onPromoteToMemory={onPromoteToMemory ? () => onPromoteToMemory(message.id) : undefined}
          onFork={onForkFromMessage ? (mode) => onForkFromMessage(message.id, mode) : undefined}
          alignRight
          onPromoted={setPromotedLabel}
        />
      </div>
    );
  }

  if (isHuman && !isMe && message.msgType === 'text') {
    return (
      <div className="group my-3.5 flex animate-msg-in items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200/80">
          {(actor?.avatar || actor?.name || '同').slice(0, 2)}
        </div>
        <div className="min-w-0 max-w-[76%]">
          <div className="mb-1 flex items-center gap-2">
            <span className="text-[12px] font-semibold text-zinc-800">
              {actor?.name ?? '企业同事'}
            </span>
            <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[9.5px] font-medium text-sky-700">
              同事
            </span>
            <span className="text-[10px] tabular-nums text-zinc-400">
              {new Date(message.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
          <div className="rounded-[18px] rounded-tl-[6px] bg-white px-4 py-2.5 text-[14px] leading-[1.6] text-zinc-900 shadow-[0_1px_6px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.06]">
            {imageAttachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {imageAttachments.map((img, i) => (
                  <img
                    key={`${img.name}-${i}`}
                    src={img.dataUrl}
                    alt={img.name}
                    className="max-h-52 max-w-full rounded-xl object-contain ring-1 ring-black/[0.08]"
                  />
                ))}
              </div>
            )}
            <div className="whitespace-pre-wrap">{message.content}</div>
          </div>
          <QuickActions
            copyText={message.content}
            promotedLabel={promotedLabel}
            onPromoteToAc={
              !isChatMode && onPromoteToAc ? () => onPromoteToAc(message.id) : undefined
            }
            onPromoteToMemory={onPromoteToMemory ? () => onPromoteToMemory(message.id) : undefined}
            onFork={
              onForkFromMessage ? (mode) => onForkFromMessage(message.id, mode) : undefined
            }
            onPromoted={setPromotedLabel}
          />
        </div>
      </div>
    );
  }

  if (isContinuation && message.msgType === 'text') {
    return (
      <div className="group my-2 pl-11 animate-msg-in" data-testid="turn-continuation-text">
        <MarkdownView content={message.content} onOpenFile={onOpenFile} />
        <QuickActions
          copyText={message.content}
          promotedLabel={promotedLabel}
          onPromoteToAc={
            !isChatMode && onPromoteToAc ? () => onPromoteToAc(message.id) : undefined
          }
          onPromoteToMemory={
            onPromoteToMemory ? () => onPromoteToMemory(message.id) : undefined
          }
          onFork={
            onForkFromMessage ? (mode) => onForkFromMessage(message.id, mode) : undefined
          }
          onPromoted={setPromotedLabel}
        />
      </div>
    );
  }

  return (
    <div className="group my-4 flex animate-msg-in items-start gap-3">
      <RoleAvatarBadge avatar={actor?.avatar} roleKey={actor?.roleKey} size="md" />

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[13px] font-semibold text-ink">
            {isChatMode && actor?.roleKey === 'dev' && actor.id === 'actor_dev'
              ? 'AI 助手'
              : (actor?.name ?? message.actorId)}
          </span>
          {message.sourceChannel === 'feishu' && (
            <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-medium text-info">
              飞书
            </span>
          )}
          <ExecutedByBadge payload={message.payload} currentActorId={currentActorId} />
          <span className="text-[11px] tabular-nums text-zinc-400">
            {new Date(message.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>

        {message.msgType === 'text' && (
          <>
            <MarkdownView content={message.content} onOpenFile={onOpenFile} />
            <QuickActions
              copyText={message.content}
              promotedLabel={promotedLabel}
              onPromoteToAc={
                !isChatMode && onPromoteToAc ? () => onPromoteToAc(message.id) : undefined
              }
              onPromoteToMemory={
                onPromoteToMemory ? () => onPromoteToMemory(message.id) : undefined
              }
              onFork={
                onForkFromMessage ? (mode) => onForkFromMessage(message.id, mode) : undefined
              }
              onPromoted={setPromotedLabel}
            />
          </>
        )}

        {message.msgType === 'clarification_card' && (
          <ClarificationCard
            messageId={message.id}
            payload={message.payload as ClarificationCardPayload}
            onSubmit={onSubmitClarification}
          />
        )}

        {message.msgType === 'handoff_card' && (
          <>
            <HandoffCard
              payload={message.payload as HandoffCardPayload}
              onOpenFile={onOpenFile}
            />
            <QuickActions
              copyText={(message.payload as HandoffCardPayload | null)?.summary}
              promotedLabel={promotedLabel}
              onFork={
                onForkFromMessage ? (mode) => onForkFromMessage(message.id, mode) : undefined
              }
              onPromoted={setPromotedLabel}
            />
          </>
        )}

        {message.msgType === 'gate_card' && (
          <GateCard
            messageId={message.id}
            payload={message.payload as GateCardPayload}
            candidateActors={candidateActors}
            presenceById={presenceById}
            onOpenFile={onOpenFile}
            onResolve={onResolveGate}
          />
        )}

        {message.msgType === 'tool_approval_card' && onResolveToolApproval && (
          <ToolApprovalCard
            messageId={message.id}
            payload={message.payload as ToolApprovalCardPayload}
            onResolve={onResolveToolApproval}
          />
        )}
      </div>
    </div>
  );
};

const ToolApprovalCard: React.FC<{
  messageId: string;
  payload: ToolApprovalCardPayload;
  onResolve: (messageId: string, decision: 'approved' | 'rejected') => Promise<void>;
}> = ({ messageId, payload, onResolve }) => {
  const [busy, setBusy] = useState(false);
  const decided = payload.decision !== 'pending';
  const act = async (decision: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await onResolve(messageId, decision);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={`mt-2 rounded-[20px] bg-white p-4 shadow-card ring-1 transition-shadow duration-200 hover:shadow-card-hover ${
        payload.riskLevel === 'caution' ? 'ring-[#c46a45]/30' : 'ring-black/[0.08]'
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-[9px] ${
              payload.riskLevel === 'caution'
                ? 'bg-[#f6ede8] text-[#9a411f]'
                : 'bg-inset text-ink'
            }`}
          >
            {payload.toolName === 'run_command' ? (
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.7} />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.7} />
            )}
          </span>
          <div>
            <div className="text-[13.5px] font-semibold text-ink">{payload.title}</div>
            <div className="font-mono text-[10.5px] text-zinc-400">
              请求权限 · {payload.toolName}
            </div>
          </div>
        </div>
        {decided && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              payload.decision === 'approved'
                ? 'bg-success-soft text-success'
                : 'bg-danger-soft text-danger'
            }`}
          >
            {payload.decision === 'approved' ? '已允许' : '已拒绝'}
          </span>
        )}
      </div>

      <pre className="mb-3 max-h-36 overflow-auto rounded-xl bg-inset px-3 py-2 font-mono text-[11.5px] leading-relaxed text-zinc-700 ring-1 ring-inset ring-black/[0.05]">
        {payload.detail}
      </pre>

      {!decided && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void act('approved')}
            className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-medium"
          >
            <Check className="h-3.5 w-3.5" />
            <span>允许本次执行</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act('rejected')}
            className="btn-soft inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-[12px] font-medium"
          >
            <X className="h-3.5 w-3.5" />
            <span>拒绝</span>
          </button>
        </div>
      )}
    </div>
  );
};

const ToolTracePill: React.FC<{ message: Message; actor?: Actor }> = ({ message, actor }) => {
  const [open, setOpen] = useState(false);
  const payload = message.payload as ToolTracePayload | null;
  return (
    <div className="my-1.5 ml-11 animate-msg-in">
      <button
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1.5 rounded-full bg-inset py-1 pl-2 pr-2.5 text-[11px] text-zinc-500 ring-1 ring-inset ring-black/[0.04] transition-all duration-150 hover:bg-white hover:text-zinc-800 hover:shadow-[0_1px_4px_rgba(0,0,0,0.07)] active:scale-[0.98]"
      >
        <ChevronRight
          className={`h-3 w-3 text-zinc-400 transition-transform duration-250 ease-spring ${open ? 'rotate-90' : ''}`}
        />
        <Wrench className="h-3 w-3 text-zinc-400" />
        <span>{actor?.name}</span>
        <span className="font-mono text-zinc-600">{payload?.toolName ?? message.content}</span>
      </button>
      <div className={`collapse-grid ${open ? 'open' : ''}`}>
        <div className="collapse-inner">
          <pre className="mt-1.5 max-h-44 overflow-auto rounded-2xl bg-inset p-3 font-mono text-[11px] leading-relaxed text-zinc-600 ring-1 ring-inset ring-black/[0.05]">
            {JSON.stringify(payload?.result ?? payload, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
};

const TENTATIVE_ANSWER = '[暂定 · 留待方案阶段]';

const ClarificationCard: React.FC<{
  messageId: string;
  payload: ClarificationCardPayload;
  onSubmit: (messageId: string, answers: Record<string, string>) => Promise<void>;
}> = ({ messageId, payload, onSubmit }) => {
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const q of payload.questions) {
      initial[q.id] = q.answer ?? q.options?.[0] ?? '';
    }
    return initial;
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (overrideAnswers?: Record<string, string>) => {
    setSubmitting(true);
    try {
      await onSubmit(messageId, overrideAnswers ?? answers);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptDefaults = async () => {
    const defaults: Record<string, string> = {};
    for (const q of payload.questions) {
      defaults[q.id] = q.options?.[0] ?? TENTATIVE_ANSWER;
    }
    setAnswers(defaults);
    await handleSubmit(defaults);
  };

  return (
    <div className="mt-2 rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.06] transition-shadow duration-300 hover:shadow-card-hover">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-[14px] font-semibold text-ink">
          <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-gradient-to-br from-zinc-50 to-zinc-100 text-zinc-600 ring-1 ring-inset ring-zinc-500/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
            <SFSparkleIcon className="h-3.5 w-3.5" />
          </span>
          <span>{payload.title}</span>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-300 ${
            payload.answered
              ? 'bg-success-soft text-success'
              : 'bg-warning-soft text-warning'
          }`}
        >
          {payload.answered ? '已确认' : '待确认'}
        </span>
      </div>

      <div className="space-y-4">
        {payload.questions.map((q, idx) => (
          <div key={q.id} className="space-y-2">
            <div className="text-[13px] font-medium text-zinc-800">
              <span className="mr-1.5 font-mono text-[11px] text-zinc-400">{idx + 1}.</span>
              {q.question}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(q.options ?? []).map((opt) => {
                const selected = answers[q.id] === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={payload.answered}
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium transition-all duration-200 ease-spring active:scale-[0.96] ${
                      selected
                        ? 'bg-ink text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_3px_rgba(0,0,0,0.16)]'
                        : 'bg-inset text-zinc-700 ring-1 ring-inset ring-black/[0.04] hover:bg-white hover:shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                    } disabled:opacity-60`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                    {opt}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={payload.answered}
                onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: TENTATIVE_ANSWER }))}
                className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition-all duration-200 ease-spring active:scale-[0.96] ${
                  answers[q.id] === TENTATIVE_ANSWER
                    ? 'bg-amber-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_3px_rgba(217,119,6,0.3)]'
                    : 'bg-warning-soft text-warning ring-1 ring-inset ring-amber-600/10 hover:bg-amber-100'
                } disabled:opacity-60`}
              >
                暂定（留待方案阶段）
              </button>
            </div>
            <input
              type="text"
              disabled={payload.answered}
              value={answers[q.id] ?? ''}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
              placeholder="补充你的想法..."
              className="input-field w-full rounded-xl px-3 py-2 text-[12px] text-zinc-800 outline-none"
            />
          </div>
        ))}
      </div>

      {!payload.answered && (
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={handleAcceptDefaults}
            className="btn-soft rounded-full px-3.5 py-2 text-[12px] font-medium"
          >
            全部采用推荐默认
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit()}
            className="btn-primary rounded-full px-4 py-2 text-[12px] font-medium"
          >
            {submitting ? '提交中...' : '确认并继续'}
          </button>
        </div>
      )}
    </div>
  );
};

const verificationBadgeStyles = {
  passed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  failed: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  unverified: 'bg-white text-zinc-600 ring-black/10',
  invalid_config: 'bg-amber-50 text-amber-800 ring-amber-600/20',
};

const HandoffCard: React.FC<{
  payload: HandoffCardPayload;
  onOpenFile?: OpenFileCallback;
}> = ({ payload, onOpenFile }) => {
  const status = getHandoffVerificationStatus(payload);
  const att = payload.harnessAttestation;
  const diffStat = typeof att?.diffStat === 'string' ? att.diffStat : '';
  const runs = Array.isArray(att?.verificationRuns)
    ? att.verificationRuns.filter(
        (run) => typeof run?.command === 'string' && run.command.trim() && Number.isInteger(run.exitCode)
      )
    : [];
  return (
    <div className="group/handoff mt-2 rounded-[18px] bg-inset/80 p-4 ring-1 ring-inset ring-black/[0.05] transition-shadow duration-300 hover:shadow-[0_4px_16px_rgba(0,0,0,0.05)]">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] font-medium text-zinc-500">
        <div className="flex items-center gap-1.5">
          <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-inset ring-black/[0.05]">
            {payload.fromRole}
          </span>
          <ArrowRight className="h-3.5 w-3.5 text-zinc-400 transition-transform duration-250 ease-spring group-hover/handoff:translate-x-0.5" />
          <span className="rounded-full bg-ink px-2 py-0.5 text-white">{payload.toRole}</span>
        </div>
        {status && (
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${verificationBadgeStyles[status]}`}>
            {status === 'passed' && <SFShieldCheckIcon className="h-3 w-3" />}
            {(status === 'failed' || status === 'invalid_config') && <ShieldAlert className="h-3 w-3" />}
            <span>{HANDOFF_VERIFICATION_LABELS[status]}</span>
            {status === 'invalid_config' && <code>.kite/verify.json</code>}
          </span>
        )}
      </div>
      <MarkdownView content={payload.summary} onOpenFile={onOpenFile} />
      {status && (runs.length > 0 || diffStat) && (
        <div className="mt-2.5 space-y-1.5 rounded-xl bg-white/85 px-3 py-2 text-[11px] ring-1 ring-inset ring-black/[0.05]">
          {diffStat && <div className="break-words font-mono text-zinc-600">{diffStat}</div>}
          {runs.map((run, idx) => (
            <div key={idx} className="flex items-center justify-between gap-2 font-mono">
              <span className="truncate text-zinc-700" title={run.command}>$ {run.command}</span>
              <span className={`shrink-0 ${run.exitCode !== 0 ? 'text-rose-700' : status === 'passed' ? 'text-emerald-700' : 'text-zinc-600'}`}>
                exit {run.exitCode}{Number.isFinite(run.durationMs) && ` · ${run.durationMs}ms`}
              </span>
            </div>
          ))}
        </div>
      )}
      {payload.artifacts.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {payload.artifacts.map((art, i) => {
            const fileRef = onOpenFile ? parseFileReferenceToken(art) : null;
            if (fileRef && onOpenFile) {
              return (
                <button
                  key={i}
                  type="button"
                  title={`点击查看 ${fileRef.filePath}`}
                  onClick={() =>
                    onOpenFile(
                      fileRef.filePath,
                      fileRef.highlightRange?.start,
                      fileRef.highlightRange?.end
                    )
                  }
                  className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[0.08] transition-all duration-150 hover:text-accent hover:ring-accent/35 hover:shadow-[0_1px_4px_rgba(0,0,0,0.08)]"
                >
                  {art}
                </button>
              );
            }
            return (
              <span
                key={i}
                className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] text-zinc-600 ring-1 ring-inset ring-black/[0.06]"
              >
                {art}
              </span>
            );
          })}
        </div>
      )}
      {payload.openRisks.length > 0 && (
        <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-warning-soft px-2.5 py-1.5 text-[11px] leading-relaxed text-warning ring-1 ring-inset ring-amber-600/10">
          <span className="mt-px shrink-0 font-medium">留意</span>
          <span>{payload.openRisks.join('；')}</span>
        </div>
      )}
    </div>
  );
};

export function rankHandoffCandidates(
  toStage: RequirementStage,
  nextRole: string | null | undefined,
  candidates: Actor[],
  presenceById?: Map<string, ActorPresenceInfo>
): Actor[] {
  const stageKeywords: Record<RequirementStage, RegExp> = {
    clarify: /产品|pm|需求/i,
    design: /架构|arch|设计|方案/i,
    build: /研发|开发|前端|后端|dev|工程/i,
    verify: /评审|测试|qa|review/i,
    done: /$/i,
    archived: /$/i,
  };
  const kw = stageKeywords[toStage];
  return [...candidates].sort((a, b) => {
    const score = (x: Actor) => {
      let s = 0;
      const online = presenceById?.get(x.id)?.presence === 'online';
      // Real human teammates ALWAYS take top baton priority in multi-person workspaces (`人持棒`)
      if (x.kind !== 'agent') s += 60;
      if (online) s += x.kind !== 'agent' ? 25 : 10;
      if (kw.test(x.name)) s += 20;
      if (nextRole && x.roleKey === nextRole) s += 15;
      return s;
    };
    return score(b) - score(a);
  });
}

const GateCard: React.FC<{
  messageId: string;
  payload: GateCardPayload;
  candidateActors: Actor[];
  presenceById?: Map<string, ActorPresenceInfo>;
  onOpenFile?: OpenFileCallback;
  onResolve: (
    messageId: string,
    decision: 'approved' | 'rejected',
    feedback?: string,
    nextActorId?: string
  ) => Promise<void>;
}> = ({ messageId, payload, candidateActors, presenceById, onOpenFile, onResolve }) => {
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const ranked = React.useMemo(
    () =>
      rankHandoffCandidates(
        payload.toStage,
        payload.nextRole,
        candidateActors,
        presenceById
      ),
    [payload.toStage, payload.nextRole, candidateActors, presenceById]
  );

  const [selectedActorId, setSelectedActorId] = useState<string | undefined>(
    ranked[0]?.id
  );

  React.useEffect(() => {
    if (!selectedActorId && ranked[0]?.id) {
      setSelectedActorId(ranked[0].id);
    }
  }, [ranked, selectedActorId]);

  const selectedActor = ranked.find((a) => a.id === selectedActorId) ?? ranked[0];

  const act = async (decision: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await onResolve(
        messageId,
        decision,
        feedback,
        decision === 'approved' && payload.toStage !== 'done' ? selectedActor?.id : undefined
      );
    } finally {
      setBusy(false);
    }
  };

  const decided = payload.decision !== 'pending';
  const isPlanGate = payload.gateKind === 'execution_plan';
  const fromLabel = STAGE_LABELS[payload.fromStage] ?? payload.fromStage;
  const toLabel = STAGE_LABELS[payload.toStage] ?? payload.toStage;

  return (
    <div className="mt-2 rounded-[20px] bg-white p-5 shadow-card ring-1 ring-black/[0.07] transition-shadow duration-300 hover:shadow-card-hover">
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-[9px] ring-1 ring-inset shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] transition-colors duration-300 ${
              payload.decision === 'approved'
                ? 'bg-gradient-to-br from-emerald-50 to-emerald-100/80 text-emerald-700 ring-emerald-600/20'
                : decided
                  ? 'bg-gradient-to-br from-zinc-50 to-zinc-100 text-zinc-500 ring-zinc-500/15'
                  : 'bg-gradient-to-br from-amber-50 to-amber-100/80 text-amber-700 ring-amber-600/20'
            }`}
          >
            <SFShieldCheckIcon className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="text-[14px] font-semibold text-ink">{payload.gateTitle}</div>
            {!decided && (
              <div className="text-[11px] text-amber-700">
                {isPlanGate
                  ? 'Plan-First 只读规划已完成 · 批准后自动解锁写文件权限继续执行'
                  : `「${fromLabel}」阶段已完成 · 请确认移交至「${toLabel}」`}
              </div>
            )}
          </div>
        </div>
        {decided && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              payload.decision === 'approved'
                ? 'bg-success-soft text-success'
                : 'bg-inset text-zinc-600'
            }`}
          >
            {payload.decision === 'approved' ? (isPlanGate ? '计划已批准' : '已移交') : '继续调整'}
          </span>
        )}
      </div>
      <div className="mb-3.5">
        <MarkdownView content={payload.description} onOpenFile={onOpenFile} />
      </div>

      {payload.decision === 'pending' && (
        <div className="space-y-3">
        {!isPlanGate && payload.toStage !== 'done' && ranked.length > 0 && (() => {
          const hasHumanTeammates = ranked.some((c) => c.kind !== 'agent');
          return (
            <div className="rounded-xl bg-zinc-50/90 p-3 ring-1 ring-black/[0.04]">
              <div className="mb-2 text-[11px] font-medium text-zinc-500">
                {hasHumanTeammates
                  ? '选择下一阶段持棒负责人（优先推荐真人成员，自动 @ 并派发上下文）：'
                  : '选择下一阶段接力执行方式：'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ranked.slice(0, 6).map((cand, idx) => {
                  const active = (selectedActor?.id ?? '') === cand.id;
                  const online = presenceById?.get(cand.id)?.presence === 'online';
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => setSelectedActorId(cand.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                        active
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'bg-white text-zinc-700 ring-1 ring-black/[0.07] hover:bg-zinc-100'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          online ? 'bg-emerald-400' : 'bg-zinc-300'
                        }`}
                      />
                      <span>@{cand.name}</span>
                      {hasHumanTeammates && cand.kind !== 'agent' && (
                        <span
                          className={`rounded-full px-1.5 text-[9.5px] ${
                            active ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          成员
                        </span>
                      )}
                      {idx === 0 && (
                        <span
                          className={`rounded-full px-1.5 text-[9.5px] ${
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          推荐
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
          <input
            type="text"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="如有补充要求或调整意见可直接写在这里..."
            className="input-field w-full rounded-xl px-3 py-2 text-[12px] text-zinc-800 outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => act('approved')}
              className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-medium"
            >
              <Check className="h-3.5 w-3.5" />
              <span>
                {isPlanGate
                  ? '批准计划并解锁编码'
                  : payload.toStage === 'done'
                    ? '批准并确认交付'
                    : selectedActor
                      ? `批准并移交给 @${selectedActor.name}`
                      : '批准并移交'}
              </span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act('rejected')}
              className="btn-soft rounded-full px-4 py-1.5 text-[12px] font-medium"
            >
              继续修改
            </button>
          </div>
        </div>
      )}
    </div>
  );
};