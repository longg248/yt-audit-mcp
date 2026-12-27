import { readFile } from 'node:fs/promises';
import path from 'node:path';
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
import { YouTubeClientError } from './errors.js';
import { buildDefaultThumbnailUrl, TINY_FALLBACK_PNG_BASE64 } from './thumbnail.js';
import {
  extractHashtags,
  extractVideoIdOrThrow,
  parseYouTubeInput,
  resolveContentTypeFilter,
} from './url-parser.js';

interface FixtureManifestChannelEntry {
  channelId: string;
  handle?: string;
  title?: string;
  aliases?: string[];
  file: string;
}

interface FixtureManifest {
  schemaVersion?: number;
  defaultDemoChannel?: string;
  defaultCompetitorChannel?: string;
  channels: FixtureManifestChannelEntry[];
  videoToChannel?: Record<string, string>;
}

interface ChannelFixtureFile {
  channel: ChannelInfo;
  videos: VideoMetadata[];
}

interface VideoFixtureFile {
  videoId: string;
  transcript?: VideoTranscript;
  comments?: VideoCommentsResult;
  thumbnail?: VideoThumbnailResult;
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function primaryLanguageSubtag(lang: string): string {
  return lang.trim().toLowerCase().split(/[-_]/)[0] ?? lang.trim().toLowerCase();
}

export class FixtureYouTubeClient implements YouTubeClient {
  readonly mode = 'fixture' as const;

  private readonly fixtureDir: string;
  private manifestPromise: Promise<FixtureManifest> | null = null;
  private readonly channelCache = new Map<string, Promise<ChannelFixtureFile>>();
  private readonly videoCache = new Map<string, Promise<VideoFixtureFile | null>>();

  constructor(fixtureDir: string) {
    this.fixtureDir = path.resolve(fixtureDir);
  }

  private async readJsonFile<T>(relativePath: string, allowMissing = false): Promise<T | null> {
    const fullPath = path.resolve(this.fixtureDir, relativePath);
    // Prevent path traversal outside fixtureDir
    const rel = path.relative(this.fixtureDir, fullPath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new YouTubeClientError(
        'FIXTURE_ERROR',
        `Invalid fixture path "${relativePath}" escapes fixtures directory.`,
      );
    }

    let raw: string;
    try {
      raw = await readFile(fullPath, 'utf8');
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (allowMissing && err?.code === 'ENOENT') {
        return null;
      }
      throw new YouTubeClientError(
        'FIXTURE_ERROR',
        `Failed to read fixture file "${fullPath}": ${err?.message ?? String(error)}`,
        { cause: error },
      );
    }

    try {
      return JSON.parse(raw) as T;
    } catch (error) {
      throw new YouTubeClientError(
        'FIXTURE_ERROR',
        `Failed to parse fixture JSON file "${fullPath}": ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private loadManifest(): Promise<FixtureManifest> {
    if (!this.manifestPromise) {
      this.manifestPromise = this.readJsonFile<FixtureManifest>('index.json').then((manifest) => {
        if (!manifest || !Array.isArray(manifest.channels)) {
          throw new YouTubeClientError(
            'FIXTURE_ERROR',
            `Fixture manifest "${path.join(this.fixtureDir, 'index.json')}" is missing a valid "channels" array.`,
          );
        }
        return manifest;
      });
    }
    return this.manifestPromise;
  }

  private loadChannelFile(entry: FixtureManifestChannelEntry): Promise<ChannelFixtureFile> {
    const cached = this.channelCache.get(entry.channelId);
    if (cached) {
      return cached;
    }

    const promise = this.readJsonFile<ChannelFixtureFile>(entry.file).then((data) => {
      if (!data || !data.channel || !Array.isArray(data.videos)) {
        throw new YouTubeClientError(
          'FIXTURE_ERROR',
          `Channel fixture "${entry.file}" must contain "channel" and "videos" fields.`,
        );
      }
      return data;
    });

    this.channelCache.set(entry.channelId, promise);
    return promise;
  }

  private loadVideoFile(videoId: string): Promise<VideoFixtureFile | null> {
    const cached = this.videoCache.get(videoId);
    if (cached) {
      return cached;
    }

    const promise = this.readJsonFile<VideoFixtureFile>(`videos/${videoId}.json`, true);
    this.videoCache.set(videoId, promise);
    return promise;
  }

  private findChannelEntryByIdentifier(
    manifest: FixtureManifest,
    candidate: string,
  ): FixtureManifestChannelEntry | undefined {
    const normalized = candidate.trim().toLowerCase();
    if (!normalized) {
      return undefined;
    }

    for (const entry of manifest.channels) {
      if (entry.channelId.toLowerCase() === normalized) {
        return entry;
      }
      if (entry.handle && entry.handle.toLowerCase() === normalized) {
        return entry;
      }
      if (entry.title && entry.title.toLowerCase() === normalized) {
        return entry;
      }
      if (entry.aliases?.some((alias) => alias.toLowerCase() === normalized)) {
        return entry;
      }
    }

    return undefined;
  }

  private async resolveChannelEntry(input: string): Promise<FixtureManifestChannelEntry> {
    if (typeof input !== 'string' || !input.trim()) {
      throw new YouTubeClientError('INVALID_INPUT', 'YouTube input cannot be empty.');
    }

    const manifest = await this.loadManifest();
    const trimmed = input.trim();

    // 1. Direct alias or channelId match (supports demo aliases like `devcraft-studio` or `UC_SELF_DEMO_001`)
    const directChannel = this.findChannelEntryByIdentifier(manifest, trimmed);
    if (directChannel) {
      return directChannel;
    }

    // 2. Direct videoId lookup in manifest map
    const directVideoChannelId = manifest.videoToChannel?.[trimmed];
    if (directVideoChannelId) {
      const found = this.findChannelEntryByIdentifier(manifest, directVideoChannelId);
      if (found) {
        return found;
      }
    }

    // 3. Parse standard YouTube URLs / handles / IDs
    const parsed = parseYouTubeInput(trimmed);

    if (parsed.channelId) {
      const entry = this.findChannelEntryByIdentifier(manifest, parsed.channelId);
      if (entry) {
        return entry;
      }
    }

    if (parsed.handle) {
      const entry =
        this.findChannelEntryByIdentifier(manifest, parsed.handle) ??
        this.findChannelEntryByIdentifier(manifest, parsed.handle.slice(1));
      if (entry) {
        return entry;
      }
    }

    if (parsed.customName) {
      const entry =
        this.findChannelEntryByIdentifier(manifest, parsed.customName) ??
        this.findChannelEntryByIdentifier(manifest, `@${parsed.customName}`);
      if (entry) {
        return entry;
      }
    }

    if (parsed.videoId) {
      const channelId = manifest.videoToChannel?.[parsed.videoId];
      if (channelId) {
        const entry = this.findChannelEntryByIdentifier(manifest, channelId);
        if (entry) {
          return entry;
        }
      }

      // Scan channel files in case videoToChannel map wasn't populated
      for (const entry of manifest.channels) {
        const data = await this.loadChannelFile(entry);
        if (data.videos.some((v) => v.videoId === parsed.videoId)) {
          return entry;
        }
      }
    }

    const available = manifest.channels
      .map((c) => c.handle ?? c.channelId)
      .filter(Boolean)
      .join(', ');

    throw new YouTubeClientError(
      'NOT_FOUND',
      `Channel or video "${input}" was not found in fixtures (available fixture channels: ${available || 'none'}).`,
      { statusCode: 404 },
    );
  }

  private async resolveVideoId(videoOrUrl: string): Promise<{
    videoId: string;
    channelEntry: FixtureManifestChannelEntry;
  }> {
    if (typeof videoOrUrl !== 'string' || !videoOrUrl.trim()) {
      throw new YouTubeClientError('INVALID_INPUT', 'YouTube video input cannot be empty.');
    }

    const manifest = await this.loadManifest();
    const trimmed = videoOrUrl.trim();

    let videoId: string;
    if (manifest.videoToChannel?.[trimmed]) {
      videoId = trimmed;
    } else {
      ({ videoId } = extractVideoIdOrThrow(trimmed));
    }

    const mappedChannelId = manifest.videoToChannel?.[videoId];
    if (mappedChannelId) {
      const entry = this.findChannelEntryByIdentifier(manifest, mappedChannelId);
      if (entry) {
        return { videoId, channelEntry: entry };
      }
    }

    for (const entry of manifest.channels) {
      const data = await this.loadChannelFile(entry);
      if (data.videos.some((v) => v.videoId === videoId)) {
        return { videoId, channelEntry: entry };
      }
    }

    throw new YouTubeClientError(
      'NOT_FOUND',
      `Video "${videoId}" was not found in fixtures directory "${this.fixtureDir}".`,
      { statusCode: 404 },
    );
  }

  private normalizeFixtureVideo(raw: VideoMetadata): VideoMetadata {
    const video = deepClone(raw);
    const isShort = video.videoFormat === 'short' || video.isShort === true;
    video.isShort = isShort;
    video.videoFormat = isShort ? 'short' : 'long_form';
    if (!Array.isArray(video.tags)) {
      video.tags = [];
    }
    if (!Array.isArray(video.hashtags)) {
      video.hashtags = extractHashtags(`${video.title}\n${video.description}`);
    }
    if (!Array.isArray(video.chapters)) {
      video.chapters = [];
    }
    if (!Array.isArray(video.warnings)) {
      video.warnings = [];
    }
    return video;
  }

  async resolveChannel(input: string): Promise<ChannelInfo> {
    const entry = await this.resolveChannelEntry(input);
    const data = await this.loadChannelFile(entry);
    const channel = deepClone(data.channel);
    channel.mode = 'fixture';
    channel.resolvedFrom = input;
    if (!Array.isArray(channel.warnings)) {
      channel.warnings = [];
    }
    return channel;
  }

  async getLatestVideos(
    channelOrVideo: string,
    options?: GetLatestVideosOptions,
  ): Promise<LatestVideosResult> {
    const limit = Math.min(25, Math.max(1, Math.trunc(options?.limit ?? 10)));
    const contentType = resolveContentTypeFilter(options);
    const warnings: string[] = [];

    const entry = await this.resolveChannelEntry(channelOrVideo);
    const data = await this.loadChannelFile(entry);

    const channel = deepClone(data.channel);
    channel.mode = 'fixture';
    channel.resolvedFrom = channelOrVideo;
    if (!Array.isArray(channel.warnings)) {
      channel.warnings = [];
    }

    const videos = data.videos
      .map((v) => this.normalizeFixtureVideo(v))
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

    if (videos.length === 0 && contentType !== 'all') {
      warnings.push(
        `No ${contentType === 'shorts' ? 'YouTube Shorts' : 'long-form videos'} found in fixture data for "${channel.title}".`,
      );
    }

    return {
      channel,
      videos,
      contentType,
      mode: 'fixture',
      warnings,
    };
  }

  async getVideoMetadata(videoOrUrl: string): Promise<VideoMetadata> {
    const { videoId, channelEntry } = await this.resolveVideoId(videoOrUrl);
    const data = await this.loadChannelFile(channelEntry);
    const found = data.videos.find((v) => v.videoId === videoId);
    if (!found) {
      throw new YouTubeClientError(
        'NOT_FOUND',
        `Video metadata for "${videoId}" was not found in channel fixture "${channelEntry.file}".`,
        { statusCode: 404 },
      );
    }
    return this.normalizeFixtureVideo(found);
  }

  async getVideoTranscript(
    videoOrUrl: string,
    options?: GetTranscriptOptions,
  ): Promise<VideoTranscript> {
    const { videoId } = await this.resolveVideoId(videoOrUrl);
    const preferredLanguage = options?.language?.trim() || 'en';
    const videoFile = await this.loadVideoFile(videoId);

    if (!videoFile?.transcript) {
      return {
        videoId,
        language: preferredLanguage,
        isAutoGenerated: false,
        available: false,
        segments: [],
        fullText: '',
        warnings: [`No transcript fixture available for video "${videoId}".`],
      };
    }

    const transcript = deepClone(videoFile.transcript);
    if (!Array.isArray(transcript.warnings)) {
      transcript.warnings = [];
    }
    if (
      transcript.available &&
      primaryLanguageSubtag(transcript.language) !== primaryLanguageSubtag(preferredLanguage)
    ) {
      transcript.warnings.push(
        `Requested transcript language "${preferredLanguage}" is not present in fixture; returned "${transcript.language}".`,
      );
    }
    return transcript;
  }

  async getVideoComments(
    videoOrUrl: string,
    options?: GetCommentsOptions,
  ): Promise<VideoCommentsResult> {
    const { videoId } = await this.resolveVideoId(videoOrUrl);
    const maxResults = Math.min(100, Math.max(1, Math.trunc(options?.maxResults ?? 50)));
    const order = options?.order === 'time' ? 'time' : 'relevance';

    const videoFile = await this.loadVideoFile(videoId);
    if (!videoFile?.comments) {
      return {
        videoId,
        totalFetched: 0,
        order,
        available: false,
        comments: [],
        warnings: [`No comments fixture available for video "${videoId}".`],
      };
    }

    const result = deepClone(videoFile.comments);
    if (!Array.isArray(result.warnings)) {
      result.warnings = [];
    }

    let comments = Array.isArray(result.comments) ? result.comments : [];
    if (order === 'time') {
      comments = [...comments].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    }
    comments = comments.slice(0, maxResults);

    return {
      ...result,
      videoId,
      order,
      comments,
      totalFetched: comments.length,
    };
  }

  async getVideoThumbnail(videoOrUrl: string): Promise<VideoThumbnailResult> {
    const { videoId } = await this.resolveVideoId(videoOrUrl);
    const videoFile = await this.loadVideoFile(videoId);

    if (videoFile?.thumbnail?.base64Data) {
      const thumb = deepClone(videoFile.thumbnail);
      if (!Array.isArray(thumb.warnings)) {
        thumb.warnings = [];
      }
      return thumb;
    }

    return {
      videoId,
      url: buildDefaultThumbnailUrl(videoId, 'hqdefault.jpg'),
      mimeType: 'image/png',
      base64Data: TINY_FALLBACK_PNG_BASE64,
      width: 1,
      height: 1,
      quality: 'fixture',
      warnings: [`Thumbnail fixture was omitted for "${videoId}"; returned 1x1 fallback PNG.`],
    };
  }
}
