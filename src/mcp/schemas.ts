import { z } from 'zod';
import { SUPPORTED_AUDIT_FORMATS } from '../types.js';

export const contentTypeSchema = z
  .enum(['all', 'shorts', 'long_form'])
  .describe(
    "Filter uploads by format: 'all' (default), 'shorts' (YouTube Shorts <= 3 min vertical/square), or 'long_form'.",
  );

export const auditFormatSchema = z
  .enum(SUPPORTED_AUDIT_FORMATS)
  .describe("Optional content format rubric to layer onto the audit: 'tutorial', 'vlog', 'review', or 'shorts'.");

// ============================================================================
// Tool Input Schemas (Zod raw shapes for McpServer.registerTool)
// ============================================================================

export const resolveChannelInputSchema = {
  input: z
    .string()
    .trim()
    .min(1, 'Provide a YouTube @handle, channel URL, video URL, channel ID, or video ID.')
    .describe(
      'YouTube @handle (e.g. "@devcraft-studio"), channel URL, video/Shorts URL, UC... channel ID, or 11-character video ID.',
    ),
};

export const getLatestVideosInputSchema = {
  channel_or_video: z
    .string()
    .trim()
    .min(1, 'Provide a YouTube @handle, channel URL, channel ID, or video URL.')
    .describe(
      'Target channel (@handle, channel URL, UC... channel ID) or any video URL/ID from that channel.',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(25)
    .optional()
    .describe('Number of recent uploads to retrieve (1–25, default 10).'),
  content_type: contentTypeSchema.optional(),
};

export const getVideoAuditBundleInputSchema = {
  channel_or_video: z
    .string()
    .trim()
    .min(1, 'Provide a YouTube video URL/ID or channel @handle/URL/ID.')
    .describe(
      'Specific video/Shorts URL or ID to audit, OR a channel (@handle/URL/ID) to automatically audit its latest upload matching content_type.',
    ),
  content_type: contentTypeSchema.optional(),
  language: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .optional()
    .describe('Preferred caption/transcript language code (default "en").'),
  max_comments: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Maximum comments to fetch and categorize (1–100, default 50).'),
  recent_videos_limit: z
    .number()
    .int()
    .min(2)
    .max(25)
    .optional()
    .describe('Number of recent channel uploads used to compute the baseline (2–25, default 10).'),
};

export const getVideoTranscriptInputSchema = {
  video_or_channel: z
    .string()
    .trim()
    .min(1, 'Provide a YouTube video URL/ID or channel @handle/URL/ID.')
    .describe(
      'Video/Shorts URL or ID, OR a channel (@handle/URL/ID) to automatically fetch the transcript of its latest upload matching content_type.',
    ),
  content_type: contentTypeSchema.optional(),
  language: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .optional()
    .describe('Preferred transcript language code (default "en").'),
  include_segments: z
    .boolean()
    .optional()
    .describe('Include full timestamped caption segments in addition to pacing & hook diagnostics (default true).'),
};

export const getVideoCommentsInputSchema = {
  video_or_channel: z
    .string()
    .trim()
    .min(1, 'Provide a YouTube video URL/ID or channel @handle/URL/ID.')
    .describe(
      'Video/Shorts URL or ID, OR a channel (@handle/URL/ID) to fetch comments for its latest upload matching content_type.',
    ),
  content_type: contentTypeSchema.optional(),
  max_results: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Maximum comments to retrieve and classify (1–100, default 50).'),
  order: z
    .enum(['relevance', 'time'])
    .optional()
    .describe("Comment sort order: 'relevance' (top comments, default) or 'time' (most recent)."),
};

export const getVideoThumbnailInputSchema = {
  video_or_channel: z
    .string()
    .trim()
    .min(1, 'Provide a YouTube video URL/ID or channel @handle/URL/ID.')
    .describe(
      'Video/Shorts URL or ID, OR a channel (@handle/URL/ID) to fetch the thumbnail of its latest upload matching content_type.',
    ),
  content_type: contentTypeSchema.optional(),
};

export const compareWithCompetitorInputSchema = {
  my_channel_or_video: z
    .string()
    .trim()
    .min(1, 'Provide your own channel (@handle/URL/ID) or video/Shorts URL/ID.')
    .describe('Your channel (@handle/URL/ID) to audit your latest upload, OR a specific video/Shorts URL/ID.'),
  competitor_channel_or_video: z
    .string()
    .trim()
    .min(1, 'Provide a competitor channel (@handle/URL/ID) or video/Shorts URL/ID.')
    .describe(
      'Competitor channel (@handle/URL/ID) to compare against their latest upload, OR a specific competitor video/Shorts URL/ID.',
    ),
  content_type: contentTypeSchema.optional(),
  language: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .optional()
    .describe('Preferred transcript language code for both videos (default "en").'),
  max_comments: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Maximum comments to analyze per video (1–100, default 50).'),
};

// ============================================================================
// Prompt Argument Schemas (MCP prompts require string-compatible schemas)
// ============================================================================

export const auditLatestVideoPromptArgs = {
  channel_or_video: z
    .string()
    .trim()
    .min(1)
    .describe('Your YouTube @handle, channel URL, channel ID, or a specific video URL/ID.'),
  format: auditFormatSchema.optional(),
  goal: z
    .string()
    .optional()
    .describe('Optional primary optimization goal (e.g. "higher CTR", "stronger retention", "more subscribers").'),
};

export const auditLatestShortPromptArgs = {
  channel_or_video: z
    .string()
    .trim()
    .min(1)
    .describe('Your YouTube @handle, channel URL, or a specific /shorts/ URL or video ID.'),
  goal: z
    .string()
    .optional()
    .describe('Optional goal (e.g. "improve 0-3s scroll stop", "increase rewatches/loop", "drive traffic to long-form").'),
  competitor_channel: z
    .string()
    .optional()
    .describe('Optional competitor @handle or Short URL to benchmark Shorts packaging and hook patterns against.'),
};

export const competitorTeardownPromptArgs = {
  competitor_channel_or_video: z
    .string()
    .trim()
    .min(1)
    .describe('Competitor @handle, channel URL, or specific video/Short URL to reverse-engineer.'),
  my_niche: z
    .string()
    .optional()
    .describe('Optional description of your own channel niche/audience to tailor counter-programming angles.'),
  content_type: contentTypeSchema.optional(),
};

export const selfVsCompetitorGapPromptArgs = {
  my_channel: z
    .string()
    .trim()
    .min(1)
    .describe('Your channel (@handle/URL/ID) or specific video/Short URL.'),
  competitor_channel: z
    .string()
    .trim()
    .min(1)
    .describe('Competitor channel (@handle/URL/ID) or specific video/Short URL.'),
  content_type: contentTypeSchema.optional(),
};

export const hookDoctorPromptArgs = {
  channel_or_video: z
    .string()
    .trim()
    .min(1)
    .describe('YouTube @handle, channel URL, or specific video/Short URL whose opening hook needs surgery.'),
  content_type: contentTypeSchema.optional(),
};
