import type {
  ChannelInfo,
  GetCommentsOptions,
  GetLatestVideosOptions,
  GetTranscriptOptions,
  LatestVideosResult,
  VideoChapter,
  VideoCommentsResult,
  VideoMetadata,
  VideoThumbnailResult,
  VideoTranscript,
  YouTubeClient,
} from '../types.js';
import { fetchVideoCommentsPublic } from './comments.js';
import {
  decodeHtmlEntities,
  extractJsonObjectFromHtml,
  extractTextRuns,
  fetchWithTimeout,
  type HttpRequestContext,
  parseHumanCount,
  YouTubeClientError,
} from './errors.js';
import { buildDefaultThumbnailUrl, fetchVideoThumbnail } from './thumbnail.js';
import { extractPlayerResponseFromHtml, fetchVideoTranscriptPublic } from './transcript.js';
import {
  buildCanonicalVideoUrl,
  classifyVideoFormat,
  extractChaptersFromDescription,
  extractHashtags,
  extractVideoIdOrThrow,
  isValidChannelId,
  normalizeHandle,
  parseYouTubeInput,
  probeShortsUrl,
  resolveContentTypeFilter,
  toLongFormPlaylistId,
  toShortsPlaylistId,
  toUploadsPlaylistId,
} from './url-parser.js';

const INITIAL_DATA_MARKERS = [
  'var ytInitialData = ',
  'window["ytInitialData"] = ',
  'ytInitialData = ',
] as const;

export interface HtmlChannelResolution {
  channelId: string;
  title?: string;
  handle?: string;
  description?: string;
  subscriberCount?: number;
  thumbnailUrl?: string;
}

export interface RssFeedEntry {
  videoId: string;
  channelId: string;
  channelTitle: string;
  title: string;
  url: string;
  isShortsUrl: boolean;
  publishedAt: string;
  description: string;
  thumbnailUrl: string;
  viewCount: number;
}

export interface ParsedRssFeed {
  channelId?: string;
  channelTitle?: string;
  entries: RssFeedEntry[];
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string | undefined {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(
    `<meta[^>]*\\b${attrName}=["']${escaped}["'][^>]*\\bcontent=["']([^"']*)["'][^>]*>`,
    'i',
  );
  const m1 = html.match(re1);
  if (m1?.[1]) {
    return decodeHtmlEntities(m1[1]).trim();
  }
  const re2 = new RegExp(
    `<meta[^>]*\\bcontent=["']([^"']*)["'][^>]*\\b${attrName}=["']${escaped}["'][^>]*>`,
    'i',
  );
  const m2 = html.match(re2);
  if (m2?.[1]) {
    return decodeHtmlEntities(m2[1]).trim();
  }
  return undefined;
}

function extractCanonicalHref(html: string): string | undefined {
  const m1 = html.match(/<link[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i);
  if (m1?.[1]) {
    return m1[1].trim();
  }
  const m2 = html.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']canonical["'][^>]*>/i);
  if (m2?.[1]) {
    return m2[1].trim();
  }
  return undefined;
}

function extractHandleFromUrlOrPath(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const match = raw.match(/\/(@[A-Za-z0-9._-]{2,64})(?:[/?#]|$)/);
  return match?.[1] ? normalizeHandle(match[1]) : undefined;
}

/**
 * Resolves a YouTube channel ID and metadata from a public channel HTML page.
 */
export async function resolveChannelIdFromHtml(
  ctx: HttpRequestContext,
  pageUrl: string,
): Promise<HtmlChannelResolution | null> {
  const response = await fetchWithTimeout(ctx, pageUrl);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new YouTubeClientError(
      'NETWORK_ERROR',
      `YouTube channel page returned HTTP ${response.status} for ${pageUrl}.`,
      { statusCode: response.status },
    );
  }

  const html = await response.text();
  return parseChannelFromHtml(html);
}

export function parseChannelFromHtml(html: string): HtmlChannelResolution | null {
  const initialData = extractJsonObjectFromHtml(html, INITIAL_DATA_MARKERS);
  const metadata = initialData?.metadata as Record<string, unknown> | undefined;
  const renderer = metadata?.channelMetadataRenderer as Record<string, unknown> | undefined;

  let channelId: string | undefined;
  if (typeof renderer?.externalId === 'string' && isValidChannelId(renderer.externalId)) {
    channelId = renderer.externalId;
  }

  if (!channelId) {
    const canonical = extractCanonicalHref(html);
    const canonicalMatch = canonical?.match(/\/channel\/(UC[A-Za-z0-9_-]{6,40})/);
    if (canonicalMatch?.[1]) {
      channelId = canonicalMatch[1];
    }
  }

  if (!channelId) {
    const metaId =
      extractMetaContent(html, 'itemprop', 'identifier') ??
      extractMetaContent(html, 'itemprop', 'channelId');
    if (metaId && isValidChannelId(metaId)) {
      channelId = metaId;
    }
  }

  if (!channelId) {
    const regexPatterns = [
      /"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{6,40})"/,
      /"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{6,40})"/,
      /"browseId"\s*:\s*"(UC[A-Za-z0-9_-]{6,40})"/,
    ];
    for (const pattern of regexPatterns) {
      const m = html.match(pattern);
      if (m?.[1]) {
        channelId = m[1];
        break;
      }
    }
  }

  if (!channelId) {
    return null;
  }

  let title =
    typeof renderer?.title === 'string' ? decodeHtmlEntities(renderer.title).trim() : undefined;
  if (!title) {
    title = extractMetaContent(html, 'property', 'og:title');
  }
  if (!title) {
    const titleTag = html.match(/<title>([^<]+)<\/title>/i);
    if (titleTag?.[1]) {
      title = decodeHtmlEntities(titleTag[1]).replace(/\s*-\s*YouTube\s*$/i, '').trim();
    }
  }

  let handle = extractHandleFromUrlOrPath(
    typeof renderer?.vanityChannelUrl === 'string' ? renderer.vanityChannelUrl : undefined,
  );
  if (!handle) {
    const baseUrlMatch = html.match(/"canonicalBaseUrl"\s*:\s*"(\/@[A-Za-z0-9._-]{2,64})"/);
    if (baseUrlMatch?.[1]) {
      handle = normalizeHandle(baseUrlMatch[1].slice(1));
    }
  }

  const description =
    typeof renderer?.description === 'string'
      ? renderer.description.trim()
      : extractMetaContent(html, 'name', 'description');

  let thumbnailUrl: string | undefined;
  const avatar = renderer?.avatar as Record<string, unknown> | undefined;
  const thumbnails = avatar?.thumbnails;
  if (Array.isArray(thumbnails) && thumbnails.length > 0) {
    const last = thumbnails[thumbnails.length - 1] as Record<string, unknown> | undefined;
    if (typeof last?.url === 'string') {
      thumbnailUrl = last.url;
    }
  }
  if (!thumbnailUrl) {
    thumbnailUrl = extractMetaContent(html, 'property', 'og:image');
  }

  const subscriberCount = extractSubscriberCountFromInitialData(initialData, html);

  return {
    channelId,
    ...(title ? { title } : {}),
    ...(handle ? { handle } : {}),
    ...(description ? { description } : {}),
    ...(subscriberCount !== undefined ? { subscriberCount } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}

function extractSubscriberCountFromInitialData(
  initialData: Record<string, unknown> | null,
  html: string,
): number | undefined {
  if (initialData) {
    const header = initialData.header as Record<string, unknown> | undefined;
    const c4 = header?.c4TabbedHeaderRenderer as Record<string, unknown> | undefined;
    const subText = extractTextRuns(c4?.subscriberCountText);
    if (subText) {
      const parsed = parseHumanCount(subText);
      if (parsed !== undefined) {
        return parsed;
      }
    }
  }

  const subMatch = html.match(/"(\d+(?:\.\d+)?[KMB]?)\s+subscribers?"/i);
  if (subMatch?.[1]) {
    return parseHumanCount(subMatch[1]);
  }
  return undefined;
}

function extractXmlTag(xml: string, tagName: string): string {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = xml.match(re);
  if (!match?.[1]) {
    return '';
  }
  const inner = match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
  return decodeHtmlEntities(inner).trim();
}

/**
 * Parses a YouTube Atom RSS XML feed (`feeds/videos.xml?channel_id=...` or `?playlist_id=...`).
 */
export function parseYouTubeRssFeed(xml: string): ParsedRssFeed {
  const entries: RssFeedEntry[] = [];
  if (!xml || typeof xml !== 'string') {
    return { entries };
  }

  const firstEntryIdx = xml.indexOf('<entry>');
  const headerXml = firstEntryIdx >= 0 ? xml.slice(0, firstEntryIdx) : xml;
  const feedChannelId = extractXmlTag(headerXml, 'yt:channelId') || undefined;
  const feedTitle = extractXmlTag(headerXml, 'title') || undefined;

  const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(xml)) !== null) {
    const block = match[1] ?? '';
    let videoId = extractXmlTag(block, 'yt:videoId');
    if (!videoId) {
      const atomId = extractXmlTag(block, 'id');
      const idMatch = atomId.match(/yt:video:([A-Za-z0-9_-]+)/);
      if (idMatch?.[1]) {
        videoId = idMatch[1];
      }
    }
    if (!videoId) {
      continue;
    }

    const channelId = extractXmlTag(block, 'yt:channelId') || feedChannelId || '';
    const authorBlockMatch = block.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i);
    const channelTitle =
      (authorBlockMatch?.[1] ? extractXmlTag(authorBlockMatch[1], 'name') : '') ||
      feedTitle ||
      '';

    const title = extractXmlTag(block, 'title');
    const publishedAt = extractXmlTag(block, 'published') || extractXmlTag(block, 'updated');
    const description = extractXmlTag(block, 'media:description');

    const linkMatch =
      block.match(/<link[^>]*\brel=["']alternate["'][^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i) ??
      block.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i);
    const linkHref = linkMatch?.[1]
      ? decodeHtmlEntities(linkMatch[1]).trim()
      : `https://www.youtube.com/watch?v=${videoId}`;

    const isShortsUrl = /\/shorts\//i.test(linkHref);

    const thumbMatch = block.match(/<media:thumbnail[^>]*\burl=["']([^"']+)["'][^>]*\/?>/i);
    const thumbnailUrl = thumbMatch?.[1]
      ? decodeHtmlEntities(thumbMatch[1]).trim()
      : buildDefaultThumbnailUrl(videoId, 'hqdefault.jpg');

    const viewsMatch = block.match(/<media:statistics[^>]*\bviews=["'](\d+)["'][^>]*\/?>/i);
    const viewCount = viewsMatch?.[1] ? Number.parseInt(viewsMatch[1], 10) : 0;

    entries.push({
      videoId,
      channelId,
      channelTitle,
      title,
      url: linkHref,
      isShortsUrl,
      publishedAt,
      description,
      thumbnailUrl,
      viewCount: Number.isFinite(viewCount) ? viewCount : 0,
    });
  }

  return {
    channelId: feedChannelId,
    channelTitle: feedTitle,
    entries,
  };
}

function extractVideoDimensionsFromPlayerResponse(
  playerResponse: Record<string, unknown>,
): { width?: number; height?: number } {
  const microformat = playerResponse.microformat as Record<string, unknown> | undefined;
  const renderer = microformat?.playerMicroformatRenderer as Record<string, unknown> | undefined;
  const embed = renderer?.embed as Record<string, unknown> | undefined;
  if (typeof embed?.width === 'number' && typeof embed?.height === 'number') {
    if (embed.width > 0 && embed.height > 0) {
      return { width: embed.width, height: embed.height };
    }
  }

  const streamingData = playerResponse.streamingData as Record<string, unknown> | undefined;
  const formatLists = [streamingData?.formats, streamingData?.adaptiveFormats];
  for (const list of formatLists) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const fmt of list) {
      if (!fmt || typeof fmt !== 'object') {
        continue;
      }
      const rec = fmt as Record<string, unknown>;
      if (
        typeof rec.width === 'number' &&
        typeof rec.height === 'number' &&
        rec.width > 0 &&
        rec.height > 0
      ) {
        return { width: rec.width, height: rec.height };
      }
    }
  }

  return {};
}

function extractLikeCountFromInitialData(initialData: Record<string, unknown> | null): number | undefined {
  if (!initialData) {
    return undefined;
  }

  const stack: unknown[] = [initialData];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') {
      continue;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        stack.push(item);
      }
      continue;
    }

    const rec = node as Record<string, unknown>;

    // Modern segmentedLikeDislikeButtonViewModel
    if (rec.likeButtonViewModel && typeof rec.likeButtonViewModel === 'object') {
      const serialized = JSON.stringify(rec.likeButtonViewModel);
      const exactMatch = serialized.match(/along with ([\d,]+) other/i);
      if (exactMatch?.[1]) {
        return parseHumanCount(exactMatch[1]);
      }
      const titleMatch = serialized.match(/"title"\s*:\s*"(\d+(?:\.\d+)?[KMB]?)"/i);
      if (titleMatch?.[1]) {
        return parseHumanCount(titleMatch[1]);
      }
    }

    // FactoidRenderer (e.g. "4,512" + "Likes")
    if (rec.factoidRenderer && typeof rec.factoidRenderer === 'object') {
      const factoid = rec.factoidRenderer as Record<string, unknown>;
      const label = extractTextRuns(factoid.label).toLowerCase();
      if (label.includes('like')) {
        const val = extractTextRuns(factoid.value);
        const parsed = parseHumanCount(val);
        if (parsed !== undefined) {
          return parsed;
        }
      }
    }

    // Legacy toggleButtonRenderer with LIKE icon
    if (rec.toggleButtonRenderer && typeof rec.toggleButtonRenderer === 'object') {
      const toggle = rec.toggleButtonRenderer as Record<string, unknown>;
      const defaultIcon = toggle.defaultIcon as Record<string, unknown> | undefined;
      if (defaultIcon?.iconType === 'LIKE') {
        const label =
          (toggle.accessibilityData as Record<string, unknown> | undefined)?.accessibilityData &&
          typeof (
            (toggle.accessibilityData as Record<string, unknown>).accessibilityData as Record<
              string,
              unknown
            >
          )?.label === 'string'
            ? ((
                (toggle.accessibilityData as Record<string, unknown>).accessibilityData as Record<
                  string,
                  unknown
                >
              ).label as string)
            : extractTextRuns(toggle.defaultText);
        const parsed = parseHumanCount(label);
        if (parsed !== undefined) {
          return parsed;
        }
      }
    }

    for (const value of Object.values(rec)) {
      if (value && typeof value === 'object') {
        stack.push(value);
      }
    }
  }

  return undefined;
}

function extractCommentCountFromInitialData(
  initialData: Record<string, unknown> | null,
): number | undefined {
  if (!initialData) {
    return undefined;
  }

  const stack: unknown[] = [initialData];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') {
      continue;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        stack.push(item);
      }
      continue;
    }

    const rec = node as Record<string, unknown>;
    if (
      rec.commentsEntryPointHeaderRenderer &&
      typeof rec.commentsEntryPointHeaderRenderer === 'object'
    ) {
      const header = rec.commentsEntryPointHeaderRenderer as Record<string, unknown>;
      const countText = extractTextRuns(header.commentCount);
      const parsed = parseHumanCount(countText);
      if (parsed !== undefined) {
        return parsed;
      }
    }

    if (
      rec.engagementPanelTitleHeaderRenderer &&
      typeof rec.engagementPanelTitleHeaderRenderer === 'object'
    ) {
      const header = rec.engagementPanelTitleHeaderRenderer as Record<string, unknown>;
      const title = extractTextRuns(header.title).toLowerCase();
      if (title.includes('comment')) {
        const contextual = extractTextRuns(header.contextualInfo);
        const parsed = parseHumanCount(contextual);
        if (parsed !== undefined) {
          return parsed;
        }
      }
    }

    for (const value of Object.values(rec)) {
      if (value && typeof value === 'object') {
        stack.push(value);
      }
    }
  }

  return undefined;
}

function extractChaptersFromInitialData(initialData: Record<string, unknown> | null): VideoChapter[] {
  if (!initialData) {
    return [];
  }

  const chapters: VideoChapter[] = [];
  const seen = new Set<number>();
  const stack: unknown[] = [initialData];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') {
      continue;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        stack.push(item);
      }
      continue;
    }

    const rec = node as Record<string, unknown>;
    const chapterRenderer = rec.chapterRenderer as Record<string, unknown> | undefined;
    if (chapterRenderer) {
      const title = extractTextRuns(chapterRenderer.title).trim();
      const startMs =
        typeof chapterRenderer.timeRangeStartMillis === 'number'
          ? chapterRenderer.timeRangeStartMillis
          : Number(chapterRenderer.timeRangeStartMillis ?? NaN);
      if (title && Number.isFinite(startMs) && startMs >= 0) {
        const startSeconds = Math.round(startMs / 1000);
        if (!seen.has(startSeconds)) {
          seen.add(startSeconds);
          chapters.push({ title, startSeconds });
        }
      }
    }

    for (const value of Object.values(rec)) {
      if (value && typeof value === 'object') {
        stack.push(value);
      }
    }
  }

  chapters.sort((a, b) => a.startSeconds - b.startSeconds);
  return chapters;
}

export interface WatchPageHints {
  isShortsUrl?: boolean;
  sourcePlaylist?: 'shorts' | 'long_form' | 'uploads';
  fallbackRssEntry?: RssFeedEntry;
  channelHandle?: string;
}

/**
 * Parses full `VideoMetadata` from a YouTube watch page HTML payload (`ytInitialPlayerResponse` + `ytInitialData`).
 */
export function parseWatchPageMetadata(
  html: string,
  videoId: string,
  hints: WatchPageHints = {},
): { metadata: VideoMetadata; classificationDefinitive: boolean } {
  const playerResponse = extractPlayerResponseFromHtml(html);
  const initialData = extractJsonObjectFromHtml(html, INITIAL_DATA_MARKERS);
  const warnings: string[] = [];

  if (!playerResponse) {
    if (hints.fallbackRssEntry) {
      return {
        metadata: buildMetadataFromRssFallback(
          hints.fallbackRssEntry,
          hints.sourcePlaylist,
          hints.channelHandle,
          ['Could not parse watch page player metadata; returned RSS summary fields.'],
        ),
        classificationDefinitive: hints.fallbackRssEntry.isShortsUrl || hints.sourcePlaylist === 'shorts' || hints.sourcePlaylist === 'long_form',
      };
    }

    throw new YouTubeClientError(
      'PARSE_ERROR',
      `Could not extract ytInitialPlayerResponse from YouTube watch page for video "${videoId}".`,
    );
  }

  const playability = playerResponse.playabilityStatus as Record<string, unknown> | undefined;
  const playabilityStatus = typeof playability?.status === 'string' ? playability.status : 'OK';
  if (playabilityStatus === 'ERROR' || playabilityStatus === 'LOGIN_REQUIRED' || playabilityStatus === 'UNPLAYABLE') {
    const reason =
      typeof playability?.reason === 'string'
        ? playability.reason
        : `Video status is ${playabilityStatus}`;
    throw new YouTubeClientError(
      'NOT_FOUND',
      `YouTube video "${videoId}" is unavailable: ${reason}.`,
      { statusCode: 404 },
    );
  }

  const details = (playerResponse.videoDetails as Record<string, unknown> | undefined) ?? {};
  const microformat = (
    (playerResponse.microformat as Record<string, unknown> | undefined)?.playerMicroformatRenderer as
      | Record<string, unknown>
      | undefined
  ) ?? {};

  const rss = hints.fallbackRssEntry;
  const title =
    decodeHtmlEntities(typeof details.title === 'string' ? details.title : '').trim() ||
    rss?.title ||
    '';
  const channelId =
    (typeof details.channelId === 'string' && details.channelId) || rss?.channelId || '';
  const channelTitle =
    decodeHtmlEntities(typeof details.author === 'string' ? details.author : '').trim() ||
    rss?.channelTitle ||
    '';
  const channelHandle =
    hints.channelHandle ??
    extractHandleFromUrlOrPath(
      typeof microformat.ownerProfileUrl === 'string' ? microformat.ownerProfileUrl : undefined,
    );

  const durationSeconds =
    Number.parseInt(
      String(details.lengthSeconds ?? microformat.lengthSeconds ?? '0'),
      10,
    ) || 0;

  const viewCount =
    Number.parseInt(String(details.viewCount ?? microformat.viewCount ?? ''), 10) ||
    rss?.viewCount ||
    0;

  const description =
    typeof details.shortDescription === 'string'
      ? details.shortDescription
      : rss?.description ?? '';

  const publishedAt =
    (typeof microformat.publishDate === 'string' && microformat.publishDate) ||
    (typeof microformat.uploadDate === 'string' && microformat.uploadDate) ||
    rss?.publishedAt ||
    '';

  const tags = Array.isArray(details.keywords)
    ? details.keywords.filter((k): k is string => typeof k === 'string')
    : [];

  const hashtags = extractHashtags(`${title}\n${description}`);

  let thumbnailUrl = rss?.thumbnailUrl ?? buildDefaultThumbnailUrl(videoId, 'hqdefault.jpg');
  const thumbObj = details.thumbnail as Record<string, unknown> | undefined;
  const thumbList = thumbObj?.thumbnails;
  if (Array.isArray(thumbList) && thumbList.length > 0) {
    const best = thumbList[thumbList.length - 1] as Record<string, unknown> | undefined;
    if (typeof best?.url === 'string' && best.url) {
      thumbnailUrl = best.url;
    }
  }

  const canonicalUrl =
    extractCanonicalHref(html) ??
    (typeof microformat.canonicalUrl === 'string' ? microformat.canonicalUrl : undefined);

  const dimensions = extractVideoDimensionsFromPlayerResponse(playerResponse);
  const playerIsShortsEligible =
    typeof details.isShortsEligible === 'boolean' ? details.isShortsEligible : undefined;

  const classification = classifyVideoFormat({
    durationSeconds,
    publishedAt,
    isShortsUrl: hints.isShortsUrl || rss?.isShortsUrl,
    canonicalUrl,
    sourcePlaylist: hints.sourcePlaylist,
    playerIsShortsEligible,
    width: dimensions.width,
    height: dimensions.height,
    title,
    description,
    tags,
    hashtags,
  });

  const likeCount = extractLikeCountFromInitialData(initialData);
  const commentCount = extractCommentCountFromInitialData(initialData);

  const initialChapters = extractChaptersFromInitialData(initialData);
  const chapters =
    initialChapters.length > 0
      ? initialChapters
      : extractChaptersFromDescription(description, durationSeconds);

  const categoryId =
    typeof microformat.category === 'string' ? microformat.category : undefined;

  return {
    metadata: {
      videoId,
      channelId,
      channelTitle,
      ...(channelHandle ? { channelHandle } : {}),
      title,
      url: buildCanonicalVideoUrl(videoId, classification.isShort),
      publishedAt,
      durationSeconds,
      videoFormat: classification.videoFormat,
      isShort: classification.isShort,
      shortsDetectionReason: classification.shortsDetectionReason,
      viewCount,
      ...(likeCount !== undefined ? { likeCount } : {}),
      ...(commentCount !== undefined ? { commentCount } : {}),
      description,
      tags,
      hashtags,
      ...(categoryId ? { categoryId } : {}),
      thumbnailUrl,
      chapters,
      warnings,
    },
    classificationDefinitive: classification.definitive,
  };
}

function buildMetadataFromRssFallback(
  entry: RssFeedEntry,
  sourcePlaylist?: 'shorts' | 'long_form' | 'uploads',
  channelHandle?: string,
  warnings: string[] = [],
): VideoMetadata {
  const hashtags = extractHashtags(`${entry.title}\n${entry.description}`);
  const classification = classifyVideoFormat({
    durationSeconds: 0,
    publishedAt: entry.publishedAt,
    isShortsUrl: entry.isShortsUrl,
    sourcePlaylist,
    title: entry.title,
    description: entry.description,
    hashtags,
  });

  return {
    videoId: entry.videoId,
    channelId: entry.channelId,
    channelTitle: entry.channelTitle,
    ...(channelHandle ? { channelHandle } : {}),
    title: entry.title,
    url: buildCanonicalVideoUrl(entry.videoId, classification.isShort),
    publishedAt: entry.publishedAt,
    durationSeconds: 0,
    videoFormat: classification.videoFormat,
    isShort: classification.isShort,
    shortsDetectionReason: classification.shortsDetectionReason,
    viewCount: entry.viewCount,
    description: entry.description,
    tags: [],
    hashtags,
    thumbnailUrl: entry.thumbnailUrl,
    chapters: extractChaptersFromDescription(entry.description),
    warnings,
  };
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx]!);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export class PublicYouTubeClient implements YouTubeClient {
  readonly mode = 'public' as const;

  constructor(private readonly ctx: HttpRequestContext) {}

  private async fetchRss(rssUrl: string): Promise<ParsedRssFeed | null> {
    try {
      const response = await fetchWithTimeout(this.ctx, rssUrl);
      if (!response.ok) {
        return null;
      }
      const xml = await response.text();
      return parseYouTubeRssFeed(xml);
    } catch {
      return null;
    }
  }

  async resolveChannel(input: string): Promise<ChannelInfo> {
    const parsed = parseYouTubeInput(input);
    const warnings: string[] = [];

    if (parsed.videoId) {
      const meta = await this.getVideoMetadata(input);
      if (!meta.channelId) {
        throw new YouTubeClientError(
          'NOT_FOUND',
          `Could not resolve channel ID from video "${parsed.videoId}".`,
        );
      }

      // Enrich channel info from public channel page best-effort
      try {
        const htmlInfo = await resolveChannelIdFromHtml(
          this.ctx,
          `https://www.youtube.com/channel/${encodeURIComponent(meta.channelId)}`,
        );
        if (htmlInfo) {
          const handle = htmlInfo.handle ?? meta.channelHandle;
          return {
            channelId: htmlInfo.channelId,
            title: htmlInfo.title ?? meta.channelTitle ?? htmlInfo.channelId,
            ...(handle ? { handle } : {}),
            url: handle
              ? `https://www.youtube.com/${handle}`
              : `https://www.youtube.com/channel/${htmlInfo.channelId}`,
            ...(htmlInfo.description ? { description: htmlInfo.description } : {}),
            ...(htmlInfo.subscriberCount !== undefined
              ? { subscriberCount: htmlInfo.subscriberCount }
              : {}),
            uploadsPlaylistId: toUploadsPlaylistId(htmlInfo.channelId) ?? undefined,
            ...(htmlInfo.thumbnailUrl ? { thumbnailUrl: htmlInfo.thumbnailUrl } : {}),
            resolvedFrom: input,
            mode: 'public',
            warnings,
          };
        }
      } catch {
        warnings.push(
          'Resolved channel ID from watch page, but full channel profile metadata could not be fetched.',
        );
      }

      return {
        channelId: meta.channelId,
        title: meta.channelTitle || meta.channelId,
        ...(meta.channelHandle ? { handle: meta.channelHandle } : {}),
        url: meta.channelHandle
          ? `https://www.youtube.com/${meta.channelHandle}`
          : `https://www.youtube.com/channel/${meta.channelId}`,
        uploadsPlaylistId: toUploadsPlaylistId(meta.channelId) ?? undefined,
        resolvedFrom: input,
        mode: 'public',
        warnings,
      };
    }

    if (parsed.channelId) {
      let htmlInfo: HtmlChannelResolution | null = null;
      try {
        htmlInfo = await resolveChannelIdFromHtml(
          this.ctx,
          `https://www.youtube.com/channel/${encodeURIComponent(parsed.channelId)}`,
        );
      } catch {
        htmlInfo = null;
      }

      if (htmlInfo) {
        return {
          channelId: htmlInfo.channelId,
          title: htmlInfo.title ?? parsed.channelId,
          ...(htmlInfo.handle ? { handle: htmlInfo.handle } : {}),
          url: htmlInfo.handle
            ? `https://www.youtube.com/${htmlInfo.handle}`
            : `https://www.youtube.com/channel/${htmlInfo.channelId}`,
          ...(htmlInfo.description ? { description: htmlInfo.description } : {}),
          ...(htmlInfo.subscriberCount !== undefined
            ? { subscriberCount: htmlInfo.subscriberCount }
            : {}),
          uploadsPlaylistId: toUploadsPlaylistId(htmlInfo.channelId) ?? undefined,
          ...(htmlInfo.thumbnailUrl ? { thumbnailUrl: htmlInfo.thumbnailUrl } : {}),
          resolvedFrom: input,
          mode: 'public',
          warnings,
        };
      }

      // Fallback to RSS feed metadata if channel page HTML was unreachable
      const rss = await this.fetchRss(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(parsed.channelId)}`,
      );
      if (rss && (rss.channelTitle || rss.entries.length > 0)) {
        warnings.push('Resolved channel metadata via RSS fallback; subscriber count unavailable.');
        return {
          channelId: parsed.channelId,
          title: rss.channelTitle ?? rss.entries[0]?.channelTitle ?? parsed.channelId,
          url: `https://www.youtube.com/channel/${parsed.channelId}`,
          uploadsPlaylistId: toUploadsPlaylistId(parsed.channelId) ?? undefined,
          resolvedFrom: input,
          mode: 'public',
          warnings,
        };
      }

      throw new YouTubeClientError(
        'NOT_FOUND',
        `YouTube channel "${parsed.channelId}" was not found.`,
        { statusCode: 404 },
      );
    }

    if (parsed.handle) {
      const htmlInfo = await resolveChannelIdFromHtml(
        this.ctx,
        `https://www.youtube.com/${encodeURIComponent(parsed.handle)}`,
      );
      if (!htmlInfo) {
        throw new YouTubeClientError(
          'NOT_FOUND',
          `YouTube channel "${parsed.handle}" was not found.`,
          { statusCode: 404 },
        );
      }
      const handle = htmlInfo.handle ?? parsed.handle;
      return {
        channelId: htmlInfo.channelId,
        title: htmlInfo.title ?? handle,
        handle,
        url: `https://www.youtube.com/${handle}`,
        ...(htmlInfo.description ? { description: htmlInfo.description } : {}),
        ...(htmlInfo.subscriberCount !== undefined
          ? { subscriberCount: htmlInfo.subscriberCount }
          : {}),
        uploadsPlaylistId: toUploadsPlaylistId(htmlInfo.channelId) ?? undefined,
        ...(htmlInfo.thumbnailUrl ? { thumbnailUrl: htmlInfo.thumbnailUrl } : {}),
        resolvedFrom: input,
        mode: 'public',
        warnings,
      };
    }

    if (parsed.customName) {
      const candidateUrls = [
        `https://www.youtube.com/c/${encodeURIComponent(parsed.customName)}`,
        `https://www.youtube.com/user/${encodeURIComponent(parsed.customName)}`,
        `https://www.youtube.com/@${encodeURIComponent(parsed.customName)}`,
      ];

      for (const candidateUrl of candidateUrls) {
        const htmlInfo = await resolveChannelIdFromHtml(this.ctx, candidateUrl);
        if (htmlInfo) {
          return {
            channelId: htmlInfo.channelId,
            title: htmlInfo.title ?? parsed.customName,
            ...(htmlInfo.handle ? { handle: htmlInfo.handle } : {}),
            url: htmlInfo.handle
              ? `https://www.youtube.com/${htmlInfo.handle}`
              : `https://www.youtube.com/channel/${htmlInfo.channelId}`,
            ...(htmlInfo.description ? { description: htmlInfo.description } : {}),
            ...(htmlInfo.subscriberCount !== undefined
              ? { subscriberCount: htmlInfo.subscriberCount }
              : {}),
            uploadsPlaylistId: toUploadsPlaylistId(htmlInfo.channelId) ?? undefined,
            ...(htmlInfo.thumbnailUrl ? { thumbnailUrl: htmlInfo.thumbnailUrl } : {}),
            resolvedFrom: input,
            mode: 'public',
            warnings,
          };
        }
      }

      throw new YouTubeClientError(
        'NOT_FOUND',
        `YouTube custom channel "${parsed.customName}" was not found.`,
        { statusCode: 404 },
      );
    }

    throw new YouTubeClientError('INVALID_INPUT', `Cannot resolve channel from "${input}".`);
  }

  private async fetchAndParseVideo(
    videoId: string,
    hints: WatchPageHints = {},
  ): Promise<VideoMetadata> {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
    const response = await fetchWithTimeout(this.ctx, watchUrl);

    if (response.status === 404) {
      throw new YouTubeClientError('NOT_FOUND', `YouTube video "${videoId}" was not found.`, {
        statusCode: 404,
      });
    }

    if (!response.ok) {
      if (hints.fallbackRssEntry) {
        return buildMetadataFromRssFallback(
          hints.fallbackRssEntry,
          hints.sourcePlaylist,
          hints.channelHandle,
          [
            `Watch page returned HTTP ${response.status} for video "${videoId}"; returned RSS summary fields.`,
          ],
        );
      }
      throw new YouTubeClientError(
        'NETWORK_ERROR',
        `YouTube watch page returned HTTP ${response.status} for video "${videoId}".`,
        { statusCode: response.status },
      );
    }

    const html = await response.text();
    const { metadata, classificationDefinitive } = parseWatchPageMetadata(html, videoId, hints);

    if (!classificationDefinitive && metadata.durationSeconds > 0 && metadata.durationSeconds <= 180) {
      const headProbeResult = await probeShortsUrl(this.ctx, videoId);
      if (headProbeResult) {
        const refined = classifyVideoFormat({
          durationSeconds: metadata.durationSeconds,
          publishedAt: metadata.publishedAt,
          isShortsUrl: hints.isShortsUrl || hints.fallbackRssEntry?.isShortsUrl,
          sourcePlaylist: hints.sourcePlaylist,
          headProbeResult,
          title: metadata.title,
          description: metadata.description,
          tags: metadata.tags,
          hashtags: metadata.hashtags,
        });
        metadata.videoFormat = refined.videoFormat;
        metadata.isShort = refined.isShort;
        metadata.shortsDetectionReason = refined.shortsDetectionReason;
        metadata.url = buildCanonicalVideoUrl(videoId, refined.isShort);
      }
    }

    return metadata;
  }

  async getLatestVideos(
    channelOrVideo: string,
    options?: GetLatestVideosOptions,
  ): Promise<LatestVideosResult> {
    const limit = Math.min(25, Math.max(1, Math.trunc(options?.limit ?? 10)));
    const contentType = resolveContentTypeFilter(options);
    const warnings: string[] = [];

    const channel = await this.resolveChannel(channelOrVideo);
    warnings.push(...channel.warnings);

    let sourcePlaylist: 'shorts' | 'long_form' | 'uploads' = 'uploads';
    let feed: ParsedRssFeed | null = null;

    if (contentType === 'shorts') {
      const shortsPlaylistId = toShortsPlaylistId(channel.channelId);
      if (shortsPlaylistId) {
        feed = await this.fetchRss(
          `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(shortsPlaylistId)}`,
        );
        if (feed && feed.entries.length > 0) {
          sourcePlaylist = 'shorts';
        }
      }
    } else if (contentType === 'long_form') {
      const longFormPlaylistId = toLongFormPlaylistId(channel.channelId);
      if (longFormPlaylistId) {
        feed = await this.fetchRss(
          `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(longFormPlaylistId)}`,
        );
        if (feed && feed.entries.length > 0) {
          sourcePlaylist = 'long_form';
        }
      }
    }

    if (!feed || feed.entries.length === 0) {
      sourcePlaylist = 'uploads';
      feed = await this.fetchRss(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channel.channelId)}`,
      );
    }

    if (!feed || feed.entries.length === 0) {
      warnings.push(
        `No public RSS videos were found for channel "${channel.title}" (${channel.channelId}).`,
      );
      return {
        channel,
        videos: [],
        contentType,
        mode: 'public',
        warnings,
      };
    }

    const candidates =
      contentType === 'all' || sourcePlaylist !== 'uploads'
        ? feed.entries.slice(0, limit)
        : feed.entries;

    const enriched = await mapWithConcurrency(candidates, 4, async (entry) => {
      try {
        return await this.fetchAndParseVideo(entry.videoId, {
          isShortsUrl: entry.isShortsUrl,
          sourcePlaylist,
          fallbackRssEntry: entry,
          channelHandle: channel.handle,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return buildMetadataFromRssFallback(entry, sourcePlaylist, channel.handle, [
          `Could not enrich watch page metadata for "${entry.videoId}" (${msg}); using RSS summary.`,
        ]);
      }
    });

    const filtered = enriched
      .filter((video) => {
        if (contentType === 'shorts') {
          return video.isShort;
        }
        if (contentType === 'long_form') {
          return !video.isShort;
        }
        return true;
      })
      .slice(0, limit);

    if (limit > 15 && filtered.length < limit) {
      warnings.push(
        'Zero-config public RSS feeds expose up to 15 recent uploads per channel. Set YOUTUBE_API_KEY to retrieve deeper channel history.',
      );
    }

    if (filtered.length === 0 && contentType !== 'all') {
      warnings.push(
        `No ${contentType === 'shorts' ? 'YouTube Shorts' : 'long-form videos'} were found in the public RSS feed of "${channel.title}".`,
      );
    }

    return {
      channel,
      videos: filtered,
      contentType,
      mode: 'public',
      warnings,
    };
  }

  async getVideoMetadata(videoOrUrl: string): Promise<VideoMetadata> {
    const { videoId, isShortsUrl } = extractVideoIdOrThrow(videoOrUrl);
    return this.fetchAndParseVideo(videoId, { isShortsUrl });
  }

  async getVideoTranscript(
    videoOrUrl: string,
    options?: GetTranscriptOptions,
  ): Promise<VideoTranscript> {
    const { videoId } = extractVideoIdOrThrow(videoOrUrl);
    return fetchVideoTranscriptPublic(this.ctx, videoId, options);
  }

  async getVideoComments(
    videoOrUrl: string,
    options?: GetCommentsOptions,
  ): Promise<VideoCommentsResult> {
    const { videoId } = extractVideoIdOrThrow(videoOrUrl);
    return fetchVideoCommentsPublic(this.ctx, videoId, options);
  }

  async getVideoThumbnail(videoOrUrl: string): Promise<VideoThumbnailResult> {
    const { videoId } = extractVideoIdOrThrow(videoOrUrl);
    return fetchVideoThumbnail(this.ctx, videoId);
  }
}
