import { spawn, type ChildProcess } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { stopWindowsTree } from './windows-process.js';

const MAX_FETCH_BYTES = 6 * 1024 * 1024;
const DEFAULT_MAX_MARKDOWN_CHARS = 80_000;
const MAX_REDIRECT_HOPS = 6;
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 32;

interface FetchCacheEntry {
  cachedAt: number;
  finalUrl: string;
  status: number;
  contentType: string;
  title: string;
  content: string;
  truncated: boolean;
}

const fetchCache = new Map<string, FetchCacheEntry>();

export function clearWebFetchCacheForTests(): void {
  fetchCache.clear();
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, private RFC1918,
 * link-local / cloud metadata (`169.254.169.254`), CGNAT, or multicast ranges.
 */
export function isPrivateOrReservedIp(rawIp: string): {
  isPrivate: boolean;
  isLoopback: boolean;
} {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '').toLowerCase();

  if (ip.startsWith('::ffff:')) {
    const mappedV4 = ip.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIp(mappedV4);
    }
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
    const [a, b] = parts;
    if (a === 127) return { isPrivate: true, isLoopback: true };
    if (
      a === 0 ||
      a === 10 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    ) {
      return { isPrivate: true, isLoopback: false };
    }
    return { isPrivate: false, isLoopback: false };
  }

  if (net.isIPv6(ip)) {
    if (ip === '::1') return { isPrivate: true, isLoopback: true };
    if (
      ip === '::' ||
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb') ||
      ip.startsWith('ff')
    ) {
      return { isPrivate: true, isLoopback: false };
    }
    return { isPrivate: false, isLoopback: false };
  }

  return { isPrivate: false, isLoopback: false };
}

export async function validateSafeHttpUrl(
  rawUrl: string,
  options?: { allowLocalhost?: boolean; skipDnsLookup?: boolean }
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: `非法 URL 格式：${rawUrl}` };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: `仅允许访问 http:// 或 https:// 协议（已拒绝 ${parsed.protocol}）`,
    };
  }

  const allowLocalhost = Boolean(options?.allowLocalhost);
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (!host) {
    return { ok: false, error: 'URL 缺少有效主机名' };
  }

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return allowLocalhost
      ? { ok: true, url: parsed }
      : { ok: false, error: '安全策略已拦截访问本机回环地址 (localhost)' };
  }

  if (
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: `安全策略已拦截访问内网元数据主机 (${host})` };
  }

  if (net.isIP(host)) {
    const check = isPrivateOrReservedIp(host);
    if (check.isLoopback && allowLocalhost) {
      return { ok: true, url: parsed };
    }
    if (check.isPrivate) {
      return {
        ok: false,
        error: `SSRF 防护已拦截访问私网/保留地址 (${host})`,
      };
    }
    return { ok: true, url: parsed };
  }

  if (!options?.skipDnsLookup) {
    try {
      const records = await dns.promises.lookup(host, { all: true, verbatim: true });
      for (const rec of records) {
        const check = isPrivateOrReservedIp(rec.address);
        if (check.isLoopback && allowLocalhost) continue;
        if (check.isPrivate) {
          return {
            ok: false,
            error: `SSRF 防护已拦截域名 ${host}（解析至内网/保留地址 ${rec.address}）`,
          };
        }
      }
    } catch (err) {
      return {
        ok: false,
        error: `域名解析失败 (${host}): ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  return { ok: true, url: parsed };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

/**
 * Converts raw HTML into clean, token-efficient Markdown while preserving
 * document title, headings, code blocks, links, and list structure.
 */
export function htmlToCleanMarkdown(rawHtml: string, baseUrl?: string): {
  title: string;
  markdown: string;
} {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim())
    : '';

  let body = rawHtml;
  const mainMatch = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(rawHtml);
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(rawHtml);
  if (mainMatch && mainMatch[2].length > 200) {
    body = mainMatch[2];
  } else if (bodyMatch) {
    body = bodyMatch[1];
  }

  // Strip non-content blocks
  body = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|canvas|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  // Extract fenced <pre> blocks before stripping tags so indentation survives
  const preBlocks: string[] = [];
  body = body.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => {
    const cleaned = decodeHtmlEntities(
      inner.replace(/<\/?code\b[^>]*>/gi, '').replace(/<[^>]+>/g, '')
    ).trim();
    const idx = preBlocks.length;
    preBlocks.push(`\n\`\`\`\n${cleaned}\n\`\`\`\n`);
    return `\n@@KITE_PRE_BLOCK_${idx}@@\n`;
  });

  // Inline code
  body = body.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => {
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    return text ? `\`${text}\`` : '';
  });

  // Headings h1-h6
  body = body.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) => {
    const hashes = '#'.repeat(Number.parseInt(level, 10));
    const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    return text ? `\n\n${hashes} ${text}\n\n` : '';
  });

  // Links <a href="...">
  body = body.replace(
    /<a\b[^>]*href=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi,
    (_, _q: string, href: string, inner: string) => {
      const label = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!label) return '';
      if (href.startsWith('javascript:') || href.startsWith('#')) return label;
      let resolved = href.trim();
      if (baseUrl) {
        try {
          resolved = new URL(resolved, baseUrl).href;
        } catch {
          // keep raw href
        }
      }
      return `[${label}](${resolved})`;
    }
  );

  // List items & structural line breaks
  body = body
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|tr|blockquote|ul|ol|table)>/gi, '\n\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '');

  body = decodeHtmlEntities(body);

  // Restore fenced code blocks
  body = body.replace(/@@KITE_PRE_BLOCK_(\d+)@@/g, (_, idxStr: string) => {
    return preBlocks[Number.parseInt(idxStr, 10)] ?? '';
  });

  const normalized = body
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, markdown: normalized };
}

export interface WebFetchResult {
  ok: boolean;
  url: string;
  finalUrl?: string;
  status?: number;
  contentType?: string;
  title?: string;
  content?: string;
  truncated?: boolean;
  fromCache?: boolean;
  error?: string;
}

export async function fetchSafeWebPage(
  rawUrl: string,
  options?: {
    allowLocalhost?: boolean;
    maxChars?: number;
    timeoutMs?: number;
    bypassCache?: boolean;
  }
): Promise<WebFetchResult> {
  const maxChars = options?.maxChars ?? DEFAULT_MAX_MARKDOWN_CHARS;
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const cacheKey = `${rawUrl.trim()}::${maxChars}`;

  if (!options?.bypassCache) {
    const hit = fetchCache.get(cacheKey);
    if (hit && Date.now() - hit.cachedAt < CACHE_TTL_MS) {
      return {
        ok: true,
        url: rawUrl,
        finalUrl: hit.finalUrl,
        status: hit.status,
        contentType: hit.contentType,
        title: hit.title,
        content: hit.content,
        truncated: hit.truncated,
        fromCache: true,
      };
    }
  }

  let currentUrl = rawUrl.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const check = await validateSafeHttpUrl(currentUrl, {
        allowLocalhost: options?.allowLocalhost,
      });
      if (!check.ok) {
        return { ok: false, url: rawUrl, error: check.error };
      }

      response = await fetch(check.url.href, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) KiteHarness/0.3.3 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/json,text/plain,text/markdown,*/*;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        currentUrl = new URL(location, check.url.href).href;
        if (hop === MAX_REDIRECT_HOPS) {
          return { ok: false, url: rawUrl, error: `重定向次数超过上限 (${MAX_REDIRECT_HOPS})` };
        }
        continue;
      }
      currentUrl = check.url.href;
      break;
    }

    if (!response) {
      return { ok: false, url: rawUrl, error: '未收到有效 HTTP 响应' };
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (
      contentType.startsWith('image/') ||
      contentType.startsWith('audio/') ||
      contentType.startsWith('video/') ||
      contentType.includes('application/octet-stream') ||
      contentType.includes('application/zip')
    ) {
      return {
        ok: false,
        url: rawUrl,
        finalUrl: currentUrl,
        status: response.status,
        contentType,
        error: `目标地址返回二进制媒体内容 (${contentType})，web_fetch 仅用于读取网页/文本/JSON`,
      };
    }

    // Read body with byte ceiling
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_FETCH_BYTES) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }
    }
    const rawText = Buffer.concat(chunks).toString('utf-8');

    let title = '';
    let formatted = rawText;
    if (contentType.includes('html') || /<!doctype html|<html\b/i.test(rawText.slice(0, 500))) {
      const converted = htmlToCleanMarkdown(rawText, currentUrl);
      title = converted.title;
      formatted = converted.markdown;
    } else if (contentType.includes('json')) {
      try {
        formatted = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        formatted = rawText;
      }
    }

    const truncated = formatted.length > maxChars;
    const bounded = truncated
      ? `${formatted.slice(0, maxChars)}\n\n...[内容超过 ${maxChars} 字符已截断]`
      : formatted;

    if (response.ok) {
      if (fetchCache.size >= CACHE_MAX_ENTRIES) {
        const oldestKey = fetchCache.keys().next().value;
        if (oldestKey) fetchCache.delete(oldestKey);
      }
      fetchCache.set(cacheKey, {
        cachedAt: Date.now(),
        finalUrl: currentUrl,
        status: response.status,
        contentType,
        title,
        content: bounded,
        truncated,
      });
    }

    return {
      ok: response.ok,
      url: rawUrl,
      finalUrl: currentUrl,
      status: response.status,
      contentType,
      title,
      content: bounded,
      truncated,
      ...(response.ok ? {} : { error: `HTTP ${response.status} ${response.statusText}` }),
    };
  } catch (err) {
    return {
      ok: false,
      url: rawUrl,
      error: `抓取网页失败: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Zero-Vendor-Lock-In Web Search (`web_search`)
// ---------------------------------------------------------------------------

export interface WebSearchItem {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResult {
  ok: boolean;
  query: string;
  provider: 'tavily' | 'brave' | 'bing_rss' | 'duckduckgo' | 'none';
  answer?: string;
  results: WebSearchItem[];
  error?: string;
}

export function parseBingRssXml(xml: string, limit = 8): WebSearchItem[] {
  const items: WebSearchItem[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const title = decodeHtmlEntities(
      (/<title>([\s\S]*?)<\/title>/i.exec(block)?.[1] ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    ).trim();
    const url = decodeHtmlEntities(
      (/<link>([\s\S]*?)<\/link>/i.exec(block)?.[1] ?? '').trim()
    );
    const snippet = decodeHtmlEntities(
      (/<description>([\s\S]*?)<\/description>/i.exec(block)?.[1] ?? '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/\s+/g, ' ')
      .trim();
    if (title && url.startsWith('http')) {
      items.push({ title, url, snippet });
    }
  }
  return items;
}

export function parseDuckDuckGoHtml(html: string, limit = 8): WebSearchItem[] {
  const items: WebSearchItem[] = [];
  const linkRegex =
    /<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex =
    /<(?:a|div)\b[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi;

  const links: Array<{ url: string; title: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(html)) !== null && links.length < limit) {
    let rawHref = decodeHtmlEntities(m[1]);
    try {
      const parsed = new URL(rawHref, 'https://duckduckgo.com');
      const uddg = parsed.searchParams.get('uddg');
      if (uddg) rawHref = uddg;
    } catch {
      // keep rawHref
    }
    const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (title && rawHref.startsWith('http')) {
      links.push({ url: rawHref, title });
    }
  }

  const snippets: string[] = [];
  while ((m = snippetRegex.exec(html)) !== null && snippets.length < links.length) {
    snippets.push(
      decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
    );
  }

  for (let i = 0; i < links.length; i++) {
    items.push({
      title: links[i].title,
      url: links[i].url,
      snippet: snippets[i] ?? '',
    });
  }
  return items;
}

export async function executeWebSearch(
  query: string,
  options?: { limit?: number; timeoutMs?: number }
): Promise<WebSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { ok: false, query, provider: 'none', results: [], error: '搜索关键词不能为空' };
  }
  const limit = Math.min(Math.max(options?.limit ?? 6, 1), 12);
  const timeoutMs = options?.timeoutMs ?? 12_000;

  // 1) Tavily API if configured
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (tavilyKey) {
    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: tavilyKey,
          query: trimmed,
          max_results: limit,
          include_answer: true,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          answer?: string;
          results?: Array<{ title?: string; url?: string; content?: string }>;
        };
        return {
          ok: true,
          query: trimmed,
          provider: 'tavily',
          answer: data.answer,
          results: (data.results ?? [])
            .filter((r) => r.url)
            .slice(0, limit)
            .map((r) => ({
              title: r.title ?? r.url!,
              url: r.url!,
              snippet: (r.content ?? '').slice(0, 400),
            })),
        };
      }
    } catch {
      // fall through to next provider
    }
  }

  // 2) Brave Search API if configured
  const braveKey = process.env.BRAVE_API_KEY?.trim();
  if (braveKey) {
    try {
      const u = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(trimmed)}&count=${limit}`;
      const res = await fetch(u, {
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': braveKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
        };
        return {
          ok: true,
          query: trimmed,
          provider: 'brave',
          results: (data.web?.results ?? [])
            .filter((r) => r.url)
            .slice(0, limit)
            .map((r) => ({
              title: r.title ?? r.url!,
              url: r.url!,
              snippet: decodeHtmlEntities((r.description ?? '').replace(/<[^>]+>/g, '')).slice(0, 400),
            })),
        };
      }
    } catch {
      // fall through to zero-key search
    }
  }

  // 3) Zero-config Bing RSS (reachable directly in both domestic China & global networks)
  for (const endpoint of [
    `https://cn.bing.com/search?format=rss&count=${limit}&q=${encodeURIComponent(trimmed)}`,
    `https://www.bing.com/search?format=rss&count=${limit}&q=${encodeURIComponent(trimmed)}`,
  ]) {
    try {
      const res = await fetch(endpoint, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 KiteHarness/0.3.3 Safari/537.36',
          Accept: 'application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const xml = await res.text();
        const items = parseBingRssXml(xml, limit);
        if (items.length > 0) {
          return {
            ok: true,
            query: trimmed,
            provider: 'bing_rss',
            results: items,
          };
        }
      }
    } catch {
      // try next endpoint
    }
  }

  // 4) Zero-config DuckDuckGo HTML fallback
  try {
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 KiteHarness/0.3.3 Safari/537.36',
        },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (res.ok) {
      const html = await res.text();
      const items = parseDuckDuckGoHtml(html, limit);
      return {
        ok: true,
        query: trimmed,
        provider: 'duckduckgo',
        results: items,
      };
    }
  } catch (err) {
    return {
      ok: false,
      query: trimmed,
      provider: 'none',
      results: [],
      error: `联网检索不可达（可配置 TAVILY_API_KEY 或检查网络）：${err instanceof Error ? err.message : String(err)}`,
    };
  }

  return {
    ok: false,
    query: trimmed,
    provider: 'none',
    results: [],
    error: '未获取到搜索结果',
  };
}

// ---------------------------------------------------------------------------
// Zero-Dependency Native CDP Headless Browser (`browser_inspect` + Gate Visual Proof)
// ---------------------------------------------------------------------------

export interface BrowserInspectAction {
  type: 'click' | 'fill' | 'wait' | 'evaluate';
  /** CSS selector or visible button/link text (for click) or placeholder/label (for fill). */
  target?: string;
  /** Input text for `fill`, or JS expression for `evaluate`. */
  value?: string;
  /** Milliseconds to wait (for `wait`). */
  waitMs?: number;
}

export interface BrowserElementSummary {
  role: 'button' | 'link' | 'input' | 'heading';
  label: string;
  selectorHint: string;
  href?: string;
}

export interface BrowserInspectResult {
  ok: boolean;
  url: string;
  finalUrl?: string;
  title?: string;
  browserBinary?: string;
  consoleErrors: string[];
  pageErrors: string[];
  networkErrors: string[];
  elements: BrowserElementSummary[];
  visibleText: string;
  actionResults: Array<{ action: string; ok: boolean; detail?: string }>;
  screenshotPath?: string;
  screenshotDataUrl?: string;
  error?: string;
}

export function resolveLocalBrowserBinary(platform: NodeJS.Platform = process.platform): string | null {
  const envOverride = process.env.KITE_CHROME_PATH?.trim();
  if (envOverride && fs.existsSync(envOverride)) {
    return envOverride;
  }

  const candidates: string[] =
    platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
        ]
      : platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
            '/snap/bin/chromium',
          ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // ignore
    }
  }
  return null;
}

class MinimalCdpSession {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (val: Record<string, unknown>) => void; reject: (err: Error) => void }
  >();
  private listeners = new Map<string, Array<(params: Record<string, unknown>) => void>>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          result?: Record<string, unknown>;
          error?: { message?: string };
        };
        if (typeof msg.id === 'number') {
          const waiter = this.pending.get(msg.id);
          if (!waiter) return;
          this.pending.delete(msg.id);
          if (msg.error) {
            waiter.reject(new Error(msg.error.message ?? 'CDP error'));
          } else {
            waiter.resolve(msg.result ?? {});
          }
          return;
        }
        if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) fn(msg.params ?? {});
          }
        }
      } catch {
        // ignore malformed frame
      }
    });
    this.ws.addEventListener('close', () => {
      for (const [, waiter] of this.pending) {
        waiter.reject(new Error('CDP WebSocket closed'));
      }
      this.pending.clear();
    });
  }

  static async connect(wsUrl: string, timeoutMs = 8000): Promise<MinimalCdpSession> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error('CDP WebSocket 连接超时'));
      }, timeoutMs);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new MinimalCdpSession(ws));
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP WebSocket 连接失败'));
        },
        { once: true }
      );
    });
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): void {
    const list = this.listeners.get(method) ?? [];
    list.push(handler);
    this.listeners.set(method, list);
  }

  send(method: string, params: Record<string, unknown> = {}, timeoutMs = 10_000): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 指令超时: ${method}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  requestBrowserClose(): boolean {
    // Chrome can disconnect before it acknowledges this command. Wait for the
    // child to close its pipes instead of waiting for a protocol response.
    try {
      this.ws.send(JSON.stringify({ id: this.nextId++, method: 'Browser.close' }));
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function waitForPreviewPage(child: ChildProcess, port: string, launchDeadline: number): Promise<string> {
  // Edge can announce its DevTools port before it creates the first page.
  // Only poll target discovery. Navigation and user actions must run once.
  const deadline = Math.min(launchDeadline, Date.now() + 4_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
  try {
    while (!controller.signal.aborted && Date.now() < deadline) {
      if (child.exitCode != null || child.signalCode != null) {
        throw new Error('无头浏览器提前退出');
      }
      const list = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal });
      if (!list.ok) throw new Error(`浏览器调试目标查询失败 (HTTP ${list.status})`);
      const targets = (await list.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page?.webSocketDebuggerUrl) {
        // Browser.close must only go to the endpoint of this disposable launch.
        const socket = new URL(page.webSocketDebuggerUrl);
        if (socket.origin !== `ws://127.0.0.1:${port}` || socket.username || socket.password) {
          throw new Error('浏览器 Page 调试地址与预览端口不一致');
        }
        return socket.href;
      }
      const remaining = deadline - Date.now();
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.min(100, remaining)));
    }
  } finally {
    clearTimeout(timer);
  }
  throw new Error('未找到可用的浏览器 Page 调试目标');
}

function trackPreviewBrowser(child: ChildProcess) {
  let closed = false;
  const done = new Promise<void>((resolve) => {
    child.once('close', () => {
      closed = true;
      resolve();
    });
  });
  async function waitForClose() {
    if (closed) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => { timer = setTimeout(resolve, 1_500); });
    await Promise.race([done, deadline]);
    clearTimeout(timer);
  }

  return async (session: MinimalCdpSession | null) => {
    if (!closed && session?.requestBrowserClose()) await waitForClose();
    session?.close();
    if (closed) return;
    if (child.exitCode == null && child.signalCode == null) {
      if (process.platform === 'win32' && child.pid) stopWindowsTree(child);
      else child.kill('SIGKILL');
    }
    await waitForClose();
  };
}

const SNAPSHOT_EXTRACTOR_JS = `(() => {
  const clean = (s, max = 120) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, max);
  const hintFor = (el) => {
    if (el.id) return '#' + CSS.escape(el.id);
    const testId = el.getAttribute('data-testid');
    if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
    const name = el.getAttribute('name');
    if (name) return el.tagName.toLowerCase() + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
    const ph = el.getAttribute('placeholder');
    if (ph) return el.tagName.toLowerCase() + '[placeholder="' + clean(ph, 40).replace(/"/g, '\\\\"') + '"]';
    return el.tagName.toLowerCase();
  };
  const elements = [];
  const seen = new Set();
  const nodes = document.querySelectorAll('h1,h2,h3,button,a[href],input,textarea,select,[role="button"]');
  for (const el of nodes) {
    if (elements.length >= 60) break;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const tag = el.tagName.toLowerCase();
    let role = 'button';
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') role = 'heading';
    else if (tag === 'a') role = 'link';
    else if (tag === 'input' || tag === 'textarea' || tag === 'select') role = 'input';
    const label = clean(
      el.innerText ||
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.value ||
      el.getAttribute('title') ||
      ''
    );
    const selectorHint = hintFor(el);
    const key = role + ':' + label + ':' + selectorHint;
    if (!label && role !== 'input') continue;
    if (seen.has(key)) continue;
    seen.add(key);
    const item = { role, label: label || '(空输入框)', selectorHint };
    if (role === 'link' && el.href) item.href = el.href;
    elements.push(item);
  }
  const visibleText = clean(document.body ? document.body.innerText : '', 10000);
  return {
    title: document.title || '',
    finalUrl: location.href,
    elements,
    visibleText,
  };
})()`;

export async function inspectBrowserPage(input: {
  url: string;
  allowLocalhost?: boolean;
  actions?: BrowserInspectAction[];
  captureScreenshot?: boolean;
  screenshotDir?: string;
  /** Avoid even transient profile files when the system temp directory is inside a working tree. */
  workspaceRoots?: readonly string[];
  viewportWidth?: number;
  viewportHeight?: number;
  timeoutMs?: number;
}): Promise<BrowserInspectResult> {
  const urlCheck = await validateSafeHttpUrl(input.url, {
    allowLocalhost: input.allowLocalhost ?? true,
  });
  if (!urlCheck.ok) {
    return {
      ok: false,
      url: input.url,
      consoleErrors: [],
      pageErrors: [],
      networkErrors: [],
      elements: [],
      visibleText: '',
      actionResults: [],
      error: urlCheck.error,
    };
  }

  const binary = resolveLocalBrowserBinary();
  if (!binary) {
    return {
      ok: false,
      url: input.url,
      consoleErrors: [],
      pageErrors: [],
      networkErrors: [],
      elements: [],
      visibleText: '',
      actionResults: [],
      error:
        '未检测到本机 Chrome / Edge / Brave / Chromium 浏览器（可通过 KITE_CHROME_PATH 指定可执行文件路径）',
    };
  }

  const width = Math.min(Math.max(input.viewportWidth ?? 1280, 360), 1920);
  const height = Math.min(Math.max(input.viewportHeight ?? 800, 360), 1400);
  const timeoutMs = input.timeoutMs ?? 20_000;
  let profileDir: string | undefined;

  const launch = () => spawn(
    binary,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      // Disposable previews must never ask macOS for the user's Chrome Safe Storage key.
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      `--window-size=${width},${height}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-extensions',
      '--disable-sync',
      '--mute-audio',
      '--hide-scrollbars',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  let session: MinimalCdpSession | null = null;
  let stopBrowser: ReturnType<typeof trackPreviewBrowser> | undefined;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const networkErrors: string[] = [];
  const actionResults: Array<{ action: string; ok: boolean; detail?: string }> = [];

  try {
    const tempRoot = fs.realpathSync.native(os.tmpdir());
    for (const root of new Set(input.workspaceRoots)) {
      const rel = path.relative(fs.realpathSync.native(root), tempRoot);
      if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) {
        throw new Error('浏览器临时目录位于项目内，请将系统临时目录移到工作区外。');
      }
    }
    profileDir = fs.mkdtempSync(path.join(tempRoot, 'kite-cdp-profile-'));
    const child = launch();
    stopBrowser = trackPreviewBrowser(child);
    const launchBudget = Math.min(timeoutMs, 20_000);
    const launchDeadline = Date.now() + launchBudget;
    const browserWsUrl = await new Promise<string>((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => {
        reject(new Error('启动无头浏览器超时（未收到 DevTools WebSocket 端口）'));
      }, launchBudget);
      child.stderr.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf-8');
        const match = /DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s\r\n]+)/.exec(stderrBuf);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`无头浏览器提前退出 (code=${code ?? 'null'})`));
      });
      child.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const portMatch = /:(\d+)\//.exec(browserWsUrl);
    const debugPort = portMatch ? portMatch[1] : '';
    const pageSocket = await waitForPreviewPage(child, debugPort, launchDeadline);
    session = await MinimalCdpSession.connect(pageSocket, 6000);
    await Promise.all([
      session.send('Page.enable'),
      session.send('Runtime.enable'),
      session.send('Log.enable'),
      session.send('Network.enable'),
      session.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      }),
    ]);

    session.on('Runtime.consoleAPICalled', (params) => {
      const type = String(params.type ?? '');
      if (type !== 'error' && type !== 'warning') return;
      const args = Array.isArray(params.args) ? params.args : [];
      const text = args
        .map((a: Record<string, unknown>) => String(a.value ?? a.description ?? ''))
        .filter(Boolean)
        .join(' ');
      if (text && consoleErrors.length < 25) {
        consoleErrors.push(`[console.${type}] ${text.slice(0, 400)}`);
      }
    });

    session.on('Runtime.exceptionThrown', (params) => {
      const details = (params.exceptionDetails ?? {}) as {
        text?: string;
        exception?: { description?: string };
      };
      const desc = details.exception?.description || details.text || 'Uncaught exception';
      if (pageErrors.length < 20) {
        pageErrors.push(String(desc).slice(0, 500));
      }
    });

    session.on('Log.entryAdded', (params) => {
      const entry = (params.entry ?? {}) as { level?: string; text?: string; url?: string };
      if (entry.level === 'error' && entry.text && consoleErrors.length < 25) {
        consoleErrors.push(`[browser] ${entry.text.slice(0, 300)}${entry.url ? ` (${entry.url})` : ''}`);
      }
    });

    session.on('Network.responseReceived', (params) => {
      const resp = (params.response ?? {}) as { status?: number; url?: string };
      if (typeof resp.status === 'number' && resp.status >= 400 && networkErrors.length < 20) {
        networkErrors.push(`HTTP ${resp.status} ${String(resp.url ?? '').slice(0, 200)}`);
      }
    });

    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    const loadDone = new Promise<void>((resolve) => {
      session!.on('Page.loadEventFired', () => resolve());
      loadTimer = setTimeout(resolve, Math.min(timeoutMs, 10_000));
    });

    try {
      await session.send('Page.navigate', { url: urlCheck.url.href }, timeoutMs);
      await loadDone;
    } finally {
      clearTimeout(loadTimer);
    }
    // Allow client-side SPA frameworks (React/Vue) one brief hydration frame
    await new Promise((r) => setTimeout(r, 350));

    // Execute optional interactive actions
    for (const act of input.actions ?? []) {
      if (act.type === 'wait') {
        const ms = Math.min(Math.max(act.waitMs ?? 500, 50), 8000);
        await new Promise((r) => setTimeout(r, ms));
        actionResults.push({ action: `wait(${ms}ms)`, ok: true });
      } else if (act.type === 'click' && act.target) {
        const expr = `(() => {
          const target = ${JSON.stringify(act.target)};
          let el = null;
          try { el = document.querySelector(target); } catch {}
          if (!el) {
            const candidates = Array.from(document.querySelectorAll('button,a,[role="button"],input[type="submit"],input[type="button"]'));
            el = candidates.find(c => (c.innerText || c.value || c.getAttribute('aria-label') || '').trim().includes(target)) || null;
          }
          if (!el) return { ok: false, detail: '未找到目标元素: ' + target };
          el.click();
          return { ok: true, detail: '已点击 ' + (el.tagName || '').toLowerCase() };
        })()`;
        const evalRes = await session.send('Runtime.evaluate', {
          expression: expr,
          returnByValue: true,
          awaitPromise: true,
        });
        const val = ((evalRes.result as { value?: { ok?: boolean; detail?: string } })?.value) ?? {
          ok: false,
        };
        actionResults.push({
          action: `click(${act.target})`,
          ok: Boolean(val.ok),
          detail: val.detail,
        });
        await new Promise((r) => setTimeout(r, 250));
      } else if (act.type === 'fill' && act.target) {
        const expr = `(() => {
          const target = ${JSON.stringify(act.target)};
          const text = ${JSON.stringify(act.value ?? '')};
          let el = null;
          try { el = document.querySelector(target); } catch {}
          if (!el) {
            const inputs = Array.from(document.querySelectorAll('input,textarea'));
            el = inputs.find(i =>
              (i.getAttribute('placeholder') || '').includes(target) ||
              (i.getAttribute('aria-label') || '').includes(target) ||
              (i.getAttribute('name') || '') === target
            ) || null;
          }
          if (!el) return { ok: false, detail: '未找到输入框: ' + target };
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, text);
          else el.value = text;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, detail: '已填入 ' + text.length + ' 字符' };
        })()`;
        const evalRes = await session.send('Runtime.evaluate', {
          expression: expr,
          returnByValue: true,
        });
        const val = ((evalRes.result as { value?: { ok?: boolean; detail?: string } })?.value) ?? {
          ok: false,
        };
        actionResults.push({
          action: `fill(${act.target})`,
          ok: Boolean(val.ok),
          detail: val.detail,
        });
        await new Promise((r) => setTimeout(r, 150));
      } else if (act.type === 'evaluate' && act.value) {
        const evalRes = await session.send('Runtime.evaluate', {
          expression: act.value,
          returnByValue: true,
          awaitPromise: true,
        });
        const rawVal = (evalRes.result as { value?: unknown; description?: string }) ?? {};
        actionResults.push({
          action: 'evaluate',
          ok: !evalRes.exceptionDetails,
          detail: JSON.stringify(rawVal.value ?? rawVal.description ?? null).slice(0, 500),
        });
      }
    }

    const snapEval = await session.send('Runtime.evaluate', {
      expression: SNAPSHOT_EXTRACTOR_JS,
      returnByValue: true,
    });
    const snap = ((snapEval.result as {
      value?: {
        title?: string;
        finalUrl?: string;
        elements?: BrowserElementSummary[];
        visibleText?: string;
      };
    })?.value) ?? {};

    let screenshotPath: string | undefined;
    let screenshotDataUrl: string | undefined;
    if (input.captureScreenshot !== false) {
      const pngShot = await session.send('Page.captureScreenshot', { format: 'png' });
      const pngBase64 = String(pngShot.data ?? '');
      if (pngBase64) {
        // A shared folder can be pre-created by someone else. Give each automatic
        // capture its own private directory, outside the Git tree and browser profile.
        const saveRoot = input.screenshotDir ?? fs.mkdtempSync(path.join(tempRoot, 'kite-screenshots-'));
        if (input.screenshotDir) fs.mkdirSync(saveRoot, { recursive: true });
        const fileName = `page-${Date.now()}.png`;
        screenshotPath = path.join(saveRoot, fileName);
        fs.writeFileSync(screenshotPath, Buffer.from(pngBase64, 'base64'), { flag: 'wx', mode: 0o600 });

        // Keep inline dataUrl compact (< 280KB) for SQLite/PG evidence storage
        if (pngBase64.length <= 280_000) {
          screenshotDataUrl = `data:image/png;base64,${pngBase64}`;
        } else {
          const jpegShot = await session.send('Page.captureScreenshot', {
            format: 'jpeg',
            quality: 76,
          });
          const jpegBase64 = String(jpegShot.data ?? '');
          if (jpegBase64) {
            screenshotDataUrl = `data:image/jpeg;base64,${jpegBase64}`;
          }
        }
      }
    }

    return {
      ok: true,
      url: input.url,
      finalUrl: snap.finalUrl ?? urlCheck.url.href,
      title: snap.title ?? '',
      browserBinary: binary,
      consoleErrors,
      pageErrors,
      networkErrors,
      elements: snap.elements ?? [],
      visibleText: snap.visibleText ?? '',
      actionResults,
      screenshotPath,
      screenshotDataUrl,
    };
  } catch (err) {
    return {
      ok: false,
      url: input.url,
      browserBinary: binary,
      consoleErrors,
      pageErrors,
      networkErrors,
      elements: [],
      visibleText: '',
      actionResults,
      error: `浏览器检查失败: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    try {
      await stopBrowser?.(session);
    } catch {
      // A process that has already exited must not obscure the inspection result.
    }
    try {
      // Chrome helpers can keep files open briefly, especially on Windows.
      if (profileDir) await fs.promises.rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 75 });
    } catch {
      // Never remove other profiles or fail a completed inspection on a locked file.
    }
  }
}
