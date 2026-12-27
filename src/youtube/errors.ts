import type { YouTubeErrorCode } from '../types.js';

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface HttpRequestContext {
  fetchFn: typeof fetch;
  timeoutMs: number;
  userAgent: string;
}

export class YouTubeClientError extends Error {
  readonly code: YouTubeErrorCode;
  readonly statusCode?: number;
  override readonly cause?: unknown;

  constructor(
    code: YouTubeErrorCode,
    message: string,
    options?: { statusCode?: number; cause?: unknown },
  ) {
    super(message);
    this.name = 'YouTubeClientError';
    this.code = code;
    this.statusCode = options?.statusCode;
    this.cause = options?.cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Redacts sensitive query parameters such as API keys before putting URLs in errors or warnings.
 */
export function sanitizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of ['key', 'api_key', 'apikey', 'token']) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, 'REDACTED');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/([?&](?:key|api_key|apikey|token)=)[^&]+/gi, '$1REDACTED');
  }
}

export async function fetchWithTimeout(
  ctx: HttpRequestContext,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(ctx.timeoutMs);
  const signal =
    init.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([init.signal, timeoutSignal])
      : init.signal ?? timeoutSignal;

  const headers = new Headers(init.headers);
  if (!headers.has('User-Agent')) {
    headers.set('User-Agent', ctx.userAgent);
  }
  if (!headers.has('Accept-Language')) {
    headers.set('Accept-Language', 'en-US,en;q=0.9');
  }

  try {
    return await ctx.fetchFn(url, {
      ...init,
      headers,
      signal,
    });
  } catch (error) {
    if (error instanceof YouTubeClientError) {
      throw error;
    }

    const safeUrl = sanitizeUrl(url);
    const errName = error instanceof Error ? error.name : '';
    const errMessage = error instanceof Error ? error.message : String(error);

    if (errName === 'TimeoutError' || errName === 'AbortError') {
      throw new YouTubeClientError(
        'NETWORK_ERROR',
        `Request timed out after ${ctx.timeoutMs}ms while fetching ${safeUrl}`,
        { cause: error },
      );
    }

    throw new YouTubeClientError(
      'NETWORK_ERROR',
      `Network error while fetching ${safeUrl}: ${errMessage}`,
      { cause: error },
    );
  }
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

/**
 * Decodes HTML and XML character references (named, decimal, and hex) safely in a single pass.
 */
export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) {
    return input;
  }

  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        try {
          return String.fromCodePoint(codePoint);
        } catch {
          return match;
        }
      }
      return match;
    }

    if (entity.startsWith('#')) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        try {
          return String.fromCodePoint(codePoint);
        } catch {
          return match;
        }
      }
      return match;
    }

    const named = NAMED_HTML_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

/**
 * Extracts a brace-balanced JSON object literal appearing immediately after one of the given markers
 * inside an HTML or JavaScript payload (e.g. `var ytInitialPlayerResponse = {...};`).
 */
export function extractJsonObjectFromHtml(
  html: string,
  markers: readonly string[],
): Record<string, unknown> | null {
  for (const marker of markers) {
    let searchFrom = 0;
    while (searchFrom < html.length) {
      const markerIdx = html.indexOf(marker, searchFrom);
      if (markerIdx === -1) {
        break;
      }

      let cursor = markerIdx + marker.length;
      while (cursor < html.length && /\s/.test(html[cursor]!)) {
        cursor += 1;
      }

      if (html[cursor] !== '{') {
        searchFrom = markerIdx + marker.length;
        continue;
      }

      const endIdx = findMatchingBrace(html, cursor);
      if (endIdx !== -1) {
        const candidate = html.slice(cursor, endIdx + 1);
        try {
          const parsed: unknown = JSON.parse(candidate);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          // Keep searching in case another occurrence of the marker contains valid JSON.
        }
      }

      searchFrom = markerIdx + marker.length;
    }
  }

  return null;
}

function findMatchingBrace(text: string, openIndex: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i]!;

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

export function extractTextRuns(node: unknown): string {
  if (!node) {
    return '';
  }
  if (typeof node === 'string') {
    return node;
  }
  if (typeof node !== 'object') {
    return '';
  }

  const record = node as Record<string, unknown>;
  if (typeof record.simpleText === 'string') {
    return record.simpleText;
  }
  if (Array.isArray(record.runs)) {
    return record.runs
      .map((run) =>
        run && typeof run === 'object' && typeof (run as Record<string, unknown>).text === 'string'
          ? ((run as Record<string, unknown>).text as string)
          : '',
      )
      .join('');
  }
  return '';
}

export function parseHumanCount(raw: string | number | undefined | null): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  if (typeof raw !== 'string') {
    return undefined;
  }

  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) {
    return undefined;
  }

  const compactMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*([KMB])\b/i);
  if (compactMatch) {
    const value = Number.parseFloat(compactMatch[1]!);
    const suffix = compactMatch[2]!.toUpperCase();
    const multiplier = suffix === 'B' ? 1_000_000_000 : suffix === 'M' ? 1_000_000 : 1_000;
    if (Number.isFinite(value)) {
      return Math.round(value * multiplier);
    }
  }

  const digitsMatch = cleaned.match(/(\d+)/);
  if (digitsMatch) {
    const parsed = Number.parseInt(digitsMatch[1]!, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return undefined;
}
