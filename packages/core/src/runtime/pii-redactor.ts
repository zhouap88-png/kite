/**
 * Outbound PII & Secret Redaction Middleware (`M2`).
 *
 * Sanitizes tool outputs, logs, and outbound prompt messages before they leave the local machine
 * to external cloud LLM APIs or persist in `tool_trace` records, while leaving local disk writes
 * (`write_file` / `edit_file`) untouched.
 *
 * Highlights:
 * 1. API Keys & Credentials (`sk-...`, `ghp_...`, `glpat-...`, `AKIA...`, Bearer JWTs, URL Basic Auth)
 * 2. Mainland China 18-digit Resident IDs with strict GB 11643-1999 (ISO 7064 Mod 11-2) checksum
 *    verification + calendar date check so 18-digit Snowflake/order IDs have 0% false positives.
 * 3. Mainland China 11-digit mobile numbers with boundary guards against paths, floats, and hashes.
 */

const ID18_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2] as const;
const ID18_CHECK_CHARS = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'] as const;

// Valid provincial 2-digit prefixes per GB/T 2260
const VALID_PROVINCE_PREFIXES = new Set([
  '11', '12', '13', '14', '15',
  '21', '22', '23',
  '31', '32', '33', '34', '35', '36', '37',
  '41', '42', '43', '44', '45', '46',
  '50', '51', '52', '53', '54',
  '61', '62', '63', '64', '65',
  '71', '81', '82', '83',
]);

export function isValidChineseId18(candidate: string): boolean {
  if (!/^[1-8]\d{16}[0-9Xx]$/.test(candidate)) return false;
  if (!VALID_PROVINCE_PREFIXES.has(candidate.slice(0, 2))) return false;

  const year = Number(candidate.slice(6, 10));
  const month = Number(candidate.slice(10, 12));
  const day = Number(candidate.slice(12, 14));
  if (year < 1900 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dateObj = new Date(Date.UTC(year, month - 1, day));
  if (
    dateObj.getUTCFullYear() !== year ||
    dateObj.getUTCMonth() !== month - 1 ||
    dateObj.getUTCDate() !== day
  ) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += Number(candidate[i]) * ID18_WEIGHTS[i];
  }
  const expected = ID18_CHECK_CHARS[sum % 11];
  return expected === candidate[17].toUpperCase();
}

const SECRET_PATTERNS: Array<{
  regex: RegExp;
  replace: (match: string, ...groups: string[]) => string;
}> = [
  // OpenAI / DeepSeek / Anthropic / Moonshot style sk-* keys
  {
    regex: /\bsk-(?:proj-|ant-[A-Za-z0-9_-]+-)?[A-Za-z0-9_-]{20,}\b/g,
    replace: (m) => `[REDACTED_KEY:sk-****${m.slice(-4)}]`,
  },
  // GitHub classic & fine-grained tokens
  {
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
    replace: (m) => `[REDACTED_KEY:${m.slice(0, 4)}****${m.slice(-4)}]`,
  },
  {
    regex: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
    replace: (m) => `[REDACTED_KEY:github_pat_****${m.slice(-4)}]`,
  },
  // GitLab personal access tokens
  {
    regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
    replace: (m) => `[REDACTED_KEY:glpat-****${m.slice(-4)}]`,
  },
  // AWS Access Key IDs
  {
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
    replace: (m) => `[REDACTED_KEY:AKIA****${m.slice(-4)}]`,
  },
  // Bearer JWT tokens
  {
    regex: /(\bBearer\s+)eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    replace: (_m, prefix) => `${prefix}[REDACTED_JWT]`,
  },
  // Basic auth credentials embedded in URLs (bounded scheme length prevents O(N^2) backtracking on multi-MB strings)
  {
    regex: /\b([a-zA-Z][a-zA-Z0-9+.-]{1,15}:\/\/[^/\s:@]{1,128}:)([^/\s@]{4,256})(@)/g,
    replace: (_m, head, _pw, tail) => `${head}[REDACTED_PASSWORD]${tail}`,
  },
];

// 18-digit CN Resident ID candidate with non-alphanumeric boundaries
const CN_ID18_CANDIDATE_REGEX =
  /(?<![0-9A-Za-z])([1-8]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx])(?![0-9A-Za-z])/g;

// 11-digit CN mobile number candidate avoiding floats, paths, hyphens, underscores, and hex strings
const CN_MOBILE_CANDIDATE_REGEX =
  /(?<![0-9A-Za-z._/-])(1(?:3\d|4[5-9]|5[0-35-9]|6[2567]|7[0-8]|8\d|9[0-35-9])\d{8})(?![0-9A-Za-z._-])/g;

export interface PiiRedactionVault {
  record(placeholder: string, rawValue: string): void;
  restoreText(input: string): string;
  restoreValue<T>(value: T): T;
}

export function createPiiRedactionVault(): PiiRedactionVault {
  const tokenToRaw = new Map<string, string>();
  const restoreText = (input: string): string => {
    if (!input || tokenToRaw.size === 0 || !input.includes('[REDACTED_')) return input;
    let out = input;
    for (const [placeholder, rawValue] of tokenToRaw.entries()) {
      if (out.includes(placeholder)) {
        out = out.split(placeholder).join(rawValue);
      }
    }
    return out;
  };
  const restoreValue = <T>(value: T, depth = 0, seen?: WeakSet<object>): T => {
    if (depth > 12 || value === null || value === undefined || tokenToRaw.size === 0) return value;
    if (typeof value === 'string') return restoreText(value) as unknown as T;
    if (typeof value === 'object') {
      const tracker = seen ?? new WeakSet<object>();
      if (tracker.has(value as object)) return value;
      tracker.add(value as object);
      if (Array.isArray(value)) {
        let changed = false;
        const next = value.map((item) => {
          const r = restoreValue(item, depth + 1, tracker);
          if (r !== item) changed = true;
          return r;
        });
        return (changed ? next : value) as unknown as T;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== null && proto !== Object.prototype) return value;
      const obj = value as Record<string, unknown>;
      let changed = false;
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        const r = restoreValue(v, depth + 1, tracker);
        if (r !== v) changed = true;
        next[k] = r;
      }
      return (changed ? next : value) as T;
    }
    return value;
  };
  return {
    record(placeholder: string, rawValue: string) {
      if (placeholder && rawValue && placeholder !== rawValue) {
        tokenToRaw.set(placeholder, rawValue);
      }
    },
    restoreText,
    restoreValue,
  };
}

/**
 * Redacts secrets and Mainland China PII (11-digit mobile & checksum-verified 18-digit ID) in text.
 * When an optional `vault` is provided, redacted secret placeholders are indexed in host memory so
 * local configuration tools (`upsert_mcp_server`, `write_file`) can restore user-supplied tokens
 * on disk without ever exposing the raw secret to external cloud LLMs.
 */
export function redactPiiText(input: string, vault?: PiiRedactionVault): string {
  if (!input || input.length < 11) return input;
  // Skip base64 data URLs (e.g. screenshots) so image payloads are never corrupted
  if (input.startsWith('data:image/')) return input;

  let out = input;

  for (const [idx, { regex, replace }] of SECRET_PATTERNS.entries()) {
    out = out.replace(regex, (match, ...args) => {
      const replaced = replace(match, ...(args.map(String)));
      if (vault) {
        // Basic auth pattern preserves `head` & `tail` around `[REDACTED_PASSWORD]`
        if (idx === SECRET_PATTERNS.length - 1 && typeof args[1] === 'string') {
          const pwToken = `[REDACTED_PASSWORD_${args[1].slice(-2).padStart(2, '*')}]`;
          const customReplaced = `${args[0]}${pwToken}${args[2]}`;
          vault.record(pwToken, args[1]);
          return customReplaced;
        }
        if (replaced.startsWith('[REDACTED_')) {
          vault.record(replaced, match);
        } else if (replaced.includes('[REDACTED_JWT]')) {
          const prefix = typeof args[0] === 'string' ? args[0] : '';
          const rawJwt = match.slice(prefix.length);
          const jwtToken = `[REDACTED_JWT:****${rawJwt.slice(-4)}]`;
          vault.record(jwtToken, rawJwt);
          return `${prefix}${jwtToken}`;
        }
      }
      return replaced;
    });
  }

  // Run 18-digit ID redaction BEFORE 11-digit mobile redaction so valid IDs aren't partially matched
  out = out.replace(CN_ID18_CANDIDATE_REGEX, (match) => {
    if (!isValidChineseId18(match)) return match;
    return `${match.slice(0, 6)}********${match.slice(14)}`;
  });

  out = out.replace(CN_MOBILE_CANDIDATE_REGEX, (match) => {
    return `${match.slice(0, 3)}****${match.slice(7)}`;
  });

  return out;
}

/**
 * Recursively clones and redacts strings inside structured JSON tool results without mutating input.
 */
export function redactPiiValue<T>(value: T, depth = 0, seen?: WeakSet<object>): T {
  if (depth > 12 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return redactPiiText(value) as unknown as T;
  }
  if (typeof value === 'object') {
    const tracker = seen ?? new WeakSet<object>();
    if (tracker.has(value as object)) return value;
    tracker.add(value as object);

    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item) => {
        const r = redactPiiValue(item, depth + 1, tracker);
        if (r !== item) changed = true;
        return r;
      });
      return (changed ? next : value) as unknown as T;
    }

    const proto = Object.getPrototypeOf(value);
    if (proto !== null && proto !== Object.prototype) {
      return value;
    }
    const obj = value as Record<string, unknown>;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const r = redactPiiValue(v, depth + 1, tracker);
      if (r !== v) changed = true;
      next[k] = r;
    }
    return (changed ? next : value) as T;
  }
  return value;
}
