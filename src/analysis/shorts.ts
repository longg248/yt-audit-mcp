import type {
  AnalyzeShortsFn,
  ShortsDiagnostics,
  ShortsDurationBracket,
  ShortsEndingCheck,
  ShortsHookCheck,
  ShortsPackagingCheck,
  ShortsPacingMetrics,
  TranscriptDiagnostics,
  TranscriptSegment,
  VideoMetadata,
  VideoTranscript,
} from '../types.js';

const SLOW_SHORTS_OPENING_PATTERN =
  /\b(hey guys|hey everyone|hey folks|what['’]?s up|welcome back|hello everyone|hi everyone|so today i (?:want|wanted)|in today['’]?s (?:video|short)|in this (?:video|short)|before we (?:begin|start|get started)|subscribe|hit (?:that |the )?(?:like|subscribe|bell))\b/i;

const SCROLL_STOP_HOOK_PATTERN =
  /(\?|\b(?:stop|never|don['’]?t|mistake|mistakes|wrong|instead|secret|truth|watch|look|here['’]?s (?:why|how|what)|here is (?:why|how|what)|why your|how to|you['’]?re|you are|most (?:people|devs|developers|creators)|nobody|killed|ruining|fix|fixed|hack|trick|\d+[- ]?(?:second|seconds|sec|minute|minutes|x|%))\b)/i;

const RETENTION_KILLING_OUTRO_PATTERN =
  /\b(thanks for watching|thank you for watching|don['’]?t forget to (?:like|subscribe)|like and subscribe|hit (?:the |that )?(?:like|subscribe|bell)|see you (?:all )?in the next|catch you in the next|bye guys|peace out|that['’]?s all for (?:today|now)|hope you enjoyed)\b/i;

const LOOP_BRIDGE_ENDING_PATTERN =
  /(\.\.\.|…|\b(?:and that['’]?s why|and that is why|which is why|which is how|that['’]?s why you|that is why you|so next time|and that['’]?s how|because|until you)\s*\.{0,3}\s*)$/i;

const LONG_FORM_BRIDGE_PATTERN =
  /\b(related video|linked video|full video|full tutorial|full breakdown|watch the full|tap the (?:link|video) below|video below for all)\b/i;

const SPAM_HASHTAGS = new Set([
  '#viral',
  '#fyp',
  '#foryou',
  '#foryoupage',
  '#trending',
  '#shortsfeed',
  '#viralshorts',
  '#blowthisup',
  '#explorepage',
  '#viralvideo',
]);

const SHORTS_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'how',
  'i', 'if', 'in', 'is', 'it', 'my', 'of', 'on', 'or', 'so', 'that', 'the',
  'this', 'to', 'we', 'with', 'you', 'your', 'just', 'very', 'really',
]);

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function tokenizeWords(text: string): string[] {
  return text.match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/gi) ?? [];
}

function truncateText(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

function classifyDurationBracket(durationSeconds: number): ShortsDurationBracket {
  if (durationSeconds <= 15) return 'ultra_short_0_15s';
  if (durationSeconds <= 60) return 'classic_16_60s';
  if (durationSeconds <= 180) return 'extended_61_180s';
  return 'over_limit';
}

function extractFirst3Seconds(
  segments: TranscriptSegment[],
): { text: string; wordCount: number; leadingDeadAirSeconds: number } {
  if (segments.length === 0) {
    return { text: '', wordCount: 0, leadingDeadAirSeconds: 0 };
  }

  const leadingDeadAirSeconds = round1(Math.max(0, segments[0]!.startSeconds));
  const openingPieces: string[] = [];
  let totalWords = 0;

  for (const seg of segments) {
    if (seg.startSeconds >= 3) break;
    const words = tokenizeWords(seg.text);
    if (words.length === 0) continue;

    const segEnd = seg.startSeconds + Math.max(0.1, seg.durationSeconds);
    if (segEnd <= 3.05) {
      openingPieces.push(seg.text.trim());
      totalWords += words.length;
    } else {
      const overlap = Math.max(0.1, 3 - seg.startSeconds);
      const fraction = Math.min(1, overlap / Math.max(0.1, seg.durationSeconds));
      const estimatedWords = Math.max(1, Math.round(words.length * fraction));
      openingPieces.push(words.slice(0, estimatedWords).join(' '));
      totalWords += estimatedWords;
    }
  }

  return {
    text: truncateText(openingPieces.join(' '), 220),
    wordCount: totalWords,
    leadingDeadAirSeconds,
  };
}

function computeAverageWordsPerSentence(fullText: string): number {
  const sentences = fullText
    .split(/[.!?—\n]+/)
    .map((s) => tokenizeWords(s).length)
    .filter((count) => count > 0);

  if (sentences.length === 0) return 0;
  const total = sentences.reduce((acc, c) => acc + c, 0);
  return round1(total / sentences.length);
}

function computeDeadAirGaps(segments: TranscriptSegment[]): {
  count: number;
  totalSeconds: number;
  longestSeconds: number;
  gapTimestamps: number[];
} {
  if (segments.length < 2) {
    return { count: 0, totalSeconds: 0, longestSeconds: 0, gapTimestamps: [] };
  }

  let count = 0;
  let total = 0;
  let longest = 0;
  const gapTimestamps: number[] = [];

  for (let i = 1; i < segments.length; i += 1) {
    const prev = segments[i - 1]!;
    const curr = segments[i]!;
    const prevEnd = prev.startSeconds + Math.max(0, prev.durationSeconds);
    const gap = curr.startSeconds - prevEnd;
    if (gap > longest) {
      longest = gap;
    }
    if (gap > 1.0) {
      count += 1;
      total += gap;
      gapTimestamps.push(round1(prevEnd));
    }
  }

  return {
    count,
    totalSeconds: round1(total),
    longestSeconds: round1(Math.max(0, longest)),
    gapTimestamps,
  };
}

function extractHashtags(video: VideoMetadata): string[] {
  const found = new Set<string>();
  const addTags = (raw: string | undefined): void => {
    if (!raw) return;
    const matches = raw.match(/#[a-z0-9_]+/gi);
    if (!matches) return;
    for (const tag of matches) {
      found.add(tag.toLowerCase());
    }
  };

  for (const tag of video.hashtags ?? []) {
    const normalized = tag.startsWith('#') ? tag.toLowerCase() : `#${tag.toLowerCase()}`;
    if (/^#[a-z0-9_]+$/.test(normalized)) {
      found.add(normalized);
    }
  }
  addTags(video.title);
  addTags(video.description);

  return Array.from(found);
}

function extractContentKeywords(text: string): Set<string> {
  const words = tokenizeWords(text.toLowerCase());
  const result = new Set<string>();
  for (const w of words) {
    if (w.length >= 4 && !SHORTS_STOP_WORDS.has(w)) {
      result.add(w);
    }
  }
  return result;
}

/**
 * Perform YouTube Shorts-specific diagnostics grounded in official YouTube guidance:
 * 0–3s scroll-stop hook, dead-air & sentence pacing, anti-outro / seamless-loop ending,
 * title/hashtag hygiene, and Related Video funnel check.
 */
export const analyzeShorts: AnalyzeShortsFn = (
  video: VideoMetadata,
  transcript: VideoTranscript,
  transcriptDiagnostics: TranscriptDiagnostics,
): ShortsDiagnostics => {
  const segments = [...transcript.segments].sort((a, b) => a.startSeconds - b.startSeconds);
  const durationSeconds = Math.max(
    1,
    Math.round(video.durationSeconds || transcriptDiagnostics.durationSeconds || 1),
  );
  const durationBracket = classifyDurationBracket(durationSeconds);
  const hasTranscript = transcript.available && (segments.length > 0 || transcript.fullText.trim().length > 0);
  const fullText =
    transcript.fullText.trim() ||
    segments
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join(' ');

  // 1. 0–3s Scroll-Stop Hook Check
  const first3 = extractFirst3Seconds(segments);
  const hookWindowSeconds = Math.min(3, durationSeconds);
  const first3SecondsWpm =
    first3.wordCount > 0 ? round1((first3.wordCount / hookWindowSeconds) * 60) : 0;

  const hasSlowGreetingOrHousekeeping = SLOW_SHORTS_OPENING_PATTERN.test(first3.text);
  const titleKeywords = extractContentKeywords(video.title.replace(/#[a-z0-9_]+/gi, ' '));
  const first3Keywords = extractContentKeywords(first3.text);
  const hasTitleTopicHit = Array.from(titleKeywords).some((kw) => first3Keywords.has(kw));
  const hasHookCue = SCROLL_STOP_HOOK_PATTERN.test(first3.text) || hasTitleTopicHit;

  const hasImmediateScrollStopHook =
    hasTranscript &&
    !hasSlowGreetingOrHousekeeping &&
    first3.leadingDeadAirSeconds <= 0.8 &&
    first3.wordCount >= 4 &&
    hasHookCue;

  const hookIssues: string[] = [];
  if (!hasTranscript) {
    hookIssues.push('No transcript available to evaluate 0–3s spoken scroll-stop hook.');
  } else {
    if (first3.leadingDeadAirSeconds > 1.5) {
      hookIssues.push(
        `High-risk opening dead air: first spoken word starts at ${first3.leadingDeadAirSeconds}s (YouTube recommends hooking viewers within 1–2 seconds).`,
      );
    } else if (first3.leadingDeadAirSeconds > 0.8) {
      hookIssues.push(
        `Noticeable opening delay: first spoken word starts at ${first3.leadingDeadAirSeconds}s; trim opening silence to under 0.5s.`,
      );
    }

    if (hasSlowGreetingOrHousekeeping) {
      hookIssues.push(
        `Slow greeting or throat-clearing in 0–3s ("${first3.text}") triggers immediate feed swipe-aways.`,
      );
    }

    if (first3.wordCount < 4) {
      hookIssues.push(
        `Only ${first3.wordCount} word(s) spoken in the first 3 seconds (target 5–10 punchy words).`,
      );
    }

    if (!hasImmediateScrollStopHook && !hasSlowGreetingOrHousekeeping) {
      hookIssues.push(
        'Opening 0–3s lack an immediate open loop, contrast cue, or concrete payoff claim.',
      );
    }
  }

  const hook0to3s: ShortsHookCheck = {
    first3SecondsWordCount: first3.wordCount,
    first3SecondsText: first3.text,
    leadingDeadAirSeconds: first3.leadingDeadAirSeconds,
    hasSlowGreetingOrHousekeeping,
    hasImmediateScrollStopHook,
    first3SecondsWpm,
    issues: hookIssues,
  };

  // 2. Pacing & Dead-Air Density
  const deadAir = computeDeadAirGaps(segments);
  const averageWordsPerSentence = computeAverageWordsPerSentence(fullText);
  const wpm = transcriptDiagnostics.overallWpm;

  const pacing: ShortsPacingMetrics = {
    averageWordsPerSentence,
    deadAirGapCount: deadAir.count,
    totalDeadAirSeconds: deadAir.totalSeconds,
    longestGapSeconds: deadAir.longestSeconds,
    wpm,
    durationBracket,
  };

  // 3. Anti-Outro & Seamless Loop Ending Check
  const endingSpan = Math.min(5, Math.max(3, Math.round(durationSeconds * 0.15)));
  const endingWindowStart = Math.max(0, durationSeconds - endingSpan);
  const endingSegments = segments.filter(
    (s) => s.startSeconds + Math.max(0, s.durationSeconds) > endingWindowStart,
  );
  if (endingSegments.length === 0 && segments.length > 0) {
    endingSegments.push(segments[segments.length - 1]!);
  }
  const endingText = truncateText(
    endingSegments
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join(' '),
    260,
  );
  const lastSeg = segments[segments.length - 1];
  const lastSegEnd = lastSeg ? lastSeg.startSeconds + Math.max(0, lastSeg.durationSeconds) : 0;
  const trailingDeadAirSeconds =
    segments.length > 0 ? round1(Math.max(0, durationSeconds - lastSegEnd)) : 0;

  const hasRetentionKillingOutro = RETENTION_KILLING_OUTRO_PATTERN.test(endingText);
  const endingKeywords = extractContentKeywords(endingText);
  const sharesHookAnchor = Array.from(first3Keywords).some((kw) => endingKeywords.has(kw));
  const hasLoopBridgeSyntax = LOOP_BRIDGE_ENDING_PATTERN.test(endingText);

  const loopFriendlyEnding =
    hasTranscript &&
    !hasRetentionKillingOutro &&
    trailingDeadAirSeconds <= 1.2 &&
    endingText.length > 0 &&
    (hasLoopBridgeSyntax || sharesHookAnchor || trailingDeadAirSeconds <= 0.8);

  const endingIssues: string[] = [];
  if (hasRetentionKillingOutro) {
    endingIssues.push(
      `Retention-killing verbal outro detected ("${truncateText(endingText, 120)}") — saying goodbye triggers swipe-aways before 100% completion and hurts rewatches/APV.`,
    );
  }
  if (trailingDeadAirSeconds > 1.5) {
    endingIssues.push(
      `${trailingDeadAirSeconds}s of trailing silence at the end weakens loop continuity; cut right on the final syllable.`,
    );
  }
  if (hasTranscript && !loopFriendlyEnding && !hasRetentionKillingOutro) {
    endingIssues.push(
      'Ending does not tightly bridge back to the 0:00 hook or end crisply on payoff; tighten the final line for rewatches.',
    );
  }

  const endingAndLoop: ShortsEndingCheck = {
    endingText,
    hasRetentionKillingOutro,
    loopFriendlyEnding,
    trailingDeadAirSeconds,
    issues: endingIssues,
  };

  // 4. Packaging, Title & Hashtag Hygiene
  const hashtagsFound = extractHashtags(video);
  const hashtagCount = hashtagsFound.length;
  const hasShortsHashtag = hashtagsFound.includes('#shorts') || hashtagsFound.includes('#short');
  const spamTagsPresent = hashtagsFound.filter((tag) => SPAM_HASHTAGS.has(tag));
  const titleHashtagCount = (video.title.match(/#[a-z0-9_]+/gi) ?? []).length;
  const nonHashtagTitle = video.title.replace(/#[a-z0-9_]+/gi, '').trim();
  const isHashtagOnlyTitle = nonHashtagTitle.length === 0;
  const titleCharLength = video.title.length;
  const titleConciseForShortsFeed = titleCharLength <= 55 && !isHashtagOnlyTitle;

  const hashtagSpamRisk =
    hashtagCount > 6 ||
    spamTagsPresent.length > 0 ||
    titleHashtagCount >= 3 ||
    isHashtagOnlyTitle;

  const hasLongFormBridgeMention =
    LONG_FORM_BRIDGE_PATTERN.test(video.description) || LONG_FORM_BRIDGE_PATTERN.test(fullText);

  const packagingIssues: string[] = [];
  if (isHashtagOnlyTitle) {
    packagingIssues.push('Title consists only of hashtags with no descriptive hook for viewers.');
  } else if (titleCharLength > 100) {
    packagingIssues.push(`Title length (${titleCharLength} chars) exceeds YouTube’s 100-character limit.`);
  } else if (titleCharLength > 55) {
    packagingIssues.push(
      `Title (${titleCharLength} chars) risks mobile Shorts feed overlay truncation; aim for ≤55 characters.`,
    );
  }

  if (hashtagCount > 60) {
    packagingIssues.push(
      `Policy violation risk: ${hashtagCount} hashtags found (>60 causes YouTube to ignore ALL hashtags and risks spam flags).`,
    );
  } else if (hashtagCount > 6) {
    packagingIssues.push(
      `Over-tagging (${hashtagCount} hashtags); YouTube surfaces up to 3 hashtags — stick to 2–4 topical tags.`,
    );
  }

  if (spamTagsPresent.length > 0) {
    packagingIssues.push(
      `Generic tag-stuffing detected (${spamTagsPresent.join(', ')}); replace with 2–4 specific topical hashtags.`,
    );
  }

  if (titleHashtagCount >= 3) {
    packagingIssues.push(
      `Title contains ${titleHashtagCount} hashtags; keep hashtags in the description so the visible title stays clean.`,
    );
  }

  const packaging: ShortsPackagingCheck = {
    titleCharLength,
    titleConciseForShortsFeed,
    hashtagsFound,
    hashtagCount,
    hasShortsHashtag,
    hashtagSpamRisk,
    hasLongFormBridgeMention,
    issues: packagingIssues,
  };

  // 5. Fatal Flaws & Strengths Summary
  const fatalFlaws: string[] = [];
  const strengths: string[] = [];

  if (durationBracket === 'over_limit') {
    fatalFlaws.push(
      `Duration (${durationSeconds}s) exceeds YouTube’s 180-second (3-minute) Shorts cap.`,
    );
  } else if (durationBracket === 'extended_61_180s') {
    packagingIssues.push(
      `Extended Short (${durationSeconds}s, 61–180s bracket): carries a higher retention bar and strict Content ID rule (any claimed music blocks >60s Shorts globally).`,
    );
  }

  if (first3.leadingDeadAirSeconds > 1.5) {
    fatalFlaws.push(
      `Opening dead air of ${first3.leadingDeadAirSeconds}s before first word kills feed scroll-stop rate.`,
    );
  }
  if (hasSlowGreetingOrHousekeeping) {
    fatalFlaws.push(`Generic greeting/housekeeping in 0–3s ("${first3.text}").`);
  }
  if (hasRetentionKillingOutro) {
    fatalFlaws.push(
      'Verbal goodbye / "like and subscribe" outro triggers swipe-away before 100% completion and prevents loops.',
    );
  }
  if (trailingDeadAirSeconds > 1.5) {
    fatalFlaws.push(`Trailing dead air (${trailingDeadAirSeconds}s) breaks seamless loop replay.`);
  }
  if (deadAir.count > 0) {
    const tsList = deadAir.gapTimestamps.slice(0, 4).map((t) => `${t}s`).join(', ');
    fatalFlaws.push(
      `${deadAir.count} mid-Short dead-air gap(s) >1.0s (total ${deadAir.totalSeconds}s, longest ${deadAir.longestSeconds}s near ${tsList}).`,
    );
  }
  if (hasTranscript && wpm > 0 && wpm < 125) {
    fatalFlaws.push(`Sluggish Shorts pacing (${wpm} WPM; aim for ~150–185 WPM in the Shorts feed).`);
  }
  if (hasTranscript && averageWordsPerSentence > 15) {
    fatalFlaws.push(
      `Long sentences averaging ${averageWordsPerSentence} words/sentence hurt mobile pacing and caption punchiness (target ≤12–15 words).`,
    );
  }
  if (hashtagSpamRisk) {
    fatalFlaws.push(
      `Shorts title/hashtag clutter (${hashtagCount} tags${spamTagsPresent.length > 0 ? `, spam tags: ${spamTagsPresent.join(', ')}` : ''}).`,
    );
  }

  // Strengths
  if (hasImmediateScrollStopHook) {
    strengths.push(
      `Strong 0–3s scroll-stop hook (${first3.wordCount} words, ${first3.leadingDeadAirSeconds}s start): "${first3.text}".`,
    );
  }
  if (hasTranscript && deadAir.count === 0 && wpm >= 145 && wpm <= 200) {
    strengths.push(
      `Tight Shorts pacing (${wpm} WPM, ${averageWordsPerSentence} words/sentence) with zero dead-air gaps >1.0s.`,
    );
  }
  if (loopFriendlyEnding) {
    strengths.push(
      `Crisp, loop-friendly ending (${trailingDeadAirSeconds}s trailing silence, zero goodbye outro) encouraging rewatches (>100% APV).`,
    );
  }
  if (titleConciseForShortsFeed && !hashtagSpamRisk) {
    strengths.push(
      `Clean feed-safe title (${titleCharLength} chars) with ${hashtagCount} topical hashtag(s) and zero spam tags.`,
    );
  }
  if (hasLongFormBridgeMention) {
    strengths.push(
      'Includes a Related Video / long-form funnel mention to convert Shorts viewers into deeper session watch time.',
    );
  }

  return {
    isShort: true,
    durationSeconds,
    hook0to3s,
    pacing,
    endingAndLoop,
    packaging,
    fatalFlaws,
    strengths,
    studioMetricsNote:
      'Public YouTube data cannot access Studio-only Shorts metrics ("Viewed vs. swiped away" / Stayed-to-watch % — strong benchmark ≥70%, <50% high swipe risk) or OAuth Analytics API metrics ("Engaged views", Average % Viewed / APV, and second-by-second retention loop curves >100%). Planned for v2 YouTube Analytics OAuth.',
  };
};
