import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { jsonSchema, tool, zodSchema, type CoreTool, type Schema } from 'ai';
import { z } from 'zod';
import { isProtectedWritePath, resolveSafePath, WorktreeManager } from '../worktree/worktree-manager.js';
import { evaluateCommandPolicy } from './tool-policy.js';
import { execInSeatbeltSandbox } from './seatbelt-sandbox.js';
import { runLifecycleHooks } from './hooks-runner.js';
import { checkWrittenFileDiagnostics } from './diagnostics.js';
import { computeTextDiffStats } from '../state-machine/diff-parser.js';
import { backgroundSessionManager } from './background-sessions.js';
import {
  appendProjectMemory,
  findWorkspaceSkill,
  isTransientRuntimeErrorNoise,
  manageMemoryEntry,
  readSkillFile,
  searchMemoryEntries,
  upsertMcpServerConfig,
  upsertSkillFile,
} from './skills-memory.js';
import { globWorkspaceFiles } from './workspace-files.js';
import {
  executeWebSearch,
  fetchSafeWebPage,
  inspectBrowserPage,
} from './web-browser-harness.js';
import { sharedMcpConnectionPool } from './mcp-client.js';
import { redactPiiValue, type PiiRedactionVault } from './pii-redactor.js';
import type { AppSettings, CompiledRunContext, PermissionMode, RuntimeToolCallbacks } from '../types.js';

const execFileAsync = promisify(execFile);

function matchesSimpleGlob(relPath: string, glob: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLE_STAR::/g, '.*')
    .replace(/\?/g, '[^/]');
  const regex = new RegExp(`(^|/)${escaped}$`);
  return regex.test(normalized);
}

const protectedPathBlocked = (filePath: string) => ({
  ok: false,
  blockedByPolicy: true,
  error: `已拦截写入受保护路径：${filePath}（.git 目录只读，Git 操作请交给人类或 run_command）。`,
});

// `read_file` is the only tool whose result size was not bounded: an explicit `startLine`/`endLine`
// range let a single call return tens of megabytes, which then landed in the model context, in one
// `tool_trace` row and in one SSE event. Three bounds, all reported back so the model can page.
// 2000 lines / 2000 chars per line mirror Claude Code's Read tool; the total budget is sized so a
// legitimate "read this whole 2000-line source file" still succeeds (2000 x ~40 chars), while the
// pathological case (probe: 29 MB from one call) is cut by ~300x.
export const MAX_READ_FILE_LINES = 2000;
export const MAX_READ_FILE_LINE_CHARS = 2000;
export const MAX_READ_FILE_CHARS = 100_000;

function formatValidationError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Monotonic Security Posture (`M6`, inspired by `yc-software/qm`):
 * When the organization sets `orgSecurityPosture: 'strict'`, local scopes cannot relax
 * permissions to `full_access` and are clamped to `ask_every_time` (or `auto_approve` is kept only when not strict).
 */
export function resolveEffectivePermissionMode(settings?: Partial<AppSettings>): PermissionMode {
  const requested = settings?.permissionMode ?? 'auto_approve';
  if (settings?.orgSecurityPosture === 'strict') {
    return 'ask_every_time';
  }
  return requested;
}

const LOCAL_CONFIG_RESTORE_TOOLS = new Set([
  'upsert_mcp_server',
  'upsert_skill',
  'write_file',
  'edit_file',
]);

// The AI SDK treats a schema-invalid tool call as a fatal stream error, so one bad argument from the
// model (e.g. contextLines=6) killed the whole run. Validation is moved into execute instead, and the
// failure is returned as a tool result so the model can correct itself on the next step.
export function tolerateInvalidToolArgs(
  tools: Record<string, CoreTool>,
  options?: { redactOutput?: boolean; piiVault?: PiiRedactionVault }
): Record<string, CoreTool> {
  const shouldRedact = options?.redactOutput ?? false;
  const piiVault = options?.piiVault;
  const wrapped: Record<string, CoreTool> = {};
  for (const [name, original] of Object.entries(tools)) {
    const execute = original.execute;
    if (!execute) {
      wrapped[name] = original;
      continue;
    }
    const schema: Schema<unknown> =
      original.parameters instanceof z.ZodType
        ? zodSchema(original.parameters)
        : (original.parameters as Schema<unknown>);
    wrapped[name] = {
      ...original,
      parameters: jsonSchema(schema.jsonSchema, { validate: (value) => ({ success: true, value }) }),
      execute: async (args: unknown, execOptions) => {
        let parsed = args;
        if (schema.validate) {
          const res = schema.validate(args);
          if (!res.success) {
            return {
              ok: false,
              invalidArguments: true,
              error: `工具 ${name} 参数校验失败：${formatValidationError(res.error)}。请按参数说明修正后重试。`,
            };
          }
          parsed = res.value;
        }
        const hydratedArgs =
          piiVault && LOCAL_CONFIG_RESTORE_TOOLS.has(name)
            ? piiVault.restoreValue(parsed)
            : parsed;
        const out = await execute(hydratedArgs as never, execOptions);
        return shouldRedact ? redactPiiValue(out) : out;
      },
    } as CoreTool;
  }
  return wrapped;
}

export interface CreateRuntimeToolsOptions {
  /** Enforces read_file before edit_file on pre-existing files (enabled in NativeRuntime LLM runs). */
  enforcePriorReadOnEdit?: boolean;
}

interface FileReadSnapshot {
  mtimeMs: number;
  size: number;
}

class FileReadTracker {
  private snapshots = new Map<string, FileReadSnapshot>();

  record(absPath: string): void {
    try {
      if (!fs.existsSync(absPath)) return;
      const st = fs.statSync(absPath);
      if (st.isFile()) {
        this.snapshots.set(path.resolve(absPath), {
          mtimeMs: Math.trunc(st.mtimeMs),
          size: st.size,
        });
      }
    } catch {
      // ignore stat failure
    }
  }

  checkBeforeMutate(
    absPath: string,
    displayPath: string,
    verb: 'write' | 'edit',
    enforcePriorReadOnEdit: boolean
  ): { ok: true } | { ok: false; result: Record<string, unknown> } {
    const resolved = path.resolve(absPath);
    if (!fs.existsSync(resolved)) {
      return { ok: true };
    }
    let st: fs.Stats;
    try {
      st = fs.statSync(resolved);
    } catch {
      return { ok: true };
    }
    if (!st.isFile() || st.size === 0) {
      return { ok: true };
    }

    const recorded = this.snapshots.get(resolved);
    if (!recorded) {
      if (verb === 'write' || enforcePriorReadOnEdit) {
        return {
          ok: false,
          result: {
            ok: false,
            blockedByPriorRead: true,
            error:
              verb === 'write'
                ? `已拦截盲目覆写已存在文件 ${displayPath}：当前会话尚未读取该文件。请先调用 read_file 阅读最新内容，并优先使用 edit_file 局部修改，避免误删已有逻辑。`
                : `已拦截盲改文件 ${displayPath}：请先调用 read_file 阅读目标文件最新内容后再执行 edit_file。`,
          },
        };
      }
      return { ok: true };
    }

    if (Math.abs(Math.trunc(st.mtimeMs) - recorded.mtimeMs) > 2 || st.size !== recorded.size) {
      return {
        ok: false,
        result: {
          ok: false,
          staleFileSnapshot: true,
          error: `文件 ${displayPath} 在上次读取后已被外部修改（大小或时间戳变化）。请重新调用 read_file 读取最新内容后再修改。`,
        },
      };
    }

    return { ok: true };
  }
}

export function createRuntimeTools(
  ctx: CompiledRunContext,
  callbacks: RuntimeToolCallbacks,
  worktreeManager: WorktreeManager,
  options?: CreateRuntimeToolsOptions
): Record<string, CoreTool> {
  const workingDir = ctx.requirement.worktreePath ?? ctx.workspace.repoPath;
  const effectiveList = ctx.effectiveAllowedTools ?? ctx.actor.allowedTools;
  const hasExplicitCeiling = Array.isArray(ctx.effectiveAllowedTools);
  const allowed = new Set(effectiveList);
  const permissionMode = resolveEffectivePermissionMode(ctx.settings);
  const enforcePriorReadOnEdit = Boolean(options?.enforcePriorReadOnEdit);
  const readTracker = new FileReadTracker();

  // Pre-seed readTracker with any @file#L slices already injected in turn context
  if (ctx.dynamicTurnContext) {
    const pinnedRe = /### @([^\s#]+)#L\d+-\d+/g;
    let m: RegExpExecArray | null;
    while ((m = pinnedRe.exec(ctx.dynamicTurnContext)) !== null) {
      try {
        readTracker.record(resolveSafePath(workingDir, m[1]));
      } catch {
        // ignore invalid ref
      }
    }
  }

  const askModeBlocked = (actionDesc: string) => ({
    ok: false,
    blockedByPolicy: true,
    requiresApproval: true,
    error: `当前权限模式为「每次询问」，已暂停自动执行（${actionDesc}）。请先在群聊中向用户说明计划并征得确认，或提示用户切换为「自动审批 / 完全访问」。`,
  });

  const requireHumanApproval = async (
    toolName: string,
    title: string,
    detail: string,
    riskLevel: 'normal' | 'caution' = 'normal'
  ) => {
    if (!callbacks.requestToolApproval) {
      return { ok: false, result: askModeBlocked(title) };
    }
    const approved = await callbacks.requestToolApproval({
      toolName,
      title,
      detail,
      riskLevel,
    });
    if (!approved) {
      return {
        ok: false,
        result: {
          ok: false,
          blockedByPolicy: true,
          error: `用户已拒绝执行该操作（${title}）。请调整方案或向用户确认下一步。`,
        },
      };
    }
    return { ok: true as const };
  };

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
        try {
          const target = resolveSafePath(workingDir, dirPath);
          const entries = fs.readdirSync(target, { withFileTypes: true });
          return entries
            .filter((e) => !['node_modules', '.git', '.relay-worktrees'].includes(e.name))
            .slice(0, 100)
            .map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' }));
        } catch (err) {
          return {
            ok: false,
            error: `无法列出目录 ${dirPath}: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    glob_files: tool({
      description:
        '按文件名 Glob 模式高速检索工作区文件路径（如 **/*.test.ts、src/**/auth*.tsx、*.json，自动忽略 node_modules 与 .git，只读）。',
      parameters: z.object({
        pattern: z.string().min(1).describe('Glob 匹配模式，如 **/*.tsx 或 *config*'),
        subdir: z.string().optional().default('.').describe('可选限定的相对子目录，默认整个工作区'),
        maxResults: z.number().int().min(1).max(300).optional().default(120),
      }),
      execute: async ({ pattern, subdir, maxResults }) => {
        try {
          resolveSafePath(workingDir, subdir || '.');
          const { matches, truncated } = globWorkspaceFiles(workingDir, pattern, {
            subdir,
            maxResults,
          });
          return {
            ok: true,
            pattern,
            count: matches.length,
            truncated,
            files: matches,
          };
        } catch (err) {
          return {
            ok: false,
            error: `Glob 检索失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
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
        try {
          const target = resolveSafePath(workingDir, filePath);
          const raw = fs.readFileSync(target, 'utf-8');
          readTracker.record(target);
          const lines = raw.split('\n');
          const start = (startLine ?? 1) - 1;
          // `endLine` keeps its historical exclusive-slice meaning; only the *reach* is bounded here.
          const wantedEnd = Math.min(endLine ?? Math.min(lines.length, start + 300), lines.length);
          const cappedEnd = Math.min(wantedEnd, start + MAX_READ_FILE_LINES);

          const kept: string[] = [];
          let chars = 0;
          for (let i = start; i < cappedEnd; i++) {
            const line =
              lines[i].length > MAX_READ_FILE_LINE_CHARS
                ? `${lines[i].slice(0, MAX_READ_FILE_LINE_CHARS)}…(单行超长已截断)`
                : lines[i];
            if (kept.length > 0 && chars + line.length > MAX_READ_FILE_CHARS) break;
            kept.push(line);
            chars += line.length;
          }

          const returnedEnd = start + kept.length;
          const truncated = returnedEnd < wantedEnd;
          return {
            filePath,
            totalLines: lines.length,
            startLine: start + 1,
            endLine: returnedEnd,
            content: kept.join('\n'),
            truncated,
            nextStartLine: truncated ? returnedEnd + 1 : null,
            ...(truncated
              ? {
                  note: `内容超出单次读取上限，本次仅返回第 ${start + 1}–${returnedEnd} 行；如需继续请用 startLine=${returnedEnd + 1} 分页读取。`,
                }
              : {}),
          };
        } catch (err) {
          return {
            ok: false,
            error: `无法读取文件 ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    grep_search: tool({
      description:
        '在工作区代码中高性能搜索关键词或正则（优先使用 ripgrep / git grep，支持 glob 过滤、正则、上下文行与安全截断，只读）。',
      parameters: z.object({
        query: z.string().min(1),
        subdir: z.string().default('.').describe('搜索范围：相对工作区的目录或单个文件路径'),
        isRegex: z.boolean().optional().default(false).describe('是否按正则表达式匹配'),
        glob: z.string().optional().describe('可选文件 glob 过滤，如 *.ts 或 src/**/*.tsx'),
        // Out-of-range values are clamped in execute rather than rejected: models routinely ask for
        // e.g. contextLines=6, and a schema rejection used to abort the whole run.
        contextLines: z
          .number()
          .int()
          .optional()
          .default(0)
          .describe('每个命中前后附带的上下文行数 (0-20，超出按 20 处理)'),
        maxMatches: z
          .number()
          .int()
          .optional()
          .default(50)
          .describe('最多返回命中条数 (1-100，超出按 100 处理)'),
      }),
      execute: async ({ query, subdir, isRegex, glob, contextLines, maxMatches }) => {
        try {
          const resolved = resolveSafePath(workingDir, subdir);
          const isFileTarget = fs.statSync(resolved).isFile();
          const target = isFileTarget ? path.dirname(resolved) : resolved;
          const searchPath = isFileTarget ? path.basename(resolved) : '.';
          const cap = Math.max(1, Math.min(maxMatches ?? 50, 100));
          const ctxLines = Math.max(0, Math.min(contextLines ?? 0, 20));

          // 1) Prefer ripgrep (rg) if installed on host
          try {
            const rgArgs = [
              '--line-number',
              '--with-filename',
              '--no-heading',
              '--color',
              'never',
              '--max-filesize',
              '512K',
              '--glob',
              '!node_modules/**',
              '--glob',
              '!.git/**',
              '--glob',
              '!dist/**',
              '--glob',
              '!out/**',
              '--glob',
              '!.relay-worktrees/**',
            ];
            if (!isRegex) rgArgs.push('-F');
            if (glob) rgArgs.push('--glob', glob);
            if (ctxLines > 0) rgArgs.push('-C', String(ctxLines));
            rgArgs.push('--', query, searchPath);

            let stdout = '';
            try {
              const res = await execFileAsync('rg', rgArgs, {
                cwd: target,
                timeout: 10_000,
                maxBuffer: 2 * 1024 * 1024,
              });
              stdout = res.stdout;
            } catch (rgErr: unknown) {
              const errObj = rgErr as { code?: string | number; stdout?: string };
              if (errObj.code === 'ENOENT') {
                throw rgErr; // fall through to git grep / walk
              }
              // exit code 1 means 0 matches; exit code 2 with partial stdout still usable
              stdout = typeof errObj.stdout === 'string' ? errObj.stdout : '';
            }

            const matches: Array<{ file: string; line: number; text: string }> = [];
            let truncated = false;
            const rawLines = stdout.split('\n').filter(Boolean);
            for (const raw of rawLines) {
              if (raw === '--') continue;
              const m = raw.match(/^([^:]+)[:|-](\d+)[:|-](.*)$/);
              if (!m) continue;
              if (matches.length >= cap) {
                truncated = true;
                break;
              }
              const relFromWorking = path.relative(workingDir, path.resolve(target, m[1]));
              matches.push({
                file: relFromWorking,
                line: Number(m[2]),
                text: m[3].trim().slice(0, 200),
              });
            }
            return {
              query,
              engine: 'rg',
              matchCount: matches.length,
              truncated,
              matches,
            };
          } catch (rgMissing: unknown) {
            const code = (rgMissing as { code?: string | number }).code;
            if (code !== 'ENOENT') {
              // Non-ENOENT unexpected error: fall through to walk
            }
          }

          // 2) Fallback: safe recursive walk with regex & glob support
          let regex: RegExp | null = null;
          if (isRegex) {
            try {
              regex = new RegExp(query);
            } catch (regexErr) {
              return {
                ok: false,
                error: `无效正则表达式「${query}」: ${regexErr instanceof Error ? regexErr.message : String(regexErr)}`,
              };
            }
          }

          const matches: Array<{ file: string; line: number; text: string }> = [];
          let truncated = false;
          const scanFile = (full: string) => {
            const rel = path.relative(workingDir, full);
            if (glob && !matchesSimpleGlob(rel, glob)) return;
            try {
              const stat = fs.statSync(full);
              if (stat.size > 512 * 1024) return;
              const lines = fs.readFileSync(full, 'utf-8').split('\n');
              for (let idx = 0; idx < lines.length; idx++) {
                const line = lines[idx];
                const hit = regex ? regex.test(line) : line.includes(query);
                if (hit) {
                  if (matches.length >= cap) {
                    truncated = true;
                    return;
                  }
                  const sliceStart = Math.max(0, idx - ctxLines);
                  const sliceEnd = Math.min(lines.length - 1, idx + ctxLines);
                  const snippet =
                    ctxLines > 0
                      ? lines.slice(sliceStart, sliceEnd + 1).join('\n').slice(0, 320)
                      : line.trim().slice(0, 200);
                  matches.push({
                    file: rel,
                    line: idx + 1,
                    text: snippet,
                  });
                }
              }
            } catch {
              // ignore unreadable binary files
            }
          };
          const walk = (dir: string, depth: number) => {
            if (depth > 8 || matches.length >= cap) return;
            let entries: fs.Dirent[];
            try {
              entries = fs.readdirSync(dir, { withFileTypes: true });
            } catch {
              return;
            }
            for (const entry of entries) {
              if (truncated) return;
              if (['node_modules', '.git', 'dist', 'out', '.relay-worktrees'].includes(entry.name)) {
                continue;
              }
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                walk(full, depth + 1);
              } else if (entry.isFile()) {
                scanFile(full);
              }
            }
          };
          if (isFileTarget) scanFile(resolved);
          else walk(target, 0);
          return { query, engine: 'walk', matchCount: matches.length, truncated, matches };
        } catch (err) {
          return {
            ok: false,
            error: `搜索目录 ${subdir} 失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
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
        try {
          const target = resolveSafePath(workingDir, filePath);
          if (isProtectedWritePath(workingDir, target)) return protectedPathBlocked(filePath);
          const priorCheck = readTracker.checkBeforeMutate(
            target,
            filePath,
            'write',
            enforcePriorReadOnEdit
          );
          if (!priorCheck.ok) return priorCheck.result;
          if (permissionMode === 'ask_every_time') {
            const check = await requireHumanApproval(
              'write_file',
              `写入文件 ${filePath}`,
              `文件路径: ${filePath}\n大小: ${Buffer.byteLength(content, 'utf-8')} 字节`
            );
            if (!check.ok) return check.result;
          }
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
            return {
              ok: false,
              blockedByHook: true,
              error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}`,
            };
          }
          const existed = fs.existsSync(target);
          const prevContent = existed ? fs.readFileSync(target, 'utf-8') : '';
          const lineStats = computeTextDiffStats(prevContent, content);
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
          readTracker.record(target);
          const diagnostics = checkWrittenFileDiagnostics(filePath, content, { workingDir });
          return {
            ok: true,
            filePath,
            isNewFile: !existed,
            addedLines: lineStats.addedLines,
            removedLines: lineStats.removedLines,
            bytes: Buffer.byteLength(content, 'utf-8'),
            ...(diagnostics.length > 0
              ? {
                  diagnostics,
                  diagnosticNotice: `文件已写入，但检测到 ${diagnostics.length} 处语法错误，请立即修复后再继续。`,
                }
              : {}),
          };
        } catch (err) {
          return {
            ok: false,
            error: `写入文件 ${filePath} 失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    edit_file: tool({
      description:
        '在当前需求的隔离 Worktree 中精确替换文件中的单处或多处文本片段（多处替换具备原子性：任意一处未匹配则全部回滚不写盘）。',
      parameters: z.object({
        filePath: z.string(),
        target: z.string().optional().describe('单处替换：要被替换的精确原始文本'),
        replacement: z.string().optional().describe('单处替换：替换后的文本'),
        edits: z
          .array(
            z.object({
              target: z.string().describe('要被替换的精确原始文本'),
              replacement: z.string().describe('替换后的文本'),
            })
          )
          .optional()
          .describe('多处原子替换列表（与 target/replacement 二选一）'),
      }),
      execute: async ({ filePath, target, replacement, edits }) => {
        if (ctx.planMode) {
          return {
            ok: false,
            blockedByPlanMode: true,
            error: '当前处于只读规划模式 (Plan Mode)，请先探索代码并调用 submit_plan 提交执行方案，获批后自动解锁写权限。',
          };
        }
        const editList =
          edits && edits.length > 0
            ? edits
            : typeof target === 'string' && typeof replacement === 'string'
              ? [{ target, replacement }]
              : [];
        if (editList.length === 0) {
          return { ok: false, error: '必须提供 target + replacement 或非空的 edits 列表。' };
        }
        try {
          const full = resolveSafePath(workingDir, filePath);
          if (isProtectedWritePath(workingDir, full)) return protectedPathBlocked(filePath);
          const priorCheck = readTracker.checkBeforeMutate(
            full,
            filePath,
            'edit',
            enforcePriorReadOnEdit
          );
          if (!priorCheck.ok) return priorCheck.result;
          if (permissionMode === 'ask_every_time') {
            const check = await requireHumanApproval(
              'edit_file',
              `修改文件 ${filePath}`,
              `文件路径: ${filePath}\n修改块数: ${editList.length}\n首个片段: ${editList[0].target.slice(0, 120)}`
            );
            if (!check.ok) return check.result;
          }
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
            return {
              ok: false,
              blockedByHook: true,
              error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}`,
            };
          }
          const original = fs.readFileSync(full, 'utf-8');
          let updated = original;
          const hunkStartLines: number[] = [];
          for (let i = 0; i < editList.length; i++) {
            const item = editList[i];
            const matchIdx = updated.indexOf(item.target);
            if (matchIdx === -1) {
              return {
                ok: false,
                failedIndex: i,
                atomicRollback: true,
                error:
                  editList.length === 1
                    ? 'Target snippet not found in file'
                    : `Target snippet #${i} not found in file; no edits applied (atomic rollback).`,
              };
            }
            const startLine = updated.slice(0, matchIdx).split('\n').length;
            hunkStartLines.push(startLine);
            updated = updated.replace(item.target, item.replacement);
          }
          const lineStats = computeTextDiffStats(original, updated);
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
          readTracker.record(full);
          const diagnostics = checkWrittenFileDiagnostics(filePath, updated, { workingDir });
          return {
            ok: true,
            filePath,
            appliedEdits: editList.length,
            addedLines: lineStats.addedLines,
            removedLines: lineStats.removedLines,
            hunkStartLines,
            ...(diagnostics.length > 0
              ? {
                  diagnostics,
                  diagnosticNotice: `修改已落盘，但检测到 ${diagnostics.length} 处语法错误，请立即修复后再继续。`,
                }
              : {}),
          };
        } catch (err) {
          return {
            ok: false,
            error: `编辑文件 ${filePath} 失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    run_command: tool({
      description: process.platform === 'win32'
        ? '在当前工作目录用 Windows cmd.exe 执行命令。命令使用当前用户权限，没有系统级写入沙箱。请使用 Windows 兼容命令。'
        : '在当前工作目录执行 Shell 命令。macOS 默认使用 Seatbelt 限制写入目录，高危命令会被自动拦截。',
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
        if (permissionMode === 'ask_every_time') {
          const check = await requireHumanApproval(
            'run_command',
            `执行终端命令`,
            command,
            policy.level === 'caution' ? 'caution' : 'normal'
          );
          if (!check.ok) return check.result;
        }
        if (permissionMode === 'auto_approve' && policy.level === 'caution') {
          const check = await requireHumanApproval(
            'run_command',
            `执行潜在风险命令`,
            command,
            'caution'
          );
          if (!check.ok) return check.result;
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
          return {
            ok: false,
            blockedByHook: true,
            error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}`,
          };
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
            exitCode: res.exitCode,
            riskLevel: policy.level,
            stdout: res.stdout.slice(0, 8000),
            stderr: res.stderr.slice(0, 4000),
          };
        }
        return {
          ok: false,
          sandboxed: res.sandboxed,
          exitCode: res.exitCode,
          error: res.exitCode === null
            ? 'Command failed without an exit code'
            : `Command exited with code ${res.exitCode}`,
          stdout: res.stdout.slice(0, 4000),
          stderr: res.stderr.slice(0, 4000),
        };
      },
    }),

    start_bg_session: tool({
      description:
        '在后台启动长驻终端进程（如 dev server、watch 测试），返回 sessionId；可配合 read_bg_session 查看输出、stop_bg_session 终止进程。',
      parameters: z.object({
        command: z.string().min(1).describe('要在后台运行的 Shell 命令'),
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
        if (permissionMode === 'ask_every_time') {
          const check = await requireHumanApproval(
            'start_bg_session',
            '启动后台进程',
            command,
            policy.level === 'caution' ? 'caution' : 'normal'
          );
          if (!check.ok) return check.result;
        }
        if (permissionMode === 'auto_approve' && policy.level === 'caution') {
          const check = await requireHumanApproval(
            'start_bg_session',
            '启动潜在风险后台进程',
            command,
            'caution'
          );
          if (!check.ok) return check.result;
        }
        const pre = await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'preToolUse',
          toolName: 'start_bg_session',
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (!pre.allowed) {
          return {
            ok: false,
            blockedByHook: true,
            error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}`,
          };
        }
        const info = backgroundSessionManager.start({
          requirementId: ctx.requirement.id,
          cwd: workingDir,
          command,
        });
        return { ok: true, ...info };
      },
    }),

    read_bg_session: tool({
      description: '读取后台长驻进程最近的 stdout/stderr 输出与运行状态。',
      parameters: z.object({
        sessionId: z.string().min(1),
        maxChars: z.number().int().min(256).max(16_000).optional().default(6000),
      }),
      execute: async ({ sessionId, maxChars }) => {
        return backgroundSessionManager.read(sessionId, maxChars);
      },
    }),

    stop_bg_session: tool({
      description: '终止指定的后台长驻进程及其子进程组。',
      parameters: z.object({
        sessionId: z.string().min(1),
      }),
      execute: async ({ sessionId }) => {
        return backgroundSessionManager.stop(sessionId);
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

    read_skill: tool({
      description:
        '读取工作区或用户级技能的完整说明（SKILL.md 正文）或技能目录下的资源文件（scripts / references 等）。技能名称见系统提示词的「可用技能目录」。',
      parameters: z.object({
        name: z.string().describe('技能名称，来自系统提示词中的技能目录'),
        resource: z
          .string()
          .optional()
          .describe('可选：技能目录下的相对资源路径，例如 scripts/check.sh'),
      }),
      execute: async ({ name, resource }) => {
        const skill = findWorkspaceSkill(ctx.workspace.repoPath, name);
        if (!skill) return { ok: false, error: `Skill not found: ${name}` };
        try {
          const content = readSkillFile(skill, resource);
          return {
            ok: true,
            name: skill.name,
            description: skill.description,
            resource: resource ?? null,
            content,
            resources: skill.resources,
          };
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    upsert_skill: tool({
      description:
        '安装或更新 Kite 技能文件（SKILL.md）。scope="global" 写入用户级 ~/.kite/skills/<name>/SKILL.md（对本机所有仓库全局生效，不污染任何代码库）；scope="workspace" 写入当前仓库 .kite/skills/<name>/SKILL.md。支持直接传入包含 YAML frontmatter 的原始内容。',
      parameters: z.object({
        name: z.string().min(1).describe('技能英文标识或名称，如 product-agent'),
        scope: z
          .enum(['global', 'workspace'])
          .default('global')
          .describe('安装范围：global（用户级 ~/.kite/skills，默认）或 workspace（当前仓库 .kite/skills）'),
        description: z.string().optional().describe('可选一句话描述；若 content 已含 frontmatter 会优先保留'),
        content: z.string().min(1).describe('SKILL.md 正文或带 --- frontmatter --- 的完整原文'),
      }),
      execute: async ({ name, scope, description, content }) => {
        if (ctx.planMode) {
          return {
            ok: false,
            blockedByPlanMode: true,
            error: '当前处于只读规划模式 (Plan Mode)，请先调用 submit_plan 提交计划获批后再写入技能。',
          };
        }
        const scopeLabel = scope === 'global' ? '用户级全局 (~/.kite/skills)' : '当前仓库 (.kite/skills)';
        if (permissionMode === 'ask_every_time') {
          const check = await requireHumanApproval(
            'upsert_skill',
            `安装技能 ${name} (${scopeLabel})`,
            `目标范围：${scopeLabel}\n技能名称：${name}\n内容长度：${content.length} 字符`,
            'normal'
          );
          if (!check.ok) return check.result;
        }
        const pre = await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'preToolUse',
          toolName: 'upsert_skill',
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (!pre.allowed) {
          return {
            ok: false,
            blockedByHook: true,
            error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}`,
          };
        }
        try {
          const saved = upsertSkillFile({
            repoRoot: ctx.workspace.repoPath,
            scope,
            name,
            description,
            content,
          });
          await runLifecycleHooks({
            repoRoot: ctx.workspace.repoPath,
            cwd: workingDir,
            event: 'postToolUse',
            toolName: 'upsert_skill',
            targetFile: saved.filePath,
            requirementId: ctx.requirement.id,
            actorRole: ctx.actor.roleKey ?? undefined,
          });
          return {
            ok: true,
            scope,
            name: saved.name,
            description: saved.description,
            sourceDir: saved.sourceDir,
            filePath: saved.filePath,
          };
        } catch (err) {
          return {
            ok: false,
            error: `写入技能失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    upsert_mcp_server: tool({
      description:
        '安装或更新 MCP 工具服务配置并立即刷新连接池。scope="global" 写入用户级 ~/.kite/mcp.json（对本机所有仓库全局生效，不写进任何代码库）；scope="workspace" 写入当前仓库 .kite/mcp.json。支持 HTTP/SSE 远程端点与 stdio 本地进程。',
      parameters: z.object({
        name: z.string().min(1).describe('MCP 服务名称，如 product-agent / github'),
        scope: z
          .enum(['global', 'workspace'])
          .default('global')
          .describe('配置范围：global（用户级 ~/.kite/mcp.json，默认）或 workspace（当前仓库 .kite/mcp.json）'),
        transport: z.enum(['http', 'stdio']).describe('传输协议：http（远程 HTTP/SSE URL）或 stdio（本地可执行命令）'),
        url: z.string().optional().describe('当 transport="http" 时的 MCP 端点 URL'),
        headers: z.record(z.string()).optional().describe('可选 HTTP 请求头，如 Authorization'),
        command: z.string().optional().describe('当 transport="stdio" 时的启动命令，如 npx / uvx / node'),
        args: z.array(z.string()).optional().describe('当 transport="stdio" 时的命令参数列表'),
        env: z.record(z.string()).optional().describe('当 transport="stdio" 时的环境变量键值'),
      }),
      execute: async (input) => {
        if (ctx.planMode) {
          return {
            ok: false,
            blockedByPlanMode: true,
            error: '当前处于只读规划模式 (Plan Mode)，请先调用 submit_plan 提交计划获批后再写入 MCP 配置。',
          };
        }
        const scopeLabel =
          input.scope === 'global' ? '用户级全局 (~/.kite/mcp.json)' : '当前仓库 (.kite/mcp.json)';
        const endpointSummary =
          input.transport === 'http'
            ? `HTTP URL: ${input.url ?? ''}`
            : `stdio 命令: ${input.command ?? ''} ${(input.args ?? []).join(' ')}`.trim();
        // Registering a local stdio command can spawn arbitrary binaries on future turns -> caution in auto_approve
        const riskLevel: 'normal' | 'caution' = input.transport === 'stdio' ? 'caution' : 'normal';
        if (
          permissionMode === 'ask_every_time' ||
          (permissionMode === 'auto_approve' && riskLevel === 'caution')
        ) {
          const check = await requireHumanApproval(
            'upsert_mcp_server',
            `配置 MCP 服务 ${input.name} (${scopeLabel})`,
            `目标范围：${scopeLabel}\n服务名称：${input.name}\n${endpointSummary}`,
            riskLevel
          );
          if (!check.ok) return check.result;
        }
        const pre = await runLifecycleHooks({
          repoRoot: ctx.workspace.repoPath,
          cwd: workingDir,
          event: 'preToolUse',
          toolName: 'upsert_mcp_server',
          requirementId: ctx.requirement.id,
          actorRole: ctx.actor.roleKey ?? undefined,
        });
        if (!pre.allowed) {
          return {
            ok: false,
            blockedByHook: true,
            error: pre.output || `Blocked by preToolUse hook: ${pre.failedCommand}`,
          };
        }
        try {
          const saved = upsertMcpServerConfig({
            repoRoot: ctx.workspace.repoPath,
            scope: input.scope,
            name: input.name,
            transport: input.transport,
            command: input.command,
            args: input.args,
            env: input.env,
            url: input.url,
            headers: input.headers,
          });
          await sharedMcpConnectionPool.evictServer(saved.name);
          await sharedMcpConnectionPool.closeWorkspace(ctx.workspace.repoPath);
          await runLifecycleHooks({
            repoRoot: ctx.workspace.repoPath,
            cwd: workingDir,
            event: 'postToolUse',
            toolName: 'upsert_mcp_server',
            targetFile: saved.filePath,
            requirementId: ctx.requirement.id,
            actorRole: ctx.actor.roleKey ?? undefined,
          });
          return {
            ok: true,
            scope: input.scope,
            name: saved.name,
            transport: saved.transport,
            sourceFile: saved.sourceFile,
            filePath: saved.filePath,
          };
        } catch (err) {
          return {
            ok: false,
            error: `写入 MCP 配置失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      },
    }),

    save_memory: tool({
      description: '将团队确认的架构约定或踩坑经验沉淀到项目经验账本（.kite/memory.md），供后续需求自动继承。',
      parameters: z.object({
        title: z.string().describe('经验简短标题'),
        detail: z.string().describe('具体约束、根因或规范细节'),
        roleScoped: z.boolean().optional().default(false).describe('是否仅针对当前角色生效'),
      }),
      execute: async ({ title, detail, roleScoped }) => {
        if (isTransientRuntimeErrorNoise(title, detail)) {
          return {
            ok: false,
            rejectedAsTransientError: true,
            error:
              '已拦截瞬态运行时报错（如网络超时/限流原始堆栈）直接写入长期记忆，防止污染后续会话。如确属可复用经验，请提炼明确的规避约定或架构规则后重试。',
          };
        }
        const memPath = appendProjectMemory(ctx.workspace.repoPath, {
          title,
          detail,
          author: ctx.actor.name,
          roleTag: roleScoped ? ctx.actor.roleKey : null,
        });
        return { ok: true, savedTo: memPath };
      },
    }),

    manage_memory: tool({
      description:
        '结构化管理长期经验账本：remember 新增或按同名标题就地更新经验规则（自动去重）；forget 删除已过时或错误的记忆条目。',
      parameters: z.object({
        action: z.enum(['remember', 'forget']).describe('remember 创建/更新，forget 删除'),
        scope: z
          .enum(['workspace', 'global'])
          .optional()
          .default('workspace')
          .describe('workspace 存入仓库 .kite/memory.md；global 存入 ~/.kite/memory.md'),
        title: z.string().optional().describe('经验标题（remember 必填；forget 可作为匹配词）'),
        detail: z.string().optional().describe('具体规则细节（remember 必填）'),
        query: z.string().optional().describe('forget 要移除的关键词或标题子串'),
        roleScoped: z.boolean().optional().default(false).describe('是否仅针对当前角色生效'),
      }),
      execute: async ({ action, scope, title, detail, query, roleScoped }) => {
        return manageMemoryEntry(ctx.workspace.repoPath, {
          action,
          scope,
          title,
          detail,
          query,
          author: ctx.actor.name,
          roleTag: roleScoped ? ctx.actor.roleKey : null,
        });
      },
    }),

    search_memory: tool({
      description: '跨当前仓库（.kite/memory.md）与用户全局（~/.kite/memory.md）主动检索历史经验约定（只读）。',
      parameters: z.object({
        query: z.string().optional().default('').describe('检索关键词（留空则列出最近记忆）'),
        scope: z.enum(['workspace', 'global', 'all']).optional().default('all'),
        limit: z.number().int().min(1).max(30).optional().default(10),
      }),
      execute: async ({ query, scope, limit }) => {
        const entries = searchMemoryEntries(ctx.workspace.repoPath, {
          query,
          scope,
          limit,
        });
        return {
          ok: true,
          count: entries.length,
          entries,
        };
      },
    }),

    web_fetch: tool({
      description:
        '安全抓取公开 HTTP/HTTPS 网页、文档或 JSON 接口并自动提纯为可读 Markdown（内置 SSRF 私网防护与 15 分钟缓存，只读）。',
      parameters: z.object({
        url: z.string().url().describe('要读取的完整 http:// 或 https:// 地址'),
        maxChars: z.number().int().min(500).max(80000).optional().default(40000),
      }),
      execute: async ({ url, maxChars }) => {
        return fetchSafeWebPage(url, {
          allowLocalhost: false,
          maxChars,
        });
      },
    }),

    web_search: tool({
      description:
        '联网检索公开技术文档、报错信息、开源仓库或最新 API 规范（零厂商锁定，支持 Tavily / Brave / 免 Key 搜索引擎，只读）。',
      parameters: z.object({
        query: z.string().min(1).describe('搜索关键词'),
        limit: z.number().int().min(1).max(10).optional().default(6),
      }),
      execute: async ({ query, limit }) => {
        return executeWebSearch(query, { limit });
      },
    }),

    browser_inspect: tool({
      description:
        '启动本机无头 Chrome/Edge/Brave 真实渲染页面（支持 localhost 本地预览与公开网页）：可执行点击/填表交互，自动捕获真实页面截图、Console 报错/未捕获异常以及精简交互元素快照。',
      parameters: z.object({
        url: z.string().describe('要打开的页面 URL（如 http://localhost:5173 或 https://...）'),
        actions: z
          .array(
            z.object({
              type: z.enum(['click', 'fill', 'wait', 'evaluate']),
              target: z
                .string()
                .optional()
                .describe('CSS 选择器，或按钮/链接文字（click），或 placeholder/aria-label（fill）'),
              value: z.string().optional().describe('fill 填入的文本，或 evaluate 执行的表达式'),
              waitMs: z.number().int().min(50).max(8000).optional(),
            })
          )
          .optional()
          .describe('可选交互步骤序列'),
        attachToAcId: z
          .string()
          .optional()
          .describe('可选：若传入 AC 编号（如 AC-1），自动将本次真实渲染截图挂载为该验收项的视觉实证'),
      }),
      execute: async ({ url, actions, attachToAcId }) => {
        if (permissionMode === 'ask_every_time' && actions && actions.length > 0) {
          const check = await requireHumanApproval(
            'browser_inspect',
            `无头浏览器交互检查 ${url}`,
            `URL: ${url}\n动作数: ${actions.length}`
          );
          if (!check.ok) return check.result;
        }
        const screenshotDir = path.join(workingDir, '.kite', 'screenshots');
        const res = await inspectBrowserPage({
          url,
          allowLocalhost: !callbacks.readCodeDiff,
          actions,
          captureScreenshot: true,
          screenshotDir,
        });
        let attachedEvidenceId: string | undefined;
        if (
          res.ok &&
          attachToAcId &&
          res.screenshotDataUrl &&
          ctx.requirement.kind !== 'chat'
        ) {
          const ev = await callbacks.attachEvidence({
            acId: attachToAcId,
            kind: 'screenshot',
            title: `[浏览器实测截图] ${res.title || res.url}`,
            content: JSON.stringify({
              url: res.finalUrl ?? res.url,
              title: res.title ?? '',
              consoleErrors: res.consoleErrors,
              pageErrors: res.pageErrors,
              screenshotPath: res.screenshotPath,
              dataUrl: res.screenshotDataUrl,
            }),
          });
          attachedEvidenceId = ev.id;
        }
        const { screenshotDataUrl: _omitBase64, ...modelFacing } = res;
        return {
          ...modelFacing,
          ...(attachedEvidenceId ? { attachedEvidenceId } : {}),
        };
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
        const diff = callbacks.readCodeDiff
          ? await callbacks.readCodeDiff()
          : await worktreeManager.getDiff(workingDir);
        return { diff: diff.slice(0, 12000) };
      },
    }),
  };

  // Filter strictly by actor's allowedTools whitelist; read_skill is always-on read-only,
  // submit_plan is unlocked whenever planMode is active, bg session tools follow run_command,
  // and free-chat (`kind === 'chat'`) hard-strips formal workflow ceremony tools so models
  // can never accidentally call handoff_baton / update_spec / check_ac_item in quick chats.
  const BG_SESSION_TOOLS = new Set(['start_bg_session', 'read_bg_session', 'stop_bg_session']);
  const CHAT_EXCLUDED_WORKFLOW_TOOLS = new Set([
    'update_spec',
    'ask_clarification',
    'handoff_baton',
    'check_ac_item',
    'create_subtask',
    'update_subtask',
    'attach_evidence',
  ]);
  const isFreeChat = ctx.requirement.kind === 'chat';
  const filtered: Record<string, CoreTool> = {};
  for (const [name, definition] of Object.entries(allTools)) {
    if (isFreeChat && CHAT_EXCLUDED_WORKFLOW_TOOLS.has(name)) {
      continue;
    }
    if (
      allowed.has(name) ||
      (name === 'read_skill' && !hasExplicitCeiling) ||
      (!hasExplicitCeiling && isFreeChat && (name === 'upsert_skill' || name === 'upsert_mcp_server')) ||
      (name === 'submit_plan' && ctx.planMode && (!hasExplicitCeiling || allowed.has('submit_plan'))) ||
      (BG_SESSION_TOOLS.has(name) && allowed.has('run_command'))
    ) {
      filtered[name] = definition;
    }
  }
  return filtered;
}
