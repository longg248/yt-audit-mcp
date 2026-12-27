import type {
  AnalyzeTranscriptFn,
  CtaCue,
  CtaTiming,
  CtaType,
  HookAntiPattern,
  PacingFlag,
  PacingWindow,
  RepeatedPhrase,
  TranscriptDiagnostics,
  TranscriptSectionName,
  TranscriptSectionSummary,
  TranscriptSegment,
  VideoMetadata,
  VideoTranscript,
} from '../types.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'for', 'from', 'get', 'got', 'had',
  'has', 'have', 'he', 'her', 'here', 'him', 'his', 'how', 'i', 'if', 'in',
  'into', 'is', 'it', 'its', 'just', 'me', 'more', 'most', 'my', 'no', 'not',
  'now', 'of', 'on', 'one', 'or', 'our', 'out', 'really', 'so', 'some', 'than',
  'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this',
  'those', 'to', 'too', 'up', 'us', 'very', 'was', 'we', 'were', 'what',
  'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would', 'you',
  'your', 'yours', 'about', 'all', 'also', 'am', 'any', 'because', 'dont',
  'don', 'im', 'ive', 'youre', 'thats', 'cant', 'wont', 'video', 'tutorial',
  'guide', 'full', 'new', 'best', 'top', 'every', 'ever', 'actually',
]);

const SHORT_TECH_KEYWORDS = new Set([
  'ai', 'ui', 'ux', 'js', 'ts', 'go', 'db', 'ci', 'cd', '3d', 'vr', 'ar', 'ml', 'os',
]);

const MULTI_WORD_FILLERS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'you know', pattern: /\byou know\b/gi },
  { label: 'kind of', pattern: /\bkind of\b/gi },
  { label: 'sort of', pattern: /\bsort of\b/gi },
  { label: 'i mean', pattern: /\bi mean\b/gi },
  { label: 'to be honest', pattern: /\bto be honest\b/gi },
  { label: 'at the end of the day', pattern: /\bat the end of the day\b/gi },
  { label: 'so yeah', pattern: /\bso yeah\b/gi },
];

const SINGLE_WORD_FILLERS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'um', pattern: /\bumm?\b/gi },
  { label: 'uh', pattern: /\buhh?\b/gi },
  { label: 'basically', pattern: /\bbasically\b/gi },
  { label: 'literally', pattern: /\bliterally\b/gi },
  { label: 'honestly', pattern: /\bhonestly\b/gi },
  { label: 'actually', pattern: /\bactually\b/gi },
  { label: 'obviously', pattern: /\bobviously\b/gi },
  { label: 'anyway', pattern: /\banyways?\b/gi },
];

const FILLER_LIKE_PATTERN =
  /(?<!\b(?:looks|feels|sounds|seems|something|anything|nothing|would|i'd|you'd|we'd|they'd|hit|smash|drop|leave|press|tap|if you|a|the))\s+\blike\b(?!\s+(?:this|that|a|an|the|button|and subscribe|to\b|it\b|him|her|them|you))/gi;

const GENERIC_GREETING_PATTERN =
  /\b(hey guys|hey everyone|hey folks|hey everybody|what['’]?s up guys|what is up guys|what['’]?s up everybody|what is up everybody|welcome back to (?:my|the|our) channel|welcome back guys|hello everyone|hi everyone|how['’]?s it going guys|good (?:morning|afternoon|evening) (?:guys|everyone))\b/i;

const HOUSEKEEPING_PATTERN =
  /\b(sorry (?:for|about) the (?:late|delayed|long|missed)|sorry i haven['’]?t (?:uploaded|posted)|it['’]?s been a while since|quick channel update|before we (?:begin|get started|jump in|dive in|start)|just wanted to (?:give|share) a quick update|real quick before we start|a quick announcement|let me quickly thank|today['’]?s sponsor|sponsored by)\b/i;

const EARLY_SUBSCRIBE_BEG_PATTERN =
  /\b(subscribe|hit (?:that |the )?(?:subscribe|like|bell|notification)|smash (?:that |the )?like|turn on notifications|don['’]?t forget to (?:like|subscribe))\b/i;

const DELAYED_PAYOFF_PATTERN =
  /\b(first let me give you (?:some |a little )?(?:backstory|background|context)|before we get into|stick around until the end|later in (?:this|the) video|in a few minutes we['’]?ll|we['’]?ll get to that in a (?:minute|second|moment)|first a (?:quick|little) (?:story|backstory|update))\b/i;

const STAKES_OR_CURIOSITY_PATTERN =
  /(\?|\b(?:why|secret|mistake|mistakes|stop|never|instead|cost|costs|killed|killing|ruining|wrecked|lost|saved|double|triple|faster|slower|wrong|problem|truth|without|avoid|broken|fix|fixed|hack|trick|benchmark|tested|tested it|here['’]?s what|here is what|here['’]?s why|here is why|what happens|most people|nobody talks about|don['’]?t do|do this instead|in \d+\s*(?:seconds|minutes|hours|days)|\$?\d+%|\d+x)\b)/i;

const CTA_RULES: Array<{ type: CtaType; pattern: RegExp }> = [
  {
    type: 'subscribe',
    pattern:
      /\b(subscribe|sub to (?:the|my) channel|hit (?:that |the )?(?:subscribe|notification|bell)|turn on notifications)\b/i,
  },
  {
    type: 'like',
    pattern:
      /\b(hit (?:that |the )?like|smash (?:that |the )?like|drop a like|leave a like|give (?:this|it) a (?:like|thumbs up)|thumbs up|like button)\b/i,
  },
  {
    type: 'comment',
    pattern:
      /\b(leave a comment|comment below|drop a comment|let me know in the comments|tell me in the comments|down in the comments|comment down below)\b/i,
  },
  {
    type: 'link_or_sponsor',
    pattern:
      /\b(link(?:s)? (?:is |are )?(?:in the description|down below|below)|pinned comment|sponsored by|today['’]?s sponsor|use (?:my |the )?code|check out the link|grab the (?:free )?(?:template|checklist|guide))\b/i,
  },
  {
    type: 'next_video',
    pattern:
      /\b(watch this (?:video )?next|click (?:this|the) video|check out this next video|up next|video on (?:the )?screen|related video below|next video right here)\b/i,
  },
];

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

function computeWpm(wordCount: number, durationSeconds: number): number {
  if (wordCount <= 0 || durationSeconds <= 0) return 0;
  return round1((wordCount / durationSeconds) * 60);
}

function extractSignificantKeywords(title: string): string[] {
  const tokens = tokenizeWords(title.toLowerCase());
  const seen = new Set<string>();
  const keywords: string[] = [];

  for (const raw of tokens) {
    const token = raw.replace(/^['’-]+|['’-]+$/g, '');
    if (!token || STOP_WORDS.has(token)) continue;
    if (/^\d+$/.test(token)) continue;
    if (token.length < 3 && !SHORT_TECH_KEYWORDS.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      keywords.push(token);
    }
  }

  return keywords;
}

function stemLight(word: string): string {
  if (word.length <= 4) return word;
  return word
    .replace(/(?:ings|ing|ed|es|s|ly)$/i, '')
    .replace(/(.)\1$/, '$1');
}

function keywordMatchesText(keyword: string, textWords: string[], textStems: Set<string>): boolean {
  if (textWords.includes(keyword)) return true;
  const kwStem = stemLight(keyword);
  if (kwStem.length >= 4 && textStems.has(kwStem)) return true;
  if (keyword.length >= 5) {
    return textWords.some((w) => w.startsWith(kwStem) || keyword.startsWith(stemLight(w)));
  }
  return false;
}

interface SectionBounds {
  hook: [number, number];
  intro: [number, number];
  body: [number, number];
  outro: [number, number];
}

function computeSectionBounds(durationSeconds: number, isShort: boolean): SectionBounds {
  const safeDuration = Math.max(1, Math.round(durationSeconds));

  if (isShort || safeDuration < 90) {
    // Proportionally scaled sections for Shorts and short videos (<90s)
    const hookEnd = Math.min(
      isShort ? 10 : 20,
      Math.max(3, Math.round(safeDuration * (isShort ? 0.15 : 0.2))),
    );
    const introEnd = Math.min(
      safeDuration,
      Math.max(hookEnd, Math.round(safeDuration * 0.35)),
    );
    const outroStart = Math.max(introEnd, Math.round(safeDuration * 0.85));
    return {
      hook: [0, hookEnd],
      intro: [hookEnd, introEnd],
      body: [introEnd, outroStart],
      outro: [outroStart, safeDuration],
    };
  }

  if (safeDuration < 180) {
    const hookEnd = 30;
    const introEnd = Math.min(60, Math.round(safeDuration * 0.45));
    const outroLength = Math.min(30, Math.round(safeDuration * 0.2));
    const outroStart = Math.max(introEnd, safeDuration - outroLength);
    return {
      hook: [0, hookEnd],
      intro: [hookEnd, introEnd],
      body: [introEnd, outroStart],
      outro: [outroStart, safeDuration],
    };
  }

  const hookEnd = 30;
  const introEnd = 90;
  const outroStart = Math.max(introEnd, safeDuration - 60);
  return {
    hook: [0, hookEnd],
    intro: [hookEnd, introEnd],
    body: [introEnd, outroStart],
    outro: [outroStart, safeDuration],
  };
}

function emptySection(name: TranscriptSectionName, startSeconds = 0, endSeconds = 0): TranscriptSectionSummary {
  return {
    name,
    startSeconds,
    endSeconds,
    wordCount: 0,
    wpm: 0,
    excerpt: '',
  };
}

function apportionSpan(
  segments: TranscriptSegment[],
  startSeconds: number,
  endSeconds: number,
  isFinalSpan = false,
): { wordCount: number; text: string; matchingSegments: TranscriptSegment[] } {
  const pieces: string[] = [];
  const matchingSegments: TranscriptSegment[] = [];
  let exactWords = 0;

  for (const seg of segments) {
    const trimmed = seg.text.trim();
    if (!trimmed) continue;

    const segStart = seg.startSeconds;
    const segDur = seg.durationSeconds;

    if (segDur <= 0) {
      const inside =
        segStart >= startSeconds &&
        (isFinalSpan ? segStart <= endSeconds + 5 : segStart < endSeconds);
      if (!inside) continue;
      const words = tokenizeWords(trimmed);
      exactWords += words.length;
      pieces.push(trimmed);
      matchingSegments.push(seg);
      continue;
    }

    const segEnd = segStart + segDur;
    const effectiveWindowEnd = isFinalSpan ? Math.max(endSeconds, segEnd) : endSeconds;
    const overlapStart = Math.max(segStart, startSeconds);
    const overlapEnd = Math.min(segEnd, effectiveWindowEnd);
    const overlap = overlapEnd - overlapStart;
    if (overlap <= 0) continue;

    const fraction = Math.min(1, overlap / segDur);
    const words = tokenizeWords(trimmed);
    exactWords += words.length * fraction;

    if (fraction >= 0.25 || overlap >= 0.5) {
      matchingSegments.push(seg);
    }

    if (fraction >= 0.99) {
      pieces.push(trimmed);
    } else if (words.length > 0) {
      const startRatio = Math.max(0, (overlapStart - segStart) / segDur);
      const endRatio = Math.min(1, (overlapEnd - segStart) / segDur);
      const startIdx = Math.floor(words.length * startRatio);
      const endIdx = Math.min(
        words.length,
        Math.max(startIdx, Math.round(words.length * endRatio)),
      );
      if (endIdx > startIdx) {
        pieces.push(words.slice(startIdx, endIdx).join(' '));
      }
    }
  }

  return {
    wordCount: Math.round(exactWords),
    text: pieces.join(' ').trim(),
    matchingSegments,
  };
}

function buildSectionSummary(
  name: TranscriptSectionName,
  startSeconds: number,
  endSeconds: number,
  segments: TranscriptSegment[],
  excerptLimit = 320,
  isFinalSpan = false,
): TranscriptSectionSummary {
  const apportioned = apportionSpan(segments, startSeconds, endSeconds, isFinalSpan);
  const span = Math.max(0, endSeconds - startSeconds);
  return {
    name,
    startSeconds,
    endSeconds,
    wordCount: apportioned.wordCount,
    wpm: computeWpm(apportioned.wordCount, span),
    excerpt: truncateText(apportioned.text, excerptLimit),
  };
}

function detectFillerWords(fullText: string): {
  total: number;
  top: Array<{ word: string; count: number }>;
} {
  const counts = new Map<string, number>();
  let total = 0;

  for (const rule of MULTI_WORD_FILLERS) {
    const matches = fullText.match(rule.pattern);
    if (matches && matches.length > 0) {
      counts.set(rule.label, (counts.get(rule.label) ?? 0) + matches.length);
      total += matches.length;
    }
  }

  for (const rule of SINGLE_WORD_FILLERS) {
    const matches = fullText.match(rule.pattern);
    if (matches && matches.length > 0) {
      counts.set(rule.label, (counts.get(rule.label) ?? 0) + matches.length);
      total += matches.length;
    }
  }

  const fillerLikeMatches = fullText.match(FILLER_LIKE_PATTERN);
  if (fillerLikeMatches && fillerLikeMatches.length > 0) {
    counts.set('like (filler)', fillerLikeMatches.length);
    total += fillerLikeMatches.length;
  }

  const top = Array.from(counts.entries())
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.word.localeCompare(b.word)))
    .slice(0, 8);

  return { total, top };
}

function detectRepeatedPhrases(words: string[]): RepeatedPhrase[] {
  const lowered = words.map((w) => w.toLowerCase());
  const counts4 = new Map<string, number>();
  const counts3 = new Map<string, number>();
  const counts2 = new Map<string, number>();

  for (let i = 0; i < lowered.length; i += 1) {
    if (i + 3 < lowered.length) {
      const gram = [lowered[i]!, lowered[i + 1]!, lowered[i + 2]!, lowered[i + 3]!];
      const hasContent = gram.some((w) => w.length >= 3 && !STOP_WORDS.has(w));
      if (hasContent) {
        const phrase = gram.join(' ');
        counts4.set(phrase, (counts4.get(phrase) ?? 0) + 1);
      }
    }
    if (i + 2 < lowered.length) {
      const gram = [lowered[i]!, lowered[i + 1]!, lowered[i + 2]!];
      const hasContent = gram.some((w) => w.length >= 3 && !STOP_WORDS.has(w));
      if (hasContent) {
        const phrase = gram.join(' ');
        counts3.set(phrase, (counts3.get(phrase) ?? 0) + 1);
      }
    }
    if (i + 1 < lowered.length) {
      const gram = [lowered[i]!, lowered[i + 1]!];
      const nonStopCount = gram.filter((w) => w.length >= 3 && !STOP_WORDS.has(w)).length;
      if (nonStopCount >= 1 && !(STOP_WORDS.has(gram[0]!) && STOP_WORDS.has(gram[1]!))) {
        const phrase = gram.join(' ');
        counts2.set(phrase, (counts2.get(phrase) ?? 0) + 1);
      }
    }
  }

  const frequent4 = Array.from(counts4.entries())
    .filter(([, count]) => count >= 3)
    .map(([phrase, count]) => ({ phrase, count }));

  const frequent3 = Array.from(counts3.entries())
    .filter(([phrase, count]) => {
      if (count < 3) return false;
      return !frequent4.some((quad) => quad.phrase.includes(phrase) && quad.count >= count);
    })
    .map(([phrase, count]) => ({ phrase, count }));

  const longer = [...frequent4, ...frequent3];
  const frequent2 = Array.from(counts2.entries())
    .filter(([phrase, count]) => {
      if (count < 3) return false;
      return !longer.some((hi) => hi.phrase.includes(phrase) && hi.count >= count);
    })
    .map(([phrase, count]) => ({ phrase, count }));

  return [...frequent4, ...frequent3, ...frequent2]
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.phrase.length !== a.phrase.length) return b.phrase.length - a.phrase.length;
      return a.phrase.localeCompare(b.phrase);
    })
    .slice(0, 8);
}

function classifyTiming(timestampSeconds: number, bounds: SectionBounds): CtaTiming {
  if (timestampSeconds < bounds.hook[1]) return 'early_hook';
  if (timestampSeconds < bounds.intro[1]) return 'intro';
  if (timestampSeconds < bounds.outro[0]) return 'mid_body';
  return 'outro';
}

function detectCtaCues(segments: TranscriptSegment[], bounds: SectionBounds): CtaCue[] {
  const cues: CtaCue[] = [];
  const lastSeenByType = new Map<CtaType, number>();

  for (const seg of segments) {
    const text = seg.text.trim();
    if (!text) continue;
    for (const rule of CTA_RULES) {
      if (!rule.pattern.test(text)) continue;
      const prevTs = lastSeenByType.get(rule.type);
      if (prevTs !== undefined && Math.abs(seg.startSeconds - prevTs) < 10) {
        continue;
      }
      lastSeenByType.set(rule.type, seg.startSeconds);
      cues.push({
        type: rule.type,
        timing: classifyTiming(seg.startSeconds, bounds),
        timestampSeconds: Math.round(seg.startSeconds),
        excerpt: truncateText(text, 140),
      });
    }
  }

  return cues.slice(0, 20);
}

function buildPacingWindows(
  segments: TranscriptSegment[],
  durationSeconds: number,
  overallWpm: number,
  isShort: boolean,
): PacingWindow[] {
  if (durationSeconds <= 0 || segments.length === 0) return [];

  const windowSize = isShort || durationSeconds < 90 ? 15 : 60;
  const minTrailingSpan = isShort || durationSeconds < 90 ? 5 : 15;

  const ranges: Array<[number, number]> = [];
  let cursor = 0;
  while (cursor < durationSeconds) {
    const next = Math.min(durationSeconds, cursor + windowSize);
    const remaining = durationSeconds - next;
    if (remaining > 0 && remaining < minTrailingSpan) {
      ranges.push([cursor, durationSeconds]);
      break;
    }
    ranges.push([cursor, next]);
    cursor = next;
  }

  const rushedThreshold = isShort ? 220 : 200;

  return ranges.map(([start, end], idx) => {
    const isFinal = idx === ranges.length - 1;
    const apportioned = apportionSpan(segments, start, end, isFinal);
    const text = apportioned.text;
    const wordCount = apportioned.wordCount;
    const wpm = computeWpm(wordCount, Math.max(1, end - start));

    let flag: PacingFlag = 'normal';
    const relativeSlow = overallWpm >= 130 && wpm < overallWpm * 0.65 && wpm < 115;
    if (wpm < 105 || relativeSlow) {
      flag = 'slow_drag';
    } else if (wpm > rushedThreshold) {
      flag = 'rushed';
    }

    const windowObj: PacingWindow = {
      startSeconds: Math.round(start),
      endSeconds: Math.round(end),
      wordCount,
      wpm,
      flag,
    };

    if (flag !== 'normal' && text.length > 0) {
      windowObj.snippet = truncateText(text, 180);
    }

    return windowObj;
  });
}

/**
 * Analyze a timestamped video transcript for hook strength, pacing, filler density,
 * repeated phrases, CTA placement, and title-to-hook alignment.
 */
export const analyzeTranscript: AnalyzeTranscriptFn = (
  transcript: VideoTranscript,
  metadata: Pick<VideoMetadata, 'title' | 'durationSeconds' | 'isShort' | 'videoFormat'>,
): TranscriptDiagnostics => {
  const isShort = metadata.isShort || metadata.videoFormat === 'short';
  const warnings = [...transcript.warnings];
  const segments = [...transcript.segments].sort((a, b) => a.startSeconds - b.startSeconds);

  const inferredDuration =
    segments.length > 0
      ? Math.max(
          ...segments.map((s) => s.startSeconds + Math.max(0, s.durationSeconds)),
        )
      : 0;
  const durationSeconds =
    metadata.durationSeconds > 0
      ? Math.round(metadata.durationSeconds)
      : Math.round(inferredDuration);

  const fullText =
    transcript.fullText.trim() ||
    segments
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join(' ');

  if (!transcript.available || (!fullText && segments.length === 0)) {
    if (transcript.available) {
      warnings.push('Transcript was marked available but contained no text or segments.');
    }
    return {
      available: false,
      language: transcript.language || undefined,
      isAutoGenerated: transcript.isAutoGenerated,
      totalWordCount: 0,
      durationSeconds,
      overallWpm: 0,
      hookWpm: 0,
      sections: {
        hook: emptySection('hook'),
        intro: emptySection('intro'),
        body: emptySection('body'),
        outro: emptySection('outro'),
      },
      pacingWindows: [],
      flaggedDrags: [],
      hookAntiPatterns: [],
      titleHookOverlapScore: 0,
      titleKeywordsMatched: [],
      titleKeywordsMissed: extractSignificantKeywords(metadata.title),
      fillerWordCount: 0,
      fillerDensityPer100Words: 0,
      topFillerWords: [],
      repeatedPhrases: [],
      ctaCues: [],
      hookText: '',
      outroText: '',
      warnings,
    };
  }

  // Fallback when fullText exists without timestamped segments
  const effectiveSegments: TranscriptSegment[] =
    segments.length > 0
      ? segments
      : [
          {
            startSeconds: 0,
            durationSeconds: Math.max(1, durationSeconds),
            text: fullText,
          },
        ];

  if (segments.length === 0) {
    warnings.push(
      'Transcript lacks segment timestamps; section and pacing window metrics are approximate.',
    );
  }

  const allWords = tokenizeWords(fullText);
  const totalWordCount = allWords.length;
  const overallWpm = computeWpm(totalWordCount, Math.max(1, durationSeconds));

  const bounds = computeSectionBounds(Math.max(1, durationSeconds), isShort);

  const hookSection = buildSectionSummary(
    'hook',
    bounds.hook[0],
    bounds.hook[1],
    effectiveSegments,
    400,
    false,
  );
  const introSection = buildSectionSummary(
    'intro',
    bounds.intro[0],
    bounds.intro[1],
    effectiveSegments,
    320,
    false,
  );
  const bodySection = buildSectionSummary(
    'body',
    bounds.body[0],
    bounds.body[1],
    effectiveSegments,
    320,
    false,
  );
  const outroSection = buildSectionSummary(
    'outro',
    bounds.outro[0],
    bounds.outro[1],
    effectiveSegments,
    400,
    true,
  );

  // For long-form videos, evaluate the canonical 0-30s opening window for hook checks
  const hookWindowEnd = isShort ? bounds.hook[1] : Math.min(30, Math.max(1, durationSeconds));
  const canonicalHookSpan = apportionSpan(effectiveSegments, 0, hookWindowEnd, false);
  const canonicalHookSegments = canonicalHookSpan.matchingSegments;
  const outroSpan = apportionSpan(effectiveSegments, bounds.outro[0], bounds.outro[1], true);

  const hookFullText = canonicalHookSpan.text;
  const outroFullText = outroSpan.text;

  const hookWpm = hookSection.wpm;

  // Title-to-hook keyword overlap
  const titleKeywords = extractSignificantKeywords(metadata.title);
  const hookWordsLower = tokenizeWords(hookFullText.toLowerCase());
  const hookStems = new Set(hookWordsLower.map(stemLight));

  const titleKeywordsMatched: string[] = [];
  const titleKeywordsMissed: string[] = [];
  for (const kw of titleKeywords) {
    if (keywordMatchesText(kw, hookWordsLower, hookStems)) {
      titleKeywordsMatched.push(kw);
    } else {
      titleKeywordsMissed.push(kw);
    }
  }
  const titleHookOverlapScore =
    titleKeywords.length > 0 ? round2(titleKeywordsMatched.length / titleKeywords.length) : 1;

  // Hook anti-patterns
  const hookAntiPatterns: HookAntiPattern[] = [];

  const greetingSeg = canonicalHookSegments.find((s) => GENERIC_GREETING_PATTERN.test(s.text));
  if (greetingSeg) {
    hookAntiPatterns.push({
      pattern: 'generic_greeting',
      severity: 'high',
      evidence: `Generic channel greeting in opening: "${truncateText(greetingSeg.text, 140)}"`,
      timestampSeconds: Math.round(greetingSeg.startSeconds),
    });
  }

  const housekeepingSeg = canonicalHookSegments.find((s) => HOUSEKEEPING_PATTERN.test(s.text));
  if (housekeepingSeg) {
    hookAntiPatterns.push({
      pattern: 'housekeeping',
      severity: 'high',
      evidence: `Housekeeping/apology delays value in hook: "${truncateText(housekeepingSeg.text, 140)}"`,
      timestampSeconds: Math.round(housekeepingSeg.startSeconds),
    });
  }

  const earlySubSeg = canonicalHookSegments.find((s) => EARLY_SUBSCRIBE_BEG_PATTERN.test(s.text));
  if (earlySubSeg) {
    hookAntiPatterns.push({
      pattern: 'early_subscribe_beg',
      severity: 'high',
      evidence: `Early subscribe/like ask before earning retention: "${truncateText(earlySubSeg.text, 140)}"`,
      timestampSeconds: Math.round(earlySubSeg.startSeconds),
    });
  }

  const delayedSeg = canonicalHookSegments.find((s) => DELAYED_PAYOFF_PATTERN.test(s.text));
  const firstHalfHookEnd = Math.max(3, Math.round(hookWindowEnd / 2));
  const firstHalfHookText = canonicalHookSegments
    .filter((s) => s.startSeconds < firstHalfHookEnd)
    .map((s) => s.text)
    .join(' ');
  const firstHalfWords = tokenizeWords(firstHalfHookText.toLowerCase());
  const firstHalfStems = new Set(firstHalfWords.map(stemLight));
  const firstHalfTopicHits = titleKeywords.filter((kw) =>
    keywordMatchesText(kw, firstHalfWords, firstHalfStems),
  ).length;

  if (
    delayedSeg ||
    ((greetingSeg || housekeepingSeg) && titleKeywords.length >= 2 && firstHalfTopicHits === 0)
  ) {
    hookAntiPatterns.push({
      pattern: 'delayed_payoff',
      severity: 'high',
      evidence: delayedSeg
        ? `Explicitly defers payoff during hook: "${truncateText(delayedSeg.text, 140)}"`
        : `First ${firstHalfHookEnd}s spend time on greeting/housekeeping with zero mention of the title topic.`,
      timestampSeconds: delayedSeg ? Math.round(delayedSeg.startSeconds) : 0,
    });
  }

  if (titleKeywords.length >= 2 && titleHookOverlapScore < 0.35) {
    hookAntiPatterns.push({
      pattern: 'title_hook_mismatch',
      severity: titleHookOverlapScore === 0 ? 'high' : 'medium',
      evidence: `Only ${titleKeywordsMatched.length}/${titleKeywords.length} title keywords appear in the opening ${hookWindowEnd}s (missed: ${titleKeywordsMissed.slice(0, 5).join(', ')}).`,
      timestampSeconds: 0,
    });
  }

  if (hookWordsLower.length >= 12 && !STAKES_OR_CURIOSITY_PATTERN.test(hookFullText)) {
    hookAntiPatterns.push({
      pattern: 'missing_stakes_or_curiosity',
      severity: 'medium',
      evidence: `Opening ${hookWindowEnd}s lack a clear curiosity question, tension, or concrete stakes cue.`,
      timestampSeconds: 0,
    });
  }

  // Pacing windows
  const pacingWindows = buildPacingWindows(
    effectiveSegments,
    Math.max(1, durationSeconds),
    overallWpm,
    isShort,
  );
  const flaggedDrags = pacingWindows.filter((w) => w.flag === 'slow_drag');

  // Fillers & repeated phrases
  const fillers = detectFillerWords(fullText);
  const fillerDensityPer100Words =
    totalWordCount > 0 ? round1((fillers.total / totalWordCount) * 100) : 0;
  const repeatedPhrases = detectRepeatedPhrases(allWords);

  // CTAs
  const ctaCues = detectCtaCues(effectiveSegments, bounds);

  return {
    available: true,
    language: transcript.language || undefined,
    isAutoGenerated: transcript.isAutoGenerated,
    totalWordCount,
    durationSeconds,
    overallWpm,
    hookWpm,
    sections: {
      hook: hookSection,
      intro: introSection,
      body: bodySection,
      outro: outroSection,
    },
    pacingWindows,
    flaggedDrags,
    hookAntiPatterns,
    titleHookOverlapScore,
    titleKeywordsMatched,
    titleKeywordsMissed,
    fillerWordCount: fillers.total,
    fillerDensityPer100Words,
    topFillerWords: fillers.top,
    repeatedPhrases,
    ctaCues,
    hookText: truncateText(hookFullText, 700),
    outroText: truncateText(outroFullText, 600),
    warnings,
  };
};
