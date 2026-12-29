import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  MessageSquarePlus,
  RotateCcw,
} from 'lucide-react';
import {
  formatDiffLineRangeRef,
  parseUnifiedDiff,
  type ParsedDiffFile,
} from '@relay-space/core/shared';

interface StructuredDiffViewerProps {
  rawDiff: string;
  emptyFallback?: string;
  onQuoteRef?: (ref: string) => void;
  onDiscardFile?: (filePath: string) => Promise<{ ok: boolean; message: string }>;
}

const STATUS_META: Record<
  ParsedDiffFile['status'],
  { label: string; badgeCls: string }
> = {
  added: { label: '新增', badgeCls: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80' },
  modified: { label: '修改', badgeCls: 'bg-amber-50 text-amber-700 ring-amber-200/80' },
  deleted: { label: '删除', badgeCls: 'bg-rose-50 text-rose-700 ring-rose-200/80' },
  renamed: { label: '重命名', badgeCls: 'bg-sky-50 text-sky-700 ring-sky-200/80' },
};

export const StructuredDiffViewer: React.FC<StructuredDiffViewerProps> = ({
  rawDiff,
  emptyFallback = '暂无未提交变更',
  onQuoteRef,
  onDiscardFile,
}) => {
  const parsed = useMemo(() => parseUnifiedDiff(rawDiff), [rawDiff]);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const [busyFile, setBusyFile] = useState<string | null>(null);

  if (parsed.files.length === 0) {
    const msg =
      !rawDiff.trim() || parsed.emptyReason === 'No uncommitted diff in current worktree.'
        ? emptyFallback
        : parsed.emptyReason || emptyFallback;
    return (
      <div className="rounded-[18px] bg-white p-4 text-center text-[11.5px] text-zinc-400 shadow-card ring-1 ring-black/[0.05]">
        {msg}
      </div>
    );
  }

  const toggleFile = (filePath: string) => {
    setCollapsedFiles((prev) => ({ ...prev, [filePath]: !prev[filePath] }));
  };

  return (
    <div className="space-y-2.5">
      {/* Global Diff Summary Bar */}
      <div className="flex items-center justify-between rounded-[14px] bg-white px-3 py-2 text-[11px] shadow-card ring-1 ring-black/[0.05]">
        <div className="flex items-center gap-2 font-medium text-ink">
          <FileCode2 className="h-3.5 w-3.5 text-zinc-400" />
          <span>{parsed.files.length} 个文件变更</span>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
            +{parsed.totalAdditions}
          </span>
          <span className="rounded-md bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
            -{parsed.totalDeletions}
          </span>
        </div>
      </div>

      {/* Per-File Collapsible Cards */}
      {parsed.files.map((file) => {
        const isCollapsed = Boolean(collapsedFiles[file.filePath]);
        const meta = STATUS_META[file.status];
        const firstHunk = file.hunks[0];
        const fileRangeRef = firstHunk
          ? formatDiffLineRangeRef(
              file.filePath,
              Math.max(1, firstHunk.newStart),
              Math.max(1, firstHunk.newStart + Math.max(0, firstHunk.newLines - 1))
            )
          : `@${file.filePath}`;

        return (
          <div
            key={file.filePath}
            className="overflow-hidden rounded-[16px] bg-white shadow-card ring-1 ring-black/[0.06]"
          >
            {/* File Header */}
            <div className="flex items-center justify-between gap-2 border-b border-black/[0.05] bg-canvas/70 px-2.5 py-2">
              <button
                type="button"
                data-testid={`toggle-file-${file.filePath}`}
                onClick={() => toggleFile(file.filePath)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                )}
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${meta.badgeCls}`}
                >
                  {meta.label}
                </span>
                <span
                  title={file.filePath}
                  className="truncate font-mono text-[11px] font-medium text-ink"
                >
                  {file.filePath}
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                <span className="font-mono text-[10.5px] font-medium text-emerald-700">
                  +{file.additions}
                </span>
                <span className="font-mono text-[10.5px] font-medium text-rose-600">
                  -{file.deletions}
                </span>

                {onQuoteRef && file.status !== 'deleted' && (
                  <button
                    type="button"
                    data-testid={`quote-file-${file.filePath}`}
                    title={`插入 ${fileRangeRef} 到输入框`}
                    onClick={() => onQuoteRef(fileRangeRef)}
                    className="ml-1 inline-flex items-center gap-0.5 rounded-lg bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 ring-1 ring-black/[0.06] transition hover:bg-zinc-50 hover:text-ink"
                  >
                    <MessageSquarePlus className="h-2.5 w-2.5" />
                    <span>引用</span>
                  </button>
                )}

                {onDiscardFile && (
                  <button
                    type="button"
                    data-testid={`discard-file-${file.filePath}`}
                    disabled={busyFile === file.filePath}
                    title={`仅回滚 ${file.filePath} 的改动`}
                    onClick={async () => {
                      setBusyFile(file.filePath);
                      try {
                        await onDiscardFile(file.filePath);
                      } finally {
                        setBusyFile(null);
                      }
                    }}
                    className="inline-flex items-center gap-0.5 rounded-lg bg-white px-1.5 py-0.5 text-[10px] font-medium text-rose-600 ring-1 ring-rose-200/70 transition hover:bg-rose-50 disabled:opacity-50"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>回滚</span>
                  </button>
                )}
              </div>
            </div>

            {/* File Hunks */}
            {!isCollapsed && (
              <div className="max-h-[380px] overflow-auto font-mono text-[10.5px] leading-[1.55]">
                {file.isBinary ? (
                  <div className="px-3 py-2.5 text-zinc-400">二进制文件已变更</div>
                ) : file.hunks.length === 0 ? (
                  <div className="px-3 py-2 text-zinc-400">文件模式或重命名变更（无文本差异）</div>
                ) : (
                  file.hunks.map((hunk, hIdx) => {
                    const hunkRef = formatDiffLineRangeRef(
                      file.filePath,
                      Math.max(1, hunk.newStart),
                      Math.max(1, hunk.newStart + Math.max(0, hunk.newLines - 1))
                    );
                    return (
                      <div key={hIdx}>
                        <div className="flex items-center justify-between bg-zinc-100/80 px-2.5 py-0.5 text-[10px] text-zinc-500">
                          <span className="truncate">{hunk.header}</span>
                          {onQuoteRef && file.status !== 'deleted' && (
                            <button
                              type="button"
                              onClick={() => onQuoteRef(hunkRef)}
                              className="shrink-0 text-[10px] font-medium text-zinc-500 hover:text-ink"
                            >
                              引用此块
                            </button>
                          )}
                        </div>
                        {hunk.lines.map((ln, lIdx) => {
                          const rowBg =
                            ln.type === 'add'
                              ? 'bg-emerald-50/75 text-emerald-950'
                              : ln.type === 'del'
                                ? 'bg-rose-50/75 text-rose-950'
                                : 'bg-white text-zinc-700';
                          const prefix = ln.type === 'add' ? '+' : ln.type === 'del' ? '-' : ' ';
                          const quotableLine = ln.newLineNumber ?? ln.oldLineNumber;
                          return (
                            <div
                              key={lIdx}
                              className={`group flex items-stretch border-b border-black/[0.02] ${rowBg}`}
                            >
                              <span className="w-8 shrink-0 select-none border-r border-black/[0.04] px-1 text-right text-[9.5px] text-zinc-400">
                                {ln.oldLineNumber ?? ''}
                              </span>
                              {onQuoteRef && quotableLine && ln.type !== 'del' ? (
                                <button
                                  type="button"
                                  data-testid={`quote-line-${file.filePath}-${quotableLine}`}
                                  title={`点击引用 @${file.filePath}#L${quotableLine}`}
                                  onClick={() =>
                                    onQuoteRef(formatDiffLineRangeRef(file.filePath, quotableLine))
                                  }
                                  className="w-8 shrink-0 cursor-pointer select-none border-r border-black/[0.04] px-1 text-right text-[9.5px] text-zinc-400 hover:bg-black/[0.06] hover:font-semibold hover:text-ink"
                                >
                                  {ln.newLineNumber ?? ''}
                                </button>
                              ) : (
                                <span className="w-8 shrink-0 select-none border-r border-black/[0.04] px-1 text-right text-[9.5px] text-zinc-400">
                                  {ln.newLineNumber ?? ''}
                                </span>
                              )}
                              <span className="w-4 shrink-0 select-none text-center text-zinc-400">
                                {prefix}
                              </span>
                              <span className="min-w-0 flex-1 whitespace-pre pr-3">
                                {ln.content}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
