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

export function getRunTracePath(repoRoot: string, runId: string): string {
  const safeId = runId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(repoRoot, '.kite', 'traces', `${safeId}.jsonl`);
}

export function appendRunTraceEvent(repoRoot: string, runId: string, event: RunTraceEvent): string {
  const filePath = getRunTracePath(repoRoot, runId);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, 'utf-8');
  } catch {
    // non-fatal if repoRoot is read-only
  }
  return filePath;
}

export function loadRunTrace(repoRoot: string, runId: string): RunTraceEvent[] {
  const filePath = getRunTracePath(repoRoot, runId);
  if (!fs.existsSync(filePath)) return [];
  try {
    return fs
      .readFileSync(filePath, 'utf-8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RunTraceEvent);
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
