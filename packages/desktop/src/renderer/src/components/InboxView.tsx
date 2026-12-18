import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Hand,
  HelpCircle,
  Inbox,
  Plus,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  STAGE_LABELS,
  type InboxItem,
  type InboxItemKind,
} from '@relay-space/core/shared';
import { PriorityPill, StagePill } from './ui';

interface InboxViewProps {
  items: InboxItem[];
  onOpenItem: (requirementId: string, messageId: string | null) => void;
  onOpenBoard: () => void;
  onNewRequirement: () => void;
}

const KIND_META: Record<
  InboxItemKind,
  {
    label: string;
    badgeClass: string;
    icon: React.FC<{ className?: string; strokeWidth?: number }>;
    actionHint: string;
  }
> = {
  tool_approval: {
    label: '待批权限',
    badgeClass: 'bg-[#f6ede8] text-[#9a411f] ring-[#c46a45]/25',
    icon: ShieldAlert,
    actionHint: '前往审批执行',
  },
  gate_approval: {
    label: '待放行门控',
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    icon: ShieldCheck,
    actionHint: '前往确认移交',
  },
  clarification: {
    label: '待答澄清',
    badgeClass: 'bg-sky-50 text-sky-800 ring-sky-600/20',
    icon: HelpCircle,
    actionHint: '前往回答问题',
  },
  baton_assigned: {
    label: '待我接棒',
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
    icon: Hand,
    actionHint: '前往接手跟进',
  },
};

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} 天前`;
}

export const InboxView: React.FC<InboxViewProps> = ({
  items,
  onOpenItem,
  onOpenBoard,
  onNewRequirement,
}) => {
  const [filter, setFilter] = useState<'all' | InboxItemKind>('all');

  const counts = useMemo(() => {
    const map: Record<InboxItemKind, number> = {
      tool_approval: 0,
      gate_approval: 0,
      clarification: 0,
      baton_assigned: 0,
    };
    for (const item of items) {
      map[item.kind] += 1;
    }
    return map;
  }, [items]);

  const visibleItems = useMemo(
    () => (filter === 'all' ? items : items.filter((i) => i.kind === filter)),
    [items, filter]
  );

  return (
    <div className="flex h-full flex-col bg-white">
      <header className="drag-region flex h-12 shrink-0 items-center justify-between border-b border-black/[0.05] px-6">
        <div className="no-drag flex items-center gap-2.5">
          <Inbox className="h-4 w-4 text-ink" strokeWidth={1.7} />
          <h1 className="text-[14.5px] font-semibold tracking-tight text-ink">待我处理</h1>
          {items.length > 0 && (
            <span className="rounded-full bg-ink px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
              {items.length}
            </span>
          )}
        </div>
        <div className="no-drag flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenBoard}
            className="btn-soft rounded-full px-3 py-1 text-[11.5px] font-medium"
          >
            查看全部看板
          </button>
          <button
            type="button"
            onClick={onNewRequirement}
            className="btn-primary inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-[11.5px] font-medium"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.8} />
            <span>新建需求</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl space-y-5">
          <div>
            <p className="text-[13px] text-zinc-500">
              仅聚合当前卡在你手里等待拍板、回答澄清或接棒跟进的事项；其余运行中任务无需盯屏，处理完自动清零。
            </p>
          </div>

          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all' as const, label: '全部', count: items.length },
                  { key: 'tool_approval' as const, label: '待批权限', count: counts.tool_approval },
                  { key: 'gate_approval' as const, label: '待放行门控', count: counts.gate_approval },
                  { key: 'clarification' as const, label: '待答澄清', count: counts.clarification },
                  { key: 'baton_assigned' as const, label: '待我接棒', count: counts.baton_assigned },
                ] as const
              )
                .filter((tab) => tab.key === 'all' || tab.count > 0)
                .map((tab) => {
                  const active = filter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilter(tab.key)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition ${
                        active
                          ? 'bg-ink text-white shadow-xs'
                          : 'bg-canvas text-zinc-600 ring-1 ring-black/[0.06] hover:bg-zinc-100'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 font-mono text-[10.5px] ${
                          active ? 'bg-white/20 text-white' : 'bg-black/[0.05] text-zinc-500'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}

          {visibleItems.length === 0 ? (
            <div
              data-testid="inbox-empty-state"
              className="flex flex-col items-center justify-center rounded-[22px] border border-dashed border-black/[0.08] bg-canvas/70 px-6 py-14 text-center"
            >
              <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/15">
                <CheckCircle2 className="h-5 w-5" strokeWidth={1.7} />
              </span>
              <div className="text-[14.5px] font-semibold text-ink">收件箱已清空</div>
              <p className="mt-1 max-w-md text-[12.5px] leading-relaxed text-zinc-500">
                当前没有任何卡在你手里的权限审批、门控确认或澄清问题。当 Agent 需要你拍板或同事 @ 你移交任务时会自动出现在这里。
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleItems.map((item) => {
                const meta = KIND_META[item.kind];
                const Icon = meta.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`inbox-item-${item.requirementId}`}
                    onClick={() => onOpenItem(item.requirementId, item.messageId)}
                    className="group flex w-full items-start justify-between gap-4 rounded-[18px] bg-canvas/85 p-4 text-left ring-1 ring-black/[0.06] transition-all duration-150 hover:bg-white hover:shadow-card hover:ring-black/[0.1] active:scale-[0.995]"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset ${meta.badgeClass}`}
                      >
                        <Icon className="h-4 w-4" strokeWidth={1.7} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="font-mono text-[11px] font-medium text-zinc-400">
                            {item.requirementId}
                          </span>
                          <span className="truncate text-[13.5px] font-semibold text-ink">
                            {item.requirementTitle}
                          </span>
                          {item.requirementKind !== 'chat' && (
                            <>
                              <PriorityPill priority={item.priority} />
                              <StagePill stage={item.stage} />
                            </>
                          )}
                        </div>
                        <div className="mt-1 text-[13px] font-medium text-zinc-800">
                          {item.title}
                        </div>
                        {item.summary && (
                          <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-zinc-500">
                            {item.summary}
                          </p>
                        )}
                        <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-400">
                          <span>来自 {item.fromActorName}</span>
                          <span>·</span>
                          <span>{STAGE_LABELS[item.stage]}</span>
                          <span>·</span>
                          <span>{formatRelativeTime(item.createdAt)}</span>
                        </div>
                      </div>
                    </div>

                    <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11.5px] font-medium text-zinc-700 ring-1 ring-black/[0.07] transition group-hover:bg-ink group-hover:text-white group-hover:ring-ink">
                      <span>{meta.actionHint}</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
