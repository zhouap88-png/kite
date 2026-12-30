import React from 'react';
import type { Actor, AppSettings, RuntimeType } from '@relay-space/core/shared';

const cliLabels: Record<Exclude<RuntimeType, 'native'>, string> = {
  claude_code: 'Claude Code CLI',
  codex: 'Codex CLI',
  qoder: 'Qoder CN CLI',
  qwen_code: 'Qwen Code CLI',
  workbuddy: 'WorkBuddy',
  codebuddy: 'CodeBuddy CLI',
  acp: 'ACP',
};

// Match NativeRuntime's profile precedence. An actor may still use its own engine.
export function usesDemoDefault(settings: AppSettings): boolean {
  const selected = settings.activeModelProfileId
    ? settings.modelProfiles?.find((p) => p.id === settings.activeModelProfileId)
    : undefined;
  return (selected?.provider ?? settings.provider) === 'demo';
}

function roleEngine(actor: Actor): string | null {
  if (actor.kind !== 'agent') return null;
  if (actor.runtimeType !== 'native') return cliLabels[actor.runtimeType] ?? '外部引擎';
  if (actor.modelConfig?.provider && actor.modelConfig.provider !== 'demo') return '角色模型';
  return null;
}

export function hasRoleEngine(actors: Actor[]): boolean {
  return actors.some((actor) => roleEngine(actor) !== null);
}

export function RoleRuntimeNotice({
  actors,
  onOpenRoles,
}: {
  actors: Actor[];
  onOpenRoles?: () => void;
}) {
  const bindings = actors.flatMap((actor) => {
    const engine = roleEngine(actor);
    return engine ? [`${actor.name} → ${engine}`] : [];
  });
  if (!bindings.length) return null;

  const all = bindings.join('、');
  return (
    <div
      role="note"
      data-testid="role-runtime-notice"
      title={all}
      className="flex w-full min-w-0 flex-wrap items-center gap-x-2 rounded-xl bg-amber-50 px-2.5 py-1 text-[11.5px] leading-5 text-amber-950"
    >
      <span className="min-w-0 truncate font-medium" aria-label={all}>
        {bindings[0]}{bindings.length > 1 ? ` 等 ${bindings.length} 个角色` : ''}
      </span>
      <span>可能发送项目内容并消耗额度</span>
      {onOpenRoles && (
        <button type="button" onClick={onOpenRoles} className="ml-auto shrink-0 underline underline-offset-2">
          查看角色
        </button>
      )}
    </div>
  );
}
