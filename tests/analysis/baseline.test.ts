import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyPerformanceBand,
  computeChannelBaseline,
} from '../../src/analysis/index.js';
import type { ChannelInfo, VideoMetadata } from '../../src/types.js';

function makeVideo(overrides: Partial<VideoMetadata> & { videoId: string }): VideoMetadata {
  const isShort = overrides.isShort ?? overrides.videoFormat === 'short';
  return {
    channelId: 'UCDevCraftStudioDemo0001',
    channelTitle: 'Test Channel',
    title: `Video ${overrides.videoId}`,
    url: isShort
      ? `https://www.youtube.com/shorts/${overrides.videoId}`
      : `https://www.youtube.com/watch?v=${overrides.videoId}`,
    publishedAt: '2026-12-01T15:00:00Z',
    durationSeconds: isShort ? 40 : 600,
    videoFormat: isShort ? 'short' : 'long_form',
    isShort,
    viewCount: 10000,
    likeCount: 500,
    commentCount: 50,
    description: 'Test description',
    tags: ['test'],
    thumbnailUrl: `https://i.ytimg.com/vi/${overrides.videoId}/hqdefault.jpg`,
    chapters: [],
    warnings: [],
    ...overrides,
  };
}

describe('computeChannelBaseline', () => {
  it('excludes target video from reference set and calculates accurate baseline metrics', () => {
    const target = makeVideo({
      videoId: 'Target00001',
      publishedAt: '2026-12-20T15:00:00Z',
      viewCount: 11000,
      likeCount: 330, // 3.0%
      commentCount: 33, // 0.3%
      durationSeconds: 840,
    });
    const peers = [
      makeVideo({
        videoId: 'Peer0000001',
        publishedAt: '2026-12-13T15:00:00Z',
        viewCount: 18000,
        likeCount: 900, // 5.0%
        commentCount: 90, // 0.5%
        durationSeconds: 600,
      }),
      makeVideo({
        videoId: 'Peer0000002',
        publishedAt: '2026-12-06T15:00:00Z',
        viewCount: 20000,
        likeCount: 1000, // 5.0%
        commentCount: 100, // 0.5%
        durationSeconds: 660,
      }),
      makeVideo({
        videoId: 'Peer0000003',
        publishedAt: '2026-11-29T15:00:00Z',
        viewCount: 22000,
        likeCount: 1100, // 5.0%
        commentCount: 110, // 0.5%
        durationSeconds: 720,
      }),
    ];

    const report = computeChannelBaseline([target, ...peers], target);

    expect(report.baseline.sampleSize).toBe(3);
    expect(report.baseline.baselineScope).toBe('long_form');
    expect(report.baseline.excludedVideoId).toBe('Target00001');
    expect(report.baseline.medianViews).toBe(20000);
    expect(report.baseline.meanViews).toBe(20000);
    expect(report.baseline.medianLikeRate).toBe(0.05);
    expect(report.baseline.medianCommentRate).toBe(0.005);
    expect(report.baseline.medianDurationSeconds).toBe(660);
    expect(report.baseline.averageUploadCadenceDays).toBe(7);

    expect(report.targetComparison?.outlierScore).toBe(0.55);
    expect(report.targetComparison?.performanceBand).toBe('underperforming');
    expect(report.targetComparison?.likeRateDeltaPct).toBe(-40);
    expect(report.targetComparison?.commentRateDeltaPct).toBe(-40);
    expect(report.targetComparison?.durationDeltaSeconds).toBe(180);
    expect(report.targetComparison?.observations.length).toBeGreaterThanOrEqual(3);
  });

  it('classifies all performance bands accurately across boundaries', () => {
    expect(classifyPerformanceBand(null)).toBe('insufficient_data');
    expect(classifyPerformanceBand(0.55)).toBe('underperforming');
    expect(classifyPerformanceBand(0.74)).toBe('underperforming');
    expect(classifyPerformanceBand(0.75)).toBe('on_par');
    expect(classifyPerformanceBand(1.35)).toBe('on_par');
    expect(classifyPerformanceBand(1.36)).toBe('outperforming');
    expect(classifyPerformanceBand(2.5)).toBe('outperforming');
    expect(classifyPerformanceBand(2.51)).toBe('breakout');
  });

  it('strictly separates Shorts-vs-Shorts and long-form-vs-long-form baselines', () => {
    const shortTarget = makeVideo({
      videoId: 'ShortTarg01',
      isShort: true,
      videoFormat: 'short',
      viewCount: 5000,
      durationSeconds: 35,
    });
    const shortPeers = [
      makeVideo({
        videoId: 'ShortPeer01',
        isShort: true,
        videoFormat: 'short',
        viewCount: 10000,
        durationSeconds: 30,
      }),
      makeVideo({
        videoId: 'ShortPeer02',
        isShort: true,
        videoFormat: 'short',
        viewCount: 12000,
        durationSeconds: 40,
      }),
    ];
    const longFormVideos = [
      makeVideo({
        videoId: 'LongPeer001',
        isShort: false,
        videoFormat: 'long_form',
        viewCount: 100000,
        durationSeconds: 900,
      }),
      makeVideo({
        videoId: 'LongPeer002',
        isShort: false,
        videoFormat: 'long_form',
        viewCount: 120000,
        durationSeconds: 960,
      }),
    ];

    const report = computeChannelBaseline(
      [shortTarget, ...shortPeers, ...longFormVideos],
      shortTarget,
    );

    expect(report.baseline.baselineScope).toBe('shorts');
    expect(report.baseline.sampleSize).toBe(2);
    expect(report.baseline.medianViews).toBe(11000);
    expect(report.targetComparison?.outlierScore).toBe(0.45);
    expect(report.targetComparison?.performanceBand).toBe('underperforming');
  });

  it('falls back gracefully on tiny channels and cross-format-only channels', () => {
    const solo = makeVideo({ videoId: 'SoloVid0001', viewCount: 5000 });
    const soloReport = computeChannelBaseline([solo], solo);
    expect(soloReport.baseline.sampleSize).toBe(0);
    expect(soloReport.targetComparison?.outlierScore).toBeNull();
    expect(soloReport.targetComparison?.performanceBand).toBe('insufficient_data');

    const onlyShort = makeVideo({
      videoId: 'OnlyShort01',
      isShort: true,
      videoFormat: 'short',
      viewCount: 10000,
    });
    const longPeer = makeVideo({
      videoId: 'LongOnly001',
      isShort: false,
      videoFormat: 'long_form',
      viewCount: 20000,
    });
    const crossReport = computeChannelBaseline([onlyShort, longPeer], onlyShort);
    expect(crossReport.baseline.baselineScope).toBe('all');
    expect(crossReport.baseline.sampleSize).toBe(1);
    expect(crossReport.targetComparison?.observations.some((o) => o.includes('mixed-format'))).toBe(
      true,
    );
  });

  it('flags Mar 31, 2025 Shorts view-count era mismatch when reference Shorts cross cutoff', () => {
    const postShort = makeVideo({
      videoId: 'PostShort01',
      isShort: true,
      videoFormat: 'short',
      publishedAt: '2026-10-01T12:00:00Z',
      viewCount: 20000,
    });
    const preShort = makeVideo({
      videoId: 'PreShort001',
      isShort: true,
      videoFormat: 'short',
      publishedAt: '2025-01-15T12:00:00Z',
      viewCount: 10000,
    });

    const report = computeChannelBaseline([postShort, preShort], postShort);
    expect(
      report.targetComparison?.observations.some((o) => o.includes('March 31, 2025')),
    ).toBe(true);
  });

  it('handles missing likeCount and commentCount without NaN', () => {
    const target = makeVideo({
      videoId: 'NoStats0001',
      viewCount: 12000,
      likeCount: undefined,
      commentCount: undefined,
    });
    const peer = makeVideo({
      videoId: 'NoStats0002',
      viewCount: 10000,
      likeCount: undefined,
      commentCount: undefined,
    });

    const report = computeChannelBaseline([target, peer], target);
    expect(report.baseline.medianLikeRate).toBeNull();
    expect(report.baseline.medianCommentRate).toBeNull();
    expect(report.targetComparison?.likeRate).toBeNull();
    expect(report.targetComparison?.likeRateDeltaPct).toBeNull();
    expect(report.targetComparison?.outlierScore).toBe(1.2);
    expect(report.targetComparison?.performanceBand).toBe('on_par');
  });

  it('produces exact expected fixture baseline ratios for self and competitor channels', () => {
    const selfData = JSON.parse(
      fs.readFileSync(
        path.resolve('fixtures/channels/UCDevCraftStudioDemo0001.json'),
        'utf-8',
      ),
    ) as { channel: ChannelInfo; videos: VideoMetadata[] };
    const compData = JSON.parse(
      fs.readFileSync(
        path.resolve('fixtures/channels/UCShipFastLabsDemo000002.json'),
        'utf-8',
      ),
    ) as { channel: ChannelInfo; videos: VideoMetadata[] };

    const selfLong = selfData.videos.find((v) => v.videoId === 'SelfVid0001')!;
    const selfShort = selfData.videos.find((v) => v.videoId === 'SelfShrt001')!;
    const compLong = compData.videos.find((v) => v.videoId === 'CompVid0001')!;
    const compShort = compData.videos.find((v) => v.videoId === 'CompShrt001')!;

    const selfLongReport = computeChannelBaseline(selfData.videos, selfLong);
    expect(selfLongReport.baseline.baselineScope).toBe('long_form');
    expect(selfLongReport.targetComparison?.outlierScore).toBe(0.55);
    expect(selfLongReport.targetComparison?.performanceBand).toBe('underperforming');

    const selfShortReport = computeChannelBaseline(selfData.videos, selfShort);
    expect(selfShortReport.baseline.baselineScope).toBe('shorts');
    expect(selfShortReport.targetComparison?.outlierScore).toBe(0.48);
    expect(selfShortReport.targetComparison?.performanceBand).toBe('underperforming');

    const compLongReport = computeChannelBaseline(compData.videos, compLong);
    expect(compLongReport.baseline.baselineScope).toBe('long_form');
    expect(compLongReport.targetComparison?.outlierScore).toBe(1.9);
    expect(compLongReport.targetComparison?.performanceBand).toBe('outperforming');

    const compShortReport = computeChannelBaseline(compData.videos, compShort);
    expect(compShortReport.baseline.baselineScope).toBe('shorts');
    expect(compShortReport.targetComparison?.outlierScore).toBe(2.1);
    expect(compShortReport.targetComparison?.performanceBand).toBe('outperforming');
  });
});
