import type {
  ChannelBaseline,
  ChannelBaselineReport,
  ComputeChannelBaselineFn,
  ContentTypeFilter,
  PerformanceBandOrInsufficient,
  VideoBenchmarkComparison,
  VideoFormat,
  VideoMetadata,
  VideoOutlierSummary,
} from '../types.js';

const SHORTS_ENGAGED_VIEWS_CUTOFF_MS = Date.parse('2025-03-31T00:00:00Z');
const MS_PER_DAY = 86_400_000;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function resolveVideoFormat(
  video: Pick<VideoMetadata, 'isShort' | 'videoFormat'>,
): VideoFormat {
  return video.videoFormat === 'short' || video.isShort ? 'short' : 'long_form';
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return sum / values.length;
}

export function classifyPerformanceBand(
  outlierScore: number | null,
): PerformanceBandOrInsufficient {
  if (outlierScore === null || !Number.isFinite(outlierScore)) {
    return 'insufficient_data';
  }
  if (outlierScore < 0.75) return 'underperforming';
  if (outlierScore <= 1.35) return 'on_par';
  if (outlierScore <= 2.5) return 'outperforming';
  return 'breakout';
}

function computeRate(numerator: number | undefined, views: number): number | null {
  if (numerator === undefined || !Number.isFinite(numerator) || views <= 0) {
    return null;
  }
  return round4(numerator / views);
}

function computeDeltaPct(actual: number | null, baselineMedian: number | null): number | null {
  if (actual === null || baselineMedian === null || baselineMedian <= 0) {
    return null;
  }
  return round1(((actual - baselineMedian) / baselineMedian) * 100);
}

function computeAverageCadenceDays(videos: VideoMetadata[]): number | null {
  const timestamps = videos
    .map((v) => Date.parse(v.publishedAt))
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);

  if (timestamps.length < 2) {
    return null;
  }

  let totalGapDays = 0;
  let gapCount = 0;
  for (let i = 1; i < timestamps.length; i += 1) {
    const deltaDays = (timestamps[i]! - timestamps[i - 1]!) / MS_PER_DAY;
    if (deltaDays >= 0) {
      totalGapDays += deltaDays;
      gapCount += 1;
    }
  }

  return gapCount > 0 ? round1(totalGapDays / gapCount) : null;
}

function formatDurationShort(seconds: number): string {
  const abs = Math.abs(Math.round(seconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

function inferScopeFromList(videos: VideoMetadata[]): ContentTypeFilter {
  if (videos.length === 0) return 'all';
  const formats = new Set(videos.map((v) => resolveVideoFormat(v)));
  if (formats.size === 1) {
    return formats.has('short') ? 'shorts' : 'long_form';
  }
  return 'all';
}

function buildBaselineMetrics(
  referenceVideos: VideoMetadata[],
  cadenceFallbackVideos: VideoMetadata[],
  baselineScope: ContentTypeFilter,
  excludedVideoId?: string,
): ChannelBaseline {
  if (referenceVideos.length === 0) {
    return {
      sampleSize: 0,
      baselineScope,
      excludedVideoId,
      medianViews: 0,
      meanViews: 0,
      medianLikeRate: null,
      medianCommentRate: null,
      medianDurationSeconds: 0,
      averageUploadCadenceDays: computeAverageCadenceDays(cadenceFallbackVideos),
    };
  }

  const views = referenceVideos.map((v) => Math.max(0, v.viewCount));
  const durations = referenceVideos.map((v) => Math.max(0, v.durationSeconds));

  const likeRates = referenceVideos
    .map((v) => computeRate(v.likeCount, v.viewCount))
    .filter((r): r is number => r !== null);
  const commentRates = referenceVideos
    .map((v) => computeRate(v.commentCount, v.viewCount))
    .filter((r): r is number => r !== null);

  const cadenceSource =
    referenceVideos.length >= 2 ? referenceVideos : cadenceFallbackVideos;

  return {
    sampleSize: referenceVideos.length,
    baselineScope,
    excludedVideoId,
    medianViews: Math.round(median(views)),
    meanViews: Math.round(mean(views)),
    medianLikeRate: likeRates.length > 0 ? round4(median(likeRates)) : null,
    medianCommentRate: commentRates.length > 0 ? round4(median(commentRates)) : null,
    medianDurationSeconds: Math.round(median(durations)),
    averageUploadCadenceDays: computeAverageCadenceDays(cadenceSource),
  };
}

function buildTargetComparison(
  targetVideo: VideoMetadata,
  baseline: ChannelBaseline,
  referenceVideos: VideoMetadata[],
  usedCrossFormatFallback: boolean,
): VideoBenchmarkComparison {
  const targetFormat = resolveVideoFormat(targetVideo);
  const likeRate = computeRate(targetVideo.likeCount, targetVideo.viewCount);
  const commentRate = computeRate(targetVideo.commentCount, targetVideo.viewCount);

  if (baseline.sampleSize === 0 || baseline.medianViews <= 0) {
    return {
      videoId: targetVideo.videoId,
      outlierScore: null,
      performanceBand: 'insufficient_data',
      likeRate,
      commentRate,
      likeRateDeltaPct: null,
      commentRateDeltaPct: null,
      durationDeltaSeconds:
        baseline.sampleSize > 0
          ? Math.round(targetVideo.durationSeconds - baseline.medianDurationSeconds)
          : null,
      observations: [
        'Insufficient channel upload history to compute a reliable baseline benchmark.',
      ],
    };
  }

  const outlierScore = round2(targetVideo.viewCount / baseline.medianViews);
  const performanceBand = classifyPerformanceBand(outlierScore);
  const likeRateDeltaPct = computeDeltaPct(likeRate, baseline.medianLikeRate);
  const commentRateDeltaPct = computeDeltaPct(commentRate, baseline.medianCommentRate);
  const durationDeltaSeconds = Math.round(
    targetVideo.durationSeconds - baseline.medianDurationSeconds,
  );

  const observations: string[] = [];
  const scopeLabel =
    baseline.baselineScope === 'shorts'
      ? 'Shorts'
      : baseline.baselineScope === 'long_form'
        ? 'long-form'
        : 'channel';

  if (performanceBand === 'underperforming') {
    observations.push(
      `Views (${targetVideo.viewCount.toLocaleString('en-US')}) are ${outlierScore}x the ${scopeLabel} median (${baseline.medianViews.toLocaleString('en-US')}) across ${baseline.sampleSize} reference videos — clearly underperforming baseline.`,
    );
  } else if (performanceBand === 'on_par') {
    observations.push(
      `Views (${targetVideo.viewCount.toLocaleString('en-US')}) are ${outlierScore}x the ${scopeLabel} median (${baseline.medianViews.toLocaleString('en-US')}) — on par with typical performance.`,
    );
  } else if (performanceBand === 'outperforming') {
    observations.push(
      `Views (${targetVideo.viewCount.toLocaleString('en-US')}) are ${outlierScore}x the ${scopeLabel} median (${baseline.medianViews.toLocaleString('en-US')}) — outperforming channel baseline.`,
    );
  } else {
    observations.push(
      `Breakout performance: views (${targetVideo.viewCount.toLocaleString('en-US')}) reached ${outlierScore}x the ${scopeLabel} median (${baseline.medianViews.toLocaleString('en-US')}).`,
    );
  }

  if (usedCrossFormatFallback) {
    observations.push(
      'No other same-format videos were found; fell back to a mixed-format baseline (YouTube recommends comparing Shorts against Shorts and long-form against long-form).',
    );
  }

  if (baseline.sampleSize < 3) {
    observations.push(
      `Small reference sample (${baseline.sampleSize} video${baseline.sampleSize === 1 ? '' : 's'}); treat outlier ratios directionally.`,
    );
  }

  if (likeRate !== null && likeRateDeltaPct !== null) {
    if (likeRateDeltaPct <= -15) {
      observations.push(
        `Like rate (${round2(likeRate * 100)}%) is ${Math.abs(likeRateDeltaPct)}% below ${scopeLabel} median (${round2((baseline.medianLikeRate ?? 0) * 100)}%), suggesting weaker viewer satisfaction or hook-to-payoff alignment.`,
      );
    } else if (likeRateDeltaPct >= 15) {
      observations.push(
        `Like rate (${round2(likeRate * 100)}%) beats ${scopeLabel} median by +${likeRateDeltaPct}%, indicating strong audience approval.`,
      );
    }
  }

  if (commentRate !== null && commentRateDeltaPct !== null) {
    if (commentRateDeltaPct <= -20) {
      observations.push(
        `Comment rate (${round2(commentRate * 100)}%) lags ${scopeLabel} median by ${Math.abs(commentRateDeltaPct)}% — add a sharper discussion prompt or opinionated angle.`,
      );
    } else if (commentRateDeltaPct >= 20) {
      observations.push(
        `Comment rate (${round2(commentRate * 100)}%) is +${commentRateDeltaPct}% above ${scopeLabel} median, signaling strong viewer engagement or debate.`,
      );
    }
  }

  if (baseline.medianDurationSeconds > 0) {
    const durationRatio = targetVideo.durationSeconds / baseline.medianDurationSeconds;
    if (durationRatio >= 1.2) {
      observations.push(
        `Duration (${formatDurationShort(targetVideo.durationSeconds)}) is ${formatDurationShort(durationDeltaSeconds)} longer than ${scopeLabel} median (${formatDurationShort(baseline.medianDurationSeconds)}), raising retention-drag risk.`,
      );
    } else if (durationRatio <= 0.75) {
      observations.push(
        `Duration (${formatDurationShort(targetVideo.durationSeconds)}) is ${formatDurationShort(durationDeltaSeconds)} shorter than ${scopeLabel} median (${formatDurationShort(baseline.medianDurationSeconds)}).`,
      );
    }
  }

  // Official Mar 31, 2025 Shorts view-count methodology shift check
  if (targetFormat === 'short' && referenceVideos.length > 0) {
    const targetMs = Date.parse(targetVideo.publishedAt);
    const refDates = referenceVideos
      .map((v) => Date.parse(v.publishedAt))
      .filter((ms) => Number.isFinite(ms));
    const allDates = Number.isFinite(targetMs) ? [targetMs, ...refDates] : refDates;
    const hasPreCutoff = allDates.some((ms) => ms < SHORTS_ENGAGED_VIEWS_CUTOFF_MS);
    const hasPostCutoff = allDates.some((ms) => ms >= SHORTS_ENGAGED_VIEWS_CUTOFF_MS);
    if (hasPreCutoff && hasPostCutoff) {
      observations.push(
        'Shorts baseline spans YouTube’s March 31, 2025 metric update (public Shorts views now count every play/replay from frame 1, which can lower like/comment rates relative to pre-change Shorts).',
      );
    }
  }

  return {
    videoId: targetVideo.videoId,
    outlierScore,
    performanceBand,
    likeRate,
    commentRate,
    likeRateDeltaPct,
    commentRateDeltaPct,
    durationDeltaSeconds,
    observations,
  };
}

/**
 * Compute channel baseline statistics and outlier scores, keeping Shorts-vs-Shorts
 * and long-form-vs-long-form baselines strictly separated when possible.
 */
export const computeChannelBaseline: ComputeChannelBaselineFn = (
  videos: VideoMetadata[],
  targetVideo?: VideoMetadata,
): ChannelBaselineReport => {
  if (targetVideo) {
    const targetFormat = resolveVideoFormat(targetVideo);
    const excludedCandidates = videos.filter((v) => v.videoId !== targetVideo.videoId);
    const sameFormatCandidates = excludedCandidates.filter(
      (v) => resolveVideoFormat(v) === targetFormat,
    );

    const usedCrossFormatFallback =
      sameFormatCandidates.length === 0 && excludedCandidates.length > 0;
    const referenceVideos = usedCrossFormatFallback
      ? excludedCandidates
      : sameFormatCandidates;
    const baselineScope: ContentTypeFilter = usedCrossFormatFallback
      ? 'all'
      : targetFormat === 'short'
        ? 'shorts'
        : 'long_form';

    const cadenceFallbackPool = videos.filter(
      (v) => usedCrossFormatFallback || resolveVideoFormat(v) === targetFormat,
    );
    const baseline = buildBaselineMetrics(
      referenceVideos,
      cadenceFallbackPool.length > 0 ? cadenceFallbackPool : [targetVideo],
      baselineScope,
      targetVideo.videoId,
    );

    const targetComparison = buildTargetComparison(
      targetVideo,
      baseline,
      referenceVideos,
      usedCrossFormatFallback,
    );

    // Score each video against its same-format median when mixed formats exist
    const shortMedian = median(
      videos.filter((v) => resolveVideoFormat(v) === 'short').map((v) => v.viewCount),
    );
    const longMedian = median(
      videos.filter((v) => resolveVideoFormat(v) === 'long_form').map((v) => v.viewCount),
    );

    const videoScores: VideoOutlierSummary[] = videos.map((v) => {
      const fmt = resolveVideoFormat(v);
      let refMedian: number;
      if (v.videoId === targetVideo.videoId) {
        refMedian = baseline.medianViews;
      } else if (fmt === targetFormat && baseline.medianViews > 0) {
        refMedian = baseline.medianViews;
      } else {
        refMedian = fmt === 'short' ? shortMedian : longMedian;
      }
      const score = refMedian > 0 ? round2(v.viewCount / refMedian) : null;
      return {
        videoId: v.videoId,
        title: v.title,
        videoFormat: fmt,
        outlierScore: score,
        performanceBand: classifyPerformanceBand(score),
      };
    });

    return {
      baseline,
      targetComparison,
      videoScores,
    };
  }

  // No specific target video: compute baseline over the supplied list
  const baselineScope = inferScopeFromList(videos);
  const baseline = buildBaselineMetrics(videos, videos, baselineScope);

  const shortsPool = videos.filter((v) => resolveVideoFormat(v) === 'short');
  const longPool = videos.filter((v) => resolveVideoFormat(v) === 'long_form');
  const usePerFormatScore =
    baselineScope === 'all' && shortsPool.length >= 2 && longPool.length >= 2;
  const shortMedian = shortsPool.length > 0 ? median(shortsPool.map((v) => v.viewCount)) : 0;
  const longMedian = longPool.length > 0 ? median(longPool.map((v) => v.viewCount)) : 0;

  const videoScores: VideoOutlierSummary[] = videos.map((v) => {
    const fmt = resolveVideoFormat(v);
    const refMedian = usePerFormatScore
      ? fmt === 'short'
        ? shortMedian
        : longMedian
      : baseline.medianViews;
    const score = refMedian > 0 ? round2(v.viewCount / refMedian) : null;
    return {
      videoId: v.videoId,
      title: v.title,
      videoFormat: fmt,
      outlierScore: score,
      performanceBand: classifyPerformanceBand(score),
    };
  });

  return {
    baseline,
    videoScores,
  };
};
