export interface ModelRatePerMillion {
  inputUsd: number;
  outputUsd: number;
}

const PRICING_RULES: Array<{ match: RegExp; rate: ModelRatePerMillion }> = [
  { match: /^demo$/i, rate: { inputUsd: 0, outputUsd: 0 } },
  { match: /opus/i, rate: { inputUsd: 15, outputUsd: 75 } },
  { match: /haiku/i, rate: { inputUsd: 0.8, outputUsd: 4 } },
  { match: /sonnet|claude/i, rate: { inputUsd: 3, outputUsd: 15 } },
  { match: /gpt-4o-mini|gpt-4\.1-mini|gpt-4\.1-nano/i, rate: { inputUsd: 0.15, outputUsd: 0.6 } },
  { match: /\bo3\b|o1/i, rate: { inputUsd: 10, outputUsd: 40 } },
  { match: /gpt-4|openai/i, rate: { inputUsd: 2.5, outputUsd: 10 } },
  { match: /deepseek-reasoner|r1/i, rate: { inputUsd: 0.55, outputUsd: 2.19 } },
  { match: /deepseek/i, rate: { inputUsd: 0.27, outputUsd: 1.1 } },
  { match: /ollama|local|llama|qwen/i, rate: { inputUsd: 0, outputUsd: 0 } },
];

const DEFAULT_RATE: ModelRatePerMillion = { inputUsd: 3, outputUsd: 15 };

/**
 * Calculates accurate USD cost from input/output token counts based on model or provider name.
 * Note: exported also via browser-safe helpers when needed.
 */
export function calculateModelCostUsd(
  modelOrProvider: string,
  inputTokens: number,
  outputTokens: number
): number {
  if (inputTokens <= 0 && outputTokens <= 0) return 0;
  const key = (modelOrProvider || '').trim();
  const matched = PRICING_RULES.find((r) => r.match.test(key))?.rate ?? DEFAULT_RATE;
  const usd = (inputTokens / 1_000_000) * matched.inputUsd + (outputTokens / 1_000_000) * matched.outputUsd;
  return Number(usd.toFixed(6));
}

export function isRetryableProviderError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|rate.?limit|overloaded|502|503|504|timeout|ECONNRESET|ETIMEDOUT/i.test(msg);
}

export async function withRetryAndFallback<T>(
  runPrimary: () => Promise<T>,
  options?: {
    maxRetries?: number;
    baseDelayMs?: number;
    runFallback?: () => Promise<T>;
    signal?: AbortSignal;
  }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.baseDelayMs ?? 400;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options?.signal?.aborted) throw new Error('Aborted');
    try {
      return await runPrimary();
    } catch (err) {
      lastError = err;
      if (!isRetryableProviderError(err) || attempt === maxRetries) {
        break;
      }
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
    }
  }

  if (options?.runFallback && !options?.signal?.aborted) {
    return options.runFallback();
  }

  throw lastError;
}
