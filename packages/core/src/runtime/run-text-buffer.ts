/**
 * Bounded accumulator for the assistant text of a single agent run.
 *
 * A run streams `text_delta` chunks for as long as the model keeps talking. Concatenating them
 * into one string made both the in-process memory and the single persisted group message grow
 * without limit (probe: 20k deltas x 180 B -> one 3.6 MB `text` row with `syncToIm: true`).
 *
 * Splitting the text into several messages is *not* the fix: `ContextCompiler` keeps only the
 * newest 24 messages and truncates each to 2000 chars, so N parts would evict the real
 * conversation and eat the whole 14000-char dialogue budget (probe: 3400 -> 14000 chars).
 * Keeping one message with head + tail and an explicit elision note preserves both the opening
 * framing and the closing conclusion without inflating any downstream budget.
 */

/** Persisted length budget for one run's assistant text (head + tail, note excluded). */
export const MAX_PERSISTED_RUN_TEXT_CHARS = 20_000;

/** Below this the two halves plus the elision note would no longer carry useful content. */
export const MIN_BOUNDED_RUN_TEXT_CHARS = 200;

export interface BoundedRunText {
  append(chunk: string): void;
  toString(): string;
  /** True once at least one character had to be dropped. */
  readonly truncated: boolean;
  /** Number of characters dropped from the middle. */
  readonly elidedChars: number;
}

export function createBoundedRunText(
  maxChars: number = MAX_PERSISTED_RUN_TEXT_CHARS
): BoundedRunText {
  if (!Number.isFinite(maxChars) || maxChars < MIN_BOUNDED_RUN_TEXT_CHARS) {
    throw new RangeError(
      `maxChars must be a finite number >= ${MIN_BOUNDED_RUN_TEXT_CHARS}, got ${maxChars}`
    );
  }

  const headLimit = Math.ceil(maxChars / 2);
  const tailLimit = Math.floor(maxChars / 2);
  let head = '';
  let tail = '';
  let elided = 0;

  return {
    append(chunk: string) {
      if (!chunk) return;
      let rest = chunk;
      if (head.length < headLimit) {
        const take = Math.min(headLimit - head.length, rest.length);
        head += rest.slice(0, take);
        rest = rest.slice(take);
      }
      if (!rest) return;
      tail += rest;
      if (tail.length > tailLimit) {
        const overflow = tail.length - tailLimit;
        elided += overflow;
        tail = tail.slice(overflow);
      }
    },
    get truncated() {
      return elided > 0;
    },
    get elidedChars() {
      return elided;
    },
    toString() {
      if (elided === 0) return head + tail;
      const total = head.length + tail.length + elided;
      return (
        `${head}\n\n…（本次运行共输出 ${total} 字符，` +
        `此处已省略中间 ${elided} 字符，仅保留开头与结尾）\n\n${tail}`
      );
    },
  };
}
