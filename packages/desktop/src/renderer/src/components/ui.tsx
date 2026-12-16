import React, { useRef } from 'react';
import {
  STAGE_LABELS,
  type RequirementPriority,
  type RequirementStage,
} from '@relay-space/core/shared';

/* ── StatusDot · 语义状态指示灯（运行中自带柔和扩散环） ───────────── */

export type StatusTone = 'running' | 'waiting' | 'done' | 'idle' | 'blocked' | 'bug';

const STATUS_TONE_CLS: Record<StatusTone, string> = {
  running: 'bg-accent',
  waiting: 'bg-amber-500',
  done: 'bg-success',
  idle: 'bg-zinc-300',
  blocked: 'bg-danger',
  bug: 'bg-danger',
};

export const StatusDot: React.FC<{
  tone: StatusTone;
  size?: 'sm' | 'md';
  className?: string;
}> = ({ tone, size = 'md', className = '' }) => (
  <span
    className={`relative inline-flex shrink-0 ${size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2'} ${className}`}
  >
    {tone === 'running' && (
      <span className="absolute inset-0 animate-ping-soft rounded-full bg-accent" />
    )}
    <span className={`relative inline-flex h-full w-full rounded-full ${STATUS_TONE_CLS[tone]}`} />
  </span>
);

/* ── PriorityPill · P0/P1/P2 优先级胶囊 ──────────────────────────── */

const PRIORITY_CLS: Record<RequirementPriority, { dot: string; cls: string }> = {
  p0: { dot: 'bg-danger', cls: 'bg-danger-soft text-danger' },
  p1: { dot: 'bg-amber-500', cls: 'bg-warning-soft text-warning' },
  p2: { dot: 'bg-zinc-300', cls: 'bg-inset text-zinc-500' },
};

export const PriorityPill: React.FC<{
  priority: RequirementPriority;
  onClick?: (e: React.MouseEvent) => void;
  title?: string;
  className?: string;
}> = ({ priority, onClick, title, className = '' }) => {
  const p = PRIORITY_CLS[priority];
  const inner = (
    <>
      <span className={`h-1.5 w-1.5 rounded-full ${p.dot}`} />
      <span>{priority.toUpperCase()}</span>
    </>
  );
  const base = `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${p.cls} ${className}`;
  if (onClick) {
    return (
      <button
        type="button"
        title={title}
        onClick={onClick}
        className={`${base} transition-all duration-150 hover:shadow-[0_1px_4px_rgba(0,0,0,0.1)] active:scale-95`}
      >
        {inner}
      </button>
    );
  }
  return <span className={base}>{inner}</span>;
};

/* ── StagePill · 阶段胶囊（中性底 + 阶段色点） ───────────────────── */

const STAGE_DOT: Record<RequirementStage, string> = {
  clarify: 'bg-amber-500',
  design: 'bg-violet-500',
  build: 'bg-accent',
  verify: 'bg-sky-500',
  done: 'bg-success',
  archived: 'bg-zinc-300',
};

export const StagePill: React.FC<{ stage: RequirementStage; className?: string }> = ({
  stage,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-inset px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 ${className}`}
  >
    <span className={`h-1.5 w-1.5 rounded-full ${STAGE_DOT[stage]}`} />
    {STAGE_LABELS[stage]}
  </span>
);

/* ── SegmentedControl · 滑动指示器分段控制器 ─────────────────────── */

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = '',
  textClass = 'text-[12px]',
}: {
  options: ReadonlyArray<{ key: T; label: React.ReactNode }>;
  value: T;
  onChange: (key: T) => void;
  className?: string;
  textClass?: string;
}) {
  const idx = Math.max(
    0,
    options.findIndex((o) => o.key === value)
  );
  return (
    <div
      className={`relative grid rounded-[10px] bg-black/[0.05] p-[3px] ${textClass} ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="absolute top-[3px] bottom-[3px] left-[3px] rounded-[7px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0.5px_1px_rgba(0,0,0,0.06)] transition-transform duration-300 ease-spring"
        style={{
          width: `calc((100% - 6px) / ${options.length})`,
          transform: `translateX(${idx * 100}%)`,
        }}
      />
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          className={`relative z-10 truncate rounded-[7px] px-3 py-1 font-medium transition-colors duration-150 ${
            value === o.key ? 'text-ink' : 'text-zinc-500 hover:text-zinc-800'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ── Kbd · 键盘提示 chip ─────────────────────────────────────────── */

export const Kbd: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <kbd
    className={`rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-400 ring-1 ring-inset ring-black/[0.04] ${className}`}
  >
    {children}
  </kbd>
);

/* ── SpotlightDiv · 指针追踪聚光灯卡片（21st.dev spotlight-card） ── */

export const SpotlightDiv: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  onMouseMove,
  children,
  ...rest
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (el) {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    }
    onMouseMove?.(e);
  };
  return (
    <div ref={ref} onMouseMove={handleMove} className={`card-spotlight ${className}`} {...rest}>
      {children}
    </div>
  );
};