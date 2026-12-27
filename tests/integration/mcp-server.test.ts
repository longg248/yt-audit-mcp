import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  ChannelInfo,
  CompetitorComparison,
  VideoAuditBundle,
} from '../../src/types.js';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(THIS_DIR, '../..');
const DIST_ENTRY = resolve(PROJECT_ROOT, 'dist/index.js');
const FIXTURES_DIR = resolve(PROJECT_ROOT, 'fixtures');

const EXPECTED_TOOLS = [
  'resolve_channel',
  'get_latest_videos',
  'get_video_audit_bundle',
  'get_video_transcript',
  'get_video_comments',
  'get_video_thumbnail',
  'compare_with_competitor',
] as const;

const EXPECTED_PROMPTS = [
  'audit_latest_video',
  'audit_latest_short',
  'competitor_teardown',
  'self_vs_competitor_gap',
  'hook_doctor',
] as const;

const EXPECTED_RUBRIC_URIS = [
  'audit://rubrics/youtube-audit',
  'audit://rubrics/shorts-audit',
  'audit://rubrics/competitor-teardown',
  'audit://rubrics/hook-doctor',
  'audit://rubrics/self-vs-competitor',
  'audit://rubrics/formats/tutorial',
  'audit://rubrics/formats/vlog',
  'audit://rubrics/formats/review',
  'audit://rubrics/formats/shorts',
] as const;

function buildFixtureEnv(): Record<string, string> {
  const env: Record<string, string> = {
    ...getDefaultEnvironment(),
    YT_AUDIT_FIXTURE_DIR: FIXTURES_DIR,
  };
  delete env.YOUTUBE_API_KEY;
  return env;
}

type ToolCallResponse = Awaited<ReturnType<Client['callTool']>>;

function getTextContent(result: ToolCallResponse): string {
  const blocks = Array.isArray(result.content) ? result.content : [];
  const textBlock = blocks.find(
    (block): block is { type: 'text'; text: string } =>
      typeof block === 'object' &&
      block !== null &&
      'type' in block &&
      block.type === 'text' &&
      'text' in block &&
      typeof block.text === 'string',
  );
  if (!textBlock) {
    throw new Error(`Expected a text content block, got: ${JSON.stringify(result)}`);
  }
  return textBlock.text;
}

function parseJsonToolResult<T>(result: ToolCallResponse): T {
  expect(result.isError).not.toBe(true);
  const raw = getTextContent(result);
  return JSON.parse(raw) as T;
}

function assertValidImageBytes(base64Data: string, mimeType: string): void {
  const bytes = Buffer.from(base64Data, 'base64');
  expect(bytes.length).toBeGreaterThan(20);
  if (mimeType === 'image/png') {
    // PNG magic signature: 89 50 4E 47 0D 0A 1A 0A
    expect(bytes.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  } else if (mimeType === 'image/jpeg') {
    // JPEG SOI marker: FF D8 FF
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
    expect(bytes[2]).toBe(0xff);
  } else {
    expect(mimeType.startsWith('image/')).toBe(true);
  }
}

describe('yt-audit-mcp stdio integration tests (compiled dist/index.js)', () => {
  let client: Client;
  let transport: StdioClientTransport;
  let capturedStderr = '';

  beforeAll(async () => {
    if (!existsSync(DIST_ENTRY)) {
      throw new Error(
        `Compiled server not found at ${DIST_ENTRY}. Run "npm run build" before running integration tests.`,
      );
    }

    transport = new StdioClientTransport({
      command: process.execPath,
      args: [DIST_ENTRY],
      cwd: PROJECT_ROOT,
      env: buildFixtureEnv(),
      stderr: 'pipe',
    });

    transport.stderr?.on('data', (chunk: Buffer | string) => {
      capturedStderr += chunk.toString();
    });

    client = new Client(
      { name: 'yt-audit-mcp-integration-verifier', version: '0.1.0' },
      { capabilities: {} },
    );

    await client.connect(transport);
  });

  afterAll(async () => {
    if (client) {
      await client.close();
    }
  });

  // ==========================================================================
  // 1. Server Discovery: Tools, Prompts, Resources
  // ==========================================================================

  describe('MCP capability discovery', () => {
    it('exposes all 7 tools with valid descriptions and input schemas', async () => {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);

      expect(tools).toHaveLength(EXPECTED_TOOLS.length);
      for (const expectedName of EXPECTED_TOOLS) {
        expect(names).toContain(expectedName);
      }

      for (const tool of tools) {
        expect(tool.description?.trim().length).toBeGreaterThan(20);
        expect(tool.inputSchema).toBeDefined();
        expect(tool.inputSchema.type).toBe('object');
        expect(tool.inputSchema.properties).toBeDefined();
      }

      const byName = new Map(tools.map((t) => [t.name, t]));
      expect(byName.get('resolve_channel')?.inputSchema.required).toContain('input');
      expect(byName.get('get_latest_videos')?.inputSchema.required).toContain('channel_or_video');
      expect(byName.get('get_video_audit_bundle')?.inputSchema.required).toContain('channel_or_video');
      expect(byName.get('get_video_transcript')?.inputSchema.required).toContain('video_or_channel');
      expect(byName.get('get_video_comments')?.inputSchema.required).toContain('video_or_channel');
      expect(byName.get('get_video_thumbnail')?.inputSchema.required).toContain('video_or_channel');
      expect(byName.get('compare_with_competitor')?.inputSchema.required).toEqual(
        expect.arrayContaining(['my_channel_or_video', 'competitor_channel_or_video']),
      );
    });

    it('exposes all 5 prompts including first-class Shorts prompt', async () => {
      const { prompts } = await client.listPrompts();
      const names = prompts.map((p) => p.name);

      expect(prompts).toHaveLength(EXPECTED_PROMPTS.length);
      for (const expectedName of EXPECTED_PROMPTS) {
        expect(names).toContain(expectedName);
      }

      for (const prompt of prompts) {
        expect(prompt.description?.trim().length).toBeGreaterThan(20);
        expect(Array.isArray(prompt.arguments)).toBe(true);
        expect((prompt.arguments ?? []).length).toBeGreaterThan(0);
      }
    });

    it('lists and reads every audit://rubrics/* Markdown resource', async () => {
      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri);

      for (const expectedUri of EXPECTED_RUBRIC_URIS) {
        expect(uris).toContain(expectedUri);
      }

      for (const uri of EXPECTED_RUBRIC_URIS) {
        const readResult = await client.readResource({ uri });
        expect(readResult.contents).toHaveLength(1);
        const doc = readResult.contents[0]!;
        expect(doc.uri).toBe(uri);
        expect(doc.mimeType).toBe('text/markdown');
        expect('text' in doc && typeof doc.text === 'string').toBe(true);
        if ('text' in doc && typeof doc.text === 'string') {
          expect(doc.text.trim().length).toBeGreaterThan(200);
          expect(doc.text).toContain('#');
        }
      }

      // Specifically verify official Google/YouTube references in shorts-audit rubric
      const shortsRubric = await client.readResource({ uri: 'audit://rubrics/shorts-audit' });
      const shortsContent = shortsRubric.contents[0];
      expect(shortsContent && 'text' in shortsContent).toBe(true);
      if (shortsContent && 'text' in shortsContent) {
        expect(shortsContent.text).toContain('support.google.com/youtube');
        expect(shortsContent.text).toContain('blog.youtube');
        expect(shortsContent.text).toMatch(/0[–-]3\s*s|first\s*1[–-]3\s*seconds/i);
      }
    });
  });

  // ==========================================================================
  // 2. End-to-End Tool Calls (Self & Competitor, Long-Form & Shorts)
  // ==========================================================================

  describe('MCP tools against fixture channels (long-form & Shorts)', () => {
    it('resolve_channel resolves handles, aliases, video URLs, and Shorts URLs', async () => {
      const selfByHandle = parseJsonToolResult<ChannelInfo>(
        await client.callTool({
          name: 'resolve_channel',
          arguments: { input: '@devcraft-studio' },
        }),
      );
      expect(selfByHandle.channelId).toBe('UCDevCraftStudioDemo0001');
      expect(selfByHandle.handle).toBe('@devcraft-studio');
      expect(selfByHandle.title).toBe('DevCraft Studio');
      expect(selfByHandle.mode).toBe('fixture');

      const selfByVideoUrl = parseJsonToolResult<ChannelInfo>(
        await client.callTool({
          name: 'resolve_channel',
          arguments: { input: 'https://www.youtube.com/watch?v=SelfVid0001' },
        }),
      );
      expect(selfByVideoUrl.channelId).toBe('UCDevCraftStudioDemo0001');

      const compByShortsUrl = parseJsonToolResult<ChannelInfo>(
        await client.callTool({
          name: 'resolve_channel',
          arguments: { input: 'https://www.youtube.com/shorts/CompShrt001' },
        }),
      );
      expect(compByShortsUrl.channelId).toBe('UCShipFastLabsDemo000002');
      expect(compByShortsUrl.title).toBe('ShipFast Labs');
    });

    it('get_latest_videos supports content_type filtering and computes baseline + outlier scores', async () => {
      type LatestVideosToolPayload = {
        mode: string;
        contentType: string;
        channel: ChannelInfo;
        baseline: {
          sampleSize: number;
          baselineScope: string;
          medianViews: number;
        };
        videoCount: number;
        videos: Array<{
          videoId: string;
          videoFormat: 'short' | 'long_form';
          isShort: boolean;
          outlierScore: number | null;
          performanceBand: string;
        }>;
      };

      const allUploads = parseJsonToolResult<LatestVideosToolPayload>(
        await client.callTool({
          name: 'get_latest_videos',
          arguments: { channel_or_video: '@devcraft-studio', limit: 10 },
        }),
      );
      expect(allUploads.mode).toBe('fixture');
      expect(allUploads.contentType).toBe('all');
      expect(allUploads.videoCount).toBe(10);
      expect(allUploads.videos.some((v) => v.isShort)).toBe(true);
      expect(allUploads.videos.some((v) => !v.isShort)).toBe(true);

      const selfLongForm = parseJsonToolResult<LatestVideosToolPayload>(
        await client.callTool({
          name: 'get_latest_videos',
          arguments: { channel_or_video: '@devcraft-studio', content_type: 'long_form' },
        }),
      );
      expect(selfLongForm.contentType).toBe('long_form');
      expect(selfLongForm.videoCount).toBe(6);
      expect(selfLongForm.videos.every((v) => v.videoFormat === 'long_form' && !v.isShort)).toBe(
        true,
      );
      expect(selfLongForm.videos[0]?.videoId).toBe('SelfVid0001');
      expect(selfLongForm.videos[0]?.performanceBand).toBe('underperforming');
      expect(selfLongForm.videos[0]?.outlierScore ?? 1).toBeLessThan(0.75);

      const selfShorts = parseJsonToolResult<LatestVideosToolPayload>(
        await client.callTool({
          name: 'get_latest_videos',
          arguments: { channel_or_video: '@devcraft-studio', content_type: 'shorts' },
        }),
      );
      expect(selfShorts.contentType).toBe('shorts');
      expect(selfShorts.videoCount).toBe(4);
      expect(selfShorts.baseline.baselineScope).toBe('shorts');
      expect(selfShorts.videos.every((v) => v.videoFormat === 'short' && v.isShort)).toBe(true);
      expect(selfShorts.videos[0]?.videoId).toBe('SelfShrt001');
      expect(selfShorts.videos[0]?.outlierScore ?? 1).toBeLessThan(0.75);

      const compShorts = parseJsonToolResult<LatestVideosToolPayload>(
        await client.callTool({
          name: 'get_latest_videos',
          arguments: { channel_or_video: '@shipfast-labs', limit: 3, content_type: 'shorts' },
        }),
      );
      expect(compShorts.videoCount).toBe(3);
      expect(compShorts.videos[0]?.videoId).toBe('CompShrt001');
      expect(compShorts.videos[0]?.outlierScore ?? 0).toBeGreaterThan(1.35);
    });

    it('get_video_audit_bundle audits self latest long-form video with concrete weaknesses', async () => {
      const bundle = parseJsonToolResult<VideoAuditBundle>(
        await client.callTool({
          name: 'get_video_audit_bundle',
          arguments: {
            channel_or_video: '@devcraft-studio',
            content_type: 'long_form',
          },
        }),
      );

      expect(bundle.mode).toBe('fixture');
      expect(bundle.channel.channelId).toBe('UCDevCraftStudioDemo0001');
      expect(bundle.video.videoId).toBe('SelfVid0001');
      expect(bundle.video.videoFormat).toBe('long_form');
      expect(bundle.video.isShort).toBe(false);
      expect(bundle.shortsDiagnostics).toBeUndefined();

      expect(bundle.baseline.baselineScope).toBe('long_form');
      expect(bundle.baseline.excludedVideoId).toBe('SelfVid0001');
      expect(bundle.benchmark.performanceBand).toBe('underperforming');
      expect(bundle.benchmark.outlierScore ?? 1).toBeLessThan(0.75);

      expect(bundle.transcript.available).toBe(true);
      expect(bundle.transcript.totalWordCount).toBeGreaterThan(500);
      expect(bundle.transcript.overallWpm).toBeGreaterThanOrEqual(100);
      expect(bundle.transcript.overallWpm).toBeLessThanOrEqual(200);
      expect(bundle.transcript.hookWpm).toBeGreaterThanOrEqual(80);
      expect(bundle.transcript.hookWpm).toBeLessThanOrEqual(200);
      expect(bundle.transcript.hookAntiPatterns.length).toBeGreaterThan(0);
      expect(bundle.transcript.flaggedDrags.length).toBeGreaterThan(0);

      expect(bundle.comments.available).toBe(true);
      expect(bundle.comments.totalAnalyzed).toBeGreaterThan(0);
      expect(bundle.comments.questions.length).toBeGreaterThan(0);
      expect(bundle.comments.critiques.length).toBeGreaterThan(0);
      expect(bundle.comments.timestampCallouts.length).toBeGreaterThan(0);

      expect(
        bundle.detectedSignals.some((s) => s.kind === 'weakness' && s.severity === 'high'),
      ).toBe(true);
    });

    it('get_video_audit_bundle audits self & competitor Shorts with Shorts-only baseline and shortsDiagnostics', async () => {
      const selfShortBundle = parseJsonToolResult<VideoAuditBundle>(
        await client.callTool({
          name: 'get_video_audit_bundle',
          arguments: {
            channel_or_video: '@devcraft-studio',
            content_type: 'shorts',
          },
        }),
      );

      expect(selfShortBundle.video.videoId).toBe('SelfShrt001');
      expect(selfShortBundle.video.videoFormat).toBe('short');
      expect(selfShortBundle.video.isShort).toBe(true);
      expect(selfShortBundle.baseline.baselineScope).toBe('shorts');
      expect(selfShortBundle.benchmark.performanceBand).toBe('underperforming');
      expect(selfShortBundle.transcript.overallWpm).toBeGreaterThanOrEqual(90);
      expect(selfShortBundle.transcript.overallWpm).toBeLessThanOrEqual(200);
      expect(selfShortBundle.transcript.hookWpm).toBeGreaterThanOrEqual(80);
      expect(selfShortBundle.transcript.hookWpm).toBeLessThanOrEqual(210);
      expect(selfShortBundle.transcript.sections.intro.wordCount).toBeGreaterThan(0);

      expect(selfShortBundle.shortsDiagnostics).toBeDefined();
      const selfSd = selfShortBundle.shortsDiagnostics!;
      expect(selfSd.isShort).toBe(true);
      expect(selfSd.hook0to3s.leadingDeadAirSeconds).toBeGreaterThan(0.8);
      expect(selfSd.hook0to3s.hasSlowGreetingOrHousekeeping).toBe(true);
      expect(selfSd.endingAndLoop.hasRetentionKillingOutro).toBe(true);
      expect(selfSd.packaging.hashtagSpamRisk).toBe(true);
      expect(selfSd.fatalFlaws.length).toBeGreaterThan(0);
      expect(selfSd.studioMetricsNote.length).toBeGreaterThan(20);

      // Direct /shorts/ URL lookup for competitor Short
      const compShortBundle = parseJsonToolResult<VideoAuditBundle>(
        await client.callTool({
          name: 'get_video_audit_bundle',
          arguments: {
            channel_or_video: 'https://www.youtube.com/shorts/CompShrt001',
          },
        }),
      );

      expect(compShortBundle.video.videoId).toBe('CompShrt001');
      expect(compShortBundle.video.isShort).toBe(true);
      expect(compShortBundle.baseline.baselineScope).toBe('shorts');
      expect(compShortBundle.benchmark.outlierScore ?? 0).toBeGreaterThan(1.35);
      expect(compShortBundle.transcript.hookWpm).toBeGreaterThanOrEqual(100);
      expect(compShortBundle.transcript.hookWpm).toBeLessThanOrEqual(210);

      const compSd = compShortBundle.shortsDiagnostics!;
      expect(compSd).toBeDefined();
      expect(compSd.hook0to3s.hasImmediateScrollStopHook).toBe(true);
      expect(compSd.hook0to3s.leadingDeadAirSeconds).toBeLessThanOrEqual(0.5);
      expect(compSd.endingAndLoop.loopFriendlyEnding).toBe(true);
      expect(compSd.packaging.hasLongFormBridgeMention).toBe(true);
      expect(compSd.strengths.length).toBeGreaterThan(0);
    });

    it('get_video_transcript returns segments, pacing diagnostics, include_segments toggle, and Shorts diagnostics', async () => {
      type TranscriptToolPayload = {
        video: { videoId: string; isShort: boolean; videoFormat: string };
        transcript: {
          available: boolean;
          language: string;
          segmentCount: number;
          segments?: Array<{ startSeconds: number; durationSeconds: number; text: string }>;
        };
        diagnostics: {
          available: boolean;
          overallWpm: number;
          hookWpm: number;
          hookAntiPatterns: Array<{ pattern: string }>;
          sections: {
            hook: { wordCount: number };
            intro: { wordCount: number };
            body: { wordCount: number };
            outro: { wordCount: number };
          };
        };
        shortsDiagnostics?: { isShort: true };
      };

      const withSegments = parseJsonToolResult<TranscriptToolPayload>(
        await client.callTool({
          name: 'get_video_transcript',
          arguments: { video_or_channel: 'SelfVid0001', include_segments: true },
        }),
      );
      expect(withSegments.video.videoId).toBe('SelfVid0001');
      expect(withSegments.transcript.available).toBe(true);
      expect(withSegments.transcript.segmentCount).toBeGreaterThan(5);
      expect(withSegments.transcript.segments?.length).toBe(withSegments.transcript.segmentCount);
      expect(withSegments.diagnostics.hookAntiPatterns.length).toBeGreaterThan(0);
      expect(withSegments.shortsDiagnostics).toBeUndefined();

      const withoutSegments = parseJsonToolResult<TranscriptToolPayload>(
        await client.callTool({
          name: 'get_video_transcript',
          arguments: {
            video_or_channel: '@devcraft-studio',
            content_type: 'shorts',
            include_segments: false,
          },
        }),
      );
      expect(withoutSegments.video.videoId).toBe('SelfShrt001');
      expect(withoutSegments.video.isShort).toBe(true);
      expect(withoutSegments.transcript.segments).toBeUndefined();
      expect(withoutSegments.shortsDiagnostics?.isShort).toBe(true);
    });

    it('get_video_comments categorizes questions, critiques, praise, timestamp callouts, and follow-up ideas', async () => {
      type CommentsToolPayload = {
        video: { videoId: string; isShort: boolean };
        fetchMeta: { available: boolean; totalFetched: number; order: string };
        insights: {
          available: boolean;
          totalAnalyzed: number;
          questions: Array<{ text: string }>;
          critiques: Array<{ text: string }>;
          praise: Array<{ text: string }>;
          timestampCallouts: Array<{ timestampSeconds: number }>;
          frictionThemes: Array<{ theme: string }>;
          followUpVideoIdeas: string[];
        };
      };

      const selfComments = parseJsonToolResult<CommentsToolPayload>(
        await client.callTool({
          name: 'get_video_comments',
          arguments: { video_or_channel: 'SelfVid0001', max_results: 30, order: 'relevance' },
        }),
      );
      expect(selfComments.video.videoId).toBe('SelfVid0001');
      expect(selfComments.fetchMeta.available).toBe(true);
      expect(selfComments.insights.totalAnalyzed).toBeGreaterThan(0);
      expect(selfComments.insights.questions.length).toBeGreaterThan(0);
      expect(selfComments.insights.critiques.length).toBeGreaterThan(0);
      expect(selfComments.insights.timestampCallouts.length).toBeGreaterThan(0);
      expect(selfComments.insights.frictionThemes.length).toBeGreaterThan(0);

      const compComments = parseJsonToolResult<CommentsToolPayload>(
        await client.callTool({
          name: 'get_video_comments',
          arguments: {
            video_or_channel: '@shipfast-labs',
            content_type: 'long_form',
            order: 'relevance',
          },
        }),
      );
      expect(compComments.video.videoId).toBe('CompVid0001');
      expect(compComments.insights.questions.length).toBeGreaterThan(0);
      expect(compComments.insights.followUpVideoIdeas.length).toBeGreaterThan(0);
    });

    it('get_video_thumbnail returns a valid MCP image content block (base64 + mimeType) and metadata for long-form & Shorts', async () => {
      const longFormResult = await client.callTool({
        name: 'get_video_thumbnail',
        arguments: { video_or_channel: '@devcraft-studio', content_type: 'long_form' },
      });
      expect(longFormResult.isError).not.toBe(true);
      const longBlocks = Array.isArray(longFormResult.content) ? longFormResult.content : [];
      const imageBlock = longBlocks.find(
        (b): b is { type: 'image'; data: string; mimeType: string } =>
          typeof b === 'object' && b !== null && 'type' in b && b.type === 'image',
      );
      expect(imageBlock).toBeDefined();
      expect(imageBlock!.mimeType).toMatch(/^image\/(png|jpeg|webp)$/);
      assertValidImageBytes(imageBlock!.data, imageBlock!.mimeType);

      const longMeta = JSON.parse(getTextContent(longFormResult)) as {
        videoId: string;
        videoFormat: string;
        isShort: boolean;
        mimeType: string;
        thumbnailUrl: string;
        evaluationNote: string;
      };
      expect(longMeta.videoId).toBe('SelfVid0001');
      expect(longMeta.videoFormat).toBe('long_form');
      expect(longMeta.isShort).toBe(false);
      expect(longMeta.mimeType).toBe(imageBlock!.mimeType);
      expect(longMeta.thumbnailUrl).toContain('SelfVid0001');

      // Also verify Shorts thumbnail
      const shortResult = await client.callTool({
        name: 'get_video_thumbnail',
        arguments: { video_or_channel: '@shipfast-labs', content_type: 'shorts' },
      });
      expect(shortResult.isError).not.toBe(true);
      const shortBlocks = Array.isArray(shortResult.content) ? shortResult.content : [];
      const shortImage = shortBlocks.find(
        (b): b is { type: 'image'; data: string; mimeType: string } =>
          typeof b === 'object' && b !== null && 'type' in b && b.type === 'image',
      );
      expect(shortImage).toBeDefined();
      assertValidImageBytes(shortImage!.data, shortImage!.mimeType);

      const shortMeta = JSON.parse(getTextContent(shortResult)) as {
        videoId: string;
        videoFormat: string;
        isShort: boolean;
        evaluationNote: string;
      };
      expect(shortMeta.videoId).toBe('CompShrt001');
      expect(shortMeta.videoFormat).toBe('short');
      expect(shortMeta.isShort).toBe(true);
      expect(shortMeta.evaluationNote).toMatch(/Shorts Feed/i);
    });

    it('compare_with_competitor compares long-form, compares Shorts, and warns on cross-format comparison', async () => {
      const longComparison = parseJsonToolResult<CompetitorComparison>(
        await client.callTool({
          name: 'compare_with_competitor',
          arguments: {
            my_channel_or_video: '@devcraft-studio',
            competitor_channel_or_video: '@shipfast-labs',
            content_type: 'long_form',
          },
        }),
      );
      expect(longComparison.self.video.videoId).toBe('SelfVid0001');
      expect(longComparison.competitor.video.videoId).toBe('CompVid0001');
      expect(longComparison.deltas.viewsRatio ?? 1).toBeLessThan(1);
      expect(longComparison.deltas.outlierScoreDelta ?? 0).toBeLessThan(0);
      expect(longComparison.keyDifferences.length).toBeGreaterThan(0);
      expect(longComparison.competitorStrengths.length).toBeGreaterThan(0);
      expect(longComparison.contentGaps.length).toBeGreaterThan(0);
      expect(longComparison.actionableTakeaways.length).toBeGreaterThan(0);

      const shortsComparison = parseJsonToolResult<CompetitorComparison>(
        await client.callTool({
          name: 'compare_with_competitor',
          arguments: {
            my_channel_or_video: '@devcraft-studio',
            competitor_channel_or_video: '@shipfast-labs',
            content_type: 'shorts',
          },
        }),
      );
      expect(shortsComparison.contentTypeCompared).toBe('shorts');
      expect(shortsComparison.self.video.videoId).toBe('SelfShrt001');
      expect(shortsComparison.competitor.video.videoId).toBe('CompShrt001');
      expect(shortsComparison.self.shortsDiagnostics?.isShort).toBe(true);
      expect(shortsComparison.competitor.shortsDiagnostics?.isShort).toBe(true);
      expect(shortsComparison.contentGaps.length).toBeGreaterThan(0);

      // Cross-format comparison should emit explicit same-format guidance warning
      const crossFormat = parseJsonToolResult<CompetitorComparison>(
        await client.callTool({
          name: 'compare_with_competitor',
          arguments: {
            my_channel_or_video: 'SelfVid0001',
            competitor_channel_or_video: 'CompShrt001',
          },
        }),
      );
      expect(crossFormat.warnings.some((w) => /cross-format/i.test(w))).toBe(true);
    });
  });

  // ==========================================================================
  // 3. All 5 Prompts via prompts/get
  // ==========================================================================

  describe('MCP prompts/get embeds live Markdown rubrics', () => {
    it('renders audit_latest_video (default, tutorial overlay, and shorts format)', async () => {
      const basePrompt = await client.getPrompt({
        name: 'audit_latest_video',
        arguments: {
          channel_or_video: '@devcraft-studio',
          format: 'tutorial',
          goal: 'lift CTR and fix 0-30s retention drop',
        },
      });
      expect(basePrompt.messages).toHaveLength(1);
      const baseText =
        basePrompt.messages[0]?.content.type === 'text' ? basePrompt.messages[0].content.text : '';
      expect(baseText).toContain('get_video_audit_bundle');
      expect(baseText).toContain('get_video_thumbnail');
      expect(baseText).toContain('audit://rubrics/youtube-audit');
      expect(baseText).toContain('audit://rubrics/formats/tutorial');
      expect(baseText).not.toContain('was not found on disk');

      const shortsFormatPrompt = await client.getPrompt({
        name: 'audit_latest_video',
        arguments: {
          channel_or_video: '@devcraft-studio',
          format: 'shorts',
        },
      });
      const shortsFormatText =
        shortsFormatPrompt.messages[0]?.content.type === 'text'
          ? shortsFormatPrompt.messages[0].content.text
          : '';
      expect(shortsFormatText).toContain('audit://rubrics/shorts-audit');
      expect(shortsFormatText).toContain('audit://rubrics/formats/shorts');
      expect(shortsFormatText).not.toContain('was not found on disk');
    });

    it('renders audit_latest_short with shorts-audit rubric and optional competitor benchmark', async () => {
      const prompt = await client.getPrompt({
        name: 'audit_latest_short',
        arguments: {
          channel_or_video: '@devcraft-studio',
          goal: 'fix 0-3s scroll-stop and build a seamless loop',
          competitor_channel: '@shipfast-labs',
        },
      });
      expect(prompt.messages).toHaveLength(1);
      const text = prompt.messages[0]?.content.type === 'text' ? prompt.messages[0].content.text : '';
      expect(text).toContain('audit://rubrics/shorts-audit');
      expect(text).toContain('"content_type": "shorts"');
      expect(text).toContain('compare_with_competitor');
      expect(text).toContain('@shipfast-labs');
      expect(text).not.toContain('was not found on disk');
    });

    it('renders competitor_teardown, self_vs_competitor_gap, and hook_doctor', async () => {
      const teardown = await client.getPrompt({
        name: 'competitor_teardown',
        arguments: {
          competitor_channel_or_video: '@shipfast-labs',
          my_niche: 'TypeScript & AI developer tools',
          content_type: 'shorts',
        },
      });
      const teardownText =
        teardown.messages[0]?.content.type === 'text' ? teardown.messages[0].content.text : '';
      expect(teardownText).toContain('audit://rubrics/competitor-teardown');
      expect(teardownText).toContain('audit://rubrics/shorts-audit');
      expect(teardownText).toContain('TypeScript & AI developer tools');
      expect(teardownText).not.toContain('was not found on disk');

      const gap = await client.getPrompt({
        name: 'self_vs_competitor_gap',
        arguments: {
          my_channel: '@devcraft-studio',
          competitor_channel: '@shipfast-labs',
          content_type: 'long_form',
        },
      });
      const gapText = gap.messages[0]?.content.type === 'text' ? gap.messages[0].content.text : '';
      expect(gapText).toContain('audit://rubrics/self-vs-competitor');
      expect(gapText).toContain('compare_with_competitor');
      expect(gapText).not.toContain('was not found on disk');

      const hookDoc = await client.getPrompt({
        name: 'hook_doctor',
        arguments: {
          channel_or_video: '@devcraft-studio',
          content_type: 'long_form',
        },
      });
      const hookText =
        hookDoc.messages[0]?.content.type === 'text' ? hookDoc.messages[0].content.text : '';
      expect(hookText).toContain('audit://rubrics/hook-doctor');
      expect(hookText).toContain('get_video_transcript');
      expect(hookText).not.toContain('was not found on disk');
    });
  });

  // ==========================================================================
  // 4. Graceful Error Handling (No Crash, Helpful Messages)
  // ==========================================================================

  describe('graceful error handling', () => {
    it('returns structured isError responses for unknown channels and videos without crashing', async () => {
      const unknownChannel = await client.callTool({
        name: 'resolve_channel',
        arguments: { input: '@nonexistent-channel-xyz-9999' },
      });
      expect(unknownChannel.isError).toBe(true);
      const channelErr = JSON.parse(getTextContent(unknownChannel)) as {
        error: string;
        code: string;
        hint: string;
      };
      expect(channelErr.error.length).toBeGreaterThan(5);
      expect(channelErr.code).toBe('NOT_FOUND');
      expect(channelErr.hint.length).toBeGreaterThan(10);

      const unknownVideo = await client.callTool({
        name: 'get_video_audit_bundle',
        arguments: { channel_or_video: 'NoSuchVid99' },
      });
      expect(unknownVideo.isError).toBe(true);
      const videoErr = JSON.parse(getTextContent(unknownVideo)) as {
        error: string;
        code: string;
        hint: string;
      };
      expect(videoErr.error.length).toBeGreaterThan(5);
      expect(videoErr.code).toBe('NOT_FOUND');

      const unknownThumb = await client.callTool({
        name: 'get_video_thumbnail',
        arguments: { video_or_channel: 'NoSuchVid99' },
      });
      expect(unknownThumb.isError).toBe(true);

      // Unknown rubric resource rejects cleanly without crashing the server
      await expect(
        client.readResource({ uri: 'audit://rubrics/does-not-exist' }),
      ).rejects.toThrow(/not found/i);

      // Confirm server process is still healthy immediately after errors
      const followUp = parseJsonToolResult<ChannelInfo>(
        await client.callTool({
          name: 'resolve_channel',
          arguments: { input: '@devcraft-studio' },
        }),
      );
      expect(followUp.channelId).toBe('UCDevCraftStudioDemo0001');
    });

    it('emits startup diagnostics to stderr rather than stdout', () => {
      expect(capturedStderr).toContain('[yt-audit-mcp]');
      expect(capturedStderr).toContain('mode=fixture');
    });
  });

  // ==========================================================================
  // 5. Stdout JSON-RPC Purity Check (Zero Stray console.log)
  // ==========================================================================

  describe('stdout JSON-RPC purity', () => {
    it('emits ONLY valid JSON-RPC 2.0 lines on stdout across initialize, list, and tool calls', async () => {
      const child = spawn(process.execPath, [DIST_ENTRY], {
        cwd: PROJECT_ROOT,
        env: buildFixtureEnv(),
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const stdoutChunks: string[] = [];
      const stderrChunks: string[] = [];
      let receivedResponses = 0;

      const donePromise = new Promise<void>((resolveDone, rejectDone) => {
        const timeout = setTimeout(() => {
          rejectDone(
            new Error(
              `Timed out waiting for JSON-RPC responses. Received ${receivedResponses}/5. Stdout: ${stdoutChunks.join('')}`,
            ),
          );
        }, 10000);

        let buffer = '';
        child.stdout.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8');
          stdoutChunks.push(text);
          buffer += text;
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (line.trim().length > 0) {
              receivedResponses += 1;
            }
          }
          if (receivedResponses >= 5) {
            clearTimeout(timeout);
            resolveDone();
          }
        });

        child.stderr.on('data', (chunk: Buffer) => {
          stderrChunks.push(chunk.toString('utf8'));
        });

        child.on('error', (err) => {
          clearTimeout(timeout);
          rejectDone(err);
        });
      });

      const sendFrame = (frame: unknown) => {
        child.stdin.write(`${JSON.stringify(frame)}\n`);
      };

      sendFrame({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'stdout-purity-test', version: '0.1.0' },
        },
      });
      sendFrame({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      });
      sendFrame({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      sendFrame({ jsonrpc: '2.0', id: 3, method: 'prompts/list', params: {} });
      sendFrame({ jsonrpc: '2.0', id: 4, method: 'resources/list', params: {} });
      sendFrame({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'resolve_channel', arguments: { input: '@devcraft-studio' } },
      });

      try {
        await donePromise;
      } finally {
        child.kill('SIGTERM');
      }

      const rawStdout = stdoutChunks.join('');
      const nonEmptyLines = rawStdout
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      expect(nonEmptyLines.length).toBeGreaterThanOrEqual(5);

      for (const line of nonEmptyLines) {
        let parsed: unknown;
        expect(() => {
          parsed = JSON.parse(line);
        }).not.toThrow();
        expect(parsed).toMatchObject({ jsonrpc: '2.0' });
      }

      expect(stderrChunks.join('')).toContain('[yt-audit-mcp]');
    });
  });
});
