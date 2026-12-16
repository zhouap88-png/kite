import React, { useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Wrench } from 'lucide-react';
import type {
  Actor,
  ClarificationCardPayload,
  GateCardPayload,
  HandoffCardPayload,
  Message,
  SpecDiffPayload,
  ToolTracePayload,
} from '@relay-space/core/shared';
import { RoleAvatarBadge, SFDocIcon, SFSparkleIcon } from './SFIcons';

interface MessageCardProps {
  message: Message;
  actor?: Actor;
  onSubmitClarification: (messageId: string, answers: Record<string, string>) => Promise<void>;
  onResolveGate: (
    messageId: string,
    decision: 'approved' | 'rejected',
    feedback?: string
  ) => Promise<void>;
  onPromoteToAc?: (messageId: string) => Promise<void>;
  onPromoteToMemory?: (messageId: string) => Promise<void>;
}

export const MessageItem: React.FC<MessageCardProps> = ({
  message,
  actor,
  onSubmitClarification,
  onResolveGate,
  onPromoteToAc,
  onPromoteToMemory,
}) => {
  const [promotedLabel, setPromotedLabel] = useState<string | null>(null);
  if (message.msgType === 'tool_trace') {
    return <ToolTracePill message={message} actor={actor} />;
  }

  if (message.msgType === 'spec_diff') {
    const payload = message.payload as SpecDiffPayload | null;
    return (
      <div className="my-3 flex w-fit items-center gap-2 rounded-full bg-[#F5F5F7] px-3.5 py-1.5 text-[12px] text-zinc-600 ring-1 ring-black/[0.05]">
        <SFDocIcon className="h-3.5 w-3.5 text-zinc-500" />
        <span className="font-medium text-zinc-900">{actor?.name ?? '成员'}</span>
        <span>更新了需求文档 v{payload?.version ?? 1}</span>
        {payload?.summary && <span className="text-zinc-400">· {payload.summary}</span>}
      </div>
    );
  }

  const isHuman = actor?.kind === 'human_local' || actor?.kind === 'human_feishu';

  if (isHuman && message.msgType === 'text') {
    return (
      <div className="group my-3.5 flex flex-col items-end">
        <div className="max-w-[76%] rounded-[18px] rounded-br-[6px] bg-[#1D1D1F] px-4 py-2.5 text-[14px] leading-[1.6] text-white shadow-[0_2px_10px_rgba(0,0,0,0.08)]">
          <div className="whitespace-pre-wrap">{message.content}</div>
          <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-white/50">
            {message.sourceChannel === 'feishu' && <span>飞书</span>}
            <span>
              {new Date(message.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        </div>
        {(onPromoteToAc || onPromoteToMemory) && (
          <div className="mt-1 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
            {promotedLabel ? (
              <span className="text-[10px] text-emerald-600">{promotedLabel}</span>
            ) : (
              <>
                {onPromoteToAc && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onPromoteToAc(message.id);
                      setPromotedLabel('已转为 AC');
                    }}
                    className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-200/80 hover:text-[#1D1D1F]"
                  >
                    + 转为 AC
                  </button>
                )}
                {onPromoteToMemory && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onPromoteToMemory(message.id);
                      setPromotedLabel('已存经验账本');
                    }}
                    className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-200/80 hover:text-[#1D1D1F]"
                  >
                    + 存经验
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="group my-4 flex items-start gap-3">
      <RoleAvatarBadge avatar={actor?.avatar} roleKey={actor?.roleKey} size="md" />

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[13px] font-semibold text-[#1D1D1F]">
            {actor?.name ?? message.actorId}
          </span>
          {message.sourceChannel === 'feishu' && (
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-600">
              飞书
            </span>
          )}
          <span className="text-[11px] text-zinc-400">
            {new Date(message.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>

        {message.msgType === 'text' && (
          <>
            <div className="whitespace-pre-wrap text-[14px] leading-[1.65] text-zinc-700">
              {message.content}
            </div>
            {(onPromoteToAc || onPromoteToMemory) && (
              <div className="mt-1.5 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                {promotedLabel ? (
                  <span className="text-[10px] text-emerald-600">{promotedLabel}</span>
                ) : (
                  <>
                    {onPromoteToAc && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onPromoteToAc(message.id);
                          setPromotedLabel('已转为 AC');
                        }}
                        className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-200/80 hover:text-[#1D1D1F]"
                      >
                        + 转为 AC
                      </button>
                    )}
                    {onPromoteToMemory && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onPromoteToMemory(message.id);
                          setPromotedLabel('已存经验账本');
                        }}
                        className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-200/80 hover:text-[#1D1D1F]"
                      >
                        + 存经验
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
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
          <HandoffCard payload={message.payload as HandoffCardPayload} />
        )}

        {message.msgType === 'gate_card' && (
          <GateCard
            messageId={message.id}
            payload={message.payload as GateCardPayload}
            onResolve={onResolveGate}
          />
        )}
      </div>
    </div>
  );
};

const ToolTracePill: React.FC<{ message: Message; actor?: Actor }> = ({ message, actor }) => {
  const [open, setOpen] = useState(false);
  const payload = message.payload as ToolTracePayload | null;
  return (
    <div className="my-1.5 ml-11">
      <button
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[11px] text-zinc-500 ring-1 ring-black/[0.04] transition hover:bg-zinc-200/70 hover:text-zinc-800 active:scale-[0.98]"
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Wrench className="h-3 w-3 text-zinc-400" />
        <span>{actor?.name}</span>
        <span className="font-mono text-zinc-600">{payload?.toolName ?? message.content}</span>
      </button>
      {open && (
        <pre className="mt-1.5 max-h-44 overflow-auto rounded-2xl bg-[#F5F5F7] p-3 font-mono text-[11px] text-zinc-600 ring-1 ring-black/[0.05]">
          {JSON.stringify(payload?.result ?? payload, null, 2)}
        </pre>
      )}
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
    <div className="mt-2 rounded-[20px] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06]">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[#1D1D1F]">
          <SFSparkleIcon className="h-4 w-4 text-zinc-500" />
          <span>{payload.title}</span>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
            payload.answered
              ? 'bg-emerald-50 text-emerald-700'
              : 'bg-[#F5F5F7] text-zinc-600'
          }`}
        >
          {payload.answered ? '已确认' : '待确认'}
        </span>
      </div>

      <div className="space-y-4">
        {payload.questions.map((q, idx) => (
          <div key={q.id} className="space-y-2">
            <div className="text-[13px] font-medium text-zinc-800">
              {idx + 1}. {q.question}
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
                    className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition-all duration-150 active:scale-[0.97] ${
                      selected
                        ? 'bg-[#1D1D1F] text-white shadow-xs'
                        : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/80'
                    } disabled:opacity-60`}
                  >
                    {opt}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={payload.answered}
                onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: TENTATIVE_ANSWER }))}
                className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition-all duration-150 active:scale-[0.97] ${
                  answers[q.id] === TENTATIVE_ANSWER
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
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
              className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2 text-[12px] text-zinc-800 ring-1 ring-inset ring-black/[0.05] outline-none transition focus:bg-white focus:ring-black/20 disabled:opacity-60"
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
            className="rounded-full bg-[#F5F5F7] px-3.5 py-2 text-[12px] font-medium text-zinc-600 transition-all duration-150 hover:bg-zinc-200/80 hover:text-[#1D1D1F] active:scale-[0.97] disabled:opacity-50"
          >
            全部采用推荐默认
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit()}
            className="rounded-full bg-[#1D1D1F] px-4 py-2 text-[12px] font-medium text-white transition-all duration-150 hover:bg-zinc-800 active:scale-[0.97] disabled:opacity-50"
          >
            {submitting ? '提交中...' : '确认并继续'}
          </button>
        </div>
      )}
    </div>
  );
};

const HandoffCard: React.FC<{ payload: HandoffCardPayload }> = ({ payload }) => (
  <div className="mt-2 rounded-[18px] bg-[#F5F5F7]/90 p-4 ring-1 ring-black/[0.05]">
    <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-zinc-500">
      <span>{payload.fromRole}</span>
      <ArrowRight className="h-3.5 w-3.5 text-zinc-400" />
      <span className="text-[#1D1D1F]">{payload.toRole}</span>
    </div>
    <p className="text-[13px] leading-relaxed text-zinc-700">{payload.summary}</p>
    {payload.artifacts.length > 0 && (
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {payload.artifacts.map((art, i) => (
          <span
            key={i}
            className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] text-zinc-600 ring-1 ring-black/[0.06]"
          >
            {art}
          </span>
        ))}
      </div>
    )}
    {payload.openRisks.length > 0 && (
      <div className="mt-2 text-[11px] text-amber-700">
        留意：{payload.openRisks.join('；')}
      </div>
    )}
  </div>
);

const GateCard: React.FC<{
  messageId: string;
  payload: GateCardPayload;
  onResolve: (
    messageId: string,
    decision: 'approved' | 'rejected',
    feedback?: string
  ) => Promise<void>;
}> = ({ messageId, payload, onResolve }) => {
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const act = async (decision: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await onResolve(messageId, decision, feedback);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 rounded-[20px] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.07]">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[14px] font-semibold text-[#1D1D1F]">{payload.gateTitle}</span>
        {payload.decision !== 'pending' && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              payload.decision === 'approved'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-[#F5F5F7] text-zinc-600'
            }`}
          >
            {payload.decision === 'approved' ? '已放行' : '继续调整'}
          </span>
        )}
      </div>
      <p className="mb-3.5 text-[12px] leading-relaxed text-zinc-500">{payload.description}</p>

      {payload.decision === 'pending' && (
        <div className="space-y-3">
          <input
            type="text"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="如有调整意见可直接写在这里..."
            className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2 text-[12px] text-zinc-800 ring-1 ring-inset ring-black/[0.05] outline-none transition focus:bg-white focus:ring-black/20"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => act('approved')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] px-4 py-1.5 text-[12px] font-medium text-white transition-all duration-150 hover:bg-zinc-800 active:scale-[0.97] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>批准并交棒</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => act('rejected')}
              className="rounded-full bg-[#F5F5F7] px-4 py-1.5 text-[12px] font-medium text-zinc-700 transition-all duration-150 hover:bg-zinc-200/80 active:scale-[0.97] disabled:opacity-50"
            >
              继续修改
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
