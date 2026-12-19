export interface DiffLine {
  type: 'context' | 'add' | 'del';
  content: string;
  oldLineNumber: number | null;
  newLineNumber: number | null;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface ParsedDiffFile {
  filePath: string;
  oldPath: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  isBinary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface ParsedUnifiedDiff {
  files: ParsedDiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  emptyReason: string | null;
}

function stripDiffPrefix(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/^"|"$/g, '');
  if (trimmed === '/dev/null') return '/dev/null';
  if (trimmed.startsWith('a/') || trimmed.startsWith('b/')) {
    return trimmed.slice(2);
  }
  return trimmed;
}

export function formatDiffLineRangeRef(
  filePath: string,
  startLine: number,
  endLine?: number
): string {
  const cleanPath = filePath.replace(/^\/+/, '');
  const s = Math.max(1, Math.floor(startLine));
  const e = endLine !== undefined ? Math.max(s, Math.floor(endLine)) : s;
  return e > s ? `@${cleanPath}#L${s}-${e}` : `@${cleanPath}#L${s}`;
}

export function parseUnifiedDiff(rawDiff: string): ParsedUnifiedDiff {
  const trimmed = (rawDiff ?? '').trim();
  if (!trimmed) {
    return { files: [], totalAdditions: 0, totalDeletions: 0, emptyReason: '暂无未提交变更' };
  }

  if (!trimmed.includes('diff --git ') && !trimmed.includes('@@ ')) {
    return {
      files: [],
      totalAdditions: 0,
      totalDeletions: 0,
      emptyReason: trimmed,
    };
  }

  const lines = rawDiff.split(/\r?\n/);
  const filesByKey = new Map<string, ParsedDiffFile>();
  let currentFile: ParsedDiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;

  const flushFile = (file: ParsedDiffFile | null) => {
    if (!file) return;
    const existing = filesByKey.get(file.filePath);
    if (existing) {
      existing.additions += file.additions;
      existing.deletions += file.deletions;
      existing.hunks.push(...file.hunks);
      if (file.isBinary) existing.isBinary = true;
    } else {
      filesByKey.set(file.filePath, file);
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    if (line.startsWith('diff --git ')) {
      flushFile(currentFile);
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      const oldP = m?.[1] ? m[1].trim() : 'unknown';
      const newP = m?.[2] ? m[2].trim() : oldP;
      currentFile = {
        filePath: newP,
        oldPath: oldP,
        status: oldP !== newP ? 'renamed' : 'modified',
        isBinary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
      };
      currentHunk = null;
      continue;
    }

    if (!currentFile) continue;

    if (line.startsWith('new file mode ')) {
      currentFile.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      currentFile.status = 'deleted';
      continue;
    }
    if (line.startsWith('rename from ')) {
      currentFile.oldPath = line.slice('rename from '.length).trim();
      currentFile.status = 'renamed';
      continue;
    }
    if (line.startsWith('rename to ')) {
      currentFile.filePath = line.slice('rename to '.length).trim();
      currentFile.status = 'renamed';
      continue;
    }
    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      currentFile.isBinary = true;
      continue;
    }
    if (line.startsWith('--- ')) {
      const p = stripDiffPrefix(line.slice(4));
      if (p === '/dev/null') currentFile.status = 'added';
      else currentFile.oldPath = p;
      continue;
    }
    if (line.startsWith('+++ ')) {
      const p = stripDiffPrefix(line.slice(4));
      if (p === '/dev/null') {
        currentFile.status = 'deleted';
      } else {
        currentFile.filePath = p;
      }
      continue;
    }

    const hunkMatch = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (hunkMatch) {
      oldLine = Number(hunkMatch[1]);
      const oldLines = hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1;
      newLine = Number(hunkMatch[3]);
      const newLines = hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1;
      currentHunk = {
        header: line,
        oldStart: oldLine,
        oldLines,
        newStart: newLine,
        newLines,
        lines: [],
      };
      currentFile.hunks.push(currentHunk);
      continue;
    }

    if (!currentHunk) continue;
    if (line === '\\ No newline at end of file') continue;

    if (line.startsWith('+')) {
      currentHunk.lines.push({
        type: 'add',
        content: line.slice(1),
        oldLineNumber: null,
        newLineNumber: newLine++,
      });
      currentFile.additions += 1;
    } else if (line.startsWith('-')) {
      currentHunk.lines.push({
        type: 'del',
        content: line.slice(1),
        oldLineNumber: oldLine++,
        newLineNumber: null,
      });
      currentFile.deletions += 1;
    } else if (line.startsWith(' ') || line === '') {
      // Ignore trailing blank separator line after hunk ends
      if (line === '' && i === lines.length - 1) continue;
      currentHunk.lines.push({
        type: 'context',
        content: line.startsWith(' ') ? line.slice(1) : line,
        oldLineNumber: oldLine++,
        newLineNumber: newLine++,
      });
    }
  }

  flushFile(currentFile);

  const files = Array.from(filesByKey.values());
  const totalAdditions = files.reduce((s, f) => s + f.additions, 0);
  const totalDeletions = files.reduce((s, f) => s + f.deletions, 0);

  return {
    files,
    totalAdditions,
    totalDeletions,
    emptyReason: files.length === 0 ? '暂无未提交变更' : null,
  };
}

function splitContentLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const raw = normalized.split('\n');
  // Drop trailing empty element caused by final newline so a 10-line file ending in `\n` counts as 10 lines
  if (raw.length > 1 && raw[raw.length - 1] === '') {
    raw.pop();
  }
  return raw;
}

function diffLinesCompact(
  oldLines: string[],
  newLines: string[]
): Array<{ type: 'context' | 'add' | 'del'; content: string }> {
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }

  const head = oldLines.slice(0, prefix).map((content) => ({ type: 'context' as const, content }));
  const tail = oldLines.slice(oldEnd).map((content) => ({ type: 'context' as const, content }));
  const midOld = oldLines.slice(prefix, oldEnd);
  const midNew = newLines.slice(prefix, newEnd);

  if (midOld.length === 0 && midNew.length === 0) {
    return head;
  }

  // Bounded LCS for crisp context preservation inside edit snippets
  const m = midOld.length;
  const n = midNew.length;
  if (m * n > 90_000) {
    return [
      ...head,
      ...midOld.map((content) => ({ type: 'del' as const, content })),
      ...midNew.map((content) => ({ type: 'add' as const, content })),
      ...tail,
    ];
  }

  const dp = new Uint16Array((m + 1) * (n + 1));
  const width = n + 1;
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (midOld[i] === midNew[j]) {
        dp[i * width + j] = dp[(i + 1) * width + (j + 1)]! + 1;
      } else {
        const down = dp[(i + 1) * width + j]!;
        const right = dp[i * width + (j + 1)]!;
        dp[i * width + j] = down >= right ? down : right;
      }
    }
  }

  const midOps: Array<{ type: 'context' | 'add' | 'del'; content: string }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (midOld[i] === midNew[j]) {
      midOps.push({ type: 'context', content: midOld[i]! });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j]! >= dp[i * width + (j + 1)]!) {
      midOps.push({ type: 'del', content: midOld[i]! });
      i++;
    } else {
      midOps.push({ type: 'add', content: midNew[j]! });
      j++;
    }
  }
  while (i < m) midOps.push({ type: 'del', content: midOld[i++]! });
  while (j < n) midOps.push({ type: 'add', content: midNew[j++]! });

  return [...head, ...midOps, ...tail];
}

export function computeTextDiffStats(
  beforeText: string,
  afterText: string
): { addedLines: number; removedLines: number } {
  const ops = diffLinesCompact(splitContentLines(beforeText), splitContentLines(afterText));
  let addedLines = 0;
  let removedLines = 0;
  for (const op of ops) {
    if (op.type === 'add') addedLines++;
    else if (op.type === 'del') removedLines++;
  }
  return { addedLines, removedLines };
}

export function buildSyntheticUnifiedDiff(input: {
  filePath: string;
  isNewFile?: boolean;
  edits: Array<{ target: string; replacement: string; startLine?: number }>;
}): string {
  const cleanPath = input.filePath.replace(/^\/+/, '') || input.filePath;
  const out: string[] = [`diff --git a/${cleanPath} b/${cleanPath}`];
  if (input.isNewFile) {
    out.push('new file mode 100644');
    out.push('--- /dev/null');
  } else {
    out.push(`--- a/${cleanPath}`);
  }
  out.push(`+++ b/${cleanPath}`);

  let hasAnyHunk = false;
  for (const edit of input.edits) {
    const oldLines = splitContentLines(edit.target);
    const newLines = splitContentLines(edit.replacement);
    const ops = diffLinesCompact(oldLines, newLines);
    if (!ops.some((o) => o.type !== 'context') && !input.isNewFile) continue;

    // Trim excessive leading/trailing context inside each snippet to at most 3 lines
    let firstChanged = ops.findIndex((o) => o.type !== 'context');
    let lastChanged = -1;
    for (let k = ops.length - 1; k >= 0; k--) {
      if (ops[k]!.type !== 'context') {
        lastChanged = k;
        break;
      }
    }
    if (firstChanged === -1) {
      firstChanged = 0;
      lastChanged = ops.length - 1;
    }
    const sliceStart = Math.max(0, firstChanged - 3);
    const sliceEnd = Math.min(ops.length, lastChanged + 4);
    const trimmedOps = ops.slice(sliceStart, sliceEnd);

    const baseLine = Math.max(1, (edit.startLine ?? 1) + sliceStart);
    const oldCount = trimmedOps.filter((o) => o.type !== 'add').length;
    const newCount = trimmedOps.filter((o) => o.type !== 'del').length;
    out.push(
      `@@ -${input.isNewFile && oldCount === 0 ? 0 : baseLine},${oldCount} +${baseLine},${newCount} @@`
    );
    for (const op of trimmedOps) {
      const prefix = op.type === 'add' ? '+' : op.type === 'del' ? '-' : ' ';
      out.push(`${prefix}${op.content}`);
    }
    hasAnyHunk = true;
  }

  return hasAnyHunk ? out.join('\n') : '';
}
