import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { generateText, streamText, type CoreMessage, type LanguageModel } from 'ai';
import { buildSystemPrompt } from './context-compiler.js';
import { createRuntimeTools } from './tools.js';
import { isRetryableProviderError, withRetryAndFallback } from './model-pricing.js';
import { WorktreeManager } from '../worktree/worktree-manager.js';
import type {
  AgentRuntime,
  CompiledRunContext,
  InternalRuntimeChunk,
  RuntimeToolCallbacks,
} from '../types.js';

const SUBAGENT_READ_TOOLS = ['list_dir', 'read_file', 'grep_search', 'git_diff'];
const SUBAGENT_WRITE_TOOLS = ['edit_file', 'write_file', 'run_command'];

// A subagent may only inherit write/shell tools its parent role was already granted.
export function resolveSubagentTools(parentAllowed: string[], readOnly: boolean): string[] {
  if (readOnly) return [...SUBAGENT_READ_TOOLS];
  return [...SUBAGENT_READ_TOOLS, ...SUBAGENT_WRITE_TOOLS.filter((t) => parentAllowed.includes(t))];
}

export class NativeRuntime implements AgentRuntime {
  readonly type = 'native' as const;
  private worktreeManager: WorktreeManager;

  constructor(worktreeManager: WorktreeManager) {
    this.worktreeManager = worktreeManager;
  }

  async *run(
    ctx: CompiledRunContext,
    callbacks: RuntimeToolCallbacks,
    signal: AbortSignal
  ): AsyncGenerator<InternalRuntimeChunk> {
    const provider = ctx.actor.modelConfig?.provider ?? ctx.settings.provider;

    if (provider === 'demo') {
      yield* this.runDemoRelay(ctx, callbacks, signal);
      return;
    }

    const budgetCfg = ctx.runBudget ?? ctx.actor.modelConfig?.budget;
    const maxSteps = budgetCfg?.maxSteps ?? 40;
    const maxTokens = budgetCfg?.maxTokens ?? 180_000;
    const maxDurationMs = budgetCfg?.maxDurationMs ?? 300_000;
    const startedAt = Date.now();

    let model = this.resolveModel(ctx);
    const fallbackModelName = ctx.actor.modelConfig?.fallbackModel;
    const system = buildSystemPrompt(ctx);
    const tools = createRuntimeTools(ctx, callbacks, this.worktreeManager);
    const messages: CoreMessage[] = [...this.buildCoreMessages(ctx)];

    let stepsUsed = 0;
    let tokensUsed = 0;
    let budgetStopReason: string | null = null;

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
            finishReason?: string;
            usage?: { promptTokens?: number; completionTokens?: number };
          };

          if (part.type === 'text-delta' && part.textDelta) {
            yield { type: 'text_delta', text: part.textDelta };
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
            if (part.finishReason) finishReason = part.finishReason;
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

      const resp = await activeResult.response;
      messages.push(...(resp.messages as CoreMessage[]));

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
    }
  }

  private resolveModel(ctx: CompiledRunContext, overrideModelName?: string): LanguageModel {
    const provider = ctx.actor.modelConfig?.provider ?? ctx.settings.provider;
    const apiKey = ctx.actor.modelConfig?.apiKey || ctx.settings.apiKey;
    const baseUrl = ctx.actor.modelConfig?.baseUrl || ctx.settings.baseUrl;
    const modelName = overrideModelName || ctx.actor.modelConfig?.model || ctx.settings.defaultModel;

    if (!apiKey) {
      throw new Error(`未配置 ${provider} 的 API Key，请先在右上角「设置」中填写，或切换至 Demo 模式体验。`);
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
    const provider = parentCtx.actor.modelConfig?.provider ?? parentCtx.settings.provider;
    if (provider === 'demo') {
      return {
        roleName: input.roleName,
        summary: `[Subagent:${input.roleName}] 已在独立隔离上下文完成「${input.task}」，未发现阻塞问题。`,
      };
    }

    const subActor = {
      ...parentCtx.actor,
      name: input.roleName,
      systemPrompt: `你是独立派生的子智能体「${input.roleName}」。请专注完成分配的子任务，完成后直接输出精炼、结构化的结论，不要寒暄。`,
      allowedTools: resolveSubagentTools(parentCtx.actor.allowedTools, input.readOnly !== false),
    };
    const subCtx: CompiledRunContext = {
      ...parentCtx,
      actor: subActor,
      recentMessages: [],
    };
    const model = this.resolveModel(subCtx);
    const tools = createRuntimeTools(subCtx, callbacks, this.worktreeManager);

    const { text } = await generateText({
      model,
      system: buildSystemPrompt(subCtx),
      prompt: input.task,
      tools,
      maxSteps: 16,
      abortSignal: signal,
    });

    return { roleName: input.roleName, summary: text.trim() || '（子智能体执行完成）' };
  }

  private buildCoreMessages(ctx: CompiledRunContext): CoreMessage[] {
    if (ctx.recentMessages.length === 0) {
      return [
        {
          role: 'user',
          content: `请开始处理需求 ${ctx.requirement.id}「${ctx.requirement.title}」，当前阶段为 ${ctx.requirement.stage}。`,
        },
      ];
    }

    return ctx.recentMessages.map((m) => ({
      role: m.actorKind === 'agent' && m.actorName === ctx.actor.name ? 'assistant' : 'user',
      content:
        m.msgType === 'text'
          ? `[${m.actorName}]: ${m.content}`
          : `[${m.actorName} · ${m.msgType}]: ${m.content}\n${m.payload ? JSON.stringify(m.payload) : ''}`,
    }));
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

    const hasAnsweredClarification = ctx.recentMessages.some(
      (m) =>
        m.msgType === 'clarification_card' &&
        Boolean((m.payload as { answered?: boolean } | null)?.answered)
    );

    if (role === 'clarifier') {
      if (!hasAnsweredClarification) {
        yield {
          type: 'tool_call',
          callId: 'demo_scan_1',
          toolName: 'list_dir',
          args: { dirPath: '.' },
        };
        await delay(80);
        yield {
          type: 'tool_result',
          callId: 'demo_scan_1',
          toolName: 'list_dir',
          result: [{ name: 'src', type: 'dir' }, { name: 'package.json', type: 'file' }],
        };
        yield* emitText(
          `我已结合仓库 **${ctx.workspace.name}** 初步分析了需求「${ctx.requirement.title}」。在锁定 Spec 前，请确认以下 2 个关键边界（已同步至澄清卡片）：`
        );
        await callbacks.askClarification({
          title: `${ctx.requirement.id} 需求边界澄清`,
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
          `收到你的澄清回复！我已将结论沉淀到右侧 **Living Spec** 并拆解了可验证的 AC 验收清单，现在申请交棒进入下一阶段。`
        );
        await callbacks.updateSpec({
          contentMd: [
            `# ${ctx.requirement.id} ${ctx.requirement.title}`,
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
          changeSummary: '根据澄清回复生成 v1 Living Spec 与 AC 验收清单',
        });
        await callbacks.handoffBaton({
          toRole: 'arch',
          toStage: 'design',
          summary: '已完成需求澄清并生成 Living Spec v1 与 3 条核心 AC 验收标准。',
          artifacts: ['Living Spec v1'],
          openRisks: ['请 @Arch 确认模块改动范围与测试策略'],
        });
      }
    } else if (role === 'arch') {
      yield* emitText(
        `我已基于锁定版 Spec 评估了 **${ctx.workspace.name}** 的目录结构，补充了技术方案与改动清单，现申请交棒给 **@Dev** 在独立 Worktree 中实现。`
      );
      const currentSpec = ctx.latestSpec;
      await callbacks.updateSpec({
        contentMd:
          (currentSpec?.contentMd ?? `# ${ctx.requirement.title}`) +
          '\n\n## 3. 技术方案 (@Arch)\n- 在独立 Git Worktree 分支中进行隔离开发\n- 拆分为核心领域函数 + 单元测试两部分提交\n- 严格对照 AC-1 ~ AC-3 逐项验证',
        acChecklist: currentSpec?.acChecklist ?? [],
        changeSummary: '补充 @Arch 技术方案与隔离开发计划',
      });
      await callbacks.createSubtask({
        prefix: 'BE',
        type: 'dev',
        title: '核心业务逻辑与接口实现',
        ownerRole: 'dev',
        acIds: ['AC-1', 'AC-2'],
      });
      await callbacks.createSubtask({
        prefix: 'QA',
        type: 'verify',
        title: '验收标准回归验证与边界测试',
        ownerRole: 'reviewer',
        acIds: ['AC-1', 'AC-2', 'AC-3'],
      });
      await callbacks.handoffBaton({
        toRole: 'dev',
        toStage: 'build',
        summary: '技术方案已补充至 Living Spec，明确改动范围与验证路径。',
        artifacts: ['Living Spec (技术方案章节)'],
        openRisks: ['注意保持类型检查通过'],
      });
    } else if (role === 'dev') {
      yield {
        type: 'tool_call',
        callId: 'demo_diff_1',
        toolName: 'git_diff',
        args: {},
      };
      await delay(80);
      yield {
        type: 'tool_result',
        callId: 'demo_diff_1',
        toolName: 'git_diff',
        result: { diff: 'Demo mode: simulated implementation verified in worktree.' },
      };
      yield* emitText(
        `我已在隔离工作区（\`${ctx.requirement.worktreePath ?? ctx.workspace.repoPath}\`）完成了代码实现与自测，并更新了 AC 自检状态，现交棒给 **@Reviewer** 进行评审！`
      );
      await callbacks.checkAcItem({
        acId: 'AC-1',
        status: 'passed',
        evidence: '@Dev 自测通过（已附单测证据）',
      });
      await callbacks.attachEvidence({
        acId: 'AC-1',
        kind: 'test_log',
        title: '单元测试执行结果 (vitest)',
        content: '✓ core workflow tests (7 passed, 0 failed) in 1.12s',
      });
      await callbacks.updateSubtask({
        subtaskId: 'BE-1',
        status: 'in_review',
        note: '已完成核心实现与本地自测，提交评审',
      });
      await callbacks.handoffBaton({
        toRole: 'reviewer',
        toStage: 'verify',
        summary: '已完成核心编码与本地自测，请求 @Reviewer 对照 AC 清单审阅。',
        artifacts: [`branch: ${ctx.requirement.branchName ?? 'local'}`],
        openRisks: [],
      });
    } else if (role === 'reviewer') {
      yield* emitText(
        `我已对照 Living Spec 的全部 AC 项完成代码审查，未发现阻塞性缺陷，所有验收项已标记通过，现提交最终人工验收门控！`
      );
      for (const ac of ctx.latestSpec?.acChecklist ?? []) {
        await callbacks.checkAcItem({
          acId: ac.id,
          status: 'passed',
          evidence: '@Reviewer 核验通过',
        });
      }
      await callbacks.updateSubtask({ subtaskId: 'BE-1', status: 'done', note: '评审通过' });
      await callbacks.updateSubtask({ subtaskId: 'QA-1', status: 'done', note: '全部 AC 核验通过' });
      await callbacks.handoffBaton({
        toRole: 'reviewer',
        toStage: 'done',
        summary: '全部 AC 验收标准核验通过，请人类最终验收并合并 PR。',
        artifacts: ['Review Report: LGTM'],
        openRisks: [],
      });
    } else {
      yield* emitText(
        `收到！作为自定义角色「${ctx.actor.name}」，我已结合当前需求「${ctx.requirement.title}」的最新 Spec 与群内讨论完成了响应。（当前处于 Demo 模拟模式，在设置中配置真实 API Key 后我将按你的自定义职责指令执行真实任务）`
      );
    }

    yield { type: 'usage', inputTokens: 420, outputTokens: 210 };
  }
}
