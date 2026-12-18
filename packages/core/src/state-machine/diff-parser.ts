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
