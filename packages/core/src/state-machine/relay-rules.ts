import type {
  ContextBudgetEstimate,
  ImageAttachment,
  Message,
  RequirementPriority,
  RequirementStage,
  RequirementSpec,
  RoleKey,
  TwinIntent,
  VerificationEvidence,
  WorkflowTier,
} from '../types.js';

export const WORKFLOW_TIER_LABELS: Record<WorkflowTier, string> = {
  lite: '轻量直通',
  full: '标准全流程',
};

const LITE_KEYWORDS = [
  '文案',
  '错别字',
  'typo',
  '样式',
  '颜色',
  'color',
  'copy',
  'wording',
  'spacing',
  'padding',
  '间距',
  '图标',
  'icon',
  '日志',
  'log',
  '配置',
  'config',
  '注释',
  '改个',
  '微调',
  '小修',
  'hotfix',
];

// Always imply cross-cutting work, even inside an otherwise tiny-sounding request.
const STRONG_FULL_KEYWORDS = [
  '架构',
  '重构',
  '状态机',
  '数据库',
  'schema',
  '支付',
  '联机',
  '工作流',
  'workflow',
  '审批',
  '多端',
  '集成',
  '接入',
  '拆分',
  '迁移',
  'refactor',
  'migrate',
  'migration',
  'payment',
  'oauth',
  'auth',
  'authentication',
  'database',
  'architecture',
  'integration',
];

// Often just name where a UI tweak happens (e.g. 「系统设置页」), so a lite cue outweighs them.
const WEAK_FULL_KEYWORDS = ['权限', '同步', '系统', '平台', '登录', '注册', 'login', 'signup', 'sync', 'permission'];

function matchKeywords(text: string, keywords: string[]): string[] {
  return keywords.filter((k) =>
    /^[a-z]+$/.test(k) ? new RegExp(`\\b${k}s?\\b`).test(text) : text.includes(k)
  );
}

/**
 * Classifies requirement intent into 'lite' (skip clarify/design, straight to build)
 * vs 'full' (Clarify -> Spec Lock -> Design/Tasks -> Build -> Verify -> Deliver).
 */
export function classifyRequirementIntent(
  title: string,
  initialPrompt = ''
): { tier: WorkflowTier; reason: string } {
  const combined = `${title} ${initialPrompt}`.toLowerCase();
  const strongHits = matchKeywords(combined, STRONG_FULL_KEYWORDS);
  const weakHits = matchKeywords(combined, WEAK_FULL_KEYWORDS);
  const liteHits = matchKeywords(combined, LITE_KEYWORDS);
  const fullHits = strongHits.length > 0 ? strongHits : liteHits.length === 0 ? weakHits : [];

  if (fullHits.length > 0) {
    return {
      tier: 'full',
      reason: `涉及复杂能力（${fullHits.slice(0, 2).join(' / ')}），自动走标准全流程`,
    };
  }
  if (liteHits.length > 0 && combined.length < 120) {
    return {
      tier: 'lite',
      reason: `轻量改动（${liteHits.slice(0, 2).join(' / ')}），跳过澄清与方案，直达研发`,
    };
  }
  if (combined.trim().length <= 18 && !combined.includes('新')) {
    return {
      tier: 'lite',
      reason: '简短明确的小需求，默认走轻量直通流程',
    };
  }
  return {
    tier: 'full',
    reason: '标准需求，走「澄清 → Spec → 方案拆解 → 编码 → 验收」全流程',
  };
}

export const STAGE_LABELS: Record<RequirementStage, string> = {
  clarify: '需求澄清',
  design: '技术方案',
  build: '开发中',
  verify: '评审验收',
  done: '已交付',
  archived: '已归档',
};

export const STAGE_ORDER: RequirementStage[] = [
  'clarify',
  'design',
  'build',
  'verify',
  'done',
];

export const STAGE_DEFAULT_ROLE: Record<RequirementStage, RoleKey | null> = {
  clarify: 'clarifier',
  design: 'arch',
  build: 'dev',
  verify: 'reviewer',
  done: null,
  archived: null,
};

const ALLOWED_TRANSITIONS: Record<RequirementStage, RequirementStage[]> = {
  clarify: ['design', 'build', 'archived'],
  design: ['clarify', 'build', 'archived'],
  build: ['verify', 'design', 'archived'],
  verify: ['build', 'done', 'archived'],
  done: ['archived', 'build'],
  archived: ['clarify'],
};

/**
 * Transitions that require explicit human Gate approval before waking the next baton holder.
 */
export function requiresHumanGate(
  from: RequirementStage,
  to: RequirementStage,
  tier: WorkflowTier = 'full'
): {
  required: boolean;
  lockSpecOnApprove: boolean;
  gateTitle: string;
} {
  if (tier === 'lite') {
    if (from === 'verify' && to === 'done') {
      return {
        required: true,
        lockSpecOnApprove: false,
        gateTitle: '轻量需求快速验收确认',
      };
    }
    return { required: false, lockSpecOnApprove: false, gateTitle: '' };
  }
  if (from === 'clarify' && (to === 'design' || to === 'build')) {
    return {
      required: true,
      lockSpecOnApprove: true,
      gateTitle: `锁定需求 Spec 并交棒至「${STAGE_LABELS[to]}」`,
    };
  }
  if (from === 'design' && to === 'build') {
    return {
      required: true,
      lockSpecOnApprove: true,
      gateTitle: '确认技术方案并启动 Worktree 开发',
    };
  }
  if (from === 'verify' && to === 'done') {
    return {
      required: true,
      lockSpecOnApprove: false,
      gateTitle: '最终人工验收与交付确认',
    };
  }
  return {
    required: false,
    lockSpecOnApprove: false,
    gateTitle: '',
  };
}

export function canTransitionStage(from: RequirementStage, to: RequirementStage): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

const ROLE_MENTION_ALIASES: Array<[RoleKey, string[]]> = [
  ['clarifier', ['clarifier', 'pm', '需求', '产品']],
  ['arch', ['arch', 'architect', '架构']],
  ['dev', ['dev', 'developer', '开发', '研发']],
  ['reviewer', ['reviewer', 'qa', '评审', '测试']],
];

export const WORK_MODE_OPTIONS: ReadonlyArray<{
  mode: RoleKey;
  label: string;
  slash: string;
  subtitle: string;
}> = [
  { mode: 'dev', label: '编码直出', slash: '/编码', subtitle: '在隔离 Worktree 直接读写代码与验证' },
  { mode: 'arch', label: '架构方案', slash: '/方案', subtitle: '技术选型、接口边界与子任务拆解' },
  { mode: 'clarifier', label: '需求澄清', slash: '/澄清', subtitle: '收敛边界并更新 Living Spec & AC' },
  { mode: 'reviewer', label: '严格评审', slash: '/评审', subtitle: '只读核验代码 Diff、测试实证与安全风险' },
];

const SLASH_MODE_MAP: ReadonlyArray<[RoleKey, string[]]> = [
  ['dev', ['编码', '开发', '研发', 'dev', 'code']],
  ['arch', ['方案', '架构', 'arch', 'design']],
  ['clarifier', ['澄清', '需求', '产品', 'pm', 'clarify']],
  ['reviewer', ['评审', '审查', '测试', 'review', 'qa']],
];

export function parseSlashModeCommand(
  text: string
): { mode: RoleKey; strippedText: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const match = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) return null;
  const cmd = match[1]!.toLowerCase();
  const rest = (match[2] ?? '').trim();
  for (const [mode, aliases] of SLASH_MODE_MAP) {
    if (aliases.includes(cmd)) {
      return { mode, strippedText: rest || trimmed };
    }
  }
  return null;
}

// `@` must start a token (so e-mail addresses never match); ASCII aliases must also end one (`@devops` ≠ `@dev`).
export function parseMentionedRole(text: string): RoleKey | null {
  const lower = text.toLowerCase();
  let best: { role: RoleKey; index: number } | null = null;
  for (const [role, aliases] of ROLE_MENTION_ALIASES) {
    for (const alias of aliases) {
      const tail = /^[a-z]+$/.test(alias) ? '(?![a-z0-9_])' : '';
      const match = new RegExp(`(^|[^a-z0-9_.])@${alias}${tail}`).exec(lower);
      if (match && (!best || match.index < best.index)) best = { role, index: match.index };
    }
  }
  return best?.role ?? null;
}

// Finds actors explicitly @-mentioned in a message. Longest names win their span so
// `@前端助手` never also wakes `前端`, and `@` must start a token so e-mails never match.
export function matchMentionedActors<T extends { name: string }>(text: string, actors: T[]): T[] {
  const lower = text.toLowerCase();
  const byLongestName = [...actors]
    .filter((a) => a.name.replace(/^@/, '').trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  const consumed: Array<[number, number]> = [];
  const matched = new Set<T>();
  for (const actor of byLongestName) {
    const name = actor.name.replace(/^@/, '').trim().toLowerCase();
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tail = /^[a-z0-9_.-]+$/.test(name) ? '(?![a-z0-9_])' : '';
    const pattern = new RegExp(`(^|[^a-z0-9_.])@${escaped}${tail}`, 'g');
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(lower)) !== null) {
      const start = match.index + match[1].length;
      const end = start + 1 + name.length;
      if (consumed.some(([s, e]) => start < e && end > s)) continue;
      consumed.push([start, end]);
      matched.add(actor);
      break;
    }
  }
  return actors.filter((a) => matched.has(a));
}

export interface TwinIntentClassification {
  intent: TwinIntent;
  suggestedWorkflow: 'chat_reply' | 'spec_draft' | 'code_build' | 'human_gate';
  reason: string;
}

const TWIN_HUMAN_DECISION_KEYWORDS = [
  '延期',
  '排期',
  '预算',
  '报价',
  '审批',
  '拍板',
  '同意吗',
  '确认上线',
  '确认发版',
  '能不能放行',
  '批准',
  '定个时间',
  'approve',
  'deadline',
  'budget',
];

const TWIN_SPEC_TASK_KEYWORDS = [
  '写个需求',
  '写需求',
  '写一份需求',
  '出个方案',
  '设计方案',
  '拆解',
  '写spec',
  '写prd',
  '需求文档',
  '验收标准',
  '怎么设计',
  '梳理一下',
  'spec',
  'prd',
];

const TWIN_CODE_TASK_KEYWORDS = [
  '改一下',
  '帮我改',
  '修一下',
  '修复',
  '实现',
  '开发',
  '重构',
  '移动到',
  '加一个',
  '新增',
  '排查',
  'bug',
  'fix',
  'implement',
  'refactor',
  'review',
  '评审',
];

/**
 * Deterministic intent router for an Employee's AI Digital Twin when @-mentioned.
 * Distinguishes quick status/Q&A, actionable task delegation (Spec vs Code), and decisions that must wait for the human.
 */
export function classifyTwinIntent(
  messageText: string,
  roleTitle?: string
): TwinIntentClassification {
  const cleaned = messageText.replace(/@\S+/g, '').trim();
  const lower = cleaned.toLowerCase();

  const decisionHit = TWIN_HUMAN_DECISION_KEYWORDS.find((kw) => lower.includes(kw));
  if (decisionHit) {
    return {
      intent: 'human_decision',
      suggestedWorkflow: 'human_gate',
      reason: `命中决策/审批关键词「${decisionHit}」，需本人拍板`,
    };
  }

  const specHit = TWIN_SPEC_TASK_KEYWORDS.find((kw) => lower.includes(kw));
  if (specHit) {
    return {
      intent: 'task_delegate',
      suggestedWorkflow: 'spec_draft',
      reason: `命中需求/方案委派关键词「${specHit}」，可先起草 Living Spec 与 AC`,
    };
  }

  const codeHit = TWIN_CODE_TASK_KEYWORDS.find((kw) => lower.includes(kw));
  if (codeHit) {
    const isPm = Boolean(roleTitle && /产品|pm|运营|设计/i.test(roleTitle));
    return {
      intent: 'task_delegate',
      suggestedWorkflow: isPm ? 'spec_draft' : 'code_build',
      reason: `命中研发任务关键词「${codeHit}」，匹配「${roleTitle || '成员'}」工作流`,
    };
  }

  return {
    intent: 'quick_reply',
    suggestedWorkflow: 'chat_reply',
    reason: '轻咨询 / 状态询问，无需启动重型工作流',
  };
}

/**
 * Estimates context window pressure for a requirement thread so both ContextCompiler
 * and the macOS UI can display transparent health cues without extra IPC calls.
 */
export function cyclePriority(current: RequirementPriority): RequirementPriority {
  if (current === 'p0') return 'p1';
  if (current === 'p1') return 'p2';
  return 'p0';
}

/** Next free `AC-n` id derived from the highest numeric suffix, safe after deletions. */
export function nextAcId(existing: Array<{ id: string }>): string {
  let max = 0;
  for (const item of existing) {
    const match = /^AC-(\d+)$/i.exec(item.id.trim());
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `AC-${max + 1}`;
}

export function estimateContextBudget(
  latestSpec: RequirementSpec | null,
  messages: Message[],
  maxDialogueChars = 14000,
  droppedMessages = 0,
  pinnedChars = 0,
  maxRecentMessages = 24
): ContextBudgetEstimate {
  const specChars = latestSpec ? latestSpec.contentMd.length : 0;
  // Mirror ContextCompiler: only the newest messages reach the model, each is truncated to
  // 2000 chars, and the whole dialogue is capped at maxDialogueChars. Counting the raw thread
  // would report pressure for history that is never sent.
  let historyChars = 0;
  let counted = 0;
  for (
    let i = messages.length - 1;
    i >= 0 && counted < maxRecentMessages && historyChars < maxDialogueChars;
    i--
  ) {
    const message = messages[i];
    if (message.msgType === 'tool_trace') continue;
    historyChars += Math.min(message.content.length, 2000);
    counted += 1;
  }
  historyChars = Math.min(historyChars, maxDialogueChars);
  const maxBudgetChars = maxDialogueChars + 6000;
  const totalChars = specChars + historyChars + pinnedChars;
  const usageRatio = Math.min(1, Number((totalChars / Math.max(1, maxBudgetChars)).toFixed(2)));
  const level: ContextBudgetEstimate['level'] =
    droppedMessages > 0 || usageRatio >= 0.8
      ? 'compact_recommended'
      : usageRatio >= 0.55
        ? 'caution'
        : 'healthy';
  return {
    specChars,
    historyChars,
    pinnedChars,
    totalChars,
    maxBudgetChars,
    usageRatio,
    level,
    droppedMessages,
  };
}

export interface AcEvidenceAudit {
  totalAc: number;
  passedAc: number;
  evidencedAc: number;
  missingEvidenceAcIds: string[];
  unverifiedAcIds: string[];
  readyForRelease: boolean;
}

/**
 * Programmatically verifies that every Acceptance Criterion (AC) has both
 * `passed` status and real verification evidence (attached VerificationEvidence
 * or non-empty inline evidence), preventing rubber-stamp AI self-approvals.
 */
export function auditAcEvidenceReadiness(
  spec: RequirementSpec | null,
  evidences: VerificationEvidence[]
): AcEvidenceAudit {
  const acList = spec?.acChecklist ?? [];
  const passedEvidenceAcIds = new Set(
    evidences
      .filter((e) => e.acId && e.content.trim().length > 0)
      .map((e) => e.acId)
  );

  let passedAc = 0;
  let evidencedAc = 0;
  const missingEvidenceAcIds: string[] = [];
  const unverifiedAcIds: string[] = [];

  for (const ac of acList) {
    if (ac.status === 'passed') {
      passedAc += 1;
    } else {
      unverifiedAcIds.push(ac.id);
    }
    const hasEvidence =
      passedEvidenceAcIds.has(ac.id) || Boolean(ac.evidence && ac.evidence.trim().length > 0);
    if (hasEvidence) {
      evidencedAc += 1;
    } else {
      missingEvidenceAcIds.push(ac.id);
    }
  }

  return {
    totalAc: acList.length,
    passedAc,
    evidencedAc,
    missingEvidenceAcIds,
    unverifiedAcIds,
    readyForRelease:
      acList.length === 0 ||
      (unverifiedAcIds.length === 0 && missingEvidenceAcIds.length === 0),
  };
}

export const MAX_IMAGE_ATTACHMENTS = 4;
export const MAX_IMAGE_DATA_URL_CHARS = 2_000_000;

const ALLOWED_IMAGE_MIMES = new Set<ImageAttachment['mimeType']>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function sanitizeImageAttachments(raw: unknown): ImageAttachment[] {
  if (!Array.isArray(raw)) return [];
  const valid: ImageAttachment[] = [];
  for (const entry of raw) {
    if (valid.length >= MAX_IMAGE_ATTACHMENTS) break;
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<ImageAttachment>;
    const mimeType = item.mimeType as ImageAttachment['mimeType'] | undefined;
    const dataUrl = typeof item.dataUrl === 'string' ? item.dataUrl.trim() : '';
    if (!mimeType || !ALLOWED_IMAGE_MIMES.has(mimeType)) continue;
    if (!dataUrl || dataUrl.length > MAX_IMAGE_DATA_URL_CHARS) continue;
    if (!SAFE_IMAGE_DATA_URL_RE.test(dataUrl)) continue;
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 80)
        : `screenshot-${valid.length + 1}.png`;
    valid.push({ name, mimeType, dataUrl });
  }
  return valid;
}

export function readImageAttachments(payload: unknown): ImageAttachment[] {
  if (!payload || typeof payload !== 'object') return [];
  return sanitizeImageAttachments((payload as { attachments?: unknown }).attachments);
}
