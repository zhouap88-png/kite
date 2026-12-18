import type {
  BallInCourt,
  DerivedWorkflowState,
  Requirement,
  Subtask,
  SubtaskStatus,
} from '../types.js';

export const SUBTASK_STATUS_LABELS: Record<SubtaskStatus, string> = {
  todo: '待开始',
  in_progress: '进行中',
  in_review: '待评审',
  rework: '返工',
  waiting_human: '待人工',
  done: '已完成',
};

export const PRIORITY_LABELS = {
  p0: 'P0 紧急',
  p1: 'P1 高',
  p2: 'P2 普通',
} as const;

/**
 * Brigade-inspired derived workflow state calculator.
 * Never persisted to DB — always derived on read from Requirement + Subtasks
 * so there is strictly one single source of truth.
 */
export function deriveRequirementWorkflow(
  req: Requirement,
  subtasks: Subtask[]
): DerivedWorkflowState {
  const devTasks = subtasks.filter((s) => s.type === 'dev' || s.type === 'ops');
  const verifyTasks = subtasks.filter((s) => s.type === 'verify');
  const doneSubtasks = subtasks.filter((s) => s.status === 'done').length;

  const devDone = devTasks.length > 0 && devTasks.every((s) => s.status === 'done');
  const verifyDone = verifyTasks.length > 0 && verifyTasks.every((s) => s.status === 'done');

  const anyWaitingHuman =
    req.status === 'waiting_human' || subtasks.some((s) => s.status === 'waiting_human');
  const anyAgentWorking =
    req.status === 'running' ||
    subtasks.some((s) => s.status === 'in_progress' || s.status === 'in_review' || s.status === 'rework');

  let ballInCourt: BallInCourt = 'idle';
  let ballLabel = '空闲';

  if (req.stage === 'done') {
    ballInCourt = 'idle';
    ballLabel = '已交付';
  } else if (req.stage === 'archived') {
    ballInCourt = 'idle';
    ballLabel = '已归档';
  } else if (req.status === 'blocked') {
    ballInCourt = 'human';
    ballLabel = '运行失败 · 待人处理';
  } else if (anyWaitingHuman) {
    ballInCourt = 'human';
    ballLabel = '等人确认';
  } else if (anyAgentWorking) {
    ballInCourt = 'agent';
    ballLabel = 'Agent 推进中';
  }

  return {
    ballInCourt,
    ballLabel,
    totalSubtasks: subtasks.length,
    doneSubtasks,
    devDone,
    verifyDone,
  };
}

export type FocusGroupKey = 'human' | 'agent' | 'bugs' | 'flow' | 'done' | 'archived';

/** Buckets a requirement for the project Focus View ("whose court is the ball in"). */
export function focusGroupOf(req: Pick<Requirement, 'stage' | 'status' | 'kind'>): FocusGroupKey {
  if (req.stage === 'done') return 'done';
  if (req.stage === 'archived') return 'archived';
  if (req.status === 'waiting_human' || req.status === 'blocked') return 'human';
  if (req.status === 'running') return 'agent';
  return req.kind === 'bug' ? 'bugs' : 'flow';
}

/** Work items that are still in flight (neither delivered nor archived). */
export function isActiveWorkItem(req: Pick<Requirement, 'stage' | 'kind'>): boolean {
  return req.kind !== 'chat' && req.stage !== 'done' && req.stage !== 'archived';
}

export interface ParallelMissionBadge {
  label: string;
  tone: 'running' | 'warning' | 'danger' | 'success';
}

/** Compact mission-control status pill for multi-worktree parallel sidebar scanning. */
export function deriveParallelMissionBadge(
  req: Pick<Requirement, 'stage' | 'status' | 'kind'>
): ParallelMissionBadge | null {
  if (req.kind === 'chat') return null;
  if (req.status === 'running') return { label: '运行中', tone: 'running' };
  if (req.status === 'waiting_human') return { label: '待拍板', tone: 'warning' };
  if (req.status === 'blocked') return { label: '需处理', tone: 'danger' };
  if (req.stage === 'done') return { label: '已就绪', tone: 'success' };
  return null;
}

/** Bugs still blocking a release: bug-kind items that are neither delivered nor archived. */
export function isOpenBug(req: Pick<Requirement, 'kind' | 'stage'>): boolean {
  return req.kind === 'bug' && isActiveWorkItem(req);
}
