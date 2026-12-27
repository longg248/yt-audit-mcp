import type {
  CompareWithCompetitorFn,
  CompetitorComparison,
  CompetitorComparisonDeltas,
  CompetitorSideSummary,
  ContentGapOpportunity,
  ContentTypeFilter,
  TitleStructureAnalysis,
  VideoAuditBundle,
  VideoMetadata,
} from '../types.js';
import { resolveVideoFormat } from './baseline.js';

const NUMBER_PATTERN = /\b\d+(?:\.\d+)?(?:[%xXkKmM+])?\b/;
const BRACKETS_OR_PARENS_PATTERN = /[([【{][^)\]}】]+[)\]}】]/;
const QUESTION_TITLE_PATTERN = /(\?|^(?:how|why|what|when|where|should|can|is|are|do|does)\b)/i;
const POWER_OR_CURIOSITY_PATTERN =
  /\b(stop|never|mistake|mistakes|secret|secrets|truth|actually|nobody|killed|killing|ruining|fix|fixed|cut|faster|slower|zero|live demo|without|wrong|instead|proven|tested|benchmark|hack|hacks|real|every|avoid|fail|fails|broken|in \d+\s*(?:seconds|minutes|hours|days))\b/i;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function tokenizeWords(text: string): string[] {
  return text.match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/gi) ?? [];
}

function truncateText(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

function computeDeltaPct(selfVal: number | null, compVal: number | null): number | null {
  if (selfVal === null || compVal === null || compVal <= 0) {
    return null;
  }
  return round1(((selfVal - compVal) / compVal) * 100);
}

function formatDuration(seconds: number): string {
  const abs = Math.abs(Math.round(seconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

/**
 * Inspect structural packaging cues in a YouTube video title.
 */
export function analyzeTitleStructure(title: string): TitleStructureAnalysis {
  const trimmed = title.trim();
  const charLength = trimmed.length;
  const wordCount = tokenizeWords(trimmed).length;
  const hasNumber = NUMBER_PATTERN.test(trimmed);
  const hasBracketsOrParens = BRACKETS_OR_PARENS_PATTERN.test(trimmed);
  const hasQuestion = QUESTION_TITLE_PATTERN.test(trimmed);
  const hasPowerOrCuriosityCue = POWER_OR_CURIOSITY_PATTERN.test(trimmed);
  const hashtagCount = (trimmed.match(/#[a-z0-9_]+/gi) ?? []).length;

  const detectedPatterns: string[] = [];
  if (hasNumber) detectedPatterns.push('number_or_stat');
  if (hasBracketsOrParens) detectedPatterns.push('brackets_qualifier');
  if (hasQuestion) detectedPatterns.push('question_framing');
  if (hasPowerOrCuriosityCue) detectedPatterns.push('curiosity_or_benefit_cue');
  if (charLength <= 60) {
    detectedPatterns.push('concise_title');
  } else if (charLength > 70) {
    detectedPatterns.push('truncation_risk_over_70_chars');
  }
  if (hashtagCount >= 3) {
    detectedPatterns.push('hashtag_clutter_in_title');
  }

  return {
    title: trimmed,
    charLength,
    wordCount,
    hasNumber,
    hasBracketsOrParens,
    hasQuestion,
    hasPowerOrCuriosityCue,
    detectedPatterns,
  };
}

function buildSideSummary(
  bundle: VideoAuditBundle,
  recentVideoCount: number,
): CompetitorSideSummary {
  const videoFormat = resolveVideoFormat(bundle.video);
  const hookExcerpt =
    videoFormat === 'short' && bundle.shortsDiagnostics?.hook0to3s.first3SecondsText
      ? bundle.shortsDiagnostics.hook0to3s.first3SecondsText
      : truncateText(bundle.transcript.hookText, 240);

  return {
    channel: bundle.channel,
    video: bundle.video,
    videoFormat,
    baseline: bundle.baseline,
    benchmark: bundle.benchmark,
    titleStructure: analyzeTitleStructure(bundle.video.title),
    hookWpm:
      videoFormat === 'short' && bundle.shortsDiagnostics
        ? bundle.shortsDiagnostics.hook0to3s.first3SecondsWpm
        : bundle.transcript.hookWpm,
    hookExcerpt,
    hookAntiPatternCount: bundle.transcript.hookAntiPatterns.length,
    shortsDiagnostics: bundle.shortsDiagnostics,
    recentVideoCount,
  };
}

function cleanGapTopic(rawText: string): string {
  const cleaned = rawText
    .replace(/\s+/g, ' ')
    .replace(/^(?:great (?:video|demo)[!,.]?\s*|my only complaint is\s*|awesome[!,.]?\s*)/i, '')
    .trim();
  const questionMatch = cleaned.match(/[^.!?\n]*\?/);
  return truncateText(questionMatch ? questionMatch[0] : cleaned, 130);
}

/**
 * Compare a creator's video audit bundle against a competitor's video bundle
 * (and optional recent competitor catalog) to surface concrete deltas, winning
 * patterns, and unmet audience content gaps.
 */
export const compareWithCompetitor: CompareWithCompetitorFn = (
  selfBundle: VideoAuditBundle,
  competitorBundle: VideoAuditBundle,
  competitorRecentVideos: VideoMetadata[] = [],
): CompetitorComparison => {
  const selfFormat = resolveVideoFormat(selfBundle.video);
  const compFormat = resolveVideoFormat(competitorBundle.video);

  const contentTypeCompared: ContentTypeFilter =
    selfFormat === 'short' && compFormat === 'short'
      ? 'shorts'
      : selfFormat === 'long_form' && compFormat === 'long_form'
        ? 'long_form'
        : 'all';

  const selfRecentCount = Math.max(
    1,
    selfBundle.baseline.sampleSize + (selfBundle.baseline.excludedVideoId ? 1 : 0),
  );
  const compRecentCount = Math.max(
    competitorRecentVideos.length,
    competitorBundle.baseline.sampleSize + (competitorBundle.baseline.excludedVideoId ? 1 : 0),
    1,
  );

  const selfSide = buildSideSummary(selfBundle, selfRecentCount);
  const compSide = buildSideSummary(competitorBundle, compRecentCount);

  const deltas: CompetitorComparisonDeltas = {
    viewsRatio:
      compSide.video.viewCount > 0
        ? round2(selfSide.video.viewCount / compSide.video.viewCount)
        : null,
    outlierScoreDelta:
      selfSide.benchmark.outlierScore !== null && compSide.benchmark.outlierScore !== null
        ? round2(selfSide.benchmark.outlierScore - compSide.benchmark.outlierScore)
        : null,
    durationDeltaSeconds: Math.round(
      selfSide.video.durationSeconds - compSide.video.durationSeconds,
    ),
    likeRateDeltaPct: computeDeltaPct(
      selfSide.benchmark.likeRate,
      compSide.benchmark.likeRate,
    ),
    commentRateDeltaPct: computeDeltaPct(
      selfSide.benchmark.commentRate,
      compSide.benchmark.commentRate,
    ),
    hookWpmDelta: round1(selfSide.hookWpm - compSide.hookWpm),
  };

  const warnings: string[] = [];
  if (contentTypeCompared === 'all') {
    warnings.push(
      `Cross-format comparison: your video is ${selfFormat} (${selfSide.video.durationSeconds}s) while competitor video is ${compFormat} (${compSide.video.durationSeconds}s). Compare Shorts-to-Shorts or long-form-to-long-form for cleaner benchmarks.`,
    );
  }
  for (const w of [...selfBundle.warnings, ...competitorBundle.warnings]) {
    if (!warnings.includes(w)) warnings.push(w);
  }

  // Key differences
  const keyDifferences: string[] = [];

  if (
    selfSide.benchmark.outlierScore !== null &&
    compSide.benchmark.outlierScore !== null
  ) {
    keyDifferences.push(
      `Relative baseline performance: your video hit ${selfSide.benchmark.outlierScore}x (${selfSide.benchmark.performanceBand}) vs competitor’s ${compSide.benchmark.outlierScore}x (${compSide.benchmark.performanceBand}).`,
    );
  }

  if (Math.abs(deltas.durationDeltaSeconds) >= (contentTypeCompared === 'shorts' ? 8 : 60)) {
    const dir = deltas.durationDeltaSeconds > 0 ? 'longer' : 'shorter';
    keyDifferences.push(
      `Duration gap: your video (${formatDuration(selfSide.video.durationSeconds)}) is ${formatDuration(deltas.durationDeltaSeconds)} ${dir} than competitor’s (${formatDuration(compSide.video.durationSeconds)}).`,
    );
  }

  if (selfSide.hookAntiPatternCount !== compSide.hookAntiPatternCount || Math.abs(deltas.hookWpmDelta) >= 20) {
    keyDifferences.push(
      `Opening hook gap: your hook has ${selfSide.hookAntiPatternCount} anti-pattern(s) at ${selfSide.hookWpm} WPM vs competitor’s ${compSide.hookAntiPatternCount} anti-pattern(s) at ${compSide.hookWpm} WPM.`,
    );
  }

  if (deltas.likeRateDeltaPct !== null && Math.abs(deltas.likeRateDeltaPct) >= 10) {
    keyDifferences.push(
      `Like rate gap: yours is ${((selfSide.benchmark.likeRate ?? 0) * 100).toFixed(2)}% vs competitor’s ${((compSide.benchmark.likeRate ?? 0) * 100).toFixed(2)}% (${deltas.likeRateDeltaPct > 0 ? '+' : ''}${deltas.likeRateDeltaPct}%).`,
    );
  }

  if (deltas.commentRateDeltaPct !== null && Math.abs(deltas.commentRateDeltaPct) >= 15) {
    keyDifferences.push(
      `Comment rate gap: yours is ${((selfSide.benchmark.commentRate ?? 0) * 100).toFixed(2)}% vs competitor’s ${((compSide.benchmark.commentRate ?? 0) * 100).toFixed(2)}% (${deltas.commentRateDeltaPct > 0 ? '+' : ''}${deltas.commentRateDeltaPct}%).`,
    );
  }

  if (
    selfSide.titleStructure.hasBracketsOrParens !== compSide.titleStructure.hasBracketsOrParens ||
    Math.abs(selfSide.titleStructure.charLength - compSide.titleStructure.charLength) >= 15
  ) {
    keyDifferences.push(
      `Title packaging: yours (${selfSide.titleStructure.charLength} chars; patterns: ${selfSide.titleStructure.detectedPatterns.join(', ') || 'plain'}) vs competitor (${compSide.titleStructure.charLength} chars; patterns: ${compSide.titleStructure.detectedPatterns.join(', ') || 'plain'}).`,
    );
  }

  // Shorts-specific comparison differences
  if (selfSide.shortsDiagnostics && compSide.shortsDiagnostics) {
    const selfSh = selfSide.shortsDiagnostics;
    const compSh = compSide.shortsDiagnostics;
    if (
      selfSh.hook0to3s.leadingDeadAirSeconds !== compSh.hook0to3s.leadingDeadAirSeconds ||
      selfSh.hook0to3s.hasImmediateScrollStopHook !== compSh.hook0to3s.hasImmediateScrollStopHook
    ) {
      keyDifferences.push(
        `Shorts 0–3s scroll-stop: yours starts at ${selfSh.hook0to3s.leadingDeadAirSeconds}s (scroll-stop hook: ${selfSh.hook0to3s.hasImmediateScrollStopHook ? 'yes' : 'no'}) vs competitor starting at ${compSh.hook0to3s.leadingDeadAirSeconds}s (scroll-stop hook: ${compSh.hook0to3s.hasImmediateScrollStopHook ? 'yes' : 'no'}).`,
      );
    }
    if (selfSh.endingAndLoop.hasRetentionKillingOutro !== compSh.endingAndLoop.hasRetentionKillingOutro ||
        selfSh.endingAndLoop.loopFriendlyEnding !== compSh.endingAndLoop.loopFriendlyEnding) {
      keyDifferences.push(
        `Shorts ending & loop: yours ${selfSh.endingAndLoop.hasRetentionKillingOutro ? 'uses a verbal goodbye outro' : selfSh.endingAndLoop.loopFriendlyEnding ? 'loops cleanly' : 'ends flat'} (${selfSh.endingAndLoop.trailingDeadAirSeconds}s trailing silence) vs competitor ${compSh.endingAndLoop.loopFriendlyEnding ? 'using a crisp loop-friendly ending' : 'without a loop bridge'} (${compSh.endingAndLoop.trailingDeadAirSeconds}s trailing silence).`,
      );
    }
  }

  // Competitor strengths
  const competitorStrengths: string[] = [];
  if (
    compSide.benchmark.outlierScore !== null &&
    compSide.benchmark.outlierScore >= 1.35
  ) {
    competitorStrengths.push(
      `Outperformed own ${compSide.baseline.baselineScope} median by ${compSide.benchmark.outlierScore}x (${compSide.video.viewCount.toLocaleString('en-US')} views).`,
    );
  }
  if (competitorBundle.transcript.available && compSide.hookAntiPatternCount === 0) {
    competitorStrengths.push(
      `Zero hook anti-patterns with ${Math.round(competitorBundle.transcript.titleHookOverlapScore * 100)}% title-to-hook keyword overlap at ${compSide.hookWpm} WPM.`,
    );
  }
  if (compSide.titleStructure.hasBracketsOrParens || compSide.titleStructure.hasNumber) {
    competitorStrengths.push(
      `Strong title framing ("${compSide.titleStructure.title}") using ${compSide.titleStructure.detectedPatterns.join(', ')}.`,
    );
  }
  if (compSide.shortsDiagnostics) {
    for (const s of compSide.shortsDiagnostics.strengths.slice(0, 3)) {
      competitorStrengths.push(s);
    }
  }
  if (competitorRecentVideos.length >= 3) {
    const withNumbers = competitorRecentVideos.filter((v) =>
      NUMBER_PATTERN.test(v.title),
    ).length;
    const pct = Math.round((withNumbers / competitorRecentVideos.length) * 100);
    if (pct >= 50) {
      competitorStrengths.push(
        `Catalog pattern: ${pct}% of competitor’s recent ${competitorRecentVideos.length} videos use specific numbers/stats in titles.`,
      );
    }
  }

  // Content gaps / unmet demand mined from competitor comments + structure
  const contentGaps: ContentGapOpportunity[] = [];
  const seenCommentIds = new Set<string>();

  for (const q of competitorBundle.comments.questions.slice(0, 5)) {
    seenCommentIds.add(q.commentId);
    contentGaps.push({
      topic: cleanGapTopic(q.text),
      source: 'competitor_question',
      evidence: `Competitor viewer question by ${q.author} (${q.likeCount} likes, ${q.replyCount} replies): "${truncateText(q.text, 180)}"`,
      likeCount: q.likeCount,
    });
  }

  for (const c of competitorBundle.comments.critiques.slice(0, 4)) {
    if (seenCommentIds.has(c.commentId)) continue;
    seenCommentIds.add(c.commentId);
    contentGaps.push({
      topic: `Cover what competitor skipped: ${cleanGapTopic(c.text)}`,
      source: 'competitor_critique',
      evidence: `Competitor viewer critique by ${c.author} (${c.likeCount} likes): "${truncateText(c.text, 180)}"`,
      likeCount: c.likeCount,
    });
    if (contentGaps.length >= 8) break;
  }

  if (
    compFormat === 'long_form' &&
    competitorBundle.video.durationSeconds >= 480 &&
    competitorBundle.video.chapters.length === 0
  ) {
    contentGaps.push({
      topic: 'Win search key moments with timestamped chapters and copy-paste reference structure',
      source: 'structural_gap',
      evidence: `Competitor video (${formatDuration(competitorBundle.video.durationSeconds)}) has 0 chapters in its description.`,
    });
  }

  if (
    compFormat === 'short' &&
    competitorBundle.shortsDiagnostics &&
    !competitorBundle.shortsDiagnostics.packaging.hasLongFormBridgeMention
  ) {
    contentGaps.push({
      topic: 'Pair a punchy Short with a linked Related long-form deep dive',
      source: 'structural_gap',
      evidence: 'Competitor Short does not funnel viewers into a Related Video walkthrough.',
    });
  }

  if (!competitorBundle.comments.available && contentGaps.length === 0) {
    contentGaps.push({
      topic: 'Unlock competitor comment demand mining by setting YOUTUBE_API_KEY',
      source: 'structural_gap',
      evidence:
        'Competitor comments were unavailable in zero-config public mode; enabling YouTube Data API v3 reveals top unanswered viewer questions.',
    });
  }

  // Actionable takeaways
  const actionableTakeaways: string[] = [];

  if (selfSide.hookAntiPatternCount > compSide.hookAntiPatternCount) {
    actionableTakeaways.push(
      `Cut opening friction immediately: eliminate ${selfBundle.transcript.hookAntiPatterns.map((p) => p.pattern).join(', ')} and match competitor’s instant payoff opening (${compSide.hookWpm} WPM, ${compSide.hookAntiPatternCount} anti-patterns).`,
    );
  }

  if (
    selfSide.shortsDiagnostics &&
    compSide.shortsDiagnostics &&
    (selfSide.shortsDiagnostics.hook0to3s.leadingDeadAirSeconds > 0.8 ||
      selfSide.shortsDiagnostics.endingAndLoop.hasRetentionKillingOutro)
  ) {
    actionableTakeaways.push(
      'For your next Short: start speaking before 0.5s with an immediate scroll-stop claim, remove mid-Short silences >1.0s, and delete verbal goodbyes in favor of a seamless loop bridge back to 0:00.',
    );
  }

  if (
    contentTypeCompared === 'long_form' &&
    deltas.durationDeltaSeconds > 120 &&
    selfBundle.transcript.flaggedDrags.length > 0
  ) {
    actionableTakeaways.push(
      `Tighten runtime by ${formatDuration(deltas.durationDeltaSeconds)} toward competitor’s ${formatDuration(compSide.video.durationSeconds)} pace by cutting your ${selfBundle.transcript.flaggedDrags.length} slow-drag window(s).`,
    );
  }

  if (
    !selfSide.titleStructure.hasBracketsOrParens &&
    compSide.titleStructure.hasBracketsOrParens
  ) {
    actionableTakeaways.push(
      'Test a concrete proof qualifier in brackets/parentheses (e.g., "(Live Demo)" or "[Real Benchmark]") similar to the competitor’s winning packaging.',
    );
  }

  if (selfSide.shortsDiagnostics?.packaging.hashtagSpamRisk) {
    actionableTakeaways.push(
      'Clean up Shorts packaging: keep title ≤55 chars without inline hashtags and use 2–4 topical hashtags (drop generic #viral/#fyp tags).',
    );
  }

  if (contentGaps[0] && contentGaps[0].source !== 'structural_gap') {
    actionableTakeaways.push(
      `Capture unmet competitor demand next: make a dedicated ${contentTypeCompared === 'shorts' ? 'Reply-style Short or follow-up' : 'video'} directly answering "${contentGaps[0].topic}" (${contentGaps[0].likeCount ?? 0} competitor viewer likes).`,
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    contentTypeCompared,
    self: selfSide,
    competitor: compSide,
    deltas,
    keyDifferences,
    competitorStrengths,
    contentGaps,
    actionableTakeaways,
    warnings,
  };
};
