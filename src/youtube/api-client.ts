import type {
  ChannelInfo,
  GetCommentsOptions,
  GetLatestVideosOptions,
  GetTranscriptOptions,
  LatestVideosResult,
  VideoCommentsResult,
  VideoMetadata,
  VideoThumbnailResult,
  VideoTranscript,
  YouTubeClient,
} from '../types.js';
import { fetchVideoCommentsApi } from './comments.js';
import {
  decodeHtmlEntities,
  fetchWithTimeout,
  type HttpRequestContext,
  YouTubeClientError,
} from './errors.js';
import { resolveChannelIdFromHtml } from './public-client.js';
import { buildDefaultThumbnailUrl, fetchVideoThumbnail } from './thumbnail.js';
import { fetchVideoTranscriptPublic } from './transcript.js';
import {
  buildCanonicalVideoUrl,
  classifyVideoFormat,
  extractChaptersFromDescription,
  extractHashtags,
  extractVideoIdOrThrow,
  normalizeHandle,
  parseIso8601Duration,
  parseYouTubeInput,
  probeShortsUrl,
  resolveContentTypeFilter,
  toLongFormPlaylistId,
  toShortsPlaylistId,
  toUploadsPlaylistId,
} from './url-parser.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

interface ApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

interface ApiThumbnailSet {
  maxres?: { url?: string };
  standard?: { url?: string };
  high?: { url?: string };
  medium?: { url?: string };
  default?: { url?: string };
}

interface ApiChannelItem {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    thumbnails?: ApiThumbnailSet;
  };
  statistics?: {
    viewCount?: string;
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    videoCount?: string;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
}

interface ApiPlaylistItem {
  snippet?: {
    publishedAt?: string;
    resourceId?: {
      videoId?: string;
    };
  };
  contentDetails?: {
    videoId?: string;
    videoPublishedAt?: string;
  };
}

interface ApiVideoItem {
  id: string;
  snippet?: {
    channelId?: string;
    channelTitle?: string;
    title?: string;
    description?: string;
    publishedAt?: string;
    tags?: string[];
    categoryId?: string;
    thumbnails?: ApiThumbnailSet;
  };
  contentDetails?: {
    duration?: string;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
}

function pickBestThumbnail(thumbnails: ApiThumbnailSet | undefined, fallbackVideoId?: string): string {
  const best =
    thumbnails?.maxres?.url ??
    thumbnails?.standard?.url ??
    thumbnails?.high?.url ??
    thumbnails?.medium?.url ??
    thumbnails?.default?.url;
  if (best) {
    return best;
  }
  return fallbackVideoId ? buildDefaultThumbnailUrl(fallbackVideoId, 'hqdefault.jpg') : '';
}

function parseOptionalInt(value: string | undefined): number | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export class ApiYouTubeClient implements YouTubeClient {
  readonly mode = 'api' as const;

  constructor(
    private readonly ctx: HttpRequestContext,
    private readonly apiKey: string,
  ) {}

  private async callApi<T>(
    endpoint: string,
    params: Record<string, string>,
    options: { allowNotFound?: boolean } = {},
  ): Promise<T | null> {
    const url = new URL(`${YOUTUBE_API_BASE}/${endpoint}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set('key', this.apiKey);

    const response = await fetchWithTimeout(this.ctx, url.toString());

    if (!response.ok) {
      let errBody: ApiErrorBody | null = null;
      try {
        errBody = (await response.json()) as ApiErrorBody;
      } catch {
        errBody = null;
      }

      const reasons = (errBody?.error?.errors ?? []).map((e) => e.reason ?? '').filter(Boolean);
      const message = errBody?.error?.message ?? `HTTP ${response.status}`;

      if (
        options.allowNotFound &&
        (response.status === 404 || reasons.includes('playlistNotFound'))
      ) {
        return null;
      }

      if (
        response.status === 429 ||
        reasons.includes('quotaExceeded') ||
        reasons.includes('dailyLimitExceeded') ||
        reasons.includes('rateLimitExceeded')
      ) {
        throw new YouTubeClientError(
          'RATE_LIMITED',
          `YouTube Data API quota or rate limit exceeded on ${endpoint}: ${message}`,
          { statusCode: response.status },
        );
      }

      if (response.status === 404) {
        throw new YouTubeClientError(
          'NOT_FOUND',
          `YouTube Data API ${endpoint} resource not found: ${message}`,
          { statusCode: 404 },
        );
      }

      throw new YouTubeClientError(
        'API_ERROR',
        `YouTube Data API ${endpoint} failed (HTTP ${response.status}): ${message}`,
        { statusCode: response.status },
      );
    }

    try {
      return (await response.json()) as T;
    } catch (error) {
      throw new YouTubeClientError(
        'PARSE_ERROR',
        `Failed to parse JSON response from YouTube Data API ${endpoint}.`,
        { cause: error },
      );
    }
  }

  private mapChannelItem(item: ApiChannelItem, resolvedFrom: string, inputHandle?: string): ChannelInfo {
    const channelId = item.id;
    const rawCustomUrl = item.snippet?.customUrl?.trim();
    const handle = rawCustomUrl?.startsWith('@')
      ? rawCustomUrl
      : inputHandle
        ? normalizeHandle(inputHandle)
        : undefined;

    const url = handle
      ? `https://www.youtube.com/${handle}`
      : `https://www.youtube.com/channel/${channelId}`;

    const hiddenSubs = item.statistics?.hiddenSubscriberCount === true;

    return {
      channelId,
      title: decodeHtmlEntities(item.snippet?.title ?? '').trim() || channelId,
      ...(handle ? { handle } : {}),
      url,
      ...(item.snippet?.description ? { description: item.snippet.description } : {}),
      ...(!hiddenSubs && item.statistics?.subscriberCount !== undefined
        ? { subscriberCount: parseOptionalInt(item.statistics.subscriberCount) }
        : {}),
      ...(item.statistics?.videoCount !== undefined
        ? { videoCount: parseOptionalInt(item.statistics.videoCount) }
        : {}),
      ...(item.statistics?.viewCount !== undefined
        ? { viewCount: parseOptionalInt(item.statistics.viewCount) }
        : {}),
      uploadsPlaylistId:
        item.contentDetails?.relatedPlaylists?.uploads ??
        toUploadsPlaylistId(channelId) ??
        undefined,
      ...(item.snippet?.thumbnails
        ? { thumbnailUrl: pickBestThumbnail(item.snippet.thumbnails) || undefined }
        : {}),
      resolvedFrom,
      mode: 'api',
      warnings: [],
    };
  }

  private async fetchChannelById(
    channelId: string,
    resolvedFrom: string,
    inputHandle?: string,
  ): Promise<ChannelInfo> {
    const data = await this.callApi<{ items?: ApiChannelItem[] }>('channels', {
      part: 'snippet,statistics,contentDetails',
      id: channelId,
    });

    const item = data?.items?.[0];
    if (!item) {
      throw new YouTubeClientError(
        'NOT_FOUND',
        `YouTube channel "${channelId}" was not found via YouTube Data API v3.`,
        { statusCode: 404 },
      );
    }

    return this.mapChannelItem(item, resolvedFrom, inputHandle);
  }

  async resolveChannel(input: string): Promise<ChannelInfo> {
    const parsed = parseYouTubeInput(input);

    if (parsed.channelId) {
      return this.fetchChannelById(parsed.channelId, input);
    }

    if (parsed.handle) {
      const data = await this.callApi<{ items?: ApiChannelItem[] }>('channels', {
        part: 'snippet,statistics,contentDetails',
        forHandle: parsed.handle.replace(/^@/, ''),
      });

      const item = data?.items?.[0];
      if (!item) {
        throw new YouTubeClientError(
          'NOT_FOUND',
          `YouTube channel handle "${parsed.handle}" was not found via YouTube Data API v3.`,
          { statusCode: 404 },
        );
      }
      return this.mapChannelItem(item, input, parsed.handle);
    }

    if (parsed.videoId) {
      const videoData = await this.callApi<{ items?: ApiVideoItem[] }>('videos', {
        part: 'snippet',
        id: parsed.videoId,
      });
      const channelId = videoData?.items?.[0]?.snippet?.channelId;
      if (!channelId) {
        throw new YouTubeClientError(
          'NOT_FOUND',
          `Could not resolve channel for video "${parsed.videoId}" — video not found.`,
          { statusCode: 404 },
        );
      }
      return this.fetchChannelById(channelId, input);
    }

    if (parsed.customName) {
      // Try legacy forUsername first
      const byUsername = await this.callApi<{ items?: ApiChannelItem[] }>('channels', {
        part: 'snippet,statistics,contentDetails',
        forUsername: parsed.customName,
      });
      if (byUsername?.items?.[0]) {
        return this.mapChannelItem(byUsername.items[0], input);
      }

      // Try handle lookup with custom slug
      const byHandle = await this.callApi<{ items?: ApiChannelItem[] }>('channels', {
        part: 'snippet,statistics,contentDetails',
        forHandle: parsed.customName,
      });
      if (byHandle?.items?.[0]) {
        return this.mapChannelItem(byHandle.items[0], input);
      }

      // Fallback: resolve canonical channelId from public channel page HTML, then enrich via API
      const htmlResolved = await resolveChannelIdFromHtml(
        this.ctx,
        `https://www.youtube.com/c/${encodeURIComponent(parsed.customName)}`,
      );
      if (htmlResolved?.channelId) {
        return this.fetchChannelById(htmlResolved.channelId, input, htmlResolved.handle);
      }

      throw new YouTubeClientError(
        'NOT_FOUND',
        `YouTube custom channel "${parsed.customName}" could not be resolved.`,
        { statusCode: 404 },
      );
    }

    throw new YouTubeClientError('INVALID_INPUT', `Cannot resolve channel from "${input}".`);
  }

  private async fetchPlaylistVideoIds(
    playlistId: string,
    maxResults: number,
    allowNotFound: boolean,
  ): Promise<string[] | null> {
    const data = await this.callApi<{ items?: ApiPlaylistItem[] }>(
      'playlistItems',
      {
        part: 'snippet,contentDetails',
        playlistId,
        maxResults: String(Math.min(50, Math.max(1, maxResults))),
      },
      { allowNotFound },
    );

    if (!data) {
      return null;
    }

    const items = Array.isArray(data.items) ? data.items : [];
    const ids: string[] = [];
    for (const item of items) {
      const vid = item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId;
      if (vid && !ids.includes(vid)) {
        ids.push(vid);
      }
    }
    return ids;
  }

  private async mapVideoItem(
    item: ApiVideoItem,
    context: {
      isShortsUrl?: boolean;
      sourcePlaylist?: 'shorts' | 'long_form' | 'uploads';
      channelHandle?: string;
    } = {},
  ): Promise<VideoMetadata> {
    const videoId = item.id;
    const title = decodeHtmlEntities(item.snippet?.title ?? '').trim();
    const description = item.snippet?.description ?? '';
    const publishedAt = item.snippet?.publishedAt ?? '';
    const durationSeconds = parseIso8601Duration(item.contentDetails?.duration);
    const tags = Array.isArray(item.snippet?.tags) ? item.snippet.tags : [];
    const hashtags = extractHashtags(`${title}\n${description}`);
    const chapters = extractChaptersFromDescription(description, durationSeconds);

    let classification = classifyVideoFormat({
      durationSeconds,
      publishedAt,
      isShortsUrl: context.isShortsUrl,
      sourcePlaylist: context.sourcePlaylist,
      title,
      description,
      tags,
      hashtags,
    });

    if (!classification.definitive && durationSeconds > 0 && durationSeconds <= 180) {
      const headProbeResult = await probeShortsUrl(this.ctx, videoId);
      if (headProbeResult) {
        classification = classifyVideoFormat({
          durationSeconds,
          publishedAt,
          isShortsUrl: context.isShortsUrl,
          sourcePlaylist: context.sourcePlaylist,
          headProbeResult,
          title,
          description,
          tags,
          hashtags,
        });
      }
    }

    const viewCount = parseOptionalInt(item.statistics?.viewCount) ?? 0;
    const likeCount = parseOptionalInt(item.statistics?.likeCount);
    const commentCount = parseOptionalInt(item.statistics?.commentCount);

    return {
      videoId,
      channelId: item.snippet?.channelId ?? '',
      channelTitle: decodeHtmlEntities(item.snippet?.channelTitle ?? '').trim(),
      ...(context.channelHandle ? { channelHandle: context.channelHandle } : {}),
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
      ...(item.snippet?.categoryId ? { categoryId: item.snippet.categoryId } : {}),
      thumbnailUrl: pickBestThumbnail(item.snippet?.thumbnails, videoId),
      chapters,
      warnings: [],
    };
  }

  async getLatestVideos(
    channelOrVideo: string,
    options?: GetLatestVideosOptions,
  ): Promise<LatestVideosResult> {
    const limit = Math.min(25, Math.max(1, Math.trunc(options?.limit ?? 10)));
    const contentType = resolveContentTypeFilter(options);
    const warnings: string[] = [];

    const channel = await this.resolveChannel(channelOrVideo);
    const uploadsPlaylistId =
      channel.uploadsPlaylistId ?? toUploadsPlaylistId(channel.channelId);

    if (!uploadsPlaylistId) {
      throw new YouTubeClientError(
        'API_ERROR',
        `Could not determine uploads playlist for channel "${channel.channelId}".`,
      );
    }

    let sourcePlaylist: 'shorts' | 'long_form' | 'uploads' = 'uploads';
    let videoIds: string[] = [];

    if (contentType === 'shorts') {
      const shortsPlaylistId = toShortsPlaylistId(channel.channelId);
      const shortsIds = shortsPlaylistId
        ? await this.fetchPlaylistVideoIds(shortsPlaylistId, limit, true)
        : null;

      if (shortsIds && shortsIds.length > 0) {
        sourcePlaylist = 'shorts';
        videoIds = shortsIds;
      } else {
        sourcePlaylist = 'uploads';
        const fallbackIds = await this.fetchPlaylistVideoIds(
          uploadsPlaylistId,
          Math.min(50, Math.max(limit * 3, 25)),
          true,
        );
        videoIds = fallbackIds ?? [];
      }
    } else if (contentType === 'long_form') {
      const longFormPlaylistId = toLongFormPlaylistId(channel.channelId);
      const longIds = longFormPlaylistId
        ? await this.fetchPlaylistVideoIds(longFormPlaylistId, limit, true)
        : null;

      if (longIds && longIds.length > 0) {
        sourcePlaylist = 'long_form';
        videoIds = longIds;
      } else {
        sourcePlaylist = 'uploads';
        const fallbackIds = await this.fetchPlaylistVideoIds(
          uploadsPlaylistId,
          Math.min(50, Math.max(limit * 3, 25)),
          true,
        );
        videoIds = fallbackIds ?? [];
      }
    } else {
      sourcePlaylist = 'uploads';
      const ids = await this.fetchPlaylistVideoIds(uploadsPlaylistId, limit, true);
      videoIds = ids ?? [];
    }

    if (videoIds.length === 0) {
      warnings.push(`No recent videos were found for channel "${channel.title}".`);
      return {
        channel,
        videos: [],
        contentType,
        mode: 'api',
        warnings,
      };
    }

    const videosData = await this.callApi<{ items?: ApiVideoItem[] }>('videos', {
      part: 'snippet,contentDetails,statistics',
      id: videoIds.slice(0, 50).join(','),
    });

    const byId = new Map<string, ApiVideoItem>();
    for (const item of videosData?.items ?? []) {
      byId.set(item.id, item);
    }

    const orderedItems: ApiVideoItem[] = [];
    for (const id of videoIds) {
      const found = byId.get(id);
      if (found) {
        orderedItems.push(found);
      }
    }

    const mapped = await Promise.all(
      orderedItems.map((item) =>
        this.mapVideoItem(item, {
          sourcePlaylist,
          channelHandle: channel.handle,
        }),
      ),
    );

    const filtered = mapped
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

    if (filtered.length === 0 && contentType !== 'all') {
      warnings.push(
        `No ${contentType === 'shorts' ? 'YouTube Shorts' : 'long-form videos'} were found in the recent uploads of "${channel.title}".`,
      );
    }

    return {
      channel,
      videos: filtered,
      contentType,
      mode: 'api',
      warnings,
    };
  }

  async getVideoMetadata(videoOrUrl: string): Promise<VideoMetadata> {
    const { videoId, isShortsUrl } = extractVideoIdOrThrow(videoOrUrl);
    const data = await this.callApi<{ items?: ApiVideoItem[] }>('videos', {
      part: 'snippet,contentDetails,statistics',
      id: videoId,
    });

    const item = data?.items?.[0];
    if (!item) {
      throw new YouTubeClientError(
        'NOT_FOUND',
        `YouTube video "${videoId}" was not found or is private.`,
        { statusCode: 404 },
      );
    }

    return this.mapVideoItem(item, { isShortsUrl });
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
    return fetchVideoCommentsApi(this.ctx, this.apiKey, videoId, options);
  }

  async getVideoThumbnail(videoOrUrl: string): Promise<VideoThumbnailResult> {
    const { videoId } = extractVideoIdOrThrow(videoOrUrl);
    return fetchVideoThumbnail(this.ctx, videoId);
  }
}
