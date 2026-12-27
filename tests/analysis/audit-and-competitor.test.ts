import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeTitleStructure,
  buildVideoAuditBundle,
  compareWithCompetitor,
} from '../../src/analysis/index.js';
import type {
  ChannelInfo,
  VideoAuditBundle,
  VideoCommentsResult,
  VideoMetadata,
  VideoThumbnailResult,
  VideoTranscript,
} from '../../src/types.js';

interface ChannelFixtureFile {
  channel: ChannelInfo;
  videos: VideoMetadata[];
}

interface VideoDetailFixtureFile {
  videoId: string;
  transcript: VideoTranscript;
  comments: VideoCommentsResult;
  thumbnail: VideoThumbnailResult;
}

function loadChannelFixture(channelId: string): ChannelFixtureFile {
  return JSON.parse(
    fs.readFileSync(path.resolve(`fixtures/channels/${channelId}.json`), 'utf-8'),
  ) as ChannelFixtureFile;
}

function loadVideoFixture(videoId: string): VideoDetailFixtureFile {
  return JSON.parse(
    fs.readFileSync(path.resolve(`fixtures/videos/${videoId}.json`), 'utf-8'),
  ) as VideoDetailFixtureFile;
}

function buildBundleFromFixtures(channelId: string, videoId: string): VideoAuditBundle {
  const ch = loadChannelFixture(channelId);
  const video = ch.videos.find((v) => v.videoId === videoId);
  if (!video) {
    throw new Error(`Video ${videoId} not found in channel fixture ${channelId}`);
  }
  const detail = loadVideoFixture(videoId);
  return buildVideoAuditBundle({
    channel: ch.channel,
    video,
    recentVideos: ch.videos,
    transcript: detail.transcript,
    comments: detail.comments,
    mode: 'fixture',
  });
}

describe('buildVideoAuditBundle and fixture integrity', () => {
  it('validates all 20 fixture files, canonical ID lengths, and valid PNG base64 thumbnails', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.resolve('fixtures/index.json'), 'utf-8'),
    ) as {
      channels: Array<{ channelId: string; handle: string; file: string }>;
      videoToChannel: Record<string, string>;
    };

    expect(manifest.channels.length).toBe(2);
    const videoIds = Object.keys(manifest.videoToChannel);
    expect(videoIds.length).toBe(20);

    for (const chEntry of manifest.channels) {
      expect(chEntry.channelId).toMatch(/^UC[A-Za-z0-9_-]{22}$/);
      const chData = loadChannelFixture(chEntry.channelId);
      expect(chData.videos.length).toBe(10);
      expect(chData.videos.filter((v) => v.videoFormat === 'long_form').length).toBe(6);
      expect(chData.videos.filter((v) => v.videoFormat === 'short').length).toBe(4);
    }

    for (const videoId of videoIds) {
      expect(videoId).toMatch(/^[A-Za-z0-9_-]{11}$/);
      const detail = loadVideoFixture(videoId);
      expect(detail.videoId).toBe(videoId);
      expect(detail.thumbnail.mimeType).toBe('image/png');
      const pngBytes = Buffer.from(detail.thumbnail.base64Data, 'base64');
      // Verify canonical 8-byte PNG signature
      expect(pngBytes.subarray(0, 8)).toEqual(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      );
    }
  });

  it('builds a ranked audit bundle for underperforming long-form SelfVid0001 without shortsDiagnostics', () => {
    const bundle = buildBundleFromFixtures('UCDevCraftStudioDemo0001', 'SelfVid0001');

    expect(bundle.shortsDiagnostics).toBeUndefined();
    expect(bundle.baseline.baselineScope).toBe('long_form');
    expect(bundle.benchmark.performanceBand).toBe('underperforming');
    expect(bundle.benchmark.outlierScore).toBe(0.55);

    const weaknesses = bundle.detectedSignals.filter((s) => s.kind === 'weakness');
    const opportunities = bundle.detectedSignals.filter((s) => s.kind === 'opportunity');
    expect(weaknesses.length).toBeGreaterThanOrEqual(6);
    expect(opportunities.length).toBeGreaterThanOrEqual(1);

    // Ranked: high weaknesses come first
    expect(bundle.detectedSignals[0]?.kind).toBe('weakness');
    expect(bundle.detectedSignals[0]?.severity).toBe('high');

    // Includes audio critique and hook anti-patterns
    expect(weaknesses.some((s) => s.category === 'audio_production')).toBe(true);
    expect(weaknesses.some((s) => s.category === 'hook')).toBe(true);
    expect(weaknesses.some((s) => s.category === 'packaging')).toBe(true);
  });

  it('populates shortsDiagnostics and Shorts signals when auditing SelfShrt001', () => {
    const bundle = buildBundleFromFixtures('UCDevCraftStudioDemo0001', 'SelfShrt001');

    expect(bundle.shortsDiagnostics).toBeDefined();
    expect(bundle.shortsDiagnostics?.isShort).toBe(true);
    expect(bundle.baseline.baselineScope).toBe('shorts');
    expect(bundle.benchmark.outlierScore).toBe(0.48);

    const signalIds = bundle.detectedSignals.map((s) => s.id);
    expect(signalIds).toContain('shorts_leading_dead_air');
    expect(signalIds).toContain('shorts_slow_opening_greeting');
    expect(signalIds).toContain('shorts_retention_killing_outro');
    expect(signalIds).toContain('shorts_dead_air_gaps');
  });
});

describe('compareWithCompetitor', () => {
  it('analyzes title structure patterns accurately', () => {
    const parsed = analyzeTitleStructure(
      '7 AI Debugging Prompts That Fixed 90% of Our Prod Bugs (Live Demo)',
    );
    expect(parsed.hasNumber).toBe(true);
    expect(parsed.hasBracketsOrParens).toBe(true);
    expect(parsed.hasPowerOrCuriosityCue).toBe(true);
    expect(parsed.detectedPatterns).toContain('number_or_stat');
    expect(parsed.detectedPatterns).toContain('brackets_qualifier');
  });

  it('compares long-form SelfVid0001 vs CompVid0001 and mines unmet competitor viewer demand', () => {
    const selfBundle = buildBundleFromFixtures('UCDevCraftStudioDemo0001', 'SelfVid0001');
    const compChannel = loadChannelFixture('UCShipFastLabsDemo000002');
    const compBundle = buildBundleFromFixtures('UCShipFastLabsDemo000002', 'CompVid0001');

    const comparison = compareWithCompetitor(selfBundle, compBundle, compChannel.videos);

    expect(comparison.contentTypeCompared).toBe('long_form');
    expect(comparison.deltas.outlierScoreDelta).toBe(-1.35);
    expect(comparison.deltas.durationDeltaSeconds).toBe(130);
    expect(comparison.deltas.likeRateDeltaPct).toBeLessThan(0);
    expect(comparison.deltas.commentRateDeltaPct).toBeLessThan(0);

    expect(comparison.keyDifferences.length).toBeGreaterThanOrEqual(4);
    expect(comparison.competitorStrengths.length).toBeGreaterThanOrEqual(3);
    expect(comparison.contentGaps.length).toBeGreaterThanOrEqual(4);
    expect(comparison.contentGaps[0]?.source).toBe('competitor_question');
    expect(comparison.contentGaps[0]?.topic).toContain('SOC2');
    expect(comparison.contentGaps.some((g) => g.source === 'competitor_critique')).toBe(true);
    expect(comparison.actionableTakeaways.length).toBeGreaterThanOrEqual(3);
  });

  it('compares Shorts SelfShrt001 vs CompShrt001 with Shorts-specific deltas and Reply-with-Short gaps', () => {
    const selfShortBundle = buildBundleFromFixtures('UCDevCraftStudioDemo0001', 'SelfShrt001');
    const compShortBundle = buildBundleFromFixtures('UCShipFastLabsDemo000002', 'CompShrt001');

    const comparison = compareWithCompetitor(selfShortBundle, compShortBundle);

    expect(comparison.contentTypeCompared).toBe('shorts');
    expect(comparison.self.shortsDiagnostics).toBeDefined();
    expect(comparison.competitor.shortsDiagnostics).toBeDefined();
    expect(comparison.keyDifferences.some((d) => d.includes('Shorts 0–3s scroll-stop'))).toBe(true);
    expect(comparison.keyDifferences.some((d) => d.includes('Shorts ending & loop'))).toBe(true);
    expect(comparison.contentGaps.some((g) => g.topic.includes('Python asyncio'))).toBe(true);
    expect(comparison.actionableTakeaways.some((t) => t.includes('seamless loop'))).toBe(true);
  });

  it('warns on cross-format comparison and handles unavailable competitor comments gracefully', () => {
    const selfShortBundle = buildBundleFromFixtures('UCDevCraftStudioDemo0001', 'SelfShrt001');
    const compLongBundle = buildBundleFromFixtures('UCShipFastLabsDemo000002', 'CompVid0001');
    const compNoComments: VideoAuditBundle = {
      ...compLongBundle,
      comments: {
        available: false,
        totalAnalyzed: 0,
        questions: [],
        critiques: [],
        praise: [],
        timestampCallouts: [],
        frictionThemes: [],
        followUpVideoIdeas: [],
        warnings: ['Comments unavailable without YOUTUBE_API_KEY.'],
      },
    };

    const comparison = compareWithCompetitor(selfShortBundle, compNoComments);
    expect(comparison.contentTypeCompared).toBe('all');
    expect(comparison.warnings.some((w) => w.includes('Cross-format comparison'))).toBe(true);
    expect(
      comparison.contentGaps.some(
        (g) => g.source === 'structural_gap' && g.topic.includes('YOUTUBE_API_KEY'),
      ),
    ).toBe(true);
  });
});
