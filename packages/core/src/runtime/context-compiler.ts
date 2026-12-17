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

  // Capture trailing tool_trace actions after the last text message so resuming after a pause
  // remembers what files/commands were already inspected instead of starting from scratch.
  const trailingTraces: string[] = [];
  for (let i = allMessages.length - 1; i >= 0; i--) {
    const m = allMessages[i];
    if (m.msgType === 'tool_trace') {
      const p = (m.payload ?? null) as {
        toolName?: string;
        args?: Record<string, unknown>;
        result?: unknown;
      } | null;
      const toolName = p?.toolName ?? m.content;
      const argHint =
        p?.args && typeof p.args === 'object'
          ? String(
              p.args.filePath ??
                p.args.dirPath ??
                p.args.path ??
                p.args.command ??
                p.args.query ??
                ''
            ).slice(0, 80)
          : '';
      const hasErr =
        p?.result &&
        typeof p.result === 'object' &&
        ((p.result as Record<string, unknown>).ok === false ||
          typeof (p.result as Record<string, unknown>).error === 'string');
      trailingTraces.unshift(
        `- ${toolName}${argHint ? `(${argHint})` : ''}${hasErr ? ' [失败/被拒]' : ' [已完成]'}`
      );
      if (trailingTraces.length >= 12) break;
    } else if (m.msgType === 'text' && actorsById.get(m.actorId)?.kind === 'agent') {
      break;
    }
  }
  if (trailingTraces.length > 0) {
    compacted.push({
      actorName: 'System',
      actorKind: 'agent',
      msgType: 'text',
      content: `（上一轮中断/暂停前已执行过的工具操作记录，请直接在此基础上继续推进，无需重复读取已完成步骤：\n${trailingTraces.join('\n')}）`,
      payload: null,
    });
  }

  const budget = estimateContextBudget(latestSpec, allMessages, maxDialogueChars, droppedMessages);

  return {
    requirement,
    workspace,
    actor,
    latestSpec,
    lastHandoff,
    recentMessages: compacted,
    worktreeStatusSummary,
    settings,
    budget,
  };
}

export function buildSystemPrompt(ctx: CompiledRunContext): string {
  const sections: string[] = [];
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;

  sections.push(ctx.actor.systemPrompt ?? `You are ${ctx.actor.name}.`);

  sections.push(
    [
      '## 群聊响应与工具使用准则',
      '- 先判断人类最新一条消息的真实意图：',
      '  - 如果只是打招呼（如“你好”）、简单确认、闲聊或询问当前状态/进展，直接结合下方 Living Spec 与群聊上下文用简洁自然的中文回复，**不要调用任何文件扫描或搜索工具**。',
      '  - 只有在需要核实代码细节、产出/更新方案与代码、推进阶段任务或用户明确要求查代码时，才按需调用工具。',
      '- 每次回复都要对人类给出清晰、直接的文字答复，不要只调工具不说话。',
    ].join('\n')
  );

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

  // Inject Workspace Skills (`.kite/skills/*.md`)
  const skills = loadWorkspaceSkills(ctx.workspace.repoPath);
  if (skills.length > 0) {
    sections.push(
      [
        '## 团队规范与技能库 (Workspace Skills)',
        ...skills.map((s) => `### Skill: ${s.name}\n${s.content}`),
      ].join('\n\n')
    );
  }

  // Inject Project Memory / Experience Ledger (`.kite/memory.md`)
  const memory = loadProjectMemory(ctx.workspace.repoPath);
  if (memory) {
    sections.push(`## 项目经验账本 (.kite/memory.md)\n${memory}`);
  }

  // Inject auto-detected Workspace MCP Servers (`.kite/mcp.json` / `.mcp.json`)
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

  return sections.join('\n\n---\n\n');
}
