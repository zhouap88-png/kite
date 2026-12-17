import type {
  Actor,
  AppSettings,
  CompiledRunContext,
  HandoffCardPayload,
  Message,
  Requirement,
  RequirementSpec,
  Workspace,
} from '../types.js';
import { estimateContextBudget, STAGE_LABELS } from '../state-machine/relay-rules.js';
import {
  loadCustomAgents,
} from './agent-profiles.js';
import {
  loadProjectMemory,
  loadWorkspaceMcpServers,
  loadWorkspaceSkills,
} from './skills-memory.js';

/**
 * Compiles a clean, token-budgeted prompt context for an Agent run:
 * - Pinned: Role Prompt + Living Spec & AC + Worktree Status + Workspace Skills + Project Memory
 * - Sliding: Recent high-signal group messages (filtering out noisy tool_trace) compacted to fit budget
 */
export function compileRunContext(params: {
  requirement: Requirement;
  workspace: Workspace;
  actor: Actor;
  latestSpec: RequirementSpec | null;
  allMessages: Message[];
  actorsById: Map<string, Actor>;
  worktreeStatusSummary: string;
  settings: AppSettings;
  maxRecentMessages?: number;
  maxDialogueChars?: number;
}): CompiledRunContext {
  const {
    requirement,
    workspace,
    actor,
    latestSpec,
    allMessages,
    actorsById,
    worktreeStatusSummary,
    settings,
    maxRecentMessages = 24,
    maxDialogueChars = 14000,
  } = params;

  let lastHandoff: HandoffCardPayload | null = null;
  for (let i = allMessages.length - 1; i >= 0; i--) {
    if (allMessages[i].msgType === 'handoff_card' && allMessages[i].payload) {
      lastHandoff = allMessages[i].payload as HandoffCardPayload;
      break;
    }
  }

  // Filter out noisy tool_trace messages
  const candidates = allMessages
    .filter((m) => m.msgType !== 'tool_trace')
    .slice(-maxRecentMessages)
    .map((m) => {
      const sender = actorsById.get(m.actorId);
      return {
        actorName: sender?.name ?? m.actorId,
        actorKind: sender?.kind ?? 'agent',
        msgType: m.msgType,
        content: m.content.length > 2000 ? `${m.content.slice(0, 2000)}…(已截断)` : m.content,
        payload: m.payload,
      };
    });

  // Token-budget compaction from newest back to oldest
  const compacted: CompiledRunContext['recentMessages'] = [];
  let charBudget = maxDialogueChars;
  let droppedMessages = Math.max(
    0,
    allMessages.filter((m) => m.msgType !== 'tool_trace').length - candidates.length
  );
  for (let i = candidates.length - 1; i >= 0; i--) {
    const item = candidates[i];
    const size = item.content.length + (item.payload ? JSON.stringify(item.payload).length : 0);
    if (compacted.length > 0 && charBudget - size < 0) {
      droppedMessages += i + 1;
      compacted.unshift({
        actorName: 'System',
        actorKind: 'agent',
        msgType: 'text',
        content: `（更早的 ${i + 1} 条历史讨论已自动折叠，请以右侧最新 Living Spec 与交接单为准）`,
        payload: null,
      });
      break;
    }
    charBudget -= size;
    compacted.unshift(item);
  }

  const compiled: CompiledRunContext = {
    requirement,
    workspace,
    actor,
    latestSpec,
    lastHandoff,
    recentMessages: compacted,
    worktreeStatusSummary,
    settings,
  };
  compiled.budget = estimateContextBudget(
    latestSpec,
    allMessages,
    maxDialogueChars,
    droppedMessages,
    measurePinnedContextChars(compiled),
    maxRecentMessages
  );
  return compiled;
}

/**
 * Sections `buildSystemPrompt` injects on every run regardless of the dialogue budget.
 * Shared by the prompt builder and the budget estimate so the two can never drift apart.
 */
function collectPinnedSections(ctx: CompiledRunContext): string[] {
  const sections: string[] = [];

  // Inject Workspace Skills index (`.kite/skills`, `.claude/skills`, `.agents/skills`)
  const skills = loadWorkspaceSkills(ctx.workspace.repoPath);
  if (skills.length > 0) {
    const skillLines = skills.map((s) => {
      const resources = s.resources.length > 0 ? ` · 资源: ${s.resources.slice(0, 8).join(', ')}` : '';
      return `- \`${s.name}\`（${s.sourceDir}${resources}）：${s.description || '（无描述）'}`;
    });
    sections.push(
      [
        '## 可用技能目录 (Workspace Skills)',
        '按需调用只读工具 `read_skill(name, resource?)` 读取完整说明或技能目录下的资源文件；不要凭空假设技能内容。',
        ...skillLines,
      ].join('\n')
    );
  }

  // Inject Custom Agent roster (`.kite/agents/*.md`, `.claude/agents/*.md`)
  const customAgents = loadCustomAgents(ctx.workspace.repoPath);
  if (customAgents.length > 0) {
    const agentLines = customAgents.map((a) => {
      const toolsNote = a.tools && a.tools.length > 0 ? `（tools: ${a.tools.join(', ')}）` : '';
      return `- \`${a.name}\`：${a.description || '（无描述）'}${toolsNote}`;
    });
    sections.push(
      [
        '## 可派生专家子智能体 (Custom Agents)',
        '可通过 `spawn_subagent(roleName, task, readOnly)` 派生以下专家，roleName 使用其名称：',
        ...agentLines,
      ].join('\n')
    );
  }

  const memory = loadProjectMemory(ctx.workspace.repoPath);
  if (memory) {
    sections.push(`## 项目经验账本 (.kite/memory.md)\n${memory}`);
  }

  const mcpServers = loadWorkspaceMcpServers(ctx.workspace.repoPath);
  if (mcpServers.length > 0) {
    const lines = mcpServers.map((s) => {
      const endpoint =
        s.transport === 'http'
          ? `http: ${s.url}`
          : `stdio: ${s.command}${s.args && s.args.length > 0 ? ` ${s.args.join(' ')}` : ''}`;
      const envNote = s.envKeys.length > 0 ? ` (env keys: ${s.envKeys.join(', ')})` : '';
      return `- \`${s.name}\` [${s.sourceFile}] → ${endpoint}${envNote}`;
    });
    sections.push(`## 已配置 MCP 工具服务 (Workspace MCP)\n${lines.join('\n')}`);
  }

  return sections;
}

/**
 * Characters of always-injected context: the pinned sections plus the AC checklist lines and
 * the previous handoff card, none of which are covered by the sliding dialogue budget.
 */
export function measurePinnedContextChars(ctx: CompiledRunContext): number {
  let chars = collectPinnedSections(ctx).reduce((sum, section) => sum + section.length, 0);

  if (ctx.latestSpec) {
    chars += ctx.latestSpec.acChecklist.reduce(
      (sum, ac) => sum + ac.id.length + ac.text.length + (ac.evidence?.length ?? 0) + 12,
      0
    );
  }
  if (ctx.lastHandoff) {
    chars +=
      ctx.lastHandoff.summary.length +
      ctx.lastHandoff.artifacts.join(', ').length +
      ctx.lastHandoff.openRisks.join('; ').length;
  }
  return chars;
}

export function buildSystemPrompt(ctx: CompiledRunContext): string {
  const sections: string[] = [];
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;

  sections.push(ctx.actor.systemPrompt ?? `You are ${ctx.actor.name}.`);

  sections.push(
    [
      '## 当前需求上下文（一等公民）',
      `- 需求编号: ${ctx.requirement.id}`,
      `- 需求标题: ${ctx.requirement.title}`,
      `- 当前阶段: ${ctx.requirement.stage} (${STAGE_LABELS[ctx.requirement.stage]})`,
      `- 仓库名称: ${ctx.workspace.name}`,
      `- 工作目录: ${workingDir}`,
      `- Git 状态:\n\`\`\`\n${ctx.worktreeStatusSummary}\n\`\`\``,
    ].join('\n')
  );

  if (ctx.latestSpec) {
    const acLines =
      ctx.latestSpec.acChecklist.length > 0
        ? ctx.latestSpec.acChecklist
            .map(
              (ac) =>
                `- [${ac.status === 'passed' ? 'x' : ac.status === 'failed' ? '!' : ' '}] (${ac.id}) ${ac.text}${ac.evidence ? ` — 证据: ${ac.evidence}` : ''}`
            )
            .join('\n')
        : '（暂无 AC 验收项）';

    sections.push(
      [
        `## Living Spec (v${ctx.latestSpec.version}${ctx.latestSpec.isLocked ? ' · 已锁定' : ' · 草稿'})`,
        ctx.latestSpec.contentMd,
        '### 验收标准清单 (AC Checklist)',
        acLines,
      ].join('\n\n')
    );
  } else {
    sections.push('## Living Spec\n（尚未创建，请先通过需求澄清收集信息并调用 `update_spec` 建立 v1）');
  }

  if (ctx.lastHandoff) {
    sections.push(
      [
        '## 上一棒交接单 (Handoff Card)',
        `- 来源角色: ${ctx.lastHandoff.fromRole} (${ctx.lastHandoff.fromStage} → ${ctx.lastHandoff.toStage})`,
        `- 完成摘要: ${ctx.lastHandoff.summary}`,
        ctx.lastHandoff.artifacts.length > 0
          ? `- 产出物: ${ctx.lastHandoff.artifacts.join(', ')}`
          : '',
        ctx.lastHandoff.openRisks.length > 0
          ? `- 遗留风险: ${ctx.lastHandoff.openRisks.join('; ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  // Inject Workspace Skills index, Custom Agents, Project Memory and auto-detected Workspace MCP servers.
  // Sourced from the same helper the budget estimate uses, so the two cannot drift apart.
  sections.push(...collectPinnedSections(ctx));

  return sections.join('\n\n---\n\n');
}
