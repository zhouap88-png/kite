import { createRequire } from 'node:module';
import path from 'node:path';

export interface FileDiagnostic {
  line: number;
  column: number;
  message: string;
}

export interface DiagnosticsOptions {
  workingDir?: string;
  disableTypeScriptProbe?: boolean;
  maxDiagnostics?: number;
}

interface MinimalTsApi {
  JsxEmit: { ReactJSX: number };
  ScriptTarget: { Latest: number };
  DiagnosticCategory: { Error: number };
  flattenDiagnosticMessageText: (msg: unknown, newLine: string) => string;
  transpileModule: (
    input: string,
    options: {
      fileName: string;
      reportDiagnostics: boolean;
      compilerOptions: Record<string, unknown>;
    }
  ) => {
    diagnostics?: Array<{
      category: number;
      messageText: unknown;
      start?: number;
      file?: { getLineAndCharacterOfPosition: (pos: number) => { line: number; character: number } };
    }>;
  };
}

let cachedTs: MinimalTsApi | null | undefined;

function tryLoadTypeScript(workingDir?: string): MinimalTsApi | null {
  if (workingDir) {
    try {
      const wsReq = createRequire(path.join(path.resolve(workingDir), 'package.json'));
      return wsReq('typescript') as MinimalTsApi;
    } catch {
      // fall through to local package probe
    }
  }
  if (cachedTs !== undefined) return cachedTs;
  try {
    const localReq = createRequire(import.meta.url);
    cachedTs = localReq('typescript') as MinimalTsApi;
  } catch {
    cachedTs = null;
  }
  return cachedTs;
}

function checkBalancedDelimiters(source: string): FileDiagnostic[] {
  const stack: Array<{ ch: string; line: number; col: number }> = [];
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
  const closers = new Set(['}', ')', ']']);

  let line = 1;
  let col = 1;
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1] ?? '';

    if (ch === '\n') {
      line++;
      col = 1;
      i++;
      continue;
    }
    // Line comment
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      col += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
      i += 2;
      col += 2;
      continue;
    }
    // String or template literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      i++;
      col++;
      let closed = false;
      while (i < source.length) {
        const c = source[i]!;
        if (c === '\\') {
          i += 2;
          col += 2;
          continue;
        }
        if (c === '\n') {
          if (quote !== '`') break;
          line++;
          col = 1;
          i++;
          continue;
        }
        if (c === quote) {
          closed = true;
          i++;
          col++;
          break;
        }
        i++;
        col++;
      }
      if (!closed) {
        return [{ line: startLine, column: startCol, message: `未闭合的字符串字面量 (${quote})` }];
      }
      continue;
    }

    if (pairs[ch]) {
      stack.push({ ch, line, col });
    } else if (closers.has(ch)) {
      const last = stack.pop();
      if (!last || pairs[last.ch] !== ch) {
        return [{ line, column: col, message: `括号不匹配：遇到多余或错位的 '${ch}'` }];
      }
    }
    i++;
    col++;
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1]!;
    return [
      {
        line: unclosed.line,
        column: unclosed.col,
        message: `未闭合的括号 '${unclosed.ch}'（缺少 '${pairs[unclosed.ch]}'）`,
      },
    ];
  }
  return [];
}

/**
 * Performs fast (<15ms), in-memory syntax diagnostics on newly written/edited source files
 * so Agents can self-correct broken syntax immediately in the next step.
 */
export function checkWrittenFileDiagnostics(
  filePath: string,
  content: string,
  options: DiagnosticsOptions = {}
): FileDiagnostic[] {
  const maxDiagnostics = options.maxDiagnostics ?? 5;
  if (content.length > 512 * 1024) return [];

  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.json') {
    try {
      JSON.parse(content);
      return [];
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const posMatch = /position\s+(\d+)/i.exec(msg);
      let line = 1;
      let column = 1;
      if (posMatch) {
        const offset = Math.min(content.length, Number(posMatch[1]));
        const prefix = content.slice(0, offset);
        const lines = prefix.split('\n');
        line = lines.length;
        column = (lines[lines.length - 1]?.length ?? 0) + 1;
      }
      return [{ line, column, message: `JSON 语法错误: ${msg}` }];
    }
  }

  const tsLikeExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
  if (!tsLikeExts.has(ext)) return [];

  const tsApi = options.disableTypeScriptProbe ? null : tryLoadTypeScript(options.workingDir);
  if (tsApi) {
    try {
      const res = tsApi.transpileModule(content, {
        fileName: path.basename(filePath),
        reportDiagnostics: true,
        compilerOptions: {
          target: tsApi.ScriptTarget.Latest,
          jsx: tsApi.JsxEmit.ReactJSX,
        },
      });
      const diags = (res.diagnostics ?? [])
        .filter((d) => d.category === tsApi.DiagnosticCategory.Error)
        .slice(0, maxDiagnostics)
        .map((d) => {
          const lc =
            d.file && typeof d.start === 'number'
              ? d.file.getLineAndCharacterOfPosition(d.start)
              : { line: 0, character: 0 };
          return {
            line: lc.line + 1,
            column: lc.character + 1,
            message: tsApi.flattenDiagnosticMessageText(d.messageText, ' '),
          };
        });
      return diags;
    } catch {
      // Fall back to zero-dependency lexical check
    }
  }

  return checkBalancedDelimiters(content).slice(0, maxDiagnostics);
}
