import type {
  BuildVideoAuditBundleFn,
  DetectedSignal,
  ShortsDiagnostics,
  SignalCategory,
  SignalKind,
  SignalSeverity,
  VideoAuditBundle,
  VideoAuditBundleInput,
} from '../types.js';
import { computeChannelBaseline, resolveVideoFormat } from './baseline.js';
import { analyzeComments } from './comment-insights.js';
import { analyzeShorts } from './shorts.js';
import { analyzeTranscript } from './transcript-metrics.js';

const KIND_RANK: Record<SignalKind, number> = {
  weakness: 0,
  opportunity: 1,
  strength: 2,
};

const SEVERITY_RANK: Record<SignalSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function dedupeWarnings(lists: string[][]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const list of lists) {
    for (const item of list) {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
  }
  return result;
}

function mapAntiPatternCategory(pattern: string): SignalCategory {
  if (pattern === 'title_hook_mismatch') return 'packaging';
  if (pattern === 'early_subscribe_beg') return 'cta';
  return 'hook';
}

function mapAntiPatternTitle(pattern: string): string {
  switch (pattern) {
    case 'generic_greeting':
      return 'Generic channel greeting wastes opening seconds';
    case 'housekeeping':
      return 'Housekeeping or apology delays core payoff';
    case 'early_subscribe_beg':
      return 'Early subscribe/like ask before earning viewer trust';
    case 'delayed_payoff':
      return 'Opening defers core value and topic promise';
    case 'title_hook_mismatch':
      return 'Title-to-hook click promise mismatch';
    case 'missing_stakes_or_curiosity':
      return 'Hook lacks stakes, tension, or curiosity gap';
    default:
      return 'Hook anti-pattern detected';
  }
}

function mapFrictionThemeCategory(theme: string): { category: SignalCategory; severity: SignalSeverity } {
  const lower = theme.toLowerCase();
  if (lower.includes('audio') || lower.includes('visual')) {
    return { category: 'audio_production', severity: lower.includes('audio') ? 'high' : 'medium' };
  }
  if (lower.includes('pacing') || lower.includes('intro')) {
    return { category: 'retention', severity: 'high' };
  }
  if (lower.includes('title') || lower.includes('expectation')) {
    return { category: 'packaging', severity: 'high' };
  }
  if (lower.includes('cta') || lower.includes('sponsor')) {
    return { category: 'cta', severity: 'medium' };
  }
  return { category: 'structure', severity: 'medium' };
}

/**
 * Combine channel baseline, transcript diagnostics, comment insights, and
 * Shorts diagnostics (when applicable) into a ranked, evidence-backed audit bundle.
 */
export const buildVideoAuditBundle: BuildVideoAuditBundleFn = (
  input: VideoAuditBundleInput,
): VideoAuditBundle => {
  const { channel, video, recentVideos, transcript, comments, mode } = input;
  const isShort = resolveVideoFormat(video) === 'short';

  const baselineReport = computeChannelBaseline(recentVideos, video);
  const baseline = baselineReport.baseline;
  const benchmark = baselineReport.targetComparison ?? {
    videoId: video.videoId,
    outlierScore: null,
    performanceBand: 'insufficient_data',
    likeRate: null,
    commentRate: null,
    likeRateDeltaPct: null,
    commentRateDeltaPct: null,
    durationDeltaSeconds: null,
    observations: ['No channel benchmark available.'],
  };

  const transcriptDiagnostics = analyzeTranscript(transcript, {
    title: video.title,
    durationSeconds: video.durationSeconds,
    isShort,
    videoFormat: isShort ? 'short' : 'long_form',
  });

  const commentInsights = analyzeComments(comments);

  let shortsDiagnostics: ShortsDiagnostics | undefined;
  if (isShort) {
    shortsDiagnostics = analyzeShorts(video, transcript, transcriptDiagnostics);
  }

  const signals: DetectedSignal[] = [];

  // 1. Performance & engagement benchmark signals
  if (benchmark.performanceBand === 'underperforming' && benchmark.outlierScore !== null) {
    signals.push({
      id: 'perf_underperforming',
      kind: 'weakness',
      severity: benchmark.outlierScore < 0.65 ? 'high' : 'medium',
      category: 'performance',
      title: `Underperforming ${baseline.baselineScope === 'shorts' ? 'Shorts' : 'channel'} baseline (${benchmark.outlierScore}x median views)`,
      evidence:
        benchmark.observations[0] ??
        `${video.viewCount.toLocaleString('en-US')} views vs ${baseline.medianViews.toLocaleString('en-US')} median views.`,
    });
  } else if (
    (benchmark.performanceBand === 'outperforming' || benchmark.performanceBand === 'breakout') &&
    benchmark.outlierScore !== null
  ) {
    signals.push({
      id: 'perf_outperforming',
      kind: 'strength',
      severity: benchmark.performanceBand === 'breakout' ? 'high' : 'medium',
      category: 'performance',
      title: `${benchmark.performanceBand === 'breakout' ? 'Breakout' : 'Outperforming'} baseline (${benchmark.outlierScore}x median views)`,
      evidence:
        benchmark.observations[0] ??
        `${video.viewCount.toLocaleString('en-US')} views vs ${baseline.medianViews.toLocaleString('en-US')} median views.`,
    });
  }

  if (benchmark.likeRateDeltaPct !== null) {
    if (benchmark.likeRateDeltaPct <= -20) {
      signals.push({
        id: 'engagement_low_like_rate',
        kind: 'weakness',
        severity: 'medium',
        category: 'retention',
        title: `Like rate trails baseline by ${Math.abs(benchmark.likeRateDeltaPct)}%`,
        evidence: `Like rate is ${((benchmark.likeRate ?? 0) * 100).toFixed(2)}% vs baseline median ${((baseline.medianLikeRate ?? 0) * 100).toFixed(2)}%.`,
      });
    } else if (benchmark.likeRateDeltaPct >= 15) {
      signals.push({
        id: 'engagement_high_like_rate',
        kind: 'strength',
        severity: 'medium',
        category: 'retention',
        title: `Strong like rate (+${benchmark.likeRateDeltaPct}% vs baseline)`,
        evidence: `Like rate reached ${((benchmark.likeRate ?? 0) * 100).toFixed(2)}% vs baseline median ${((baseline.medianLikeRate ?? 0) * 100).toFixed(2)}%.`,
      });
    }
  }

  if (benchmark.commentRateDeltaPct !== null) {
    if (benchmark.commentRateDeltaPct <= -25) {
      signals.push({
        id: 'engagement_low_comment_rate',
        kind: 'weakness',
        severity: 'low',
        category: 'audience_demand',
        title: `Comment engagement trails baseline by ${Math.abs(benchmark.commentRateDeltaPct)}%`,
        evidence: `Comment rate is ${((benchmark.commentRate ?? 0) * 100).toFixed(2)}% vs baseline median ${((baseline.medianCommentRate ?? 0) * 100).toFixed(2)}%.`,
      });
    } else if (benchmark.commentRateDeltaPct >= 20) {
      signals.push({
        id: 'engagement_high_comment_rate',
        kind: 'strength',
        severity: 'medium',
        category: 'audience_demand',
        title: `Above-baseline viewer discussion (+${benchmark.commentRateDeltaPct}% comment rate)`,
        evidence: `Comment rate reached ${((benchmark.commentRate ?? 0) * 100).toFixed(2)}% vs baseline median ${((baseline.medianCommentRate ?? 0) * 100).toFixed(2)}%.`,
      });
    }
  }

  // 2. Shorts-specific signals
  if (shortsDiagnostics) {
    const { hook0to3s, pacing, endingAndLoop, packaging } = shortsDiagnostics;

    if (hook0to3s.leadingDeadAirSeconds > 0.8) {
      signals.push({
        id: 'shorts_leading_dead_air',
        kind: 'weakness',
        severity: hook0to3s.leadingDeadAirSeconds > 1.5 ? 'high' : 'medium',
        category: 'hook',
        title: `Opening dead air (${hook0to3s.leadingDeadAirSeconds}s before first word)`,
        evidence:
          hook0to3s.issues.find((i) => i.toLowerCase().includes('dead air') || i.toLowerCase().includes('delay')) ??
          `First spoken word starts at ${hook0to3s.leadingDeadAirSeconds}s.`,
        timestampSeconds: 0,
      });
    }

    if (hook0to3s.hasSlowGreetingOrHousekeeping) {
      signals.push({
        id: 'shorts_slow_opening_greeting',
        kind: 'weakness',
        severity: 'high',
        category: 'hook',
        title: '0–3s Shorts scroll-stop killer (greeting/housekeeping)',
        evidence: `0–3s transcript: "${hook0to3s.first3SecondsText}"`,
        timestampSeconds: 0,
      });
    } else if (hook0to3s.hasImmediateScrollStopHook) {
      signals.push({
        id: 'shorts_strong_scroll_stop_hook',
        kind: 'strength',
        severity: 'high',
        category: 'hook',
        title: 'Strong 0–3s scroll-stop hook',
        evidence: `Opens at ${hook0to3s.leadingDeadAirSeconds}s with ${hook0to3s.first3SecondsWordCount} punchy words: "${hook0to3s.first3SecondsText}"`,
        timestampSeconds: 0,
      });
    }

    if (endingAndLoop.hasRetentionKillingOutro) {
      signals.push({
        id: 'shorts_retention_killing_outro',
        kind: 'weakness',
        severity: 'high',
        category: 'shorts_loop',
        title: 'Verbal goodbye/CTA outro kills Shorts completion & rewatches',
        evidence: `Ending text: "${endingAndLoop.endingText}"`,
        timestampSeconds: Math.max(0, video.durationSeconds - 5),
      });
    } else if (endingAndLoop.loopFriendlyEnding) {
      signals.push({
        id: 'shorts_loop_friendly_ending',
        kind: 'strength',
        severity: 'high',
        category: 'shorts_loop',
        title: 'Crisp loop-friendly ending supports >100% APV rewatches',
        evidence: `Zero verbal outro and ${endingAndLoop.trailingDeadAirSeconds}s trailing silence: "${endingAndLoop.endingText}"`,
        timestampSeconds: Math.max(0, video.durationSeconds - 4),
      });
    }

    if (endingAndLoop.trailingDeadAirSeconds > 1.5) {
      signals.push({
        id: 'shorts_trailing_dead_air',
        kind: 'weakness',
        severity: 'medium',
        category: 'shorts_loop',
        title: `${endingAndLoop.trailingDeadAirSeconds}s trailing dead air breaks loop replay`,
        evidence: `Speech ends ${endingAndLoop.trailingDeadAirSeconds}s before the Short finishes (${video.durationSeconds}s total).`,
        timestampSeconds: Math.max(0, Math.round(video.durationSeconds - endingAndLoop.trailingDeadAirSeconds)),
      });
    }

    if (pacing.deadAirGapCount > 0) {
      signals.push({
        id: 'shorts_dead_air_gaps',
        kind: 'weakness',
        severity: pacing.deadAirGapCount >= 2 ? 'high' : 'medium',
        category: 'pacing',
        title: `${pacing.deadAirGapCount} mid-Short dead-air gap(s) >1.0s`,
        evidence: `Total ${pacing.totalDeadAirSeconds}s of dead air (longest pause: ${pacing.longestGapSeconds}s). Tighten cuts for Shorts feed retention.`,
      });
    }

    if (transcriptDiagnostics.available && pacing.wpm > 0 && pacing.wpm < 125) {
      signals.push({
        id: 'shorts_slow_wpm',
        kind: 'weakness',
        severity: 'medium',
        category: 'pacing',
        title: `Low speaking energy for Shorts feed (${pacing.wpm} WPM)`,
        evidence: `Average pace is ${pacing.wpm} WPM with ${pacing.averageWordsPerSentence} words/sentence; top-performing Shorts typically run ~150–185 WPM.`,
      });
    } else if (transcriptDiagnostics.available && pacing.averageWordsPerSentence > 15) {
      signals.push({
        id: 'shorts_long_sentences',
        kind: 'weakness',
        severity: 'medium',
        category: 'pacing',
        title: `Long sentences reduce Shorts punchiness (${pacing.averageWordsPerSentence} words/sentence)`,
        evidence: `Average sentence length is ${pacing.averageWordsPerSentence} words (aim for ≤12–15 words per beat).`,
      });
    }

    if (packaging.hashtagSpamRisk || !packaging.titleConciseForShortsFeed) {
      signals.push({
        id: 'shorts_packaging_hygiene',
        kind: 'weakness',
        severity: packaging.hashtagSpamRisk ? 'medium' : 'low',
        category: 'packaging',
        title: packaging.hashtagSpamRisk
          ? 'Shorts hashtag clutter / spam tags detected'
          : `Shorts title (${packaging.titleCharLength} chars) risks mobile overlay truncation`,
        evidence: packaging.issues.join(' '),
      });
    } else {
      signals.push({
        id: 'shorts_clean_packaging',
        kind: 'strength',
        severity: 'low',
        category: 'packaging',
        title: 'Clean feed-safe Shorts title & topical hashtags',
        evidence: `Title is ${packaging.titleCharLength} chars (≤55 target) with ${packaging.hashtagCount} topical hashtag(s).`,
      });
    }

    if (packaging.hasLongFormBridgeMention) {
      signals.push({
        id: 'shorts_related_video_funnel',
        kind: 'strength',
        severity: 'low',
        category: 'structure',
        title: 'Bridges Shorts viewers to Related long-form video',
        evidence: 'Transcript or description explicitly directs viewers to a linked Related Video / full breakdown.',
      });
    }
  }

  // 3. Long-form & shared transcript signals
  if (transcriptDiagnostics.available) {
    for (const antiPattern of transcriptDiagnostics.hookAntiPatterns) {
      // Avoid duplicating Shorts 0-3s greeting already flagged above
      if (isShort && antiPattern.pattern === 'generic_greeting' && shortsDiagnostics?.hook0to3s.hasSlowGreetingOrHousekeeping) {
        continue;
      }
      signals.push({
        id: `hook_${antiPattern.pattern}`,
        kind: 'weakness',
        severity: antiPattern.severity,
        category: mapAntiPatternCategory(antiPattern.pattern),
        title: mapAntiPatternTitle(antiPattern.pattern),
        evidence: antiPattern.evidence,
        timestampSeconds: antiPattern.timestampSeconds,
      });
    }

    if (
      !isShort &&
      transcriptDiagnostics.hookAntiPatterns.length === 0 &&
      transcriptDiagnostics.titleHookOverlapScore >= 0.45
    ) {
      signals.push({
        id: 'hook_strong_opening',
        kind: 'strength',
        severity: 'high',
        category: 'hook',
        title: `Strong 0–30s hook alignment (${Math.round(transcriptDiagnostics.titleHookOverlapScore * 100)}% title keyword overlap)`,
        evidence: `Hook runs at ${transcriptDiagnostics.hookWpm} WPM with zero anti-patterns and matches title keywords (${transcriptDiagnostics.titleKeywordsMatched.join(', ')}).`,
        timestampSeconds: 0,
      });
    }

    if (!isShort) {
      const worstDrags = [...transcriptDiagnostics.flaggedDrags]
        .sort((a, b) => a.wpm - b.wpm)
        .slice(0, 2);

      for (const drag of worstDrags) {
        signals.push({
          id: `pacing_drag_${drag.startSeconds}`,
          kind: 'weakness',
          severity: drag.wpm < 90 ? 'high' : 'medium',
          category: 'pacing',
          title: `Slow pacing drag at ${formatTimestamp(drag.startSeconds)}–${formatTimestamp(drag.endSeconds)} (${drag.wpm} WPM)`,
          evidence: drag.snippet
            ? `Only ${drag.wordCount} words in window (${drag.wpm} WPM vs ${transcriptDiagnostics.overallWpm} overall): "${drag.snippet}"`
            : `Only ${drag.wordCount} words spoken in this window (${drag.wpm} WPM vs ${transcriptDiagnostics.overallWpm} overall).`,
          timestampSeconds: drag.startSeconds,
        });
      }
    }

    if (transcriptDiagnostics.fillerDensityPer100Words >= 3.5) {
      const topList = transcriptDiagnostics.topFillerWords
        .slice(0, 4)
        .map((f) => `"${f.word}" (${f.count}x)`)
        .join(', ');
      signals.push({
        id: 'pacing_high_fillers',
        kind: 'weakness',
        severity: transcriptDiagnostics.fillerDensityPer100Words >= 6 ? 'medium' : 'low',
        category: 'pacing',
        title: `Elevated filler/hedge density (${transcriptDiagnostics.fillerDensityPer100Words} per 100 words)`,
        evidence: `${transcriptDiagnostics.fillerWordCount} fillers across ${transcriptDiagnostics.totalWordCount} words. Most frequent: ${topList}.`,
      });
    }

    const worstRepeat = transcriptDiagnostics.repeatedPhrases.find((p) => p.count >= 4);
    if (worstRepeat) {
      signals.push({
        id: 'pacing_repeated_phrase',
        kind: 'weakness',
        severity: 'low',
        category: 'pacing',
        title: `Verbal tic repeated frequently: "${worstRepeat.phrase}" (${worstRepeat.count}x)`,
        evidence: `Repeated n-grams detected: ${transcriptDiagnostics.repeatedPhrases
          .slice(0, 4)
          .map((p) => `"${p.phrase}" (${p.count}x)`)
          .join(', ')}.`,
      });
    }

    const contextualCta = transcriptDiagnostics.ctaCues.find(
      (c) => (c.timing === 'mid_body' || c.timing === 'outro') && (c.type === 'next_video' || c.type === 'link_or_sponsor'),
    );
    if (!isShort && contextualCta) {
      signals.push({
        id: 'cta_contextual_bridge',
        kind: 'strength',
        severity: 'low',
        category: 'cta',
        title: `Contextual ${contextualCta.type === 'next_video' ? 'next-video bridge' : 'resource CTA'} at ${formatTimestamp(contextualCta.timestampSeconds)}`,
        evidence: `"${contextualCta.excerpt}"`,
        timestampSeconds: contextualCta.timestampSeconds,
      });
    }
  }

  // Long-form chapter structure signal
  if (!isShort && video.durationSeconds >= 480) {
    if (video.chapters.length === 0) {
      signals.push({
        id: 'structure_missing_chapters',
        kind: 'opportunity',
        severity: 'low',
        category: 'structure',
        title: 'Add YouTube chapters to improve search key moments & viewer navigation',
        evidence: `Video is ${Math.round(video.durationSeconds / 60)} minutes long with 0 chapters parsed in description.`,
      });
    } else if (video.chapters.length >= 3) {
      signals.push({
        id: 'structure_has_chapters',
        kind: 'strength',
        severity: 'low',
        category: 'structure',
        title: `Clear chapter structure (${video.chapters.length} chapters)`,
        evidence: `Chapters start with: ${video.chapters
          .slice(0, 3)
          .map((c) => `${formatTimestamp(c.startSeconds)} ${c.title}`)
          .join(' | ')}`,
      });
    }
  }

  // 4. Comment-derived friction, demand, and praise signals
  if (commentInsights.available && commentInsights.totalAnalyzed > 0) {
    for (const theme of commentInsights.frictionThemes.slice(0, 4)) {
      const mapped = mapFrictionThemeCategory(theme.theme);
      signals.push({
        id: `comment_friction_${theme.theme.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        kind: 'weakness',
        severity: mapped.severity,
        category: mapped.category,
        title: `Viewer critique: ${theme.theme} (${theme.count} comment${theme.count === 1 ? '' : 's'})`,
        evidence: theme.sampleExcerpts[0] ? `"${theme.sampleExcerpts[0]}"` : `${theme.count} matching comment(s).`,
      });
    }

    if (commentInsights.followUpVideoIdeas.length > 0) {
      const topQ = commentInsights.questions[0];
      signals.push({
        id: 'comment_unanswered_demand',
        kind: 'opportunity',
        severity: commentInsights.questions.length >= 3 ? 'high' : 'medium',
        category: 'audience_demand',
        title: isShort
          ? `${commentInsights.questions.length} viewer question(s) ready for Reply-with-Short sequels`
          : `${commentInsights.questions.length} viewer question(s) signal high-intent follow-up topics`,
        evidence: topQ
          ? `Top question (${topQ.likeCount} likes): "${topQ.text.slice(0, 160)}"`
          : `Candidate idea: "${commentInsights.followUpVideoIdeas[0]}"`,
      });
    }

    if (commentInsights.praise.length > 0) {
      const topPraise = commentInsights.praise[0]!;
      signals.push({
        id: 'comment_praise_highlight',
        kind: 'strength',
        severity: topPraise.likeCount >= 25 ? 'medium' : 'low',
        category: 'audience_demand',
        title: `Audience praised specific value (${commentInsights.praise.length} positive comment${commentInsights.praise.length === 1 ? '' : 's'})`,
        evidence: `Top praise (${topPraise.likeCount} likes): "${topPraise.text.slice(0, 160)}"`,
      });
    }
  }

  // Sort deterministically: weakness -> opportunity -> strength, then high -> medium -> low
  signals.sort((a, b) => {
    const kindDiff = KIND_RANK[a.kind] - KIND_RANK[b.kind];
    if (kindDiff !== 0) return kindDiff;
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.id.localeCompare(b.id);
  });

  const warnings = dedupeWarnings([
    channel.warnings,
    video.warnings,
    transcriptDiagnostics.warnings,
    commentInsights.warnings,
  ]);

  return {
    generatedAt: new Date().toISOString(),
    mode,
    channel,
    video,
    baseline,
    benchmark,
    transcript: transcriptDiagnostics,
    comments: commentInsights,
    shortsDiagnostics,
    detectedSignals: signals,
    warnings,
  };
};
