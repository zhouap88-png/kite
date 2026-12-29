import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { generateText, streamText, type CoreMessage, type LanguageModel } from 'ai';
import { buildDynamicTurnContext, buildSystemPrompt } from './context-compiler.js';
import { readImageAttachments } from '../state-machine/relay-rules.js';
import { createRuntimeTools, tolerateInvalidToolArgs } from './tools.js';
import {
  formatRuntimeMeter,
  inferModelTier,
  isRetryableProviderError,
  withRetryAndFallback,
} from './model-pricing.js';
import { buildMcpRuntimeTools, sharedMcpConnectionPool } from './mcp-client.js';
import {
  createPiiRedactionVault,
  redactPiiText,
  type PiiRedactionVault,
} from './pii-redactor.js';
import { resolveCustomAgent } from './agent-profiles.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type {
  AgentRuntime,
  CompiledRunContext,
  InternalRuntimeChunk,
  MemoryProxyConfig,
  RuntimeToolCallbacks,
} from '../types.js';

const SUBAGENT_READ_TOOLS = [
  'list_dir',
  'glob_files',
  'read_file',
  'grep_search',
  'git_diff',
  'web_fetch',
  'web_search',
  'search_memory',
];
const SUBAGENT_WRITE_TOOLS = [
  'edit_file',
  'write_file',
  'run_command',
  'browser_inspect',
  'save_memory',
  'manage_memory',
];

function normalizeStreamError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (typeof error === 'string' && error.trim()) return new Error(error);
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return new Error(message);
  }
  return new Error('模型服务返回错误');
}

// A subagent may only inherit write/shell tools its parent role was already granted.
// An optional custom-agent profile can narrow that set further, never widen it.
export function resolveSubagentTools(
  parentAllowed: string[],
  readOnly: boolean,
  profileTools?: string[] | null
): string[] {
  const base = readOnly
    ? [...SUBAGENT_READ_TOOLS]
    : [
        ...SUBAGENT_READ_TOOLS,
        ...SUBAGENT_WRITE_TOOLS.filter((t) => parentAllowed.includes(t)),
        ...mcpGrantsFor(parentAllowed),
      ];
  if (!profileTools || profileTools.length === 0) return base;
  const allowed = new Set(profileTools);
  const allowAllMcp = profileTools.includes('mcp') || profileTools.includes('mcp:*');
  return base.filter(
    (t) =>
      allowed.has(t) ||
      (allowAllMcp && (t === 'mcp' || t.startsWith('mcp:') || t.startsWith('mcp__')))
  );
}

function mcpGrantsFor(allowed: string[]): string[] {
  return allowed.filter((t) => t === 'mcp' || t.startsWith('mcp:') || t.startsWith('mcp__'));
}

export function buildSubagentActorContext(
  parentCtx: CompiledRunContext,
  input: { roleName: string; task: string; readOnly?: boolean }
): CompiledRunContext {
  const profile = resolveCustomAgent(parentCtx.workspace.repoPath, input.roleName);
  const roleName = profile?.name ?? input.roleName;
  const taskInstruction = '请专注完成分配的子任务，完成后直接输出精炼、结构化的结论，不要寒暄。';
  const subActor = {
    ...parentCtx.actor,
    name: roleName,
    systemPrompt: profile?.systemPrompt
      ? `${profile.systemPrompt}\n\n${taskInstruction}`
      : `你是独立派生的子智能体「${roleName}」。${taskInstruction}`,
    allowedTools: resolveSubagentTools(
      parentCtx.actor.allowedTools,
      input.readOnly !== false,
      profile?.tools ?? null
    ),
  };
  return { ...parentCtx, actor: subActor, recentMessages: [], dynamicTurnContext: undefined };
}

export class NativeRuntime implements AgentRuntime {
  readonly type = 'native' as const;
  private worktreeManager: WorktreeManager;

  constructor(worktreeManager: WorktreeManager) {
    this.worktreeManager = worktreeManager;
  }

  private resolveActiveSettings(ctx: CompiledRunContext) {
    const activeProfile = ctx.settings.activeModelProfileId
      ? (ctx.settings.modelProfiles ?? []).find((p) => p.id === ctx.settings.activeModelProfileId)
      : undefined;
    return {
      provider: ctx.actor.modelConfig?.provider ?? activeProfile?.provider ?? ctx.settings.provider,
      apiKey: ctx.actor.modelConfig?.apiKey || activeProfile?.apiKey || ctx.settings.apiKey,
      baseUrl: ctx.actor.modelConfig?.baseUrl || activeProfile?.baseUrl || ctx.settings.baseUrl,
      modelName:
        ctx.actor.modelConfig?.model || activeProfile?.modelId || ctx.settings.defaultModel,
      tierOverride: activeProfile?.tierOverride,
      memoryProxy: activeProfile?.memoryProxy ?? ctx.settings.memoryProxy,
    };
  }

  async *run(
    ctx: CompiledRunContext,
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk> {
    const { provider } = this.resolveActiveSettings(ctx);

    if (provider === 'demo') {
      yield* this.runDemoRelay(ctx, callbacks, signal);
      return;
    }

    const budgetCfg = ctx.runBudget ?? ctx.actor.modelConfig?.budget;
    const maxSteps = budgetCfg?.maxSteps ?? 40;
    // Multi-step tool loops re-send conversation context on every step (e.g. 25 steps * ~25k = ~625k
    // cumulative promptTokens even with provider prompt caching), so 1M avoids aborting normal runs.
    const maxTokens = budgetCfg?.maxTokens ?? 1_000_000;
    const maxDurationMs = budgetCfg?.maxDurationMs ?? 600_000;
    const startedAt = Date.now();

    let model = this.resolveModel(ctx);
    const activeSettings = this.resolveActiveSettings(ctx);
    const modelTier = inferModelTier(activeSettings.modelName, activeSettings.tierOverride);
    const requestHeaders = buildMemoryProxyHeaders(
      activeSettings.memoryProxy,
      ctx.actor.id,
      ctx.requirement.id
    );
    const redactOutput = ctx.settings?.piiRedactionEnabled !== false;
    const piiVault = redactOutput ? createPiiRedactionVault() : undefined;
    const fallbackModelName = ctx.actor.modelConfig?.fallbackModel;
    const system = buildSystemPrompt(ctx, { prefixCacheSafe: true, modelTier });
    const localTools = createRuntimeTools(ctx, callbacks, this.worktreeManager, {
      enforcePriorReadOnEdit: true,
    });
    const mcp = await buildMcpRuntimeTools(ctx, { pool: sharedMcpConnectionPool });
    for (const error of mcp.errors) {
      await callbacks.reportNotice?.(`MCP server「${error.server}」未启用：${error.message}`);
    }
    const messages: CoreMessage[] = [...this.buildCoreMessages(ctx, piiVault)];

    let stepsUsed = 0;
    let tokensUsed = 0;
    let emittedText = false;
    let lastFinishReason = 'stop';
    let budgetStopReason: string | null = null;

    try {
      while (!signal.aborted) {
        const steers = callbacks.drainSteerMessages ? callbacks.drainSteerMessages() : [];
        for (const steer of steers) {
          messages.push({
            role: 'user',
            content: `[人类实时插话纠偏 / Mid-Run Steer]：${steer}\n请立即吸收上述新约束并调整后续步骤。`,
          });
        }

        if (stepsUsed >= maxSteps) {
          budgetStopReason = `step_budget_exceeded (${stepsUsed}/${maxSteps})`;
          break;
        }
        if (tokensUsed >= maxTokens) {
          budgetStopReason = `token_budget_exceeded (${tokensUsed}/${maxTokens})`;
          break;
        }
        if (Date.now() - startedAt >= maxDurationMs) {
          budgetStopReason = `wall_clock_timeout (${maxDurationMs}ms)`;
          break;
        }

        const activeMcpTools = mcp.getActiveTools ? mcp.getActiveTools() : mcp.tools;
        const tools = tolerateInvalidToolArgs(
          { ...localTools, ...activeMcpTools },
          { redactOutput, piiVault }
        );
        const batchMaxSteps = Math.min(6, maxSteps - stepsUsed);
        let finishReason = 'stop';
        let batchToolCalls = 0;

        let activeResult;
        try {
          activeResult = streamText({
            model,
            system,
            messages,
            tools,
            ...(requestHeaders ? { headers: requestHeaders } : {}),
            maxSteps: batchMaxSteps,
            abortSignal: signal,
          });

          for await (const rawPart of activeResult.fullStream) {
            if (signal.aborted) break;
            const part = rawPart as {
              type: string;
              textDelta?: string;
              toolCallId?: string;
              toolName?: string;
              args?: unknown;
              result?: unknown;
              error?: unknown;
              finishReason?: string;
              usage?: { promptTokens?: number; completionTokens?: number };
            };

            if (part.type === 'text-delta' && part.textDelta) {
              if (part.textDelta.trim()) emittedText = true;
              yield { type: 'text_delta', text: part.textDelta };
            } else if (part.type === 'error') {
              // fullStream reports provider/network failures as an `error` part instead of throwing.
              throw normalizeStreamError(part.error);
            } else if (part.type === 'tool-call' && part.toolCallId && part.toolName) {
              batchToolCalls += 1;
              stepsUsed += 1;
              yield {
                type: 'tool_call',
                callId: part.toolCallId,
                toolName: part.toolName,
                args: part.args,
              };
            } else if (part.type === 'tool-result' && part.toolCallId && part.toolName) {
              yield {
                type: 'tool_result',
                callId: part.toolCallId,
                toolName: part.toolName,
                result: part.result,
              };
            } else if (part.type === 'finish') {
              if (part.finishReason) {
                finishReason = part.finishReason;
                lastFinishReason = part.finishReason;
              }
              if (part.usage) {
                const inTok = part.usage.promptTokens || 0;
                const outTok = part.usage.completionTokens || 0;
                tokensUsed += inTok + outTok;
                yield {
                  type: 'usage',
                  inputTokens: inTok,
                  outputTokens: outTok,
                };
              }
            }
          }
        } catch (err) {
          if (fallbackModelName && isRetryableProviderError(err) && !signal.aborted) {
            model = this.resolveModel(ctx, fallbackModelName);
            continue;
          }
          throw err;
        }

        if (signal.aborted) break;

        try {
          const resp = await activeResult.response;
          if (resp && Array.isArray(resp.messages)) {
            messages.push(...(resp.messages as CoreMessage[]));
          }
        } catch {
          // Response history may be unavailable in mocked streams
        }

        const postSteers = callbacks.drainSteerMessages ? callbacks.drainSteerMessages() : [];
        if (postSteers.length > 0) {
          for (const steer of postSteers) {
            messages.push({
              role: 'user',
              content: `[人类实时插话纠偏 / Mid-Run Steer]：${steer}\n请立即吸收上述新约束并调整后续步骤。`,
            });
          }
          continue;
        }

        // If the model stopped naturally without hitting batch tool limit, exit loop cleanly
        if (finishReason !== 'tool-calls' && batchToolCalls < batchMaxSteps) {
          break;
        }
        if (batchToolCalls === 0) {
          break;
        }

        // Between multi-step batches, inject compact self-meter (`M6` FreeHand pattern) when >25% budget used
        // or on frontier models so the agent tracks its own step/token consumption without guesswork.
        if (
          stepsUsed > 0 &&
          (modelTier === 'frontier' || stepsUsed >= Math.ceil(maxSteps * 0.35) || tokensUsed >= maxTokens * 0.35)
        ) {
          messages.push({
            role: 'user',
            content: formatRuntimeMeter({
              stepsUsed,
              maxSteps,
              tokensUsed,
              maxTokens,
              elapsedMs: Date.now() - startedAt,
            }),
          });
        }
      }
    } finally {
      await mcp.close();
    }

    // Graceful degradation synthesis turn when hitting budget ceiling
    if (budgetStopReason && !signal.aborted) {
      messages.push({
        role: 'user',
        content: `当前运行已触达预算上限（${budgetStopReason}）。请不要再调用工具，直接输出结构化的【预算触顶 · 续跑断点】摘要：1) 已完成改动与文件；2) 当前卡点或未完成项；3) 人类点击「断点续跑」后的下一步行动。`,
      });
      const summaryRes = await withRetryAndFallback(
        () =>
          generateText({
            model,
            system,
            messages,
            abortSignal: signal,
          }),
        {
          signal,
          runFallback: fallbackModelName
            ? () =>
                generateText({
                  model: this.resolveModel(ctx, fallbackModelName),
                  system,
                  messages,
                  abortSignal: signal,
                })
            : undefined,
        }
      );
      if (summaryRes.text) {
        yield {
          type: 'text_delta',
          text: `\n\n---\n### ⏸️ 预算触顶 · 续跑断点 (${budgetStopReason})\n${summaryRes.text}`,
        };
      }
      if (summaryRes.usage) {
        yield {
          type: 'usage',
          inputTokens: summaryRes.usage.promptTokens || 0,
          outputTokens: summaryRes.usage.completionTokens || 0,
        };
      }
      return;
    }

    // If the model ran tools but emitted zero text or stopped on tool-calls, run one tool-less wrap-up pass
    if (!signal.aborted && stepsUsed > 0 && (!emittedText || lastFinishReason === 'tool-calls')) {
      const summaryResult = streamText({
        model,
        system,
        messages: [
          ...messages,
          {
            role: 'user',
            content:
              '本轮工具调用已结束，请基于已读取到的信息，直接用简洁清晰的中文向群里回复当前进展、结论与下一步建议（不要再调用工具）。',
          },
        ],
        abortSignal: signal,
      });

      for await (const rawPart of summaryResult.fullStream) {
        if (signal.aborted) break;
        const part = rawPart as {
          type: string;
          textDelta?: string;
          error?: unknown;
          usage?: { promptTokens?: number; completionTokens?: number };
        };
        if (part.type === 'text-delta' && part.textDelta) {
          yield { type: 'text_delta', text: part.textDelta };
        } else if (part.type === 'error') {
          throw normalizeStreamError(part.error);
        } else if (part.type === 'finish' && part.usage) {
          yield {
            type: 'usage',
            inputTokens: part.usage.promptTokens || 0,
            outputTokens: part.usage.completionTokens || 0,
          };
        }
      }
    }
  }

  private resolveModel(ctx: CompiledRunContext, overrideModelName?: string): LanguageModel {
    const resolved = this.resolveActiveSettings(ctx);
    const { provider, apiKey, baseUrl } = resolved;
    const modelName = overrideModelName || resolved.modelName;

    if (!apiKey) {
      throw new Error(`未配置 ${provider} 的 API Key，请先在「设置 → 模型管理」中填写，或切换至 Demo 模式体验。`);
    }

    if (provider === 'anthropic') {
      const anthropic = createAnthropic({
        apiKey,
        ...(baseUrl ? { baseURL: baseUrl } : {}),
      });
      return anthropic(modelName || 'claude-sonnet-4-20250514');
    }

    const openai = createOpenAI({
      apiKey,
      ...(baseUrl ? { baseURL: baseUrl } : {}),
      compatibility: provider === 'openai' ? 'strict' : 'compatible',
    });
    return openai(modelName || 'gpt-4o');
  }

  /**
   * Executes a truly isolated Subagent in a clean context window (no parent chat noise),
   * returning only the distilled summary back to the parent caller.
   */
  async runIsolatedSubagent(
    parentCtx: CompiledRunContext,
    input: { roleName: string; task: string; readOnly?: boolean },
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): Promise<{ roleName: string; summary: string }> {
    const { provider } = this.resolveActiveSettings(parentCtx);
    if (provider === 'demo') {
      return {
        roleName: input.roleName,
        summary: `[Subagent:${input.roleName}] 已在独立隔离上下文完成「${input.task}」，未发现阻塞问题。`,
      };
    }

    const subCtx = buildSubagentActorContext(parentCtx, input);
    const model = this.resolveModel(subCtx);
    const localTools = createRuntimeTools(subCtx, callbacks, this.worktreeManager, {
      enforcePriorReadOnEdit: true,
    });
    const mcp = await buildMcpRuntimeTools(subCtx, { pool: sharedMcpConnectionPool });
    for (const error of mcp.errors) {
      await callbacks.reportNotice?.(`MCP server「${error.server}」未启用：${error.message}`);
    }
    try {
      const redactSubOutput = subCtx.settings?.piiRedactionEnabled !== false;
      const activeSubMcp = mcp.getActiveTools ? mcp.getActiveTools() : mcp.tools;
      const { text } = await generateText({
        model,
        system: buildSystemPrompt(subCtx),
        prompt: redactSubOutput ? redactPiiText(input.task) : input.task,
        tools: tolerateInvalidToolArgs({ ...localTools, ...activeSubMcp }, { redactOutput: redactSubOutput }),
        maxSteps: 16,
        abortSignal: signal,
      });

      return { roleName: input.roleName, summary: text.trim() || '（子智能体执行完成）' };
    } finally {
      await mcp.close();
    }
  }

  private buildCoreMessages(
    ctx: CompiledRunContext,
    piiVault?: PiiRedactionVault
  ): CoreMessage[] {
    return buildCoreMessagesForContext(ctx, piiVault);
  }

  /**
   * Built-in zero-key Demo mode so contributors can experience the entire
   * Clarify -> Spec Lock -> Arch -> Dev Worktree -> Reviewer relay flow immediately.
   */
  private async *runDemoRelay(
    ctx: CompiledRunContext,
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk> {
    const role = ctx.actor.roleKey;
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const emitText = async function* (text: string): AsyncGenerator<InternalRuntimeChunk> {
      for (const chunk of text.match(/.{1,12}/g) ?? [text]) {
        if (signal.aborted) return;
        yield { type: 'text_delta', text: chunk };
        await delay(15);
      }
    };

    // Quick Chat must never run the fake Dev -> Reviewer -> Done demo relay script!
    if (ctx.requirement.kind === 'chat') {
      yield* emitText(
        '当前运行环境处于 **Demo 演示模式**（未配置真实模型 API Key）。请在左下角「设置 → 模型管理」中配置并启用你的模型，保存后即可在自由对话中直接调用真实大模型。'
      );
      yield { type: 'usage', inputTokens: 60, outputTokens: 50 };
      return;
    }

    const hasAnsweredClarification = ctx.recentMessages.some(
      (m) =>
        m.msgType === 'clarification_card' &&
        Boolean((m.payload as { answered?: boolean } | null)?.answered)
    );

    // Follow this demo's own tasks across handoffs. BE-1 and QA-1 may belong to real work.
    const taskLabel = '演示子任务 ';
    const demoTaskIds = (ctx.lastHandoff?.artifacts ?? [])
      .filter((artifact) => artifact.startsWith(taskLabel))
      .map((artifact) => artifact.slice(taskLabel.length))
      .filter((id) => /^(BE|QA)-\d+$/.test(id));
    const taskArtifact = (id: string) => taskLabel + id;

    if (role === 'clarifier') {
      if (!hasAnsweredClarification) {
        yield {
          type: 'tool_call',
          callId: 'demo_scan_1',
          toolName: '演示 · 查看目录',
          args: { dirPath: '.' },
        };
        await delay(80);
        yield {
          type: 'tool_result',
          callId: 'demo_scan_1',
          toolName: '演示 · 查看目录',
          result: { example: ['src/', 'package.json'], note: '示例目录，未读取仓库' },
        };
        yield* emitText(
          `**演示模式** · 以「${ctx.requirement.title}」为例，先在澄清卡片里选择两项示例答案。`
        );
        await callbacks.askClarification({
          title: `演示 · ${ctx.requirement.id} 需求边界澄清`,
          questions: [
            {
              id: 'q1',
              question: '异常或边界场景下，期望如何兜底？',
              options: ['返回明确错误提示并记录日志（推荐）', '静默降级为默认行为'],
            },
            {
              id: 'q2',
              question: '本次交付是否需要跳过独立架构设计，直接进入开发？',
              options: ['先经 @Arch 出技术方案', '小需求，锁定 Spec 后直接交给 @Dev'],
            },
          ],
        });
      } else {
        yield* emitText(
          `**演示模式** · 在右侧 **Living Spec** 查看示例需求和三条待验收标准。确认后，@Arch 将补充方案。`
        );
        await callbacks.updateSpec({
          contentMd: [
            `# 演示 · ${ctx.requirement.id} ${ctx.requirement.title}`,
            '',
            '## 1. 背景与目标',
            `围绕「${ctx.requirement.title}」完成端到端实现，确保核心链路可观测、边界行为明确。`,
            '',
            '## 2. 澄清结论',
            '- 异常场景返回明确错误提示并记录结构化日志。',
            '- 保持向后兼容，不破坏现有公共接口。',
          ].join('\n'),
          acChecklist: [
            { id: 'AC-1', text: '核心功能逻辑符合需求描述并覆盖主流程', status: 'todo' },
            { id: 'AC-2', text: '异常与边界输入具备明确错误提示与幂等保护', status: 'todo' },
            { id: 'AC-3', text: '自动化测试/类型检查全部通过，无回归问题', status: 'todo' },
          ],
          changeSummary: '演示 · 生成示例 Living Spec 和验收清单',
        });
        await callbacks.handoffBaton({
          toRole: 'arch',
          toStage: 'design',
          summary: '演示 · 请确认示例 Living Spec 和三条待验收标准。',
          artifacts: ['Living Spec v1'],
          openRisks: ['请 @Arch 确认模块改动范围与测试策略'],
        });
      }
    } else if (role === 'arch') {
      yield* emitText(
        `**演示模式** · 查看示例方案和两项演示子任务。确认后，**@Dev** 将模拟研发交接。`
      );
      const currentSpec = ctx.latestSpec;
      await callbacks.updateSpec({
        contentMd:
          (currentSpec?.contentMd ?? `# ${ctx.requirement.title}`) +
          '\n\n## 3. 演示方案 (@Arch)\n- 在独立 Git Worktree 分支中进行隔离开发\n- 拆分为核心领域函数 + 单元测试两部分提交\n- 严格对照 AC-1 ~ AC-3 逐项验证',
        acChecklist: currentSpec?.acChecklist ?? [],
        changeSummary: '演示 · 补充 @Arch 示例方案',
      });
      const devTask = await callbacks.createSubtask({
        prefix: 'BE',
        type: 'dev',
        title: '演示 · 模拟研发交接',
        ownerRole: 'dev',
        acIds: ['AC-1', 'AC-2'],
      });
      const reviewTask = await callbacks.createSubtask({
        prefix: 'QA',
        type: 'verify',
        title: '演示 · 模拟评审和人工验收',
        ownerRole: 'reviewer',
        acIds: ['AC-1', 'AC-2', 'AC-3'],
      });
      await callbacks.handoffBaton({
        toRole: 'dev',
        toStage: 'build',
        summary: '演示 · 已补充示例方案，下一步模拟研发交接。',
        artifacts: ['Living Spec (演示方案)', taskArtifact(devTask.id), taskArtifact(reviewTask.id)],
        openRisks: ['注意保持类型检查通过'],
      });
    } else if (role === 'dev') {
      yield* emitText(
        '**演示模式** · 模拟交给 **@Reviewer**。本次没有修改代码或执行自测。若配置了 .kite/verify.json，Kite 会在交接时运行真实检查。'
      );
      const handoff = await callbacks.handoffBaton({
        toRole: 'reviewer',
        toStage: 'verify',
        summary: '演示 · 模拟研发交接，未修改代码。真实检查结果见交接卡。',
        artifacts: demoTaskIds.map(taskArtifact),
        openRisks: [],
      });
      if (handoff?.ok === false) {
        yield* emitText(
          handoff.gateBlocked ? '交接已被真实门禁拦截，请查看工作流日志。' : '未能交接，请查看工作流日志。'
        );
      } else {
        const subtaskId = demoTaskIds.find((id) => id.startsWith('BE-'));
        if (subtaskId) {
          await callbacks.updateSubtask({ subtaskId, status: 'in_review', note: '演示 · 模拟提交评审' });
        }
      }
    } else if (role === 'reviewer') {
      yield* emitText(
        '**演示模式** · 现在可以体验最终人工验收。这里没有执行代码评审，也不会自动将验收项标为通过。'
      );
      for (const subtaskId of demoTaskIds) {
        await callbacks.updateSubtask({
          subtaskId,
          status: 'done',
          note: '演示 · 已走完模拟交接步骤',
        });
      }
      await callbacks.handoffBaton({
        toRole: 'reviewer',
        toStage: 'done',
        summary: '演示 · 确认后将结束本次模拟流程。验收清单保留原有状态。',
        artifacts: [],
        openRisks: ['本次演示未执行代码评审。'],
      });
    } else {
      yield* emitText(
        `收到！作为自定义角色「${ctx.actor.name}」，我已结合当前需求「${ctx.requirement.title}」的最新 Spec 与群内讨论完成了响应。（当前处于 Demo 模拟模式，在设置中配置真实 API Key 后我将按你的自定义职责指令执行真实任务）`
      );
    }

    yield { type: 'usage', inputTokens: 420, outputTokens: 210 };
  }
}

export function buildMemoryProxyHeaders(
  memoryProxy: MemoryProxyConfig | undefined,
  actorId: string,
  sessionId: string
): Record<string, string> | undefined {
  if (!memoryProxy?.enabled || !memoryProxy.userKey?.trim()) return undefined;
  const headers: Record<string, string> = {
    'X-Memory-User-Key': memoryProxy.userKey.trim(),
    'X-Memory-Session-Id': sessionId,
  };
  if (memoryProxy.teamId?.trim()) {
    headers['X-Memory-Team-Id'] = memoryProxy.teamId.trim();
  }
  const agentKey = memoryProxy.agentId?.trim() || actorId;
  if (agentKey) {
    headers['X-Memory-Agent-Id'] = agentKey;
  }
  return headers;
}

export function buildCoreMessagesForContext(
  ctx: CompiledRunContext,
  piiVault?: PiiRedactionVault
): CoreMessage[] {
  const shouldRedact = ctx.settings?.piiRedactionEnabled !== false;
  const sanitize = (s: string) => (shouldRedact ? redactPiiText(s, piiVault) : s);
  const rawDynamic = ctx.dynamicTurnContext ?? buildDynamicTurnContext(ctx);
  const dynamicTail = rawDynamic ? `\n\n${sanitize(rawDynamic)}` : '';

  if (ctx.recentMessages.length === 0) {
    return [
      {
        role: 'user',
        content:
          sanitize(
            `请开始处理需求 ${ctx.requirement.id}「${ctx.requirement.title}」，当前阶段为 ${ctx.requirement.stage}。`
          ) + dynamicTail,
      },
    ];
  }

  const mapped = ctx.recentMessages.map((m, idx): CoreMessage => {
    const isLast = idx === ctx.recentMessages.length - 1;
    const isSelfAssistant = m.actorKind === 'agent' && m.actorName === ctx.actor.name;
    const rawTextContent =
      m.msgType === 'text'
        ? `[${m.actorName}]: ${m.content}`
        : `[${m.actorName} · ${m.msgType}]: ${m.content}\n${m.payload ? JSON.stringify(m.payload) : ''}`;
    const baseText = sanitize(rawTextContent);
    const textContent = isLast && !isSelfAssistant ? `${baseText}${dynamicTail}` : baseText;

    if (isSelfAssistant) {
      return { role: 'assistant', content: baseText };
    }

    const images = m.msgType === 'text' ? readImageAttachments(m.payload) : [];
    if (images.length > 0) {
      return {
        role: 'user',
        content: [
          { type: 'text', text: textContent },
          ...images.map((img) => ({
            type: 'image' as const,
            image: img.dataUrl,
            mimeType: img.mimeType,
          })),
        ],
      };
    }

    return { role: 'user', content: textContent };
  });

  // If the last message in history was the assistant's own turn and we still have dynamicTurnContext,
  // append a lightweight user continuation turn carrying the dynamic turn context.
  const lastRaw = ctx.recentMessages[ctx.recentMessages.length - 1];
  const lastWasSelf = lastRaw && lastRaw.actorKind === 'agent' && lastRaw.actorName === ctx.actor.name;
  if (lastWasSelf && dynamicTail) {
    mapped.push({
      role: 'user',
      content: `请基于最新上下文继续推进当前需求。${dynamicTail}`,
    });
  }

  return mapped;
}
