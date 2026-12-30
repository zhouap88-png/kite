import { createHash } from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

export type RunTraceEvent =
  | { type: 'run_start'; requirementId: string; actorId: string; model?: string; ts: number }
  | { type: 'tool_call'; callId: string; toolName: string; args: unknown; ts: number }
  | { type: 'tool_result'; callId: string; toolName: string; ok: boolean; summary: string; ts: number }
  | { type: 'steer_injected'; content: string; ts: number }
  | { type: 'budget_graceful_stop'; reason: string; stepsUsed: number; tokensUsed: number; ts: number }
  | {
      type: 'run_end';
      status: 'completed' | 'interrupted' | 'failed';
      reason?: string;
      partialText?: string;
      inputTokens?: number;
      outputTokens?: number;
      costUsd?: number;
      ts: number;
    };

function projectKey(repoRoot: string): string {
  let root = path.resolve(repoRoot);
  try {
    root = fs.realpathSync.native(root);
  } catch {
    // Return a stable candidate even when the workspace is no longer available.
  }
  return createHash('sha256').update(root).digest('hex').slice(0, 32);
}

export function getRunTracePath(repoRoot: string, runId: string): string {
  const safeId = runId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(os.homedir(), '.relay-space', 'run-traces', projectKey(repoRoot), safeId + '.jsonl');
}

// Free chat can run before any worktree or Git exclude rules exist. Never fall back
// to writing the checkout. If the profile is redirected, skip this optional log.
function safeDirectory(repoRoot: string, file: string, create: boolean): boolean {
  const home = os.homedir();
  if (!path.isAbsolute(home)) return false;
  const workspace = fs.realpathSync.native(repoRoot);
  let dir = fs.realpathSync.native(home);
  for (const part of path.relative(home, path.dirname(file)).split(path.sep)) {
    if (!part || part === '..') return false;
    dir = path.join(dir, part);
    const rel = path.relative(workspace, dir);
    if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) return false;
    if (create) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat?.isDirectory() || stat.isSymbolicLink()) return false;
  }
  return true;
}

function regularFile(file: string): boolean {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return !!stat?.isFile() && stat.nlink === 1;
}

export function appendRunTraceEvent(repoRoot: string, runId: string, event: RunTraceEvent): string {
  const file = getRunTracePath(repoRoot, runId);
  try {
    if (!safeDirectory(repoRoot, file, true)) return file;
    const existing = fs.lstatSync(file, { throwIfNoEntry: false });
    if (existing && (!existing.isFile() || existing.nlink !== 1)) return file;
    const { O_WRONLY, O_APPEND, O_CREAT, O_NOFOLLOW } = fs.constants;
    const fd = fs.openSync(file, O_WRONLY | O_APPEND | O_CREAT | (O_NOFOLLOW ?? 0), 0o600);
    try {
      const stat = fs.fstatSync(fd);
      if (stat.isFile() && stat.nlink === 1) fs.writeFileSync(fd, JSON.stringify(event) + '\n');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // The run can continue without a checkpoint on read-only systems.
  }
  return file;
}

export function loadRunTrace(repoRoot: string, runId: string): RunTraceEvent[] {
  try {
    let file = getRunTracePath(repoRoot, runId);
    if (!safeDirectory(repoRoot, file, false) || !fs.existsSync(file)) {
      // Resume a known pre-upgrade run, without migrating or changing the user's files.
      const legacy = path.join(repoRoot, '.kite', 'traces');
      if (!fs.lstatSync(path.dirname(legacy)).isDirectory() || !fs.lstatSync(legacy).isDirectory()) return [];
      file = path.join(legacy, path.basename(file));
    }
    if (!regularFile(file)) return [];
    const events = fs
      .readFileSync(file, 'utf-8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RunTraceEvent);
    // Legacy files may have been edited by hand. Only feed usable rows to resume.
    return events.filter((event) => {
      if (!event || typeof event.type !== 'string') return false;
      if (event.type === 'tool_call') return typeof event.toolName === 'string';
      if (event.type === 'run_end') {
        return (event.partialText === undefined || typeof event.partialText === 'string') &&
          (event.reason === undefined || typeof event.reason === 'string');
      }
      return true;
    });
  } catch {
    return [];
  }
}

/**
 * Reconstructs a compact, high-signal checkpoint prompt from a previous interrupted/budget-stopped
 * JSONL trace so an Agent can resume from step N without repeating completed file reads/edits.
 */
export function buildResumeContextFromTrace(repoRoot: string, runId: string): string {
  const events = loadRunTrace(repoRoot, runId);
  if (events.length === 0) return '';

  const toolSteps: string[] = [];
  const touchedFiles = new Set<string>();
  let partialText = '';
  let stopReason = '';

  for (const ev of events) {
    if (ev.type === 'tool_call') {
      const argsObj = ev.args && typeof ev.args === 'object' ? (ev.args as Record<string, unknown>) : {};
      const fp = typeof argsObj.filePath === 'string' ? argsObj.filePath : '';
      if (fp && (ev.toolName === 'write_file' || ev.toolName === 'edit_file')) {
        touchedFiles.add(fp);
      }
      toolSteps.push(`- ${ev.toolName}${fp ? `(${fp})` : ''}`);
    } else if (ev.type === 'budget_graceful_stop') {
      stopReason = `${ev.reason} (steps=${ev.stepsUsed}, tokens=${ev.tokensUsed})`;
    } else if (ev.type === 'run_end') {
      if (ev.reason) stopReason = ev.reason;
      if (ev.partialText) partialText = ev.partialText;
    }
  }

  return [
    `## 断点续跑上下文 (Resumed from Trace \`${runId}\`)`,
    stopReason ? `- 上次暂停原因: ${stopReason}` : '',
    touchedFiles.size > 0 ? `- 已修改文件: ${Array.from(touchedFiles).join(', ')}` : '',
    toolSteps.length > 0 ? `- 已执行步骤 (${toolSteps.length}):\n${toolSteps.slice(-15).join('\n')}` : '',
    partialText ? `- 上次阶段性进展摘要:\n${partialText.slice(-1500)}` : '',
    '请直接基于上述已完成进度继续推进剩余工作，避免重复已完成的文件改写。',
  ]
    .filter(Boolean)
    .join('\n');
}
