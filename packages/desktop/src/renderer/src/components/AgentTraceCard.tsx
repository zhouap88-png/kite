import React, { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  FileCode2,
  GitBranch,
  Search,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { Actor, AgentRun, Message, ToolTracePayload } from '@relay-space/core/shared';
import { RoleAvatarBadge } from './SFIcons';

export function formatRunTelemetrySummary(runs: AgentRun[]): string | null {
  if (!runs || runs.length === 0) return null;
  const totalTokens = runs.reduce((sum, r) => sum + (r.inputTokens || 0) + (r.outputTokens || 0), 0);
  const totalCost = runs.reduce((sum, r) => sum + (r.costUsd || 0), 0);
  if (totalTokens <= 0 && totalCost <= 0) return null;
  const tokLabel =
    totalTokens >= 1_000_000
      ? `${(totalTokens / 1_000_000).toFixed(2)}M`
      : totalTokens >= 1000
        ? `${(totalTokens / 1000).toFixed(1)}k`
        : `${totalTokens}`;
  const costLabel =
    totalCost > 0
      ? totalCost >= 0.1
        ? `$${totalCost.toFixed(3)}`
        : `$${totalCost.toFixed(4)}`
      : null;
  return costLabel ? `${tokLabel} tok · ${costLabel}` : `${tokLabel} tok`;
}

interface AgentTraceCardProps {
  messages: Message[];
  actor?: Actor;
}

function getToolIcon(toolName: string) {
  const n = toolName.toLowerCase();
  if (n.includes('read') || n.includes('write') || n.includes('edit') || n.includes('file')) {
    return FileCode2;
  }
  if (n.includes('cmd') || n.includes('command') || n.includes('shell') || n.includes('run')) {
    return Terminal;
  }
  if (n.includes('search') || n.includes('grep') || n.includes('find') || n.includes('list')) {
    return Search;
  }
  if (n.includes('git') || n.includes('branch') || n.includes('diff') || n.includes('pr')) {
    return GitBranch;
  }
  if (n.includes('spec') || n.includes('skill') || n.includes('subagent') || n.includes('handoff')) {
    return Sparkles;
  }
  return Wrench;
}

function summarizeArgs(payload: ToolTracePayload | null): string | null {
  if (!payload?.args || typeof payload.args !== 'object') return null;
  const a = payload.args as Record<string, unknown>;
  for (const key of [
    'filePath',
    'dirPath',
    'path',
    'command',
    'cmd',
    'query',
    'pattern',
    'subdir',
    'name',
    'title',
    'target',
  ]) {
    if (typeof a[key] === 'string' && a[key].trim()) {
      const val = a[key].trim();
      return val.length > 52 ? `${val.slice(0, 52)}…` : val;
    }
  }
  return null;
}

function isErrorResult(payload: ToolTracePayload | null): boolean {
  if (!payload) return false;
  if (payload.result && typeof payload.result === 'object') {
    const r = payload.result as Record<string, unknown>;
    if (r.ok === false || typeof r.error === 'string') return true;
  }
  return false;
}

export const AgentTraceCard: React.FC<AgentTraceCardProps> = ({ messages, actor }) => {
  const [expanded, setExpanded] = useState(false);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);

  const steps = useMemo(() => {
    const firstTs = messages.length > 0 ? new Date(messages[0].createdAt).getTime() : 0;
    const lastTs =
      messages.length > 0 ? new Date(messages[messages.length - 1].createdAt).getTime() : 0;
    const totalSpanMs = Math.max(lastTs - firstTs, 1);

    return messages.map((msg, idx) => {
      const payload = (msg.payload ?? null) as ToolTracePayload | null;
      const toolName = payload?.toolName ?? msg.content;
      const summary = summarizeArgs(payload);
      const hasError = isErrorResult(payload);
      const ts = new Date(msg.createdAt).getTime();
      const nextTs =
        idx < messages.length - 1 ? new Date(messages[idx + 1].createdAt).getTime() : ts + 250;

      // Waterfall bar offset & width (graceful staggered fallback when timestamps are tight)
      const count = Math.max(messages.length, 1);
      const hasRealSpread = lastTs - firstTs > 300;
      const offsetPct = hasRealSpread
        ? Math.min(82, ((ts - firstTs) / totalSpanMs) * 82)
        : (idx / count) * 76;
      const widthPct = hasRealSpread
        ? Math.max(12, Math.min(100 - offsetPct, ((Math.max(nextTs - ts, 180)) / totalSpanMs) * 85))
        : Math.max(16, Math.min(100 - offsetPct, (1 / count) * 88));

      return {
        id: msg.id,
        toolName,
        summary,
        hasError,
        payload,
        createdAt: msg.createdAt,
        offsetPct,
        widthPct,
      };
    });
  }, [messages]);

  const errorCount = steps.filter((s) => s.hasError).length;
  const totalTimeLabel = useMemo(() => {
    if (messages.length < 2) return null;
    const diffMs =
      new Date(messages[messages.length - 1].createdAt).getTime() -
      new Date(messages[0].createdAt).getTime();
    if (diffMs < 1000) return `${Math.max(diffMs, 120)}ms`;
    return `${(diffMs / 1000).toFixed(1)}s`;
  }, [messages]);

  return (
    <div className="my-2.5 animate-msg-in pl-11">
      <div className="overflow-hidden rounded-[16px] bg-zinc-50/85 ring-1 ring-inset ring-black/[0.06] transition-all duration-200 hover:bg-white hover:shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
        {/* Trace Header Bar */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors"
        >
          <div className="flex min-w-0 items-center gap-2">
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-250 ease-spring ${
                expanded ? 'rotate-90 text-ink' : ''
              }`}
              strokeWidth={1.75}
            />
            {actor && (
              <RoleAvatarBadge avatar={actor.avatar} roleKey={actor.roleKey} size="xs" />
            )}
            <Activity className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={1.5} />
            <span className="truncate text-[12px] font-medium text-ink">
              {actor?.name ?? 'Agent'} 执行轨迹
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-zinc-500 ring-1 ring-inset ring-black/[0.05]">
              {steps.length} 步
            </span>
            {errorCount > 0 ? (
              <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-medium text-danger">
                {errorCount} 异常
              </span>
            ) : (
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
                完成
              </span>
            )}
          </div>

          {/* Mini waterfall sparkline preview + total duration */}
          <div className="flex shrink-0 items-center gap-2.5">
            {!expanded && (
              <div className="hidden w-20 items-center gap-0.5 sm:flex" aria-hidden="true">
                {steps.slice(0, 6).map((s) => (
                  <span
                    key={s.id}
                    className={`h-1.5 flex-1 rounded-full ${
                      s.hasError ? 'bg-danger/70' : 'bg-accent/45'
                    }`}
                  />
                ))}
              </div>
            )}
            {totalTimeLabel && (
              <span className="font-mono text-[10.5px] tabular-nums text-zinc-400">
                {totalTimeLabel}
              </span>
            )}
          </div>
        </button>

        {/* Collapsible Waterfall Body */}
        <div className={`collapse-grid ${expanded ? 'open' : ''}`}>
          <div className="collapse-inner">
            <div className="border-t border-black/[0.05] bg-white/80 px-3.5 py-2.5">
              <div className="relative space-y-1">
                {/* Vertical timeline spine */}
                {steps.length > 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-3 left-[11px] top-3 w-px bg-black/[0.08]"
                  />
                )}

                {steps.map((step, idx) => {
                  const Icon = getToolIcon(step.toolName);
                  const isOpen = selectedStepId === step.id;
                  return (
                    <div key={step.id} className="relative">
                      <button
                        type="button"
                        onClick={() => setSelectedStepId(isOpen ? null : step.id)}
                        className={`group flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors ${
                          isOpen ? 'bg-inset' : 'hover:bg-zinc-50'
                        }`}
                      >
                        {/* Status node on timeline spine */}
                        <span className="relative z-10 flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-full bg-white">
                          {step.hasError ? (
                            <XCircle className="h-3.5 w-3.5 text-danger" strokeWidth={1.75} />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 text-success" strokeWidth={1.75} />
                          )}
                        </span>

                        {/* Tool icon & name */}
                        <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.5} />
                        <span className="shrink-0 font-mono text-[11.5px] font-medium text-ink">
                          {step.toolName}
                        </span>

                        {step.summary && (
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-400">
                            {step.summary}
                          </span>
                        )}

                        {/* Waterfall span bar */}
                        <div className="ml-auto hidden h-2 w-24 shrink-0 overflow-hidden rounded-full bg-black/[0.04] sm:block">
                          <div
                            className={`trace-span-bar h-full rounded-full ${
                              step.hasError
                                ? 'bg-gradient-to-r from-rose-400 to-rose-500'
                                : 'bg-gradient-to-r from-sky-400 to-accent'
                            }`}
                            style={{
                              marginLeft: `${step.offsetPct}%`,
                              width: `${step.widthPct}%`,
                              animationDelay: `${idx * 45}ms`,
                            }}
                          />
                        </div>

                        <ChevronRight
                          className={`h-3 w-3 shrink-0 text-zinc-300 transition-transform duration-200 ${
                            isOpen ? 'rotate-90 text-zinc-600' : 'group-hover:text-zinc-500'
                          }`}
                          strokeWidth={1.75}
                        />
                      </button>

                      {/* Step JSON Payload Inspector */}
                      <div className={`collapse-grid ${isOpen ? 'open' : ''}`}>
                        <div className="collapse-inner">
                          <div className="ml-6 mt-1 mb-1.5 overflow-hidden rounded-xl bg-inset ring-1 ring-inset ring-black/[0.05]">
                            <pre className="max-h-48 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-zinc-600">
                              {JSON.stringify(step.payload?.result ?? step.payload ?? {}, null, 2)}
                            </pre>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
