import fs from 'node:fs';
import path from 'node:path';
import { readProjectConfig } from './project-config.js';
import { execInSeatbeltSandbox } from './seatbelt-sandbox.js';

export type LifecycleHookEvent = 'preToolUse' | 'postToolUse' | 'preHandoff';

export interface HookRule {
  matcher?: string;
  command: string;
  timeoutMs?: number;
}

export interface WorkspaceHooksConfig {
  preToolUse?: HookRule[];
  postToolUse?: HookRule[];
  preHandoff?: HookRule[];
}

export interface HookRunResult {
  allowed: boolean;
  ranCount: number;
  failedCommand?: string;
  output: string;
}

export function loadWorkspaceHooks(repoRoot: string): WorkspaceHooksConfig {
  const hookPath = path.join(repoRoot, '.kite', 'hooks.json');
  if (!fs.existsSync(hookPath)) return {};
  try {
    const parsed = JSON.parse(readProjectConfig(hookPath)) as WorkspaceHooksConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function matchesTool(matcher: string | undefined, toolName: string | undefined): boolean {
  if (!matcher || matcher === '*') return true;
  if (!toolName) return false;
  try {
    return new RegExp(`^(?:${matcher})$`).test(toolName);
  } catch {
    return matcher.split('|').map((s) => s.trim()).includes(toolName);
  }
}

/**
 * Executes deterministic workspace lifecycle hooks defined in `.kite/hooks.json`.
 * For `preToolUse` and `preHandoff`, any non-zero exit code blocks the operation.
 */
export async function runLifecycleHooks(params: {
  repoRoot: string;
  cwd: string;
  event: LifecycleHookEvent;
  toolName?: string;
  targetFile?: string;
  requirementId?: string;
  actorRole?: string;
}): Promise<HookRunResult> {
  const cfg = loadWorkspaceHooks(params.repoRoot);
  const list = cfg[params.event] ?? [];
  if (!Array.isArray(list) || list.length === 0) {
    return { allowed: true, ranCount: 0, output: '' };
  }

  const outputs: string[] = [];
  let ranCount = 0;

  for (const rule of list) {
    if (!rule || typeof rule.command !== 'string' || !rule.command.trim()) continue;
    if (!matchesTool(rule.matcher, params.toolName)) continue;

    ranCount += 1;
    const res = await execInSeatbeltSandbox(rule.command, {
      cwd: params.cwd,
      timeoutMs: rule.timeoutMs ?? 30_000,
      env: {
        KITE_HOOK_EVENT: params.event,
        KITE_TOOL_NAME: params.toolName ?? '',
        KITE_TARGET_FILE: params.targetFile ?? '',
        KITE_REQUIREMENT_ID: params.requirementId ?? '',
        KITE_ACTOR_ROLE: params.actorRole ?? '',
      },
    });
    const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
    if (combined) outputs.push(combined);

    if (!res.ok && (params.event === 'preToolUse' || params.event === 'preHandoff')) {
      return {
        allowed: false,
        ranCount,
        failedCommand: rule.command,
        output: outputs.join('\n').slice(0, 4000),
      };
    }
  }

  return {
    allowed: true,
    ranCount,
    output: outputs.join('\n').slice(0, 4000),
  };
}
