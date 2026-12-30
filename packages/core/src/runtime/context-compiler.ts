import fs from 'node:fs';
import type {
  Actor,
  AppSettings,
  CompiledRunContext,
  HandoffCardPayload,
  Message,
  ModelTier,
  Project,
  Requirement,
  RequirementSpec,
  Workspace,
} from '../types.js';
import {
  estimateContextBudget,
  readImageAttachments,
  STAGE_LABELS,
} from '../state-machine/relay-rules.js';
import { resolveSafePath } from '../worktree/worktree-manager.js';
import {
  loadCustomAgents,
} from './agent-profiles.js';
import {
  loadProjectMemory,
  loadWorkspaceMcpServers,
  loadWorkspaceSkills,
  readSkillFile,
  recallProjectMemoryEntries,
} from './skills-memory.js';
import { buildRepoMap } from './repo-map.js';

/**
 * Compiles a clean, token-budgeted prompt context for an Agent run:
 * - Pinned: Role Prompt + Living Spec & AC + Worktree Status + Workspace Skills + Project Memory
 * - Sliding: Recent high-signal group messages (filtering out noisy tool_trace) compacted to fit budget
 */
export function compileRunContext(params: {
  requirement: Requirement;
  workspace: Workspace;
  project?: Project | null;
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
    project = null,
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
    const imgs = readImageAttachments(item.payload);
    const payloadCost =
      imgs.length > 0
        ? imgs.length * 1200
        : item.payload
          ? JSON.stringify(item.payload).length
          : 0;
    const size = item.content.length + payloadCost;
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

  const compiled: CompiledRunContext = {
    requirement,
    workspace,
    project,
    actor,
    latestSpec,
    lastHandoff,
    recentMessages: compacted,
    worktreeStatusSummary,
    settings,
  };
  compiled.dynamicTurnContext = buildDynamicTurnContext(compiled);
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

const BUILTIN_MODE_SLASHES = new Set(['编码', '方案', '澄清', '评审']);

/**
 * Extracts `/skill-name` tokens explicitly typed by the human in the latest turn
 * so those skills are eagerly mounted with full `SKILL.md` content on turn 0.
 */
export function extractInvokedSkillNames(
  text: string,
  availableSkillNames: string[]
): string[] {
  if (!text || availableSkillNames.length === 0) return [];
  const byLower = new Map(availableSkillNames.map((n) => [n.toLowerCase(), n]));
  const matched: string[] = [];
  const seen = new Set<string>();
  const regex = /(?:^|[\s(（[【,;，；])\/([A-Za-z0-9\u4e00-\u9fa5_-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const rawToken = m[1];
    if (BUILTIN_MODE_SLASHES.has(rawToken)) continue;
    const canonical = byLower.get(rawToken.toLowerCase());
    if (canonical && !seen.has(canonical.toLowerCase())) {
      seen.add(canonical.toLowerCase());
      matched.push(canonical);
    }
  }
  return matched;
}

/**
 * Static sections of `buildSystemPrompt` that do NOT depend on the sliding recent messages or volatile git status.
 * Keeping these byte-identical across turns preserves LLM Prefix KV Cache hit rates (`M4`).
 */
function collectStaticPinnedSections(ctx: CompiledRunContext): string[] {
  const sections: string[] = [];

  if (ctx.project && (ctx.project.goalMd?.trim() || ctx.project.description?.trim())) {
    const keyTag = ctx.project.keyPrefix ? `[${ctx.project.keyPrefix}] ` : '';
    const goalLines = [`## 所属项目北极星目标 (Project Goal: ${keyTag}${ctx.project.name})`];
    if (ctx.project.description?.trim()) {
      goalLines.push(`- **项目概述**：${ctx.project.description.trim()}`);
    }
    if (ctx.project.targetDate) {
      goalLines.push(`- **目标交付日期**：${ctx.project.targetDate}`);
    }
    if (ctx.project.goalMd?.trim()) {
      goalLines.push(ctx.project.goalMd.trim());
    }
    sections.push(goalLines.join('\n'));
  }

  // Inject Role-Equipped Workspace Skills index (`M4` Agent Loadout: filtered by `actor.roleKey`)
  const skills = loadWorkspaceSkills(ctx.workspace.repoPath, 3000, {
    roleKey: ctx.actor.roleKey ?? ctx.actor.name,
  });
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

  const mcpServers = loadWorkspaceMcpServers(ctx.workspace.repoPath);
  if (mcpServers.length > 0) {
    const lines = mcpServers.map((s) => {
      const endpoint =
        s.transport === 'http'
          ? `http: ${s.url}`
          : `stdio: ${s.command}${s.args && s.args.length > 0 ? ` ${s.args.join(' ')}` : ''}`;
      const envNote = s.envKeys.length > 0 ? ` (env keys: ${s.envKeys.join(', ')})` : '';
      const deferNote = s.deferTools ? ' [deferred via tool_search]' : '';
      return `- \`${s.name}\` [${s.sourceFile}] → ${endpoint}${envNote}${deferNote}`;
    });
    sections.push(`## 已配置 MCP 工具服务 (Workspace MCP)\n${lines.join('\n')}`);
  }

  return sections;
}

/**
 * Dynamic per-turn context (`M4` KV-Cache Preservation):
 * Collects volatile or query-dependent blocks (recalled memory, live git status, query-scored RepoMap,
 * `@file#L` slices, and checkpoint resume notes) so `NativeRuntime` can append them to the tail of the
 * latest User message without invalidating the static `System Prompt` prefix cache.
 */
export function buildDynamicTurnContext(ctx: CompiledRunContext): string {
  const blocks: string[] = [];
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
  const queryHint = [
    ctx.requirement.title,
    ...ctx.recentMessages.slice(-3).map((m) => m.content),
  ].join(' ');

  if (ctx.requirement.kind !== 'chat' && ctx.worktreeStatusSummary) {
    blocks.push(`## 当前工作区实时 Git 状态\n\`\`\`\n${ctx.worktreeStatusSummary}\n\`\`\``);
  }

  const recalledMemory = recallProjectMemoryEntries(ctx.workspace.repoPath, {
    queryHint,
    roleKey: ctx.actor.roleKey ?? ctx.actor.name,
    maxChars: 4000,
  });
  if (recalledMemory) {
    blocks.push(`<recalled_memory>\n## 项目经验账本召回 (.kite/memory.md)\n${recalledMemory}\n</recalled_memory>`);
  }

  const repoMap = buildRepoMap(workingDir, queryHint);
  if (repoMap) {
    blocks.push(repoMap);
  }

  if (ctx.requirement.kind !== 'chat') {
    const fileSlicesSection = resolveFileSlices(workingDir, ctx.recentMessages);
    if (fileSlicesSection) {
      blocks.push(fileSlicesSection);
    }
  }

  // Eagerly mount full SKILL.md inside dynamic `<turn_context>` when the latest human turn explicitly
  // invoked `/skill-name`, preserving Prefix KV-Cache stability on `buildSystemPrompt`!
  const lastHumanMsg = [...ctx.recentMessages]
    .reverse()
    .find((m) => m.actorKind !== 'agent' && m.msgType === 'text');
  if (lastHumanMsg) {
    const allSkills = loadWorkspaceSkills(ctx.workspace.repoPath);
    const invoked = extractInvokedSkillNames(
      lastHumanMsg.content,
      allSkills.map((s) => s.name)
    ).slice(0, 2);
    for (const skillName of invoked) {
      const target = allSkills.find((s) => s.name.toLowerCase() === skillName.toLowerCase());
      if (!target) continue;
      try {
        const fullBody = readSkillFile(target, undefined, 8000);
        blocks.push(
          [
            `## 本轮显式激活技能 (Active Skill: ${target.name})`,
            `用户在本轮消息中通过 \`/${target.name}\` 显式调用了该技能，以下为完整 \`SKILL.md\`，请直接遵循执行（如需读取附属资源可继续调用 \`read_skill("${target.name}", resource)\`）：`,
            '',
            fullBody,
          ].join('\n')
        );
      } catch {
        // ignore unreadable skill file
      }
    }
  }

  if (ctx.resumeContext) {
    blocks.push(ctx.resumeContext);
  }

  if (blocks.length === 0) return '';
  return `<turn_context>\n${blocks.join('\n\n')}\n</turn_context>`;
}

/**
 * Sections `buildSystemPrompt` injects across static + dynamic context for accurate budget estimation.
 */
function collectPinnedSections(ctx: CompiledRunContext): string[] {
  const sections = [...collectStaticPinnedSections(ctx)];
  const memory = loadProjectMemory(ctx.workspace.repoPath);
  if (memory) {
    sections.push(`## 项目经验账本 (.kite/memory.md)\n${memory}`);
  }
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
  const queryHint = [
    ctx.requirement.title,
    ...ctx.recentMessages.slice(-3).map((m) => m.content),
  ].join(' ');
  const repoMap = buildRepoMap(workingDir, queryHint);
  if (repoMap) {
    sections.push(repoMap);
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

export interface FileSliceRef {
  filePath: string;
  startLine?: number;
  endLine?: number;
}

const FILE_SLICE_REGEX =
  /(?:^|[\s(（[【,;，；])@([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)(?:#L(\d+)(?:-L?(\d+))?)?/g;

/**
 * Extracts `@path/to/file.ts#L10-50` or `@path/to/file.ts` references from message text.
 * Requires either a path slash or an explicit `#L` line anchor so email-like strings are skipped.
 */
export function extractFileSliceRefs(text: string): FileSliceRef[] {
  const refs: FileSliceRef[] = [];
  const seen = new Set<string>();
  FILE_SLICE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FILE_SLICE_REGEX.exec(text)) !== null) {
    const filePath = match[1];
    const startLine = match[2] ? Number(match[2]) : undefined;
    const endLine = match[3] ? Number(match[3]) : startLine;
    if (!filePath.includes('/') && startLine === undefined) continue;
    const key = `${filePath}#${startLine ?? ''}-${endLine ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({ filePath, startLine, endLine });
  }
  return refs;
}

/**
 * Resolves `@file#L10-50` references from recent messages into a bounded Markdown block
 * so the model receives exact code slices without spending extra `read_file` turns.
 */
export function resolveFileSlices(
  workingDir: string,
  messages: Array<{ content: string }>,
  options?: { maxSlices?: number; maxLinesPerSlice?: number; maxTotalChars?: number }
): string {
  const maxSlices = options?.maxSlices ?? 6;
  const maxLinesPerSlice = options?.maxLinesPerSlice ?? 120;
  const maxTotalChars = options?.maxTotalChars ?? 12_000;

  const refs: FileSliceRef[] = [];
  const seen = new Set<string>();
  for (let i = messages.length - 1; i >= 0 && refs.length < maxSlices; i--) {
    for (const ref of extractFileSliceRefs(messages[i].content)) {
      const key = `${ref.filePath}#${ref.startLine ?? ''}-${ref.endLine ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push(ref);
      if (refs.length >= maxSlices) break;
    }
  }
  if (refs.length === 0) return '';

  const blocks: string[] = [];
  let totalChars = 0;

  for (const ref of refs) {
    try {
      const fullPath = resolveSafePath(workingDir, ref.filePath);
      if (!fs.existsSync(fullPath)) continue;
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size > 512 * 1024) continue;
      const allLines = fs.readFileSync(fullPath, 'utf-8').split('\n');
      const start = Math.max(1, ref.startLine ?? 1);
      const rawEnd = ref.endLine ?? Math.min(allLines.length, start + maxLinesPerSlice - 1);
      const end = Math.min(allLines.length, Math.max(start, Math.min(rawEnd, start + maxLinesPerSlice - 1)));
      if (start > allLines.length) continue;

      const numbered = allLines
        .slice(start - 1, end)
        .map((line, idx) => `${start + idx}: ${line}`)
        .join('\n');
      const header = `### @${ref.filePath}#L${start}-${end}`;
      const block = `${header}\n\`\`\`\n${numbered}\n\`\`\``;
      if (totalChars + block.length > maxTotalChars) {
        const remaining = maxTotalChars - totalChars;
        if (remaining > 200) {
          blocks.push(block.slice(0, remaining) + '\n…（片段已截断）');
        }
        break;
      }
      blocks.push(block);
      totalChars += block.length;
    } catch {
      // Ignore path escape or unreadable files safely
    }
  }

  if (blocks.length === 0) return '';
  return ['## 精准文件引用片段 (@file#L)', ...blocks].join('\n\n');
}

export interface BuildSystemPromptOptions {
  /**
   * When true (used by `NativeRuntime`), volatile/query-dependent blocks (`Git status`, `RepoMap`,
   * `recalled_memory`, `@file#L` slices) are omitted from `System Prompt` and carried via
   * `ctx.dynamicTurnContext` on the final User message so the LLM Prefix KV Cache stays 100% intact.
   */
  prefixCacheSafe?: boolean;
  /** Adaptive Harness thickness (`M6` FreeHand): adjusts guidance verbosity to model tier. */
  modelTier?: ModelTier;
}

export function buildSystemPrompt(
  ctx: CompiledRunContext,
  options?: BuildSystemPromptOptions
): string {
  const prefixCacheSafe = options?.prefixCacheSafe ?? false;
  const modelTier = options?.modelTier;
  const tools = ctx.effectiveAllowedTools ?? ctx.actor.allowedTools;
  const configurationTools = ['upsert_skill', 'upsert_mcp_server']
    .filter((name) => tools.includes(name))
    .map((name) => '`' + name + '`');
  const configurationHint = configurationTools.length
    ? `安装或更新 Skill、MCP 服务时，只能使用当前授权且匹配的配置工具 ${configurationTools.join('、')}。缺少所需工具时说明限制。`
    : '当前无权配置 Skill 或 MCP 服务。';
  const sections: string[] = [];
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;

  sections.push(ctx.actor.systemPrompt ?? `You are ${ctx.actor.name}.`);

  if (ctx.effectiveAllowedTools) {
    sections.push(
      `## 调用级工具安全边界 (Invocation Ceiling)\n当前请求处于受限触发模式，仅允许使用以下只读/受限工具：${
        ctx.effectiveAllowedTools.length > 0 ? ctx.effectiveAllowedTools.join(', ') : '（无工具权限，仅允许基于上下文直接文字答复）'
      }。严禁尝试修改文件或执行越权命令。`
    );
  }

  if (ctx.requirement.kind === 'chat') {
    if (modelTier === 'frontier') {
      // Thin FreeHand-style runtime prompt for frontier models in Free Chat
      sections.push(
        `## 自由对话运行态\n工作目录: ${workingDir}\n${configurationHint}其余任务按需调用工具并简洁回复，无需走需求澄清或交接流程。`
      );
    } else {
      sections.push(
        [
          '## 自由对话模式（快捷助手）',
          '- 当前是**自由对话**，不是正式研发需求；没有任何阶段流转、Spec 锁定或评审交棒流程。',
          `- ${configurationHint}`,
          '- 直接、高效地帮用户完成手头的事情（安装配置、排查问题、回答代码疑问、执行终端操作），完成后用简洁清晰的中文直接回复结果与落盘路径即可。',
          `- 当前工作区目录: ${workingDir}`,
        ].join('\n')
      );
    }
    if (prefixCacheSafe) {
      sections.push(...collectStaticPinnedSections(ctx));
    } else {
      sections.push(...collectPinnedSections(ctx));
    }
    return sections.join('\n\n---\n\n');
  }

  if (modelTier === 'frontier' && ctx.requirement.workflowTier === 'lite') {
    sections.push(
      `## 快速交付准则\n自主探索并直接完成修改与验证。${configurationHint}若人类只是寒暄或问进展，直接用简洁中文答复，无需冗余扫描。`
    );
  } else {
    const flashExtra =
      modelTier === 'flash'
        ? '\n- 修改代码优先使用结构化 `edit_file` 工具；若返回 `diagnostics` 语法告警，必须在下一步立即修正后再继续。'
        : '';
    sections.push(
      [
        '## 群聊响应与工具使用准则',
        '- 先判断人类最新一条消息的真实意图：',
        '  - 如果只是打招呼（如“你好”）、简单确认、闲聊或询问当前状态/进展，直接结合下方 Living Spec 与群聊上下文用简洁自然的中文回复，**不要调用任何文件扫描或搜索工具**。',
        `  - ${configurationHint}`,
        '  - 只有在需要核实代码细节、产出/更新方案与代码、推进阶段任务或用户明确要求查代码时，才按需调用工具。',
        `- 每次回复都要对人类给出清晰、直接的文字答复，不要只调工具不说话。${flashExtra}`,
      ].join('\n')
    );
  }

  const reqHeaderLines = [
    '## 当前需求上下文（一等公民）',
    `- 需求编号: ${ctx.requirement.id}`,
    `- 需求标题: ${ctx.requirement.title}`,
    `- 当前阶段: ${ctx.requirement.stage} (${STAGE_LABELS[ctx.requirement.stage]})`,
    `- 仓库名称: ${ctx.workspace.name}`,
    `- 工作目录: ${workingDir}`,
  ];
  if (!prefixCacheSafe) {
    reqHeaderLines.push(`- Git 状态:\n\`\`\`\n${ctx.worktreeStatusSummary}\n\`\`\``);
  }
  sections.push(reqHeaderLines.join('\n'));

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

  if (prefixCacheSafe) {
    sections.push(...collectStaticPinnedSections(ctx));
    return sections.join('\n\n---\n\n');
  }

  // Legacy / single-shot CLI mode: inline all pinned + dynamic sections into one string
  sections.push(...collectPinnedSections(ctx));

  const fileSlicesSection = resolveFileSlices(workingDir, ctx.recentMessages);
  if (fileSlicesSection) {
    sections.push(fileSlicesSection);
  }

  if (ctx.resumeContext) {
    sections.push(ctx.resumeContext);
  }

  return sections.join('\n\n---\n\n');
}
