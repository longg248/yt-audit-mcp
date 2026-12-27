import type { GetCommentsOptions, VideoComment, VideoCommentsResult } from '../types.js';
import {
  decodeHtmlEntities,
  extractJsonObjectFromHtml,
  extractTextRuns,
  fetchWithTimeout,
  type HttpRequestContext,
  parseHumanCount,
  YouTubeClientError,
} from './errors.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

const INITIAL_DATA_MARKERS = [
  'var ytInitialData = ',
  'window["ytInitialData"] = ',
  'ytInitialData = ',
] as const;

export const PUBLIC_COMMENTS_API_KEY_WARNING =
  'Comments are limited or unavailable in zero-config public mode. Set the YOUTUBE_API_KEY environment variable to unlock full top and recent comment analysis via the official YouTube Data API v3.';

function normalizeCommentOptions(options?: GetCommentsOptions): {
  maxResults: number;
  order: 'relevance' | 'time';
} {
  const rawMax = options?.maxResults ?? 50;
  const maxResults = Math.min(100, Math.max(1, Math.trunc(rawMax)));
  const order = options?.order === 'time' ? 'time' : 'relevance';
  return { maxResults, order };
}

interface ApiErrorPayload {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

/**
 * Fetches top-level video comments via the official YouTube Data API v3 `commentThreads.list`.
 */
export async function fetchVideoCommentsApi(
  ctx: HttpRequestContext,
  apiKey: string,
  videoId: string,
  options?: GetCommentsOptions,
): Promise<VideoCommentsResult> {
  const { maxResults, order } = normalizeCommentOptions(options);
  const url = new URL(`${YOUTUBE_API_BASE}/commentThreads`);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('videoId', videoId);
  url.searchParams.set('order', order);
  url.searchParams.set('textFormat', 'plainText');
  url.searchParams.set('maxResults', String(maxResults));
  url.searchParams.set('key', apiKey);

  const response = await fetchWithTimeout(ctx, url.toString());

  if (!response.ok) {
    let payload: ApiErrorPayload | null = null;
    try {
      payload = (await response.json()) as ApiErrorPayload;
    } catch {
      payload = null;
    }

    const reasons = (payload?.error?.errors ?? []).map((e) => e.reason ?? '').filter(Boolean);
    const apiMessage = payload?.error?.message ?? `HTTP ${response.status}`;

    // Disabled comments: degrade gracefully rather than failing the audit
    if (
      response.status === 403 &&
      (reasons.includes('commentsDisabled') || /disabled comments/i.test(apiMessage))
    ) {
      return {
        videoId,
        totalFetched: 0,
        order,
        available: false,
        comments: [],
        warnings: [`Comments are disabled on video "${videoId}".`],
      };
    }

    if (response.status === 404 || reasons.includes('videoNotFound')) {
      throw new YouTubeClientError('NOT_FOUND', `YouTube video "${videoId}" was not found.`, {
        statusCode: 404,
      });
    }

    if (
      response.status === 429 ||
      reasons.includes('quotaExceeded') ||
      reasons.includes('dailyLimitExceeded') ||
      reasons.includes('rateLimitExceeded')
    ) {
      throw new YouTubeClientError(
        'RATE_LIMITED',
        `YouTube Data API quota or rate limit exceeded while fetching comments: ${apiMessage}`,
        { statusCode: response.status },
      );
    }

    throw new YouTubeClientError(
      'API_ERROR',
      `YouTube Data API commentThreads.list failed (HTTP ${response.status}): ${apiMessage}`,
      { statusCode: response.status },
    );
  }

  let data: { items?: Array<Record<string, unknown>> };
  try {
    data = (await response.json()) as { items?: Array<Record<string, unknown>> };
  } catch (error) {
    throw new YouTubeClientError(
      'PARSE_ERROR',
      `Failed to parse JSON response from commentThreads.list for "${videoId}".`,
      { cause: error },
    );
  }

  const items = Array.isArray(data.items) ? data.items : [];
  const comments: VideoComment[] = [];

  for (const item of items) {
    const threadSnippet = item.snippet as Record<string, unknown> | undefined;
    const topLevel = threadSnippet?.topLevelComment as Record<string, unknown> | undefined;
    const commentSnippet = topLevel?.snippet as Record<string, unknown> | undefined;
    if (!commentSnippet) {
      continue;
    }

    const rawText =
      typeof commentSnippet.textOriginal === 'string'
        ? commentSnippet.textOriginal
        : typeof commentSnippet.textDisplay === 'string'
          ? commentSnippet.textDisplay
          : '';
    const text = decodeHtmlEntities(rawText).trim();
    if (!text) {
      continue;
    }

    const commentId =
      typeof topLevel?.id === 'string'
        ? topLevel.id
        : typeof item.id === 'string'
          ? item.id
          : `comment_${comments.length + 1}`;

    comments.push({
      commentId,
      author:
        typeof commentSnippet.authorDisplayName === 'string' &&
        commentSnippet.authorDisplayName.trim()
          ? commentSnippet.authorDisplayName.trim()
          : 'Unknown',
      text,
      likeCount: Number(commentSnippet.likeCount ?? 0) || 0,
      replyCount: Number(threadSnippet?.totalReplyCount ?? 0) || 0,
      publishedAt:
        typeof commentSnippet.publishedAt === 'string' ? commentSnippet.publishedAt : '',
    });
  }

  const warnings: string[] = [];
  if (comments.length === 0) {
    warnings.push(`No public comments were found on video "${videoId}".`);
  }

  return {
    videoId,
    totalFetched: comments.length,
    order,
    available: true,
    comments,
    warnings,
  };
}

/**
 * Best-effort public comment fetch using watch page Innertube continuation token.
 * Always degrades gracefully to an empty list + actionable `YOUTUBE_API_KEY` warning and never throws.
 */
export async function fetchVideoCommentsPublic(
  ctx: HttpRequestContext,
  videoId: string,
  options?: GetCommentsOptions,
): Promise<VideoCommentsResult> {
  const { maxResults, order } = normalizeCommentOptions(options);

  const fallbackResult = (extraWarning?: string): VideoCommentsResult => {
    const warnings = extraWarning
      ? [extraWarning, PUBLIC_COMMENTS_API_KEY_WARNING]
      : [PUBLIC_COMMENTS_API_KEY_WARNING];
    return {
      videoId,
      totalFetched: 0,
      order,
      available: false,
      comments: [],
      warnings,
    };
  };

  let html: string;
  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
    const response = await fetchWithTimeout(ctx, watchUrl);
    if (!response.ok) {
      return fallbackResult(
        `YouTube watch page returned HTTP ${response.status} while checking public comments.`,
      );
    }
    html = await response.text();
  } catch {
    return fallbackResult();
  }

  const initialData = extractJsonObjectFromHtml(html, INITIAL_DATA_MARKERS);
  const apiKeyMatch = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
  const clientVersionMatch = html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
  const continuationToken = findCommentsContinuationToken(initialData);

  if (!apiKeyMatch?.[1] || !continuationToken) {
    return fallbackResult();
  }

  try {
    const nextUrl = `https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKeyMatch[1])}`;
    const body = JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: clientVersionMatch?.[1] ?? '2.20250101.00.00',
          hl: 'en',
          gl: 'US',
        },
      },
      continuation: continuationToken,
    });

    const nextResponse = await fetchWithTimeout(ctx, nextUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });

    if (!nextResponse.ok) {
      return fallbackResult();
    }

    const payload = (await nextResponse.json()) as Record<string, unknown>;
    const parsedComments = parseInnertubeCommentsPayload(payload).slice(0, maxResults);

    if (parsedComments.length === 0) {
      return fallbackResult();
    }

    return {
      videoId,
      totalFetched: parsedComments.length,
      order,
      available: true,
      comments: parsedComments,
      warnings: [
        'Comments were fetched best-effort in public mode (ordering and completeness may be limited). Set YOUTUBE_API_KEY for full official comment sorting and pagination.',
      ],
    };
  } catch {
    return fallbackResult();
  }
}

function findCommentsContinuationToken(node: unknown): string | null {
  if (!node || typeof node !== 'object') {
    return null;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findCommentsContinuationToken(item);
      if (found) {
        return found;
      }
    }
    return null;
  }

  const rec = node as Record<string, unknown>;
  const itemSection = rec.itemSectionRenderer as Record<string, unknown> | undefined;
  if (itemSection) {
    const targetId = itemSection.targetId;
    const sectionIdentifier = itemSection.sectionIdentifier;
    if (targetId === 'comments-section' || sectionIdentifier === 'comment-item-section') {
      const token = findFirstContinuationToken(itemSection);
      if (token) {
        return token;
      }
    }
  }

  for (const value of Object.values(rec)) {
    if (value && typeof value === 'object') {
      const found = findCommentsContinuationToken(value);
      if (found) {
        return found;
      }
    }
  }

  return null;
}

function findFirstContinuationToken(node: unknown): string | null {
  if (!node || typeof node !== 'object') {
    return null;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFirstContinuationToken(item);
      if (found) {
        return found;
      }
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  const continuationCommand = rec.continuationCommand as Record<string, unknown> | undefined;
  if (continuationCommand && typeof continuationCommand.token === 'string') {
    return continuationCommand.token;
  }
  for (const value of Object.values(rec)) {
    if (value && typeof value === 'object') {
      const found = findFirstContinuationToken(value);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

/**
 * Parses comments from both modern Innertube `commentEntityPayload` mutations and
 * legacy `commentRenderer` objects.
 */
export function parseInnertubeCommentsPayload(payload: Record<string, unknown>): VideoComment[] {
  const comments: VideoComment[] = [];
  const seenIds = new Set<string>();

  // 1. Modern entityBatchUpdate mutations (commentEntityPayload)
  const frameworkUpdates = payload.frameworkUpdates as Record<string, unknown> | undefined;
  const entityBatch = frameworkUpdates?.entityBatchUpdate as Record<string, unknown> | undefined;
  const mutations = entityBatch?.mutations;
  if (Array.isArray(mutations)) {
    for (const mutation of mutations) {
      if (!mutation || typeof mutation !== 'object') {
        continue;
      }
      const mPayload = (mutation as Record<string, unknown>).payload as
        | Record<string, unknown>
        | undefined;
      const commentEntity = mPayload?.commentEntityPayload as Record<string, unknown> | undefined;
      if (!commentEntity) {
        continue;
      }

      const props = commentEntity.properties as Record<string, unknown> | undefined;
      const authorObj = commentEntity.author as Record<string, unknown> | undefined;
      const toolbar = commentEntity.toolbar as Record<string, unknown> | undefined;

      const contentObj = props?.content as Record<string, unknown> | undefined;
      const text =
        typeof contentObj?.content === 'string' ? decodeHtmlEntities(contentObj.content).trim() : '';
      if (!text) {
        continue;
      }

      const commentId =
        typeof props?.commentId === 'string' ? props.commentId : `pub_${comments.length + 1}`;
      if (seenIds.has(commentId)) {
        continue;
      }
      seenIds.add(commentId);

      const author =
        typeof authorObj?.displayName === 'string' && authorObj.displayName.trim()
          ? authorObj.displayName.trim()
          : 'Unknown';

      comments.push({
        commentId,
        author,
        text,
        likeCount: parseHumanCount(toolbar?.likeCountNotliked as string | undefined) ?? 0,
        replyCount: parseHumanCount(toolbar?.replyCount as string | undefined) ?? 0,
        publishedAt: typeof props?.publishedTime === 'string' ? props.publishedTime : '',
      });
    }
  }

  if (comments.length > 0) {
    return comments;
  }

  // 2. Classic commentRenderer objects
  collectLegacyCommentRenderers(payload, comments, seenIds);
  return comments;
}

function collectLegacyCommentRenderers(
  node: unknown,
  out: VideoComment[],
  seenIds: Set<string>,
): void {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectLegacyCommentRenderers(item, out, seenIds);
    }
    return;
  }

  const rec = node as Record<string, unknown>;
  const renderer = rec.commentRenderer as Record<string, unknown> | undefined;
  if (renderer) {
    const text = decodeHtmlEntities(extractTextRuns(renderer.contentText)).trim();
    if (text) {
      const commentId =
        typeof renderer.commentId === 'string' ? renderer.commentId : `pub_${out.length + 1}`;
      if (!seenIds.has(commentId)) {
        seenIds.add(commentId);
        const author = extractTextRuns(renderer.authorText).trim() || 'Unknown';
        const likeCount =
          typeof renderer.likeCount === 'number'
            ? renderer.likeCount
            : parseHumanCount(extractTextRuns(renderer.voteCount)) ?? 0;
        const replyCount =
          typeof renderer.replyCount === 'number' ? renderer.replyCount : 0;
        const publishedAt = extractTextRuns(renderer.publishedTimeText);
        const isPinned = Boolean(renderer.pinnedCommentBadge);

        out.push({
          commentId,
          author,
          text,
          likeCount,
          replyCount,
          publishedAt,
          ...(isPinned ? { isPinned: true } : {}),
        });
      }
    }
  }

  for (const value of Object.values(rec)) {
    if (value && typeof value === 'object') {
      collectLegacyCommentRenderers(value, out, seenIds);
    }
  }
}
