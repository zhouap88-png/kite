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
