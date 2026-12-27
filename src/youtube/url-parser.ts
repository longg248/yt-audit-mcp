import type {
  ContentTypeFilter,
  GetLatestVideosOptions,
  ParsedYouTubeInput,
  VideoChapter,
  VideoFormat,
} from '../types.js';
import { fetchWithTimeout, type HttpRequestContext, YouTubeClientError } from './errors.js';

const CANONICAL_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const DEMO_CHANNEL_ID_RE = /^UC_[A-Za-z0-9_-]{4,40}$/;
const BARE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const URL_VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const HANDLE_RE = /^@[A-Za-z0-9._-]{2,64}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

export function isValidChannelId(value: string): boolean {
  return CANONICAL_CHANNEL_ID_RE.test(value) || DEMO_CHANNEL_ID_RE.test(value);
}

export function isValidVideoId(value: string): boolean {
  return BARE_VIDEO_ID_RE.test(value);
}

export function isValidUrlVideoId(value: string): boolean {
  return BARE_VIDEO_ID_RE.test(value) || (value.length >= 6 && URL_VIDEO_ID_RE.test(value));
}

export function normalizeHandle(handle: string): string {
  const trimmed = handle.trim();
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

/**
 * Parses any supported YouTube channel or video identifier:
 * - `@handle`
 * - `https://www.youtube.com/@handle` (including `/videos`, `/shorts`, `/featured`, etc.)
 * - `https://www.youtube.com/channel/UC...`
 * - `https://www.youtube.com/c/...` or `/user/...`
 * - `https://www.youtube.com/watch?v=...`
 * - `https://youtu.be/...`
 * - `https://www.youtube.com/shorts/...`
 * - `https://www.youtube.com/embed/...` or `/live/...`
 * - Bare `UC...` channel ID
 * - Bare 11-character video ID
 */
export function parseYouTubeInput(input: string): ParsedYouTubeInput {
  if (typeof input !== 'string') {
    throw new YouTubeClientError('INVALID_INPUT', 'YouTube input must be a non-empty string.');
  }

  const raw = input.trim();
  if (!raw) {
    throw new YouTubeClientError(
      'INVALID_INPUT',
      'YouTube input cannot be empty. Provide a @handle, channel URL, video URL, Shorts URL, channel ID, or video ID.',
    );
  }

  // Bare @handle
  if (raw.startsWith('@')) {
    if (!HANDLE_RE.test(raw)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `Invalid YouTube handle "${raw}". Handles must look like "@channelname".`,
      );
    }
    return {
      raw,
      kind: 'handle',
      handle: raw,
    };
  }

  // Bare UC... channel ID (checked before bare video ID)
  if (isValidChannelId(raw)) {
    return {
      raw,
      kind: 'channel_id',
      channelId: raw,
    };
  }

  // Bare 11-character video ID
  if (isValidVideoId(raw)) {
    return {
      raw,
      kind: 'video_id',
      videoId: raw,
    };
  }

  // Relative YouTube paths like `/channel/UC...`, `/@handle`, `/shorts/...`, `/c/...`
  if (raw.startsWith('/')) {
    return parseYouTubeUrl(raw, `https://www.youtube.com${raw}`);
  }

  // URL with or without scheme
  const looksLikeUrl =
    /^https?:\/\//i.test(raw) ||
    /^(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(raw);

  if (looksLikeUrl) {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return parseYouTubeUrl(raw, withScheme);
  }

  throw new YouTubeClientError(
    'INVALID_INPUT',
    `Unsupported YouTube identifier "${raw}". Pass a @handle, YouTube channel URL, video/Shorts URL, UC... channel ID, or 11-character video ID.`,
  );
}

function parseYouTubeUrl(raw: string, normalizedUrl: string): ParsedYouTubeInput {
  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch (error) {
    throw new YouTubeClientError('INVALID_INPUT', `Malformed YouTube URL "${raw}".`, {
      cause: error,
    });
  }

  const hostname = url.hostname.toLowerCase();
  const segments = url.pathname
    .split('/')
    .map((segment) => decodeURIComponentSafe(segment.trim()))
    .filter(Boolean);

  // youtu.be/<videoId>
  if (SHORT_HOSTS.has(hostname)) {
    const candidate = segments[0];
    if (!candidate || !isValidUrlVideoId(candidate)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `Could not extract a valid video ID from short URL "${raw}".`,
      );
    }
    return {
      raw,
      kind: 'video_url',
      videoId: candidate,
    };
  }

  if (!YOUTUBE_HOSTS.has(hostname)) {
    throw new YouTubeClientError(
      'INVALID_INPUT',
      `URL host "${url.hostname}" is not a recognized YouTube domain.`,
    );
  }

  const first = segments[0] ?? '';
  const second = segments[1] ?? '';

  // /watch?v=...
  if (first === 'watch') {
    const v = url.searchParams.get('v')?.trim() ?? '';
    if (!v || !isValidUrlVideoId(v)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `YouTube watch URL "${raw}" is missing a valid "v" video ID parameter.`,
      );
    }
    return {
      raw,
      kind: 'video_url',
      videoId: v,
    };
  }

  // /shorts/<videoId>
  if (first === 'shorts') {
    if (!second || !isValidUrlVideoId(second)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `YouTube Shorts URL "${raw}" is missing a valid video ID.`,
      );
    }
    return {
      raw,
      kind: 'shorts_url',
      videoId: second,
    };
  }

  // /embed/<videoId>, /live/<videoId>, /v/<videoId>
  if (first === 'embed' || first === 'live' || first === 'v') {
    if (!second || !isValidUrlVideoId(second)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `YouTube URL "${raw}" is missing a valid video ID.`,
      );
    }
    return {
      raw,
      kind: 'video_url',
      videoId: second,
    };
  }

  // /@handle (optionally followed by /videos, /shorts, /streams, /featured, /about)
  if (first.startsWith('@')) {
    if (!HANDLE_RE.test(first)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `Invalid YouTube handle "${first}" in URL "${raw}".`,
      );
    }
    return {
      raw,
      kind: 'handle',
      handle: first,
    };
  }

  // /channel/UC...
  if (first === 'channel') {
    if (!second || !isValidChannelId(second)) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `YouTube channel URL "${raw}" is missing a valid UC... channel ID.`,
      );
    }
    return {
      raw,
      kind: 'channel_url',
      channelId: second,
    };
  }

  // /c/<customName> or /user/<username>
  if (first === 'c' || first === 'user') {
    if (!second) {
      throw new YouTubeClientError(
        'INVALID_INPUT',
        `YouTube custom channel URL "${raw}" is missing the channel name.`,
      );
    }
    return {
      raw,
      kind: 'custom_url',
      customName: second,
    };
  }

  // Fallback for watch URLs with ?v= at root
  const rootV = url.searchParams.get('v')?.trim();
  if (rootV && isValidUrlVideoId(rootV)) {
    return {
      raw,
      kind: 'video_url',
      videoId: rootV,
    };
  }

  throw new YouTubeClientError(
    'INVALID_INPUT',
    `Could not recognize a YouTube channel or video in URL "${raw}".`,
  );
}

/**
 * Extracts a video ID from a video URL, Shorts URL, or bare video ID.
 * Throws `YouTubeClientError('INVALID_INPUT')` if the input represents a channel instead.
 */
export function extractVideoIdOrThrow(videoOrUrl: string): { videoId: string; isShortsUrl: boolean } {
  const parsed = parseYouTubeInput(videoOrUrl);
  if (parsed.videoId) {
    return {
      videoId: parsed.videoId,
      isShortsUrl: parsed.kind === 'shorts_url',
    };
  }

  throw new YouTubeClientError(
    'INVALID_INPUT',
    `Expected a YouTube video ID or video/Shorts URL, but received channel input "${videoOrUrl}".`,
  );
}

/**
 * Parses a YouTube ISO-8601 duration string (e.g. `PT1H2M3S`, `PT15M33S`, `PT45S`, `P1DT2H`)
 * into whole seconds. Returns 0 for unparseable or zero-length values.
 */
export function parseIso8601Duration(isoDuration: string | undefined | null): number {
  if (!isoDuration || typeof isoDuration !== 'string') {
    return 0;
  }

  const trimmed = isoDuration.trim().toUpperCase();
  if (!trimmed || trimmed === 'P0D') {
    return 0;
  }

  const match = trimmed.match(
    /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/,
  );
  if (!match) {
    return 0;
  }

  const weeks = match[1] ? Number.parseInt(match[1], 10) : 0;
  const days = match[2] ? Number.parseInt(match[2], 10) : 0;
  const hours = match[3] ? Number.parseInt(match[3], 10) : 0;
  const minutes = match[4] ? Number.parseInt(match[4], 10) : 0;
  const seconds = match[5] ? Number.parseFloat(match[5]) : 0;

  const total = weeks * 604_800 + days * 86_400 + hours * 3_600 + minutes * 60 + seconds;
  return Number.isFinite(total) ? Math.max(0, Math.round(total)) : 0;
}

/**
 * Extracts timestamped chapters from a YouTube video description.
 * Recognizes formats like `0:00 Intro`, `01:25 - Main Point`, `[1:02:10] Q&A`.
 */
export function extractChaptersFromDescription(
  description: string,
  durationSeconds?: number,
): VideoChapter[] {
  if (!description) {
    return [];
  }

  const chapters: VideoChapter[] = [];
  const seenStarts = new Set<number>();
  const lines = description.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const match = line.match(
      /^[\[\(\s]*(\d{1,2}:\d{2}(?::\d{2})?)[\]\)\s]*(?:[-–—:|•·]\s*|\s+)(.+)$/,
    );
    if (!match) {
      continue;
    }

    const startSeconds = parseTimestampToSeconds(match[1]!);
    const title = match[2]!.trim().replace(/^[-–—:|•·]+\s*/, '');

    if (startSeconds === null || !title) {
      continue;
    }
    if (durationSeconds && durationSeconds > 0 && startSeconds >= durationSeconds) {
      continue;
    }
    if (seenStarts.has(startSeconds)) {
      continue;
    }

    seenStarts.add(startSeconds);
    chapters.push({ title, startSeconds });
  }

  if (chapters.length < 2) {
    return [];
  }

  chapters.sort((a, b) => a.startSeconds - b.startSeconds);
  return chapters;
}

export function parseTimestampToSeconds(timestamp: string): number | null {
  const parts = timestamp.split(':').map((part) => Number.parseInt(part, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }

  if (parts.length === 2) {
    const [minutes, seconds] = parts as [number, number];
    if (seconds >= 60) {
      return null;
    }
    return minutes * 60 + seconds;
  }

  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts as [number, number, number];
    if (minutes >= 60 || seconds >= 60) {
      return null;
    }
    return hours * 3600 + minutes * 60 + seconds;
  }

  return null;
}

/**
 * Extracts normalized lowercase `#hashtag` tokens (with leading `#`) from title/description.
 */
export function extractHashtags(text: string): string[] {
  if (!text) {
    return [];
  }
  const matches = text.match(/#([A-Za-z0-9_]+)/g);
  if (!matches) {
    return [];
  }
  const unique = new Set<string>();
  for (const tag of matches) {
    unique.add(`#${tag.slice(1).toLowerCase()}`);
  }
  return [...unique];
}

/**
 * Resolves `GetLatestVideosOptions` into a normalized `ContentTypeFilter`.
 */
export function resolveContentTypeFilter(options?: GetLatestVideosOptions): ContentTypeFilter {
  if (options?.contentType) {
    return options.contentType;
  }
  if (options?.includeShorts === false) {
    return 'long_form';
  }
  return 'all';
}

/**
 * Derives YouTube's standard channel uploads playlist (`UU...`) from a `UC...` channel ID.
 */
export function toUploadsPlaylistId(channelId: string): string | null {
  if (!channelId.startsWith('UC') || channelId.length < 6) {
    return null;
  }
  return `UU${channelId.slice(2)}`;
}

/**
 * Derives YouTube's Shorts-only playlist (`UUSH...`) from a `UC...` channel ID.
 */
export function toShortsPlaylistId(channelId: string): string | null {
  if (!channelId.startsWith('UC') || channelId.length < 6) {
    return null;
  }
  return `UUSH${channelId.slice(2)}`;
}

/**
 * Derives YouTube's long-form-only playlist (`UULF...`) from a `UC...` channel ID.
 */
export function toLongFormPlaylistId(channelId: string): string | null {
  if (!channelId.startsWith('UC') || channelId.length < 6) {
    return null;
  }
  return `UULF${channelId.slice(2)}`;
}

/**
 * Effective date of YouTube's 3-minute (180s) vertical/square Shorts rule.
 * Pre-cutoff 61–180s vertical videos remain long-form.
 */
export const SHORTS_3MIN_CUTOFF_MS = Date.parse('2024-10-15T00:00:00Z');

export interface VideoFormatSignals {
  durationSeconds: number;
  publishedAt?: string;
  isShortsUrl?: boolean;
  canonicalUrl?: string;
  sourcePlaylist?: 'shorts' | 'long_form' | 'uploads';
  playerIsShortsEligible?: boolean;
  headProbeResult?: 'short' | 'long_form' | null;
  width?: number;
  height?: number;
  title?: string;
  description?: string;
  tags?: readonly string[];
  hashtags?: readonly string[];
}

export interface VideoFormatClassification {
  videoFormat: VideoFormat;
  isShort: boolean;
  shortsDetectionReason: string;
  /** True when determined by an authoritative signal (URL, HEAD probe, playlist, dimensions, or >180s). */
  definitive: boolean;
}

function getMaxShortsDurationSeconds(publishedAt?: string): number {
  if (!publishedAt) {
    return 180;
  }
  const ts = Date.parse(publishedAt);
  if (!Number.isFinite(ts)) {
    return 180;
  }
  return ts < SHORTS_3MIN_CUTOFF_MS ? 60 : 180;
}

function hasShortsHashtagOrTag(signals: VideoFormatSignals): boolean {
  const tags = signals.tags ?? [];
  if (tags.some((t) => /^#?shorts?$/i.test(t.trim()))) {
    return true;
  }
  const hashtags = signals.hashtags ?? [];
  if (hashtags.some((h) => /^#?shorts?$/i.test(h.trim()))) {
    return true;
  }
  const combined = `${signals.title ?? ''} ${signals.description ?? ''}`;
  return /(?:^|\s)#shorts?\b/i.test(combined);
}

/**
 * Classifies a YouTube video as `'short'` or `'long_form'` using official YouTube Shorts rules
 * (vertical/square <= 180s since Oct 15, 2024; <= 60s before; never 16:9 landscape).
 */
export function classifyVideoFormat(signals: VideoFormatSignals): VideoFormatClassification {
  const maxShortDuration = getMaxShortsDurationSeconds(signals.publishedAt);
  const canonicalIsShorts =
    typeof signals.canonicalUrl === 'string' && /\/shorts\//i.test(signals.canonicalUrl);

  if (signals.isShortsUrl || canonicalIsShorts) {
    return {
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'shorts_url',
      definitive: true,
    };
  }

  if (signals.headProbeResult === 'short') {
    return {
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'shorts_head_200',
      definitive: true,
    };
  }

  if (signals.headProbeResult === 'long_form') {
    return {
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'shorts_head_redirect',
      definitive: true,
    };
  }

  if (signals.sourcePlaylist === 'shorts') {
    return {
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'uush_shorts_playlist',
      definitive: true,
    };
  }

  if (signals.sourcePlaylist === 'long_form') {
    return {
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'uulf_long_form_playlist',
      definitive: true,
    };
  }

  if (signals.durationSeconds > 180) {
    return {
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'duration_over_180s',
      definitive: true,
    };
  }

  if (signals.playerIsShortsEligible === true && signals.durationSeconds <= maxShortDuration) {
    return {
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'player_shorts_flag',
      definitive: true,
    };
  }

  if (
    typeof signals.width === 'number' &&
    typeof signals.height === 'number' &&
    signals.width > 0 &&
    signals.height > 0
  ) {
    if (signals.width > signals.height) {
      return {
        videoFormat: 'long_form',
        isShort: false,
        shortsDetectionReason: 'landscape_aspect_ratio',
        definitive: true,
      };
    }

    if (signals.durationSeconds > 0 && signals.durationSeconds <= maxShortDuration) {
      return {
        videoFormat: 'short',
        isShort: true,
        shortsDetectionReason:
          maxShortDuration === 180 ? 'vertical_or_square_lte_180s' : 'vertical_or_square_lte_60s',
        definitive: true,
      };
    }

    return {
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'pre_oct2024_over_60s',
      definitive: true,
    };
  }

  // Fallback heuristics when aspect ratio and HEAD probe are unavailable
  if (
    signals.durationSeconds > 0 &&
    signals.durationSeconds <= maxShortDuration &&
    hasShortsHashtagOrTag(signals)
  ) {
    return {
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason:
        maxShortDuration === 180 ? 'shorts_hashtag_lte_180s' : 'shorts_hashtag_lte_60s',
      definitive: false,
    };
  }

  if (signals.durationSeconds > 0 && signals.durationSeconds <= 60) {
    return {
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'duration_lte_60s',
      definitive: false,
    };
  }

  return {
    videoFormat: 'long_form',
    isShort: false,
    shortsDetectionReason: 'default_long_form',
    definitive: false,
  };
}

/**
 * Best-effort check against `HEAD https://www.youtube.com/shorts/<videoId>` with `redirect: 'manual'`.
 * Returns `'short'` on HTTP 200, `'long_form'` on a 3xx redirect to `/watch`, or `null` if inconclusive/unreachable.
 */
export async function probeShortsUrl(
  ctx: HttpRequestContext,
  videoId: string,
): Promise<'short' | 'long_form' | null> {
  try {
    const response = await fetchWithTimeout(
      ctx,
      `https://www.youtube.com/shorts/${encodeURIComponent(videoId)}`,
      {
        method: 'HEAD',
        redirect: 'manual',
      },
    );

    if (response.status === 200) {
      return 'short';
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location') ?? '';
      if (!location || /\/watch\b/i.test(location)) {
        return 'long_form';
      }
      if (/\/shorts\//i.test(location)) {
        return 'short';
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function buildCanonicalVideoUrl(videoId: string, isShort: boolean): string {
  return isShort
    ? `https://www.youtube.com/shorts/${videoId}`
    : `https://www.youtube.com/watch?v=${videoId}`;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

