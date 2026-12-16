import fs from 'node:fs';
import path from 'node:path';
import { tool, type CoreTool } from 'ai';
import { z } from 'zod';
import { isProtectedWritePath, resolveSafePath, WorktreeManager } from '../worktree/worktree-manager.js';
import { evaluateCommandPolicy } from './tool-policy.js';
import { execInSeatbeltSandbox } from './seatbelt-sandbox.js';
import { runLifecycleHooks } from './hooks-runner.js';
import { appendProjectMemory } from './skills-memory.js';
import type { CompiledRunContext, RuntimeToolCallbacks } from '../types.js';

const protectedPathBlocked = (filePath: string) => ({
  ok: false,
  blockedByPolicy: true,
  error: `已拦截写入受保护路径：${filePath}（.git 目录只读，Git 操作请交给人类或 run_command）。`,
});

export function createRuntimeTools(
  ctx: CompiledRunContext,
  callbacks: RuntimeToolCallbacks,
  worktreeManager: WorktreeManager
): Record<string, CoreTool> {
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
  const allowed = new Set(ctx.actor.allowedTools);

  const allTools: Record<string, CoreTool> = {
    update_spec: tool({
      description:
        '更新当前需求的 Living Spec（一等公民活文档）和 AC 验收清单。每次修改都会生成新版本。',
      parameters: z.object({
        contentMd: z.string().describe('完整的 Markdown 格式 Spec 正文（包含背景目标、范围、技术方案等）'),
        acChecklist: z
          .array(
            z.object({
              id: z.string().describe('如 AC-1, AC-2'),
              text: z.string().describe('清晰、可验证的验收标准'),
              status: z.enum(['todo', 'passed', 'failed']).default('todo'),
              evidence: z.string().optional(),
            })
          )
          .describe('结构化验收标准清单'),
        changeSummary: z.string().describe('本次版本更新的一句话摘要'),
      }),
      execute: async (input) => {
        const spec = await callbacks.updateSpec(input);
        return { ok: true, version: spec.version, acCount: spec.acChecklist.length };
      },
    }),

    ask_clarification: tool({
      description:
        '向群聊发出结构化需求澄清问题卡片（会同步投影到飞书），然后等待人类回答。',
      parameters: z.object({
        title: z.string().describe('澄清卡片标题'),
        questions: z
          .array(
            z.object({
              id: z.string(),
              question: z.string(),
              options: z.array(z.string()).optional().describe('可选推荐选项'),
              multiSelect: z.boolean().optional(),
            })
          )
          .min(1)
          .max(5),
      }),
      execute: async (input) => {
        const msg = await callbacks.askClarification(input);
        return { ok: true, messageId: msg.id, status: 'waiting_human_response' };
      },
    }),

    handoff_baton: tool({
      description:
        '结束当前角色本阶段工作，发出结构化交接卡（Handoff Card）并将接力棒交给下一角色。',
      parameters: z.object({
        toRole: z.enum(['clarifier', 'arch', 'dev', 'reviewer']),
        toStage: z.enum(['clarify', 'design', 'build', 'verify', 'done']),
        summary: z.string().describe('本阶段完成工作的清晰摘要'),
        artifacts: z.array(z.string()).default([]).describe('改动文件、Spec 版本或 PR 链接'),
        openRisks: z.array(z.string()).default([]).describe('遗留风险或提醒下一棒注意的事项'),
      }),
      execute: async (input) => {
        const res = await callbacks.handoffBaton(input);
        if (res && typeof res === 'object') {
          return res;
        }
        return { ok: true, handedOffTo: input.toRole, nextStage: input.toStage };
      },
    }),

    check_ac_item: tool({
      description: '更新 Living Spec 中某一条 AC 验收标准的核验状态（passed / failed）及证据。',
      parameters: z.object({
        acId: z.string().describe('AC 项 ID，例如 AC-1'),
        status: z.enum(['todo', 'passed', 'failed']),
        evidence: z.string().describe('测试输出、代码位置或评审依据'),
      }),
      execute: async (input) => {
        const spec = await callbacks.checkAcItem(input);
        if (!spec) return { ok: false, error: 'No spec or AC item found' };
        return { ok: true, version: spec.version, acId: input.acId, status: input.status };
      },
    }),

    create_subtask: tool({
      description:
        '参考 Brigade 工作流，为当前需求拆分结构化子任务（BE-n 后端 / FE-n 前端 / QA-n 验证 / OP-n 运维）并绑定验收标准 AC。',
      parameters: z.object({
        prefix: z.enum(['BE', 'FE', 'QA', 'OP']),
        type: z.enum(['dev', 'verify', 'ops']),
        title: z.string().describe('子任务一句话标题'),
        ownerRole: z.enum(['clarifier', 'arch', 'dev', 'reviewer']).optional(),
        acIds: z.array(z.string()).optional(),
      }),
      execute: async (input) => {
        const sub = await callbacks.createSubtask(input);
        return { ok: true, subtaskId: sub.id, status: sub.status };
      },
    }),

    update_subtask: tool({
      description:
        '推进子任务状态（todo → in_progress → in_review ⇄ rework → waiting_human → done），自动记录评审轮次与扁平日志。',
      parameters: z.object({
        subtaskId: z.string().describe('子任务 ID，如 BE-1, FE-1, QA-1'),
        status: z.enum(['todo', 'in_progress', 'in_review', 'rework', 'waiting_human', 'done']),
        note: z.string().optional().describe('状态流转说明或评审意见'),
      }),
      execute: async (input) => {
        const sub = await callbacks.updateSubtask(input);
        if (!sub) return { ok: false, error: `Subtask not found: ${input.subtaskId}` };
        return { ok: true, subtaskId: sub.id, status: sub.status, reviewRounds: sub.reviewRounds };
      },
    }),

    list_dir: tool({
      description: '列出工作区指定目录下的文件和子目录（只读）。',
      parameters: z.object({
        dirPath: z.string().default('.').describe('相对工作区根目录的路径'),
      }),
      execute: async ({ dirPath }) => {
        const target = resolveSafePath(workingDir, dirPath);
        const entries = fs.readdirSync(target, { withFileTypes: true });
        return entries
          .filter((e) => !['node_modules', '.git', '.relay-worktrees'].includes(e.name))
          .slice(0, 100)
          .map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' }));
      },
    }),

    read_file: tool({
      description: '读取工作区内指定文本文件内容（只读）。',
      parameters: z.object({
        filePath: z.string().describe('相对工作区根目录的文件路径'),
        startLine: z.number().int().min(1).optional(),
        endLine: z.number().int().min(1).optional(),
      }),
      execute: async ({ filePath, startLine, endLine }) => {
        const target = resolveSafePath(workingDir, filePath);
        const raw = fs.readFileSync(target, 'utf-8');
        const lines = raw.split('\n');
        const start = (startLine ?? 1) - 1;
        const end = endLine ?? Math.min(lines.length, start + 300);
        return {
          filePath,
          totalLines: lines.length,
          content: lines.slice(start, end).join('\n'),
        };
      },
    }),

    grep_search: tool({
      description: '在工作区代码中搜索关键词（只读）。',
      parameters: z.object({
        query: z.string().min(1),
        subdir: z.string().default('.'),
      }),
      execute: async ({ query, subdir }) => {
        const target = resolveSafePath(workingDir, subdir);
        const matches: Array<{ file: string; line: number; text: string }> = [];
        const walk = (dir: string, depth: number) => {
          if (depth > 5 || matches.length >= 40) return;
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (['node_modules', '.git', 'dist', 'out', '.relay-worktrees'].includes(entry.name)) {
              continue;
            }
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              walk(full, depth + 1);
            } else if (entry.isFile()) {
              try {
                const stat = fs.statSync(full);
                if (stat.size > 512 * 1024) continue;
                const lines = fs.readFileSync(full, 'utf-8').split('\n');
                lines.forEach((line, idx) => {
                  if (matches.length < 40 && line.includes(query)) {
                    matches.push({
                      file: path.relative(workingDir, full),
                      line: idx + 1,
                      text: line.trim().slice(0, 160),
                    });
                  }
                });
              } catch {
                // ignore unreadable binary files
              }
            }
          }
        };
        walk(target, 0);
        return { query, matchCount: matches.length, matches };
      },
    }),

    write_file: tool({
      description: '在当前需求的隔离 Worktree 中创建或覆写文件。',
      parameters: z.object({
        filePath: z.string(),
        content: z.string(),
      }),
      execute: async ({ filePath, content }) => {
        if (ctx.planMode) {
          return {
            ok: false,
            blockedByPlanMode: true,
            error: '当前处于只读规划模式 (Plan Mode)，请先探索代码并调用 submit_plan 提交执行方案，获批后自动解锁写权限。',
          };
        }
        const target = resolveSafePath(workingDir, filePath);
        if (isProtectedWritePath(workingDir, target)) return protectedPathBlocked(filePath);
        const pre = await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'preToolUse',
          toolName: 'write_file',
          targetFile: filePath,
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (!pre.allowed) {
          return { ok: false, blockedByHook: true, error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}` };
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, 'utf-8');
        await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'postToolUse',
          toolName: 'write_file',
          targetFile: filePath,
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        return { ok: true, filePath, bytes: Buffer.byteLength(content, 'utf-8') };
      },
    }),

    edit_file: tool({
      description: '在当前需求的隔离 Worktree 中精确替换文件中的文本片段。',
      parameters: z.object({
        filePath: z.string(),
        target: z.string().describe('要被替换的精确原始文本'),
        replacement: z.string().describe('替换后的文本'),
      }),
      execute: async ({ filePath, target, replacement }) => {
        if (ctx.planMode) {
          return {
            ok: false,
            blockedByPlanMode: true,
            error: '当前处于只读规划模式 (Plan Mode)，请先探索代码并调用 submit_plan 提交执行方案，获批后自动解锁写权限。',
          };
        }
        const full = resolveSafePath(workingDir, filePath);
        if (isProtectedWritePath(workingDir, full)) return protectedPathBlocked(filePath);
        const pre = await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'preToolUse',
          toolName: 'edit_file',
          targetFile: filePath,
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (!pre.allowed) {
          return { ok: false, blockedByHook: true, error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}` };
        }
        const content = fs.readFileSync(full, 'utf-8');
        if (!content.includes(target)) {
          return { ok: false, error: 'Target snippet not found in file' };
        }
        const updated = content.replace(target, replacement);
        fs.writeFileSync(full, updated, 'utf-8');
        await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'postToolUse',
          toolName: 'edit_file',
          targetFile: filePath,
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        return { ok: true, filePath };
      },
    }),

    run_command: tool({
      description: '在当前需求的隔离 Worktree 目录中执行 Shell 命令（默认运行在 macOS Seatbelt OS 级写边界沙箱内，高危命令会被自动拦截）。',
      parameters: z.object({
        command: z.string(),
      }),
      execute: async ({ command }) => {
        const policy = evaluateCommandPolicy(command);
        if (!policy.allowed) {
          return {
            ok: false,
            blockedByPolicy: true,
            riskLevel: policy.level,
            error: policy.reason,
          };
        }
        const pre = await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'preToolUse',
          toolName: 'run_command',
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (!pre.allowed) {
          return { ok: false, blockedByHook: true, error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}` };
        }
        const res = await execInSeatbeltSandbox(command, {
          cwd: workingDir,
          timeoutMs: 60_000,
          maxBufferBytes: 2 * 1024 * 1024,
        });
        await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'postToolUse',
          toolName: 'run_command',
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (res.ok) {
          return {
            ok: true,
            sandboxed: res.sandboxed,
            riskLevel: policy.level,
            stdout: res.stdout.slice(0, 8000),
            stderr: res.stderr.slice(0, 4000),
          };
        }
        return {
          ok: false,
          sandboxed: res.sandboxed,
          exitCode: res.exitCode,
          error: `Command exited with code ${res.exitCode}`,
          stdout: res.stdout.slice(0, 4000),
          stderr: res.stderr.slice(0, 4000),
        };
      },
    }),

    submit_plan: tool({
      description: '在只读规划模式 (Plan Mode) 下提交结构化修改与测试计划，等待人类批准后解锁写文件权限。',
      parameters: z.object({
        title: z.string().describe('执行计划标题'),
        planMd: z.string().describe('包含改动文件清单、关键逻辑与验证步骤的 Markdown 计划'),
      }),
      execute: async ({ title, planMd }) => {
        if (!callbacks.submitPlan) {
          return { ok: false, error: 'Plan submission callback not bound' };
        }
        const msg = await callbacks.submitPlan({ title, planMd });
        return { ok: true, messageId: msg.id, status: 'waiting_plan_approval' };
      },
    }),

    save_memory: tool({
      description: '将团队确认的架构约定或踩坑经验沉淀到项目经验账本（.kite/memory.md），供后续需求自动继承。',
      parameters: z.object({
        title: z.string().describe('经验简短标题'),
        detail: z.string().describe('具体约束、根因或规范细节'),
      }),
      execute: async ({ title, detail }) => {
        const memPath = appendProjectMemory(ctx.workspace.repoPath, {
          title,
          detail,
          author: ctx.actor.name,
        });
        return { ok: true, savedTo: memPath };
      },
    }),

    spawn_subagent: tool({
      description:
        '派生一个独立隔离上下文的 Subagent 执行子任务（不污染主群聊上下文），执行完仅返回精炼结果摘要。',
      parameters: z.object({
        roleName: z.string().describe('子智能体角色，如「代码调研员」「独立评审员」「后端实现」'),
        task: z.string().describe('明确的子任务描述与预期输出'),
        readOnly: z.boolean().default(true).describe('是否限制为只读代码探索（评审/调研默认 true）'),
      }),
      execute: async (input) => {
        const res = await callbacks.spawnSubagent(input);
        return { ok: true, roleName: res.roleName, summary: res.summary };
      },
    }),

    attach_evidence: tool({
      description:
        '为指定 AC 验收项挂载真实可验证的证据（单测输出日志、API 响应快照、命令执行结果或截图路径），供人类 Gate 验收核查。',
      parameters: z.object({
        acId: z.string().describe('验收标准 ID，如 AC-1'),
        kind: z.enum(['test_log', 'api_snapshot', 'screenshot', 'command_output']),
        title: z.string().describe('证据简短标题'),
        content: z.string().describe('真实测试输出、接口响应 JSON 或截图路径'),
      }),
      execute: async (input) => {
        const ev = await callbacks.attachEvidence(input);
        return { ok: true, evidenceId: ev.id, acId: ev.acId };
      },
    }),

    git_diff: tool({
      description: '查看当前需求 Worktree 中的代码变更 Diff。',
      parameters: z.object({}),
      execute: async () => {
        const diff = await worktreeManager.getDiff(workingDir);
        return { diff: diff.slice(0, 12000) };
      },
    }),
  };

  // Filter strictly by actor's allowedTools whitelist (plus submit_plan whenever planMode is active)
  const filtered: Record<string, CoreTool> = {};
  for (const [name, definition] of Object.entries(allTools)) {
    if (allowed.has(name) || (name === 'submit_plan' && ctx.planMode)) {
      filtered[name] = definition;
    }
  }
  return filtered;
}
