import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposingEvent } from '../utils/ime';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquarePlus,
  Search,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildSyntheticUnifiedDiff,
  computeTextDiffStats,
  formatDiffLineRangeRef,
  type Actor,
  type AgentRun,
  type Message,
  type ToolTracePayload,
} from '@relay-space/core/shared';
import { StructuredDiffViewer } from './StructuredDiffViewer';
import { RoleAvatarBadge } from './SFIcons';

export function formatRunTelemetrySummary(runs: AgentRun[]): string | null {
  if (!runs || runs.length === 0) return null;
  const totalTokens = runs.reduce(
    (sum, r) => sum + (r.inputTokens || 0) + (r.outputTokens || 0),
    0
  );
  const totalCost = runs.reduce((sum, r) => sum + (r.costUsd || 0), 0);
  if (totalTokens <= 0 && totalCost <= 0) return null;
  const tokLabel =
    totalTokens >= 1_000_000
      ? `${(totalTokens / 1_000_000).toFixed(2)}M`
      : totalTokens >= 1000
        ? `${(totalTokens / 1000).toFixed(1)}k`
        : `${totalTokens}`;
  const costLabel =
    totalCost > 0
      ? totalCost >= 0.1
        ? `$${totalCost.toFixed(3)}`
        : `$${totalCost.toFixed(4)}`
      : null;
  return costLabel ? `${tokLabel} tok · ${costLabel}` : `${tokLabel} tok`;
}

export interface InFlightToolCall {
  callId: string;
  actorId: string;
  toolName: string;
  args: Record<string, unknown>;
  startedAt: number;
}

export interface AgentTraceCardProps {
  messages: Message[];
  actor?: Actor;
  workspaceId?: string | null;
  requirementId?: string | null;
  inFlightStep?: InFlightToolCall | null;
  showActorHeader?: boolean;
  isChatMode?: boolean;
  onQuoteFileRef?: (ref: string) => void;
}

type TraceStepKind = 'file_mutation' | 'file_read' | 'command' | 'search' | 'directory' | 'other';

export interface NormalizedTraceStep {
  id: string;
  kind: TraceStepKind;
  actionVerb:
    | 'Edited'
    | 'Created'
    | 'Updated'
    | 'Deleted'
    | 'Read'
    | 'Ran'
    | 'Searched'
    | 'Listed'
    | 'Globbed'
    | 'Fetched'
    | 'Inspected'
    | 'Called';
  toolName: string;
  hasError: boolean;
  filePath?: string;
  basename?: string;
  parentHint?: string;
  addedLines?: number;
  removedLines?: number;
  isNewFile?: boolean;
  syntheticDiff?: string;
  inlineFileContent?: string;
  highlightRange?: { start: number; end: number };
  subjectText?: string;
  metaText?: string;
  commandDetail?: {
    fullCommand: string;
    stdout: string;
    stderr: string;
    errorText: string;
    exitCode: number | null;
  };
  searchMatches?: Array<{ file: string; line: number; content: string }>;
  dirEntries?: string[];
  fallbackText?: string;
}

export function splitPathParts(rawPath: string): { basename: string; parentHint: string } {
  const clean = rawPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const segs = clean.split('/').filter(Boolean);
  const basename = segs[segs.length - 1] || clean;
  const parentHint = segs.length >= 2 ? segs.slice(-2, -1)[0]! : '';
  return { basename, parentHint };
}

/**
 * Parses a file reference token (from Markdown links, inline code spans, or handoff artifacts)
 * such as `file:///Users/.../packages/core/src/tools.ts#L10-L25`, `src/App.tsx:120`, or `docs/ROADMAP.md`.
 */
export function parseFileReferenceToken(raw: string): {
  filePath: string;
  basename: string;
  highlightRange?: { start: number; end: number };
} | null {
  let text = raw.trim().replace(/^@/, '');
  if (!text || (/\s/.test(text) && !/^[a-z]:[\\/]/i.test(text))) return null;
  if (/^(https?:|mailto:|data:|javascript:)/i.test(text)) return null;

  if (text.startsWith('file://')) {
    try {
      const url = new URL(text);
      if (url.hostname) return null;
      text = decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:\/)/i, '') + (url.hash || '');
    } catch {
      text = text.replace(/^file:\/\//i, '');
    }
  }

  let startLine: number | undefined;
  let endLine: number | undefined;

  const hashMatch = text.match(/^(.*?)#L(\d+)(?:-L?(\d+))?$/i);
  if (hashMatch) {
    text = hashMatch[1]!;
    startLine = Number(hashMatch[2]);
    endLine = hashMatch[3] ? Number(hashMatch[3]) : startLine;
  } else {
    const colonMatch = text.match(/^(.*?):(\d+)(?:-(\d+))?(?::\d+)?$/);
    if (colonMatch) {
      text = colonMatch[1]!;
      startLine = Number(colonMatch[2]);
      endLine = colonMatch[3] ? Number(colonMatch[3]) : startLine;
    }
  }

  const cleanedPath = text.replace(/^[./]+/, (m) => (m === './' ? '' : m));
  if (!cleanedPath) return null;

  // Must either contain a known code/doc extension or known repo filename
  const hasKnownExt =
    /\.(ts|tsx|js|jsx|mjs|cjs|json|md|mdx|css|scss|html|vue|svelte|py|go|rs|java|kt|swift|c|cc|cpp|h|sql|yml|yaml|toml|sh|zsh|env|lock|txt)$/i.test(
      cleanedPath
    ) || /(?:^|\/)(?:Dockerfile|Makefile|SKILL\.md)$/i.test(cleanedPath);

  if (!hasKnownExt) return null;

  const { basename } = splitPathParts(cleanedPath);
  return {
    filePath: cleanedPath,
    basename,
    ...(startLine && Number.isFinite(startLine)
      ? {
          highlightRange: {
            start: Math.max(1, startLine),
            end: Math.max(startLine, endLine ?? startLine),
          },
        }
      : {}),
  };
}

function stripCommandBoilerplate(cmd: string): string {
  let cleaned = cmd.trim().replace(/\s+/g, ' ');
  cleaned = cleaned.replace(/^cd\s+(?:"\$\(pwd\)"|'[^']+'|"[^"]+"|\S+)\s*&&\s*/i, '');
  return cleaned;
}

function isErrorPayload(payload: ToolTracePayload | null): boolean {
  if (!payload) return false;
  if (payload.isError) return true;
  if (payload.result && typeof payload.result === 'object') {
    const r = payload.result as Record<string, unknown>;
    if (r.ok === false) return true;
    if (typeof r.exitCode === 'number' && r.exitCode !== 0) return true;
    if (typeof r.error === 'string' && r.error.trim().length > 0 && r.ok !== true) return true;
  }
  return false;
}

export function describeInFlightCall(step: {
  toolName: string;
  args: Record<string, unknown>;
}): { verb: string; target: string } {
  const lower = step.toolName.toLowerCase();
  const a = step.args || {};
  if (lower === 'edit_file' || lower.includes('edit')) {
    const p = String(a.filePath ?? a.path ?? '');
    return { verb: 'Editing', target: p ? splitPathParts(p).basename : step.toolName };
  }
  if (lower === 'write_file') {
    const p = String(a.filePath ?? a.path ?? '');
    return { verb: 'Writing', target: p ? splitPathParts(p).basename : step.toolName };
  }
  if (lower === 'upsert_skill' || lower === 'upsert_mcp_server') {
    return { verb: 'Updating', target: String(a.name ?? step.toolName) };
  }
  if (lower === 'read_file' || lower === 'read_skill') {
    const p = String(a.filePath ?? a.path ?? a.name ?? '');
    return { verb: 'Reading', target: p ? splitPathParts(p).basename : step.toolName };
  }
  if (lower === 'run_command' || lower === 'start_bg_session') {
    const cmd = stripCommandBoilerplate(String(a.command ?? a.cmd ?? ''));
    return { verb: 'Running', target: cmd.length > 56 ? `${cmd.slice(0, 56)}…` : cmd || step.toolName };
  }
  if (lower === 'glob_files') {
    return { verb: 'Globbing', target: String(a.pattern ?? '*') };
  }
  if (lower === 'web_fetch') {
    return { verb: 'Fetching', target: String(a.url ?? step.toolName).slice(0, 52) };
  }
  if (lower === 'web_search') {
    return { verb: 'Searching Web', target: `"${String(a.query ?? '').slice(0, 40)}"` };
  }
  if (lower === 'browser_inspect') {
    return { verb: 'Inspecting Page', target: String(a.url ?? step.toolName).slice(0, 48) };
  }
  if (lower === 'manage_memory' || lower === 'save_memory') {
    return { verb: 'Updating Memory', target: String(a.title ?? a.query ?? 'memory').slice(0, 36) };
  }
  if (lower === 'search_memory') {
    return { verb: 'Searching Memory', target: String(a.query || 'all').slice(0, 36) };
  }
  if (lower === 'grep_search' || lower === 'tool_search') {
    const q = String(a.query ?? a.pattern ?? '');
    return { verb: 'Searching', target: q ? `"${q.slice(0, 40)}"` : step.toolName };
  }
  if (lower === 'list_dir') {
    return { verb: 'Listing', target: String(a.subdir ?? a.dirPath ?? '.') };
  }
  return { verb: 'Calling', target: step.toolName };
}

export const InFlightToolRow: React.FC<{
  step: InFlightToolCall;
  compact?: boolean;
}> = ({ step, compact = false }) => {
  const [elapsedSec, setElapsedSec] = useState<number>(() =>
    Math.max(0, (Date.now() - step.startedAt) / 1000)
  );

  useEffect(() => {
    setElapsedSec(Math.max(0, (Date.now() - step.startedAt) / 1000));
    const timer = setInterval(() => {
      setElapsedSec(Math.max(0, (Date.now() - step.startedAt) / 1000));
    }, 200);
    return () => clearInterval(timer);
  }, [step.callId, step.startedAt]);

  const { verb, target } = describeInFlightCall(step);

  return (
    <div
      data-testid="inflight-tool-row"
      className={`flex min-w-0 items-center gap-2 text-[12.5px] ${
        compact ? 'py-1 pr-2' : 'my-2 pl-11 py-1'
      }`}
    >
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" strokeWidth={2} />
      <span className="shrink-0 font-medium text-zinc-600">{verb}</span>
      <span className="min-w-0 truncate font-mono text-[12px] text-zinc-800">{target}</span>
      <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-400">
        {elapsedSec.toFixed(1)}s
      </span>
    </div>
  );
};

export function normalizeTraceStep(msg: Message): NormalizedTraceStep {
  const payload = (msg.payload ?? null) as ToolTracePayload | null;
  const toolName = (payload?.toolName ?? msg.content ?? 'tool').trim();
  const lower = toolName.toLowerCase();
  const args =
    payload?.args && typeof payload.args === 'object'
      ? (payload.args as Record<string, unknown>)
      : {};
  const result =
    payload?.result && typeof payload.result === 'object'
      ? (payload.result as Record<string, unknown>)
      : {};
  const hasError = isErrorPayload(payload);

  // 1) File Mutations: edit_file / write_file / upsert_skill / upsert_mcp_server / ACP file edits
  if (
    lower === 'edit_file' ||
    lower === 'write_file' ||
    lower === 'upsert_skill' ||
    lower === 'upsert_mcp_server' ||
    ((lower.includes('edit') || lower.includes('write')) &&
      typeof (args.filePath ?? args.path ?? result.filePath) === 'string')
  ) {
    if (lower === 'upsert_skill') {
      const skillName = String(args.name ?? result.name ?? 'skill').trim();
      const scope = args.scope === 'workspace' ? '.kite' : '~/.kite';
      const filePath = String(result.filePath ?? `${scope}/skills/${skillName}/SKILL.md`);
      const markdown = String(args.markdown ?? args.content ?? '');
      const stats = computeTextDiffStats('', markdown);
      const { basename, parentHint } = splitPathParts(filePath);
      return {
        id: msg.id,
        kind: 'file_mutation',
        actionVerb: 'Updated',
        toolName,
        hasError,
        filePath,
        basename,
        parentHint,
        addedLines: typeof result.addedLines === 'number' ? result.addedLines : stats.addedLines,
        removedLines: typeof result.removedLines === 'number' ? result.removedLines : 0,
        isNewFile: true,
        syntheticDiff: markdown
          ? buildSyntheticUnifiedDiff({
              filePath,
              isNewFile: true,
              edits: [{ target: '', replacement: markdown, startLine: 1 }],
            })
          : undefined,
      };
    }

    if (lower === 'upsert_mcp_server') {
      const isDelete = args.action === 'delete';
      const scope = args.scope === 'workspace' ? '.kite/mcp.json' : '~/.kite/mcp.json';
      const filePath = String(result.sourceFile ?? scope);
      const { basename, parentHint } = splitPathParts(filePath);
      const snippet = JSON.stringify(args, null, 2);
      const stats = computeTextDiffStats('', snippet);
      return {
        id: msg.id,
        kind: 'file_mutation',
        actionVerb: isDelete ? 'Deleted' : 'Updated',
        toolName,
        hasError,
        filePath,
        basename,
        parentHint,
        addedLines: isDelete ? 0 : stats.addedLines,
        removedLines: isDelete ? 1 : 0,
        syntheticDiff: !isDelete
          ? buildSyntheticUnifiedDiff({
              filePath,
              isNewFile: false,
              edits: [{ target: '', replacement: snippet, startLine: 1 }],
            })
          : undefined,
      };
    }

    const filePath = String(args.filePath ?? args.path ?? result.filePath ?? '').trim();
    const { basename, parentHint } = splitPathParts(filePath);

    if (
      lower === 'write_file' ||
      (!args.edits && typeof args.content === 'string' && args.target === undefined)
    ) {
      const content = typeof args.content === 'string' ? args.content : '';
      const isNewFile = typeof result.isNewFile === 'boolean' ? result.isNewFile : true;
      const fallbackStats = computeTextDiffStats('', content);
      const addedLines =
        typeof result.addedLines === 'number' ? result.addedLines : fallbackStats.addedLines;
      const removedLines =
        typeof result.removedLines === 'number' ? result.removedLines : fallbackStats.removedLines;
      return {
        id: msg.id,
        kind: 'file_mutation',
        actionVerb: isNewFile ? 'Created' : 'Edited',
        toolName,
        hasError,
        filePath,
        basename,
        parentHint,
        isNewFile,
        addedLines,
        removedLines,
        inlineFileContent: content || undefined,
        syntheticDiff: content
          ? buildSyntheticUnifiedDiff({
              filePath,
              isNewFile,
              edits: [{ target: '', replacement: content, startLine: 1 }],
            })
          : undefined,
      };
    }

    // edit_file (single target/replacement or multi-block edits[])
    const rawEdits = Array.isArray(args.edits)
      ? (args.edits as Array<{ target?: unknown; replacement?: unknown }>)
      : typeof args.target === 'string' || typeof args.replacement === 'string'
        ? [{ target: args.target, replacement: args.replacement }]
        : [];
    const hunkStarts = Array.isArray(result.hunkStartLines)
      ? (result.hunkStartLines as number[])
      : [];
    const normalizedEdits = rawEdits.map((e, idx) => ({
      target: String(e?.target ?? ''),
      replacement: String(e?.replacement ?? ''),
      startLine: typeof hunkStarts[idx] === 'number' ? hunkStarts[idx] : 1,
    }));

    let addedLines = typeof result.addedLines === 'number' ? result.addedLines : 0;
    let removedLines = typeof result.removedLines === 'number' ? result.removedLines : 0;
    if (
      typeof result.addedLines !== 'number' &&
      typeof result.removedLines !== 'number' &&
      normalizedEdits.length > 0
    ) {
      for (const item of normalizedEdits) {
        const delta = computeTextDiffStats(item.target, item.replacement);
        addedLines += delta.addedLines;
        removedLines += delta.removedLines;
      }
    }

    const syntheticDiff =
      normalizedEdits.length > 0
        ? buildSyntheticUnifiedDiff({
            filePath,
            isNewFile: false,
            edits: normalizedEdits,
          })
        : undefined;

    return {
      id: msg.id,
      kind: 'file_mutation',
      actionVerb: 'Edited',
      toolName,
      hasError,
      filePath,
      basename,
      parentHint,
      addedLines,
      removedLines,
      highlightRange:
        hunkStarts.length > 0 ? { start: hunkStarts[0]!, end: hunkStarts[0]! + 15 } : undefined,
      syntheticDiff: syntheticDiff || undefined,
    };
  }

  // 2) File Reads: read_file / read_skill
  if (
    lower === 'read_file' ||
    lower === 'read_skill' ||
    (lower.includes('read') && typeof (args.filePath ?? args.path ?? result.filePath) === 'string')
  ) {
    const rawPath = String(
      args.filePath ??
        args.path ??
        result.filePath ??
        (args.name ? `${String(args.name)}/${String(args.resource ?? 'SKILL.md')}` : '')
    ).trim();
    const { basename, parentHint } = splitPathParts(rawPath || toolName);
    const startLine =
      typeof result.startLine === 'number'
        ? result.startLine
        : typeof args.startLine === 'number'
          ? args.startLine
          : undefined;
    const endLine =
      typeof result.endLine === 'number'
        ? result.endLine
        : typeof args.endLine === 'number'
          ? args.endLine
          : undefined;
    const rangeLabel =
      startLine && endLine ? `L${startLine}-${endLine}` : startLine ? `L${startLine}` : undefined;
    return {
      id: msg.id,
      kind: 'file_read',
      actionVerb: 'Read',
      toolName,
      hasError,
      filePath: lower === 'read_skill' ? undefined : rawPath || undefined,
      basename,
      parentHint,
      metaText: rangeLabel,
      inlineFileContent: typeof result.content === 'string' ? result.content : undefined,
      highlightRange:
        startLine !== undefined ? { start: startLine, end: endLine ?? startLine } : undefined,
    };
  }

  // 3) Shell / Background Commands
  if (
    lower === 'run_command' ||
    lower === 'start_bg_session' ||
    lower === 'read_bg_session' ||
    lower === 'stop_bg_session' ||
    lower.includes('bash') ||
    lower.includes('shell') ||
    lower.includes('terminal')
  ) {
    const fullCommand = String(args.command ?? args.cmd ?? args.sessionId ?? toolName).trim();
    const stripped = stripCommandBoilerplate(fullCommand);
    const exitCode = typeof result.exitCode === 'number' ? result.exitCode : null;
    const stdout = String(result.stdout ?? result.output ?? '');
    const stderr = String(result.stderr ?? '');
    const errorText = typeof result.error === 'string' ? result.error : '';
    return {
      id: msg.id,
      kind: 'command',
      actionVerb: 'Ran',
      toolName,
      hasError,
      subjectText: stripped.length > 64 ? `${stripped.slice(0, 64)}…` : stripped,
      metaText:
        exitCode !== null
          ? `Exited with code ${exitCode}`
          : lower === 'run_command' ? '无退出码' : undefined,
      commandDetail: {
        fullCommand,
        stdout,
        stderr,
        errorText,
        exitCode,
      },
    };
  }

  // 4) Search: grep_search / tool_search
  if (
    lower === 'grep_search' ||
    lower === 'tool_search' ||
    lower.includes('search') ||
    lower.includes('grep')
  ) {
    const q = String(args.query ?? args.pattern ?? '').trim();
    const rawMatches = Array.isArray(result.matches) ? result.matches : [];
    const searchMatches = rawMatches
      .slice(0, 30)
      .map((m) => {
        const rec = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
        return {
          file: String(rec.file ?? rec.filePath ?? ''),
          line: typeof rec.line === 'number' ? rec.line : 1,
          content: String(rec.content ?? rec.text ?? '').trim(),
        };
      })
      .filter((m) => m.file);
    const matchCount =
      typeof result.matchCount === 'number'
        ? result.matchCount
        : Array.isArray(result.tools)
          ? result.tools.length
          : searchMatches.length;
    return {
      id: msg.id,
      kind: 'search',
      actionVerb: 'Searched',
      toolName,
      hasError,
      subjectText: q ? `"${q.length > 44 ? `${q.slice(0, 44)}…` : q}"` : toolName,
      metaText: `${matchCount} matches`,
      searchMatches: searchMatches.length > 0 ? searchMatches : undefined,
      fallbackText:
        searchMatches.length === 0 && Object.keys(result).length > 0
          ? formatCleanObjectText(result)
          : undefined,
    };
  }

  // 5) Directory listing: list_dir
  if (lower === 'list_dir') {
    const dir = String(args.subdir ?? args.dirPath ?? args.path ?? '.').trim() || '.';
    const entries = Array.isArray(result.entries)
      ? (result.entries as unknown[]).map((e) =>
          typeof e === 'string'
            ? e
            : e && typeof e === 'object'
              ? `${String((e as { name?: unknown }).name ?? '')}${
                  (e as { type?: unknown }).type === 'dir' ? '/' : ''
                }`
              : String(e)
        )
      : undefined;
    return {
      id: msg.id,
      kind: 'directory',
      actionVerb: 'Listed',
      toolName,
      hasError,
      subjectText: dir,
      metaText: entries ? `${entries.length} items` : undefined,
      dirEntries: entries,
    };
  }

  // 5b) Glob / Web Fetch / Browser Inspect / Structured Memory
  if (lower === 'glob_files') {
    const pattern = String(args.pattern ?? '*');
    const files = Array.isArray(result.files) ? (result.files as unknown[]).map(String) : [];
    return {
      id: msg.id,
      kind: 'directory',
      actionVerb: 'Globbed',
      toolName,
      hasError,
      subjectText: pattern,
      metaText: `${files.length} files`,
      dirEntries: files.slice(0, 60),
    };
  }

  if (lower === 'web_fetch' || lower === 'browser_inspect') {
    const urlStr = String(result.finalUrl ?? args.url ?? toolName);
    const consoleErrCount = Array.isArray(result.consoleErrors) ? result.consoleErrors.length : 0;
    const pageErrCount = Array.isArray(result.pageErrors) ? result.pageErrors.length : 0;
    const verb = lower === 'browser_inspect' ? 'Inspected' : 'Fetched';
    const meta =
      lower === 'browser_inspect'
        ? consoleErrCount + pageErrCount > 0
          ? `${consoleErrCount + pageErrCount} errors`
          : '0 errors · screenshot'
        : typeof result.status === 'number'
          ? `HTTP ${result.status}`
          : undefined;
    return {
      id: msg.id,
      kind: 'other',
      actionVerb: verb,
      toolName,
      hasError,
      subjectText: urlStr.length > 56 ? `${urlStr.slice(0, 56)}…` : urlStr,
      metaText: meta,
      fallbackText: formatCleanObjectText(result),
    };
  }

  // 6) Fallback for MCP / AC / git_diff / custom tools
  const firstArg = Object.values(args).find(
    (v) => typeof v === 'string' && v.trim().length > 0
  ) as string | undefined;
  return {
    id: msg.id,
    kind: 'other',
    actionVerb: 'Called',
    toolName,
    hasError,
    subjectText: firstArg
      ? `${toolName} (${firstArg.length > 42 ? `${firstArg.slice(0, 42)}…` : firstArg})`
      : toolName,
    fallbackText: formatCleanObjectText(result),
  };
}

function formatCleanObjectText(obj: Record<string, unknown>): string {
  if (typeof obj.diff === 'string' && obj.diff.trim()) return obj.diff;
  if (typeof obj.content === 'string' && obj.content.trim()) return obj.content;
  if (typeof obj.stdout === 'string' && obj.stdout.trim()) return obj.stdout;
  if (typeof obj.error === 'string' && obj.error.trim()) return `Error: ${obj.error}`;
  const filtered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'sandboxed' || k === 'riskLevel' || k === 'ok') continue;
    filtered[k] = v;
  }
  return Object.keys(filtered).length > 0 ? JSON.stringify(filtered, null, 2) : '';
}

function summarizeTraceGroup(steps: NormalizedTraceStep[], actorName?: string): string {
  const editedFiles = new Set<string>();
  const readFiles = new Set<string>();
  let cmdCount = 0;
  let searchCount = 0;

  for (const s of steps) {
    if (s.kind === 'file_mutation' && s.basename) editedFiles.add(s.filePath || s.basename);
    else if (s.kind === 'file_read' && s.basename) readFiles.add(s.filePath || s.basename);
    else if (s.kind === 'command') cmdCount++;
    else if (s.kind === 'search' || s.kind === 'directory') searchCount++;
  }

  const parts: string[] = [];
  if (editedFiles.size === 1) {
    const onlyPath = Array.from(editedFiles)[0]!;
    parts.push(`修改了 ${splitPathParts(onlyPath).basename}`);
  } else if (editedFiles.size > 1) {
    parts.push(`修改了 ${editedFiles.size} 个文件`);
  }
  if (cmdCount > 0) {
    parts.push(`执行 ${cmdCount} 条命令`);
  }
  if (parts.length === 0) {
    if (readFiles.size > 0) parts.push(`查看 ${readFiles.size} 个文件`);
    if (searchCount > 0) parts.push(`检索 ${searchCount} 次`);
  }
  if (parts.length === 0) {
    return `${actorName ? `${actorName} · ` : ''}完成 ${steps.length} 步工具操作`;
  }
  return parts.join('，');
}

export function FileTypeMicroBadge({ filename }: { filename: string }) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) {
    return (
      <span
        className="inline-flex h-4 shrink-0 items-center justify-center px-0.5 font-mono text-[10px] font-bold tracking-tight text-sky-600"
        aria-hidden="true"
      >
        M↓
      </span>
    );
  }
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) {
    return (
      <span
        className="inline-flex h-4 shrink-0 items-center justify-center px-0.5 font-mono text-[10px] font-bold tracking-tight text-blue-600"
        aria-hidden="true"
      >
        TS
      </span>
    );
  }
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) {
    return (
      <span
        className="inline-flex h-4 shrink-0 items-center justify-center px-0.5 font-mono text-[10px] font-bold tracking-tight text-amber-600"
        aria-hidden="true"
      >
        JS
      </span>
    );
  }
  if (lower.endsWith('.json') || lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    return (
      <span
        className="inline-flex h-4 shrink-0 items-center justify-center px-0.5 font-mono text-[10px] font-bold tracking-tight text-zinc-500"
        aria-hidden="true"
      >
        {'{}'}
      </span>
    );
  }
  return <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.6} />;
}

export interface InspectedFileModalState {
  filePath: string;
  basename: string;
  actionVerb: NormalizedTraceStep['actionVerb'];
  addedLines?: number;
  removedLines?: number;
  syntheticDiff?: string;
  inlineContent?: string;
  highlightRange?: { start: number; end: number };
}

export const TraceFileInspectorModal: React.FC<{
  target: InspectedFileModalState;
  workspaceId?: string | null;
  requirementId?: string | null;
  onQuoteFileRef?: (ref: string) => void;
  onClose: () => void;
}> = ({ target, workspaceId, requirementId, onQuoteFileRef, onClose }) => {
  const hasStepDiff = Boolean(target.syntheticDiff && target.syntheticDiff.trim().length > 0);
  const [activeTab, setActiveTab] = useState<'step_diff' | 'git_diff' | 'source'>(
    hasStepDiff ? 'step_diff' : 'source'
  );
  const [loading, setLoading] = useState(false);
  const [diskData, setDiskData] = useState<{
    ok: boolean;
    displayPath: string;
    resolvedPath?: string;
    content?: string;
    totalLines?: number;
    truncated?: boolean;
    gitDiff?: string;
    error?: string;
  } | null>(null);
  const [preferredIde, setPreferredIde] = useState<{
    id: 'cursor' | 'vscode' | 'qoder' | 'trae';
    label: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const highlightRowRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImeComposingEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const api = (
      window as unknown as {
        relayApi?: {
          inspectTraceFile?: Function;
          listExternalApps?: () => Promise<Array<{ id: string; label: string; kind: string }>>;
        };
      }
    ).relayApi;

    if (api?.listExternalApps) {
      void api
        .listExternalApps()
        .then((apps) => {
          if (cancelled) return;
          const firstIde = apps.find((a) => a.kind === 'ide') as
            | { id: 'cursor' | 'vscode' | 'qoder' | 'trae'; label: string }
            | undefined;
          if (firstIde) setPreferredIde(firstIde);
        })
        .catch(() => {});
    }

    if (!api?.inspectTraceFile || !target.filePath) return;

    setLoading(true);
    void api
      .inspectTraceFile({
        workspaceId: workspaceId ?? null,
        requirementId: requirementId ?? null,
        filePath: target.filePath,
      })
      .then((res: typeof diskData) => {
        if (cancelled) return;
        setDiskData(res);
        if (!hasStepDiff && res?.gitDiff && target.actionVerb !== 'Read') {
          setActiveTab('git_diff');
        }
      })
      .catch(() => {
        // Ignore IPC errors in pure test environments
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [target.filePath, workspaceId, requirementId, hasStepDiff, target.actionVerb]);

  useEffect(() => {
    if (activeTab === 'source' && highlightRowRef.current) {
      highlightRowRef.current.scrollIntoView?.({
        block: 'center',
        behavior: 'instant' as ScrollBehavior,
      });
    }
  }, [activeTab, diskData]);

  const effectiveSource = diskData?.content ?? target.inlineContent ?? '';
  const sourceStartOffset =
    !diskData?.content && target.inlineContent && target.highlightRange
      ? Math.max(1, target.highlightRange.start)
      : 1;
  const sourceLines = useMemo(
    () => (effectiveSource ? effectiveSource.replace(/\r\n/g, '\n').split('\n') : []),
    [effectiveSource]
  );

  const displayPath = diskData?.displayPath || target.filePath;

  const handleCopyPath = () => {
    void navigator.clipboard?.writeText(displayPath);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleOpenInIde = () => {
    const api = (
      window as unknown as {
        relayApi?: {
          openInExternalApp?: (input: {
            workspaceId: string;
            requirementId?: string | null;
            appId: string;
            filePath?: string;
            line?: number;
          }) => Promise<unknown>;
        };
      }
    ).relayApi;
    if (!preferredIde || !api?.openInExternalApp) return;
    void api.openInExternalApp({
      workspaceId: workspaceId ?? '',
      requirementId: requirementId ?? null,
      appId: preferredIde.id,
      filePath: diskData?.resolvedPath || displayPath,
      line: target.highlightRange?.start ?? 1,
    });
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`查看文件 ${target.basename}`}
    >
      <div
        className="flex max-h-[84vh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_24px_64px_rgba(0,0,0,0.16)] ring-1 ring-black/[0.08]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] bg-zinc-50/80 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileTypeMicroBadge filename={target.basename} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-mono text-[13.5px] font-semibold text-ink">
                  {target.basename}
                </span>
                {(target.addedLines !== undefined || target.removedLines !== undefined) && (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px]">
                    {(target.addedLines ?? 0) > 0 && (
                      <span className="font-semibold text-emerald-600">+{target.addedLines}</span>
                    )}
                    {(target.removedLines ?? 0) > 0 && (
                      <span className="font-semibold text-rose-500">-{target.removedLines}</span>
                    )}
                  </span>
                )}
              </div>
              <div className="truncate font-mono text-[11px] text-zinc-400">{displayPath}</div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* View Tabs */}
            <div className="inline-flex rounded-lg bg-zinc-200/70 p-0.5 text-[11.5px]">
              {hasStepDiff && (
                <button
                  type="button"
                  onClick={() => setActiveTab('step_diff')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    activeTab === 'step_diff'
                      ? 'bg-white text-ink shadow-xs'
                      : 'text-zinc-500 hover:text-ink'
                  }`}
                >
                  本次修改
                </button>
              )}
              {diskData?.gitDiff && (
                <button
                  type="button"
                  onClick={() => setActiveTab('git_diff')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    activeTab === 'git_diff'
                      ? 'bg-white text-ink shadow-xs'
                      : 'text-zinc-500 hover:text-ink'
                  }`}
                >
                  工作区 Diff
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('source')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  activeTab === 'source'
                    ? 'bg-white text-ink shadow-xs'
                    : 'text-zinc-500 hover:text-ink'
                }`}
              >
                文件内容
              </button>
            </div>

            {preferredIde && diskData?.ok && (
              <button
                type="button"
                onClick={handleOpenInIde}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[0.08] transition-colors hover:bg-zinc-50"
                title={`在 ${preferredIde.label} 中打开并定位到第 ${target.highlightRange?.start ?? 1} 行`}
              >
                <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
                <span>在 {preferredIde.label} 打开</span>
              </button>
            )}

            {onQuoteFileRef && (
              <button
                type="button"
                onClick={() => {
                  const ref = target.highlightRange
                    ? formatDiffLineRangeRef(
                        displayPath,
                        target.highlightRange.start,
                        target.highlightRange.end
                      )
                    : `@${displayPath.replace(/^\/+/, '')}`;
                  onQuoteFileRef(ref);
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[0.08] transition-colors hover:bg-zinc-50"
                title="插入文件引用到输入框"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-zinc-500" />
                <span>引用</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyPath}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-700 ring-1 ring-inset ring-black/[0.08] transition-colors hover:bg-zinc-50"
              title="复制文件路径"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-zinc-500" />
              )}
              <span>{copied ? '已复制' : '路径'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭文件预览"
              className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-200/60 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-auto bg-zinc-50/50 p-4">
          {activeTab === 'step_diff' && target.syntheticDiff ? (
            <StructuredDiffViewer
              rawDiff={target.syntheticDiff}
              emptyFallback="该步骤无行级文本差异"
              onQuoteRef={
                onQuoteFileRef
                  ? (ref) => {
                      onQuoteFileRef(ref);
                      onClose();
                    }
                  : undefined
              }
            />
          ) : activeTab === 'git_diff' && diskData?.gitDiff ? (
            <StructuredDiffViewer
              rawDiff={diskData.gitDiff}
              emptyFallback="当前文件相对于 HEAD 无未提交差异"
              onQuoteRef={
                onQuoteFileRef
                  ? (ref) => {
                      onQuoteFileRef(ref);
                      onClose();
                    }
                  : undefined
              }
            />
          ) : loading && !effectiveSource ? (
            <div className="py-12 text-center text-[12.5px] text-zinc-400">正在读取文件内容…</div>
          ) : effectiveSource ? (
            <div className="overflow-hidden rounded-[14px] bg-white ring-1 ring-black/[0.06]">
              {diskData?.truncated && (
                <div className="border-b border-amber-100 bg-amber-50/70 px-3.5 py-1.5 text-[11px] text-amber-800">
                  文件较大（共 {diskData.totalLines} 行），当前仅预览前 120,000 字符。
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse font-mono text-[11.5px] leading-[1.6]">
                  <tbody>
                    {sourceLines.map((line, idx) => {
                      const lineNo = sourceStartOffset + idx;
                      const isHighlighted =
                        target.highlightRange !== undefined &&
                        lineNo >= target.highlightRange.start &&
                        lineNo <= target.highlightRange.end;
                      return (
                        <tr
                          key={lineNo}
                          ref={
                            target.highlightRange && lineNo === target.highlightRange.start
                              ? highlightRowRef
                              : undefined
                          }
                          className={
                            isHighlighted
                              ? 'bg-amber-50/70 hover:bg-amber-100/60'
                              : 'hover:bg-zinc-50'
                          }
                        >
                          <td className="w-12 select-none border-r border-black/[0.05] px-2.5 text-right text-[10.5px] text-zinc-400">
                            {lineNo}
                          </td>
                          <td className="whitespace-pre px-3 text-zinc-800">{line || ' '}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="rounded-[14px] bg-white p-8 text-center text-[12.5px] text-zinc-400 ring-1 ring-black/[0.05]">
              {diskData?.error || '暂无可预览的文件正文'}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export const AgentTraceCard: React.FC<AgentTraceCardProps> = ({
  messages,
  actor,
  workspaceId,
  requirementId,
  inFlightStep,
  showActorHeader = false,
  isChatMode = false,
  onQuoteFileRef,
}) => {
  const steps = useMemo(() => messages.map(normalizeTraceStep), [messages]);

  const hasFileMutations = useMemo(
    () => steps.some((s) => s.kind === 'file_mutation'),
    [steps]
  );
  const errorCount = useMemo(() => steps.filter((s) => s.hasError).length, [steps]);
  const hasInFlight = Boolean(inFlightStep);

  const [expanded, setExpanded] = useState<boolean>(
    () => hasFileMutations || errorCount > 0 || hasInFlight
  );
  const autoOpenedRef = useRef<boolean>(hasFileMutations || errorCount > 0 || hasInFlight);
  const [openStepId, setOpenStepId] = useState<string | null>(null);
  const [inspectedFile, setInspectedFile] = useState<InspectedFileModalState | null>(null);

  useEffect(() => {
    if (!autoOpenedRef.current && (hasFileMutations || errorCount > 0 || hasInFlight)) {
      autoOpenedRef.current = true;
      setExpanded(true);
    }
  }, [hasFileMutations, errorCount, hasInFlight]);

  const duplicateBasenames = useMemo(() => {
    const pathSetByBase = new Map<string, Set<string>>();
    for (const s of steps) {
      if (s.basename && s.filePath) {
        let set = pathSetByBase.get(s.basename);
        if (!set) {
          set = new Set();
          pathSetByBase.set(s.basename, set);
        }
        set.add(s.filePath);
      }
    }
    const dups = new Set<string>();
    for (const [base, set] of pathSetByBase.entries()) {
      if (set.size > 1) dups.add(base);
    }
    return dups;
  }, [steps]);

  const totalLineStats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const s of steps) {
      if (s.kind === 'file_mutation') {
        added += s.addedLines ?? 0;
        removed += s.removedLines ?? 0;
      }
    }
    return { added, removed };
  }, [steps]);

  const headerSummary = useMemo(
    () => summarizeTraceGroup(steps, actor?.name),
    [steps, actor?.name]
  );

  const totalTimeLabel = useMemo(() => {
    if (messages.length < 2) return null;
    const diffMs =
      new Date(messages[messages.length - 1]!.createdAt).getTime() -
      new Date(messages[0]!.createdAt).getTime();
    if (diffMs <= 0) return null;
    if (diffMs < 1000) return `${Math.max(diffMs, 100)}ms`;
    if (diffMs >= 60_000) {
      const mins = Math.floor(diffMs / 60_000);
      const secs = Math.round((diffMs % 60_000) / 1000);
      return `${mins}m ${secs}s`;
    }
    return `${(diffMs / 1000).toFixed(1)}s`;
  }, [messages]);

  const openFileInspector = (step: NormalizedTraceStep) => {
    if (!step.filePath && !step.inlineFileContent && !step.syntheticDiff) return;
    setInspectedFile({
      filePath: step.filePath || step.basename || 'file',
      basename: step.basename || step.filePath || 'file',
      actionVerb: step.actionVerb,
      addedLines: step.addedLines,
      removedLines: step.removedLines,
      syntheticDiff: step.syntheticDiff,
      inlineContent: step.inlineFileContent,
      highlightRange: step.highlightRange,
    });
  };

  const firstTimestamp = messages[0]?.createdAt;

  return (
    <div className={showActorHeader && actor ? 'mt-4 mb-2 animate-msg-in' : 'my-2 pl-11'}>
      {showActorHeader && actor && (
        <div className="mb-1.5 flex items-center gap-3">
          <RoleAvatarBadge avatar={actor.avatar} roleKey={actor.roleKey} size="md" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-[13px] font-semibold text-ink">
              {isChatMode && actor.roleKey === 'dev' && actor.id === 'actor_dev'
                ? 'AI 助手'
                : actor.name}
            </span>
            {firstTimestamp && (
              <span className="text-[11px] tabular-nums text-zinc-400">
                {new Date(firstTimestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>
        </div>
      )}
      <div className={showActorHeader && actor ? 'pl-11' : ''}>
      {/* Calm, Borderless Antigravity-Style Header */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="group inline-flex max-w-full items-center gap-2 rounded-lg py-1 pr-2 text-left text-[13px] text-zinc-500 transition-colors hover:text-ink"
      >
        <span className="truncate font-medium text-zinc-600 group-hover:text-ink">
          {headerSummary}
        </span>

        {!expanded && (totalLineStats.added > 0 || totalLineStats.removed > 0) && (
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11.5px]">
            {totalLineStats.added > 0 && (
              <span className="text-emerald-600">+{totalLineStats.added}</span>
            )}
            {totalLineStats.removed > 0 && (
              <span className="text-rose-500">-{totalLineStats.removed}</span>
            )}
          </span>
        )}

        {errorCount > 0 && (
          <span className="shrink-0 rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-600">
            {errorCount} 异常
          </span>
        )}

        {totalTimeLabel && (
          <span className="shrink-0 font-mono text-[12px] tabular-nums text-zinc-400">
            {totalTimeLabel}
          </span>
        )}

        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-150 ${
            expanded ? '' : '-rotate-90'
          }`}
          strokeWidth={1.75}
        />
      </button>

      {/* Clean High-Density Step List */}
      {expanded && (
        <div className="mt-1 space-y-0.5 border-l border-black/[0.07] pl-3.5">
          {steps.map((step) => {
            const isDetailOpen = openStepId === step.id;
            const isClickableFile =
              (step.kind === 'file_mutation' || step.kind === 'file_read') &&
              Boolean(step.filePath || step.inlineFileContent || step.syntheticDiff);

            if (isClickableFile) {
              const showParent =
                step.basename && step.parentHint && duplicateBasenames.has(step.basename);
              return (
                <div
                  key={step.id}
                  className="flex min-w-0 items-center gap-2 rounded-md py-1 pr-2 text-[12.5px]"
                >
                  <span
                    className={`w-14 shrink-0 text-[12px] ${
                      step.hasError ? 'font-medium text-rose-600' : 'text-zinc-400'
                    }`}
                  >
                    {step.actionVerb}
                  </span>

                  <FileTypeMicroBadge filename={step.basename || step.filePath || ''} />

                  <button
                    type="button"
                    onClick={() => openFileInspector(step)}
                    title={`点击查看 ${step.filePath || step.basename}`}
                    className="group/file inline-flex min-w-0 items-baseline gap-1.5 truncate text-left font-medium text-zinc-800 transition-colors hover:text-accent"
                  >
                    <span className="truncate underline-offset-2 group-hover/file:underline">
                      {step.basename}
                    </span>
                    {showParent && (
                      <span className="shrink-0 font-mono text-[11px] font-normal text-zinc-400">
                        {step.parentHint}/
                      </span>
                    )}
                  </button>

                  {step.kind === 'file_mutation' && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11.5px] tabular-nums">
                      {(step.addedLines ?? 0) > 0 && (
                        <span className="text-emerald-600">+{step.addedLines}</span>
                      )}
                      {(step.removedLines ?? 0) > 0 && (
                        <span className="text-rose-500">-{step.removedLines}</span>
                      )}
                    </span>
                  )}

                  {step.metaText && (
                    <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                      {step.metaText}
                    </span>
                  )}
                </div>
              );
            }

            const hasExpandableDetail = Boolean(
              step.commandDetail ||
                (step.searchMatches && step.searchMatches.length > 0) ||
                (step.dirEntries && step.dirEntries.length > 0) ||
                step.fallbackText
            );

            return (
              <div key={step.id}>
                <button
                  type="button"
                  disabled={!hasExpandableDetail}
                  onClick={() =>
                    hasExpandableDetail && setOpenStepId(isDetailOpen ? null : step.id)
                  }
                  className={`group/row flex w-full min-w-0 items-center gap-2 rounded-md py-1 pr-2 text-left text-[12.5px] transition-colors ${
                    hasExpandableDetail ? 'hover:bg-zinc-50' : 'cursor-default'
                  }`}
                >
                  <span
                    className={`w-14 shrink-0 text-[12px] ${
                      step.hasError ? 'font-medium text-rose-600' : 'text-zinc-400'
                    }`}
                  >
                    {step.actionVerb}
                  </span>

                  {step.kind === 'command' ? (
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.6} />
                  ) : step.kind === 'search' ? (
                    <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.6} />
                  ) : step.kind === 'directory' ? (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.6} />
                  ) : (
                    <Wrench className="h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.6} />
                  )}

                  <span className="min-w-0 truncate font-mono text-[12px] text-zinc-700">
                    {step.subjectText || step.toolName}
                  </span>

                  {step.metaText && (
                    <span
                      className={`shrink-0 text-[11.5px] ${
                        step.hasError ? 'font-medium text-rose-600' : 'text-zinc-400'
                      }`}
                    >
                      · {step.metaText}
                    </span>
                  )}

                  {hasExpandableDetail && (
                    <ChevronRight
                      className={`ml-0.5 h-3.5 w-3.5 shrink-0 text-zinc-300 transition-transform duration-150 ${
                        isDetailOpen
                          ? 'rotate-90 text-zinc-600'
                          : 'group-hover/row:text-zinc-500'
                      }`}
                      strokeWidth={1.75}
                    />
                  )}
                </button>

                {isDetailOpen && (
                  <div className="mt-1 mb-2 ml-16 overflow-hidden rounded-xl bg-zinc-900/[0.03] ring-1 ring-inset ring-black/[0.06]">
                    {step.commandDetail ? (
                      <div className="font-mono text-[11.5px] leading-relaxed">
                        <div className="border-b border-black/[0.05] bg-zinc-100/80 px-3 py-1.5 text-zinc-700">
                          <span className="mr-1.5 select-none text-zinc-400">$</span>
                          <span className="break-all">{step.commandDetail.fullCommand}</span>
                        </div>
                        {step.commandDetail.stdout.trim() && (
                          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words px-3 py-2 text-zinc-700">
                            {step.commandDetail.stdout.trimEnd()}
                          </pre>
                        )}
                        {step.commandDetail.stderr.trim() && (
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words border-t border-rose-100 bg-rose-50/50 px-3 py-2 text-rose-700">
                            {step.commandDetail.stderr.trimEnd()}
                          </pre>
                        )}
                        {step.commandDetail.errorText &&
                          !step.commandDetail.stderr.includes(step.commandDetail.errorText) && (
                            <div className="border-t border-rose-100 bg-rose-50/60 px-3 py-2 text-rose-700">
                              {step.commandDetail.errorText}
                            </div>
                          )}
                        {!step.commandDetail.stdout.trim() &&
                          !step.commandDetail.stderr.trim() &&
                          !step.commandDetail.errorText && (
                            <div className="px-3 py-2 text-[11px] text-zinc-400">
                              （命令无标准输出，{step.commandDetail.exitCode === null
                                ? '无退出码'
                                : `退出码 ${step.commandDetail.exitCode}`}）
                            </div>
                          )}
                      </div>
                    ) : step.searchMatches ? (
                      <div className="max-h-52 divide-y divide-black/[0.04] overflow-auto py-1 font-mono text-[11px]">
                        {step.searchMatches.map((m, idx) => (
                          <button
                            key={`${m.file}:${m.line}:${idx}`}
                            type="button"
                            onClick={() =>
                              setInspectedFile({
                                filePath: m.file,
                                basename: splitPathParts(m.file).basename,
                                actionVerb: 'Read',
                                highlightRange: {
                                  start: Math.max(1, m.line - 2),
                                  end: m.line + 2,
                                },
                              })
                            }
                            className="flex w-full items-baseline gap-2 px-3 py-1 text-left transition-colors hover:bg-white"
                          >
                            <span className="shrink-0 font-medium text-accent hover:underline">
                              {splitPathParts(m.file).basename}:{m.line}
                            </span>
                            <span className="min-w-0 truncate text-zinc-600">{m.content}</span>
                          </button>
                        ))}
                      </div>
                    ) : step.dirEntries ? (
                      <div className="flex max-h-44 flex-wrap gap-1.5 overflow-auto p-2.5 font-mono text-[11px] text-zinc-600">
                        {step.dirEntries.map((entry) => (
                          <span
                            key={entry}
                            className="rounded-md bg-white px-2 py-0.5 ring-1 ring-inset ring-black/[0.06]"
                          >
                            {entry}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[11px] leading-relaxed text-zinc-600">
                        {step.fallbackText}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {inFlightStep && <InFlightToolRow step={inFlightStep} compact />}
        </div>
      )}

      {inspectedFile && (
        <TraceFileInspectorModal
          target={inspectedFile}
          workspaceId={workspaceId}
          requirementId={requirementId}
          onQuoteFileRef={onQuoteFileRef}
          onClose={() => setInspectedFile(null)}
        />
      )}
      </div>
    </div>
  );
};
