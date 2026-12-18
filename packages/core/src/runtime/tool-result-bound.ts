/**
 * Generic size guard for a single tool result.
 *
 * Every tool in `createRuntimeTools` caps its own output, but `executeBatonRun` used to persist and
 * broadcast whatever `chunk.result` a runtime handed over. A probe with a fake runtime yielding a
 * 28 MB result still produced one 28 MB `tool_trace` row and one 28 MB SSE event, so the bound was
 * only as good as the discipline of each individual tool.
 *
 * The stub keeps the serialized head and tail (the same shape W-09 uses for run text) and states
 * how much was dropped, so an auditor can still see what the tool returned. A stub is never used
 * when it would be larger than the original, and the tool-call / tool-result pairing is untouched —
 * only the content changes.
 */

import { redactPiiText, redactPiiValue } from './pii-redactor.js';

/** Serialized-size budget for one tool result. Sits above the largest legitimate tool output
 *  (`read_file` is capped at 100k chars) and ~140x below the pathological case. */
export const MAX_TOOL_RESULT_CHARS = 200_000;

export function boundToolResult(
  result: unknown,
  maxChars: number = MAX_TOOL_RESULT_CHARS,
  options?: { redactPii?: boolean }
): unknown {
  const shouldRedact = options?.redactPii !== false;

  // Serialize & bound FIRST so circular objects are caught immediately and multi-MB blobs are
  // sliced down to `maxChars` BEFORE running PII regexes on the kept text!
  let rawSerialized: string;
  try {
    rawSerialized = JSON.stringify(result) ?? 'null';
  } catch {
    return {
      __unserializable: true,
      note: '工具结果无法序列化（可能含循环引用），已整体省略。',
    };
  }

  if (rawSerialized.length <= maxChars) {
    return shouldRedact ? redactPiiValue(result) : result;
  }

  const rawHead = rawSerialized.slice(0, Math.ceil(maxChars / 2));
  const rawTail = rawSerialized.slice(rawSerialized.length - Math.floor(maxChars / 2));
  const head = shouldRedact ? redactPiiText(rawHead) : rawHead;
  const tail = shouldRedact ? redactPiiText(rawTail) : rawTail;
  const stub = {
    __truncated: true,
    originalChars: rawSerialized.length,
    note: `工具结果超出单条上限（${maxChars} 字符），已保留序列化文本的开头与结尾，完整结果未落库。`,
    preview: `${head}\n…（已省略中间 ${rawSerialized.length - maxChars} 字符）\n${tail}`,
  };

  // A marker that is bigger than the thing it marks helps nobody.
  if (JSON.stringify(stub).length >= rawSerialized.length) {
    return shouldRedact ? redactPiiValue(result) : result;
  }
  return stub;
}
