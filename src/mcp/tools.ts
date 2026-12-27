import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  analyzeComments,
  analyzeShorts,
  analyzeTranscript,
  buildVideoAuditBundle,
  compareWithCompetitor,
  computeChannelBaseline,
} from '../analysis/index.js';
import { parseYouTubeInput, YouTubeClientError } from '../youtube/index.js';
import type {
  ContentTypeFilter,
  VideoAuditBundle,
  VideoMetadata,
  YouTubeClient,
} from '../types.js';
import {
  compareWithCompetitorInputSchema,
  getLatestVideosInputSchema,
  getVideoAuditBundleInputSchema,
  getVideoCommentsInputSchema,
  getVideoThumbnailInputSchema,
  getVideoTranscriptInputSchema,
  resolveChannelInputSchema,
} from './schemas.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export interface FetchAuditBundleOptions {
  contentType?: ContentTypeFilter;
  language?: string;
  maxComments?: number;
  recentVideosLimit?: number;
}

export interface FetchAuditBundleResult {
  bundle: VideoAuditBundle;
  recentVideos: VideoMetadata[];
}

function isDirectVideoInput(input: string): boolean {
  const parsed = parseYouTubeInput(input);
  return (
    parsed.kind === 'video_id' ||
    parsed.kind === 'video_url' ||
    parsed.kind === 'shorts_url'
  );
}

function dedupeWarnings(warnings: string[]): string[] {
  return Array.from(new Set(warnings.filter((w) => w.trim().length > 0)));
}

function dedupeVideosById(videos: VideoMetadata[]): VideoMetadata[] {
  const seen = new Set<string>();
  const out: VideoMetadata[] = [];
  for (const video of videos) {
    if (!seen.has(video.videoId)) {
      seen.add(video.videoId);
      out.push(video);
    }
  }
  return out;
}

function jsonTextResult(payload: unknown): CallToolResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function formatToolError(err: unknown, context: string): CallToolResult {
  let code = 'UNEXPECTED_ERROR';
  let message = err instanceof Error ? err.message : String(err);

  if (err instanceof YouTubeClientError) {
    code = err.code;
    message = err.message;
  } else if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
  ) {
    code = (err as { code: string }).code;
  }

  let hint: string | undefined;
  switch (code) {
    case 'INVALID_INPUT':
      hint =
        'Provide a valid YouTube @handle (e.g. "@devcraft-studio"), channel URL, /watch?v=... URL, /shorts/... URL, UC... channel ID, or 11-character video ID.';
      break;
    case 'NOT_FOUND':
      hint =
        'Double-check the channel handle, video URL, or content_type filter (e.g. switch content_type from "shorts" to "all" if the channel has no recent Shorts).';
      break;
    case 'RATE_LIMITED':
    case 'API_ERROR':
      hint =
        'Verify YOUTUBE_API_KEY quota/permissions, or unset YOUTUBE_API_KEY to use Zero-Config Public Mode.';
      break;
    case 'FIXTURE_ERROR':
      hint = 'Check YT_AUDIT_FIXTURE_DIR points to a valid fixtures directory.';
      break;
    default:
      hint = `Error occurred while running ${context}.`;
  }

  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: message, code, context, hint }, null, 2),
      },
    ],
  };
}

async function resolveTargetVideo(
  client: YouTubeClient,
  videoOrChannel: string,
  contentType: ContentTypeFilter = 'all',
): Promise<VideoMetadata> {
  if (isDirectVideoInput(videoOrChannel)) {
    return client.getVideoMetadata(videoOrChannel);
  }

  const latest = await client.getLatestVideos(videoOrChannel, {
    limit: 1,
    contentType,
  });

  if (latest.videos.length === 0) {
    throw new YouTubeClientError(
      'NOT_FOUND',
      `No recent videos found for "${videoOrChannel}" with content_type="${contentType}".`,
    );
  }

  return latest.videos[0]!;
}

/**
 * Shared orchestration helper that fetches channel metadata, target video,
 * recent channel baseline videos, transcript, and comments, then builds a
 * complete `VideoAuditBundle`. Exported so CLI `--demo` uses the exact same flow.
 */
export async function fetchVideoAuditBundle(
  client: YouTubeClient,
  channelOrVideo: string,
  options: FetchAuditBundleOptions = {},
): Promise<FetchAuditBundleResult> {
  const contentType: ContentTypeFilter = options.contentType ?? 'all';
  const language = options.language ?? 'en';
  const maxComments = options.maxComments ?? 50;
  const recentVideosLimit = options.recentVideosLimit ?? 10;

  let video: VideoMetadata;
  let channel;
  let recentVideos: VideoMetadata[] = [];
  const extraWarnings: string[] = [];

  if (isDirectVideoInput(channelOrVideo)) {
    video = await client.getVideoMetadata(channelOrVideo);
    const baselineContentType: ContentTypeFilter =
      options.contentType ?? (video.isShort ? 'shorts' : 'long_form');

    try {
      const latest = await client.getLatestVideos(video.channelId, {
        limit: recentVideosLimit,
        contentType: baselineContentType,
      });
      channel = latest.channel;
      recentVideos = latest.videos;
      extraWarnings.push(...latest.warnings);

      // If strict same-format lookup yielded too few videos for a baseline, supplement with 'all'.
      if (recentVideos.length < 2 && baselineContentType !== 'all') {
        const fallbackLatest = await client.getLatestVideos(video.channelId, {
          limit: recentVideosLimit,
          contentType: 'all',
        });
        recentVideos = dedupeVideosById([...recentVideos, ...fallbackLatest.videos]);
      }
    } catch (err) {
      extraWarnings.push(
        `Could not fetch recent channel videos for baseline (${err instanceof Error ? err.message : String(err)}).`,
      );
      channel = await client.resolveChannel(video.channelId);
      recentVideos = [video];
    }
  } else {
    const latest = await client.getLatestVideos(channelOrVideo, {
      limit: recentVideosLimit,
      contentType,
    });
    if (latest.videos.length === 0) {
      throw new YouTubeClientError(
        'NOT_FOUND',
        `No recent uploads found for "${channelOrVideo}" with content_type="${contentType}".`,
      );
    }

    channel = latest.channel;
    video = latest.videos[0]!;
    recentVideos = latest.videos;
    extraWarnings.push(...latest.warnings);

    // If 'all' selected a Short (or long-form) and there are fewer than 2 same-format peers in the
    // mixed list, try fetching same-format peers so baseline comparisons stay apples-to-apples.
    const sameFormatCount = recentVideos.filter((v) => v.isShort === video.isShort).length;
    if (contentType === 'all' && sameFormatCount < 2) {
      const targetScope: ContentTypeFilter = video.isShort ? 'shorts' : 'long_form';
      try {
        const peerResult = await client.getLatestVideos(channel.channelId, {
          limit: recentVideosLimit,
          contentType: targetScope,
        });
        recentVideos = dedupeVideosById([...recentVideos, ...peerResult.videos]);
      } catch {
        // Non-fatal: continue with the mixed recentVideos list.
      }
    }
  }

  const [transcript, comments] = await Promise.all([
    client.getVideoTranscript(video.videoId, { language }),
    client.getVideoComments(video.videoId, { maxResults: maxComments, order: 'relevance' }),
  ]);

  const bundle = buildVideoAuditBundle({
    channel,
    video,
    recentVideos,
    transcript,
    comments,
    mode: client.mode,
  });

  if (extraWarnings.length > 0) {
    bundle.warnings = dedupeWarnings([...bundle.warnings, ...extraWarnings]);
  }

  return { bundle, recentVideos };
}

/**
 * Registers all 7 YouTube audit & competitor-intelligence tools on the MCP server.
 */
export function registerTools(server: McpServer, client: YouTubeClient): void {
  // 1. resolve_channel
  server.registerTool(
    'resolve_channel',
    {
      title: 'Resolve YouTube Channel',
      description:
        'Resolve a YouTube @handle, channel URL, video/Shorts URL, channel ID, or video ID into canonical channel metadata (channelId, handle, title, subscriber/video counts when available).',
      inputSchema: resolveChannelInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ input }) => {
      try {
        const channel = await client.resolveChannel(input);
        return jsonTextResult(channel);
      } catch (err) {
        return formatToolError(err, 'resolve_channel');
      }
    },
  );

  // 2. get_latest_videos
  server.registerTool(
    'get_latest_videos',
    {
      title: 'Get Latest Channel Videos & Baseline',
      description:
        'Fetch the latest N uploads (default 10) for your own or a competitor YouTube channel, optionally filtered by content_type ("all", "shorts", "long_form"), with channel baseline metrics and per-video outlier scores.',
      inputSchema: getLatestVideosInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ channel_or_video, limit, content_type }) => {
      try {
        const effectiveContentType: ContentTypeFilter = content_type ?? 'all';
        const latest = await client.getLatestVideos(channel_or_video, {
          limit: limit ?? 10,
          contentType: effectiveContentType,
        });

        const baselineReport = computeChannelBaseline(latest.videos);
        const scoreByVideoId = new Map(
          baselineReport.videoScores.map((score) => [score.videoId, score]),
        );

        const enrichedVideos = latest.videos.map((video) => {
          const score = scoreByVideoId.get(video.videoId);
          return {
            ...video,
            outlierScore: score?.outlierScore ?? null,
            performanceBand: score?.performanceBand ?? 'insufficient_data',
          };
        });

        return jsonTextResult({
          mode: latest.mode,
          contentType: latest.contentType,
          channel: latest.channel,
          baseline: baselineReport.baseline,
          videoCount: enrichedVideos.length,
          videos: enrichedVideos,
          warnings: dedupeWarnings([...latest.channel.warnings, ...latest.warnings]),
        });
      } catch (err) {
        return formatToolError(err, 'get_latest_videos');
      }
    },
  );

  // 3. get_video_audit_bundle
  server.registerTool(
    'get_video_audit_bundle',
    {
      title: 'Get One-Shot Video Audit Bundle',
      description:
        'Build a complete diagnostic audit bundle for a specific YouTube video/Short OR automatically the latest upload of a channel. Includes metadata, same-format channel baseline & outlier score, hook/intro/body/outro transcript diagnostics, WPM/pacing, filler/CTA cues, categorized comments, Shorts diagnostics (0–3s hook, dead air, loop check) when applicable, and ranked signals.',
      inputSchema: getVideoAuditBundleInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ channel_or_video, content_type, language, max_comments, recent_videos_limit }) => {
      try {
        const { bundle } = await fetchVideoAuditBundle(client, channel_or_video, {
          contentType: content_type,
          language,
          maxComments: max_comments,
          recentVideosLimit: recent_videos_limit,
        });
        return jsonTextResult(bundle);
      } catch (err) {
        return formatToolError(err, 'get_video_audit_bundle');
      }
    },
  );

  // 4. get_video_transcript
  server.registerTool(
    'get_video_transcript',
    {
      title: 'Get Video Transcript & Pacing Diagnostics',
      description:
        'Fetch the timestamped transcript for a YouTube video/Short (or a channel\'s latest upload) along with hook/intro/body/outro breakdown, WPM pacing windows, filler density, hook anti-patterns, CTA timing, and Shorts 0–3s diagnostics when applicable.',
      inputSchema: getVideoTranscriptInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ video_or_channel, content_type, language, include_segments }) => {
      try {
        const video = await resolveTargetVideo(client, video_or_channel, content_type ?? 'all');
        const transcript = await client.getVideoTranscript(video.videoId, {
          language: language ?? 'en',
        });
        const diagnostics = analyzeTranscript(transcript, {
          title: video.title,
          durationSeconds: video.durationSeconds,
          isShort: video.isShort,
          videoFormat: video.videoFormat,
        });
        const shortsDiagnostics = video.isShort
          ? analyzeShorts(video, transcript, diagnostics)
          : undefined;

        return jsonTextResult({
          video: {
            videoId: video.videoId,
            title: video.title,
            channelId: video.channelId,
            channelTitle: video.channelTitle,
            url: video.url,
            durationSeconds: video.durationSeconds,
            videoFormat: video.videoFormat,
            isShort: video.isShort,
          },
          transcript: {
            available: transcript.available,
            language: transcript.language,
            isAutoGenerated: transcript.isAutoGenerated,
            segmentCount: transcript.segments.length,
            segments: include_segments === false ? undefined : transcript.segments,
          },
          diagnostics,
          shortsDiagnostics,
          warnings: dedupeWarnings([...video.warnings, ...transcript.warnings, ...diagnostics.warnings]),
        });
      } catch (err) {
        return formatToolError(err, 'get_video_transcript');
      }
    },
  );

  // 5. get_video_comments
  server.registerTool(
    'get_video_comments',
    {
      title: 'Get Video Comments & Viewer Insights',
      description:
        'Fetch top or recent comments for a YouTube video/Short (or a channel\'s latest upload) and categorize viewer questions, critiques, praise, timestamp callouts, recurring friction themes, and follow-up video ideas.',
      inputSchema: getVideoCommentsInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ video_or_channel, content_type, max_results, order }) => {
      try {
        const video = await resolveTargetVideo(client, video_or_channel, content_type ?? 'all');
        const commentsResult = await client.getVideoComments(video.videoId, {
          maxResults: max_results ?? 50,
          order: order ?? 'relevance',
        });
        const insights = analyzeComments(commentsResult);

        return jsonTextResult({
          video: {
            videoId: video.videoId,
            title: video.title,
            channelId: video.channelId,
            channelTitle: video.channelTitle,
            url: video.url,
            videoFormat: video.videoFormat,
            isShort: video.isShort,
          },
          fetchMeta: {
            available: commentsResult.available,
            totalFetched: commentsResult.totalFetched,
            order: commentsResult.order,
          },
          insights,
          warnings: dedupeWarnings([
            ...video.warnings,
            ...commentsResult.warnings,
            ...insights.warnings,
          ]),
        });
      } catch (err) {
        return formatToolError(err, 'get_video_comments');
      }
    },
  );

  // 6. get_video_thumbnail
  server.registerTool(
    'get_video_thumbnail',
    {
      title: 'Get Video Thumbnail (Vision Image Block)',
      description:
        'Fetch the thumbnail image of a YouTube video/Short (or a channel\'s latest upload) and return an actual MCP image content block (base64 + mimeType) alongside title/format metadata so vision-capable AI agents can critique thumbnail + title alignment.',
      inputSchema: getVideoThumbnailInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ video_or_channel, content_type }) => {
      try {
        const video = await resolveTargetVideo(client, video_or_channel, content_type ?? 'all');
        const thumbnail = await client.getVideoThumbnail(video.videoId);

        const metadataPayload = {
          videoId: video.videoId,
          title: video.title,
          channelId: video.channelId,
          channelTitle: video.channelTitle,
          url: video.url,
          videoFormat: video.videoFormat,
          isShort: video.isShort,
          thumbnailUrl: thumbnail.url,
          mimeType: thumbnail.mimeType,
          quality: thumbnail.quality,
          width: thumbnail.width,
          height: thumbnail.height,
          evaluationNote: video.isShort
            ? 'Shorts auto-play frame 1 in the Shorts Feed; evaluate this vertical frame primarily for Channel Page grid branding, Search, and Home shelves.'
            : 'Evaluate thumbnail focal clarity, text legibility on mobile, emotional contrast, and click-promise alignment with the title.',
          warnings: dedupeWarnings([...video.warnings, ...thumbnail.warnings]),
        };

        return {
          content: [
            {
              type: 'image',
              data: thumbnail.base64Data,
              mimeType: thumbnail.mimeType,
            },
            {
              type: 'text',
              text: JSON.stringify(metadataPayload, null, 2),
            },
          ],
        };
      } catch (err) {
        return formatToolError(err, 'get_video_thumbnail');
      }
    },
  );

  // 7. compare_with_competitor
  server.registerTool(
    'compare_with_competitor',
    {
      title: 'Compare With Competitor',
      description:
        'Side-by-side diagnostic comparison of your latest video (or Short) vs a competitor\'s latest/recent videos: performance & outlier delta, title & hook patterns, duration/pacing delta, engagement rates, and unmet audience questions/content gaps.',
      inputSchema: compareWithCompetitorInputSchema,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({
      my_channel_or_video,
      competitor_channel_or_video,
      content_type,
      language,
      max_comments,
    }) => {
      try {
        const effectiveContentType: ContentTypeFilter = content_type ?? 'all';
        const sharedOptions: FetchAuditBundleOptions = {
          contentType: effectiveContentType,
          language,
          maxComments: max_comments,
        };

        const [selfResult, competitorResult] = await Promise.all([
          fetchVideoAuditBundle(client, my_channel_or_video, sharedOptions),
          fetchVideoAuditBundle(client, competitor_channel_or_video, sharedOptions),
        ]);

        const comparison = compareWithCompetitor(
          selfResult.bundle,
          competitorResult.bundle,
          competitorResult.recentVideos,
        );

        if (selfResult.bundle.video.videoFormat !== competitorResult.bundle.video.videoFormat) {
          comparison.warnings = dedupeWarnings([
            ...comparison.warnings,
            `Cross-format comparison warning: self video is "${selfResult.bundle.video.videoFormat}" while competitor video is "${competitorResult.bundle.video.videoFormat}". YouTube recommends comparing same-format videos (pass content_type: "shorts" or "long_form").`,
          ]);
        }

        return jsonTextResult(comparison);
      } catch (err) {
        return formatToolError(err, 'compare_with_competitor');
      }
    },
  );
}
