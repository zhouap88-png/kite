import React from 'react';
import {
  getHandoffVerificationStatus,
  HANDOFF_VERIFICATION_LABELS,
  type HandoffCardPayload,
  type HarnessCommandRun,
  type Message,
  type Requirement,
} from '@relay-space/core/shared';

interface CheckReceipt {
  finishedAt: number;
  message: string;
  runs: Pick<HarnessCommandRun, 'command' | 'exitCode' | 'durationMs'>[];
}

export type ManualCheckReceipt = CheckReceipt & {
  requirementId: string;
  worktreePath: Requirement['worktreePath'];
  branchName: Requirement['branchName'];
};

function lastHandoff(requirement: Requirement, messages: Message[]): CheckReceipt | null {
  // While building (including a return from review), an earlier handoff is no longer relevant.
  if (!['verify', 'done', 'archived'].includes(requirement.stage)) return null;
  let latest: CheckReceipt | null = null;
  let timestamp = -Infinity;
  for (const message of messages) {
    if (message.msgType !== 'handoff_card' || message.requirementId !== requirement.id ||
        !message.payload || message.createdAt < timestamp) continue;
    const card = message.payload as HandoffCardPayload;
    const status = getHandoffVerificationStatus(card);
    if (!status) continue;
    const attestation = card.harnessAttestation;
    const runs = attestation?.verificationRuns;
    const attestedAt = attestation?.attestedAt;
    timestamp = message.createdAt;
    latest = {
      finishedAt: typeof attestedAt === 'number' && Number.isFinite(attestedAt) ? attestedAt : timestamp,
      message: HANDOFF_VERIFICATION_LABELS[status],
      runs: Array.isArray(runs) && status !== 'invalid_config' && status !== 'unverified'
        ? runs.filter((run) => typeof run?.command === 'string' && Number.isFinite(run.durationMs)
          && (Number.isInteger(run.exitCode) || run.exitCode === null))
        : [],
    };
  }
  return latest;
}

function Receipt({ check, manual }: { check: CheckReceipt; manual: boolean }) {
  return (
    <div data-testid={manual ? 'manual-check-result' : 'handoff-check-result'}
      className="mt-2 rounded-xl bg-zinc-50 p-2.5 text-[11px] text-zinc-700 ring-1 ring-inset ring-black/5">
      <div className="mb-1 text-zinc-500">
        {manual ? '上次手动检查' : '上次交接检查'} · {new Date(check.finishedAt).toLocaleString()}
      </div>
      <div className="break-words font-medium text-ink">{check.message}</div>
      {check.runs.map(({ command, exitCode, durationMs }, index) => (
        <div key={index} className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 font-mono">
          <code className="min-w-0 break-all">{command}</code>
          <span className={exitCode === 0 ? 'text-emerald-800' : 'text-red-700'}>
            {exitCode == null ? '无退出码' : `exit ${exitCode}`} · {durationMs} ms
          </span>
        </div>
      ))}
      <div className="mt-1.5 text-zinc-500">代码或配置变化后，请重新检查。</div>
    </div>
  );
}

export function CheckHistory({ requirement, messages, lastCheck }: {
  requirement: Requirement;
  messages: Message[];
  lastCheck: ManualCheckReceipt | null;
}) {
  const manual = lastCheck?.requirementId === requirement.id &&
    lastCheck.worktreePath === requirement.worktreePath &&
    lastCheck.branchName === requirement.branchName ? lastCheck : null;
  const handoff = React.useMemo(() => lastHandoff(requirement, messages), [requirement, messages]);
  const showManual = !!manual && (!handoff || manual.finishedAt >= handoff.finishedAt);
  const current = showManual ? manual : handoff;
  if (!current) return null;
  const older = showManual ? handoff : manual;
  return (
    <>
      <div role="status"><Receipt check={current} manual={showManual} /></div>
      {older && (
        <details key={requirement.id + ':' + current.finishedAt} className="mt-1.5 text-[11px] text-zinc-600">
          <summary className="cursor-pointer">{showManual ? '查看更早的交接检查' : '查看更早的手动检查'}</summary>
          <Receipt check={older} manual={!showManual} />
        </details>
      )}
    </>
  );
}
