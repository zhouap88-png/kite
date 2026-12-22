import type { Actor, BranchReport, BranchState, ExecutedBy, Requirement, RoleKey } from './types.js';

export const MODE_LABELS: Record<RoleKey, string> = {
  clarifier: '产品经理模式',
  arch: '架构师模式',
  dev: '研发模式',
  reviewer: '评审模式',
};

const CODE_WRITING_TOOLS = new Set(['write_file', 'edit_file']);

/** Everything the Hub may run: reads code from its read-only mirror and writes only Hub records (spec, AC, cards). */
export const HUB_READ_ONLY_TOOLS: readonly string[] = [
  'list_dir',
  'glob_files',
  'read_file',
  'grep_search',
  'git_diff',
  'web_fetch',
  'web_search',
  'search_memory',
  'update_spec',
  'ask_clarification',
  'check_ac_item',
  'attach_evidence',
  'handoff_baton',
  'create_subtask',
  'update_subtask',
  'spawn_subagent',
];

export function isCodeWritingActor(actor: Pick<Actor, 'roleKey' | 'allowedTools'>): boolean {
  return actor.roleKey === 'dev' || actor.allowedTools.some((t) => CODE_WRITING_TOOLS.has(t));
}

/** External CLI agents run their own shell, so the Hub cannot sandbox them and they go to the owner's machine too. */
export function mustRunOnOwnerMachine(actor: Pick<Actor, 'roleKey' | 'allowedTools' | 'runtimeType'>): boolean {
  return isCodeWritingActor(actor) || actor.runtimeType !== 'native';
}

export function restrictToHubReadOnly<T extends Pick<Actor, 'allowedTools'>>(actor: T): T {
  const allowed = new Set(HUB_READ_ONLY_TOOLS);
  return { ...actor, allowedTools: actor.allowedTools.filter((t) => allowed.has(t)) };
}

export function deriveBranchState(
  req: Pick<Requirement, 'branchName' | 'prUrl'>,
  report: BranchReport | null
): BranchState {
  if (!report) return req.branchName ? (req.prUrl ? 'mr_open' : 'pushed') : 'no_branch';
  if (report.merged) return 'merged';
  if (report.unpushedCount > 0 || report.dirtyCount > 0 || !report.remoteHead) return 'local_dev';
  return req.prUrl ? 'mr_open' : 'pushed';
}

export function formatBranchState(state: BranchState, report: BranchReport | null): string {
  switch (state) {
    case 'no_branch':
      return '未建分支';
    case 'merged':
      return '已合并';
    case 'mr_open':
      return 'MR 已开';
    case 'pushed':
      return '已推送';
    case 'local_dev': {
      const parts = [`${report?.ownerName ?? '持棒人'}本机开发中`];
      if (report && !report.remoteHead) parts.push('远程还没有这个分支');
      if (report && report.unpushedCount > 0) parts.push(`${report.unpushedCount} 个提交未推送`);
      if (report && report.dirtyCount > 0) parts.push(`${report.dirtyCount} 个文件未提交`);
      return parts.join(' · ');
    }
  }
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
