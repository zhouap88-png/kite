import type { Actor, ExecutedBy, RoleKey } from './types.js';

export const MODE_LABELS: Record<RoleKey, string> = {
  clarifier: '产品经理模式',
  arch: '架构师模式',
  dev: '研发模式',
  reviewer: '评审模式',
};

const CODE_WRITING_TOOLS = new Set(['write_file', 'edit_file']);

export function isCodeWritingActor(actor: Pick<Actor, 'roleKey' | 'allowedTools'>): boolean {
  return actor.roleKey === 'dev' || actor.allowedTools.some((t) => CODE_WRITING_TOOLS.has(t));
}

export function formatExecutedBy(executedBy: ExecutedBy): string {
  const owner = executedBy.ownerName === '我' ? '我的 AI' : `${executedBy.ownerName} 的 AI`;
  const mode = executedBy.mode ? MODE_LABELS[executedBy.mode] : null;
  const location =
    executedBy.location === 'hub' ? 'Hub' : `${executedBy.location.slice('host:'.length)} 本机`;
  return [owner, mode, location].filter(Boolean).join(' · ');
}

export function readExecutedBy(payload: unknown): ExecutedBy | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as { executedBy?: unknown }).executedBy;
  if (!value || typeof value !== 'object') return null;
  const e = value as Partial<ExecutedBy>;
  if (typeof e.ownerName !== 'string' || typeof e.location !== 'string') return null;
  return {
    ownerActorId: e.ownerActorId ?? null,
    ownerName: e.ownerName,
    mode: e.mode ?? null,
    location: e.location,
  };
}

/** `git@host:group/repo.git`, `https://user@host/group/repo` and `ssh://git@host:22/group/repo` all map to `host/group/repo`. */
export function normalizeRemoteUrl(url: string | null | undefined): string | null {
  const raw = (url ?? '').trim();
  if (!raw) return null;
  let hostAndPath: string;
  const scp = /^[^/@\s]+@([^:/\s]+):(?!\d+\/)(.+)$/.exec(raw);
  if (scp) {
    hostAndPath = `${scp[1]}/${scp[2]}`;
  } else {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'file:') return parsed.pathname.replace(/\/+$/, '').replace(/\.git$/i, '');
      hostAndPath = `${parsed.hostname}${parsed.pathname}`;
    } catch {
      return raw.replace(/\/+$/, '').replace(/\.git$/i, '');
    }
  }
  const [host, ...rest] = hostAndPath.split('/');
  const repoPath = rest.join('/').replace(/\/+$/, '').replace(/\.git$/i, '');
  return `${host.toLowerCase()}/${repoPath}`;
}

export function sameRemote(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeRemoteUrl(a);
  return na !== null && na === normalizeRemoteUrl(b);
}
