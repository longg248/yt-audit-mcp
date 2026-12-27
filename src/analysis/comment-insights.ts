import type {
  AnalyzeCommentsFn,
  CategorizedComment,
  CommentInsights,
  CommentTheme,
  TimestampCallout,
  VideoComment,
  VideoCommentsResult,
} from '../types.js';

interface FrictionThemeRule {
  theme: string;
  patterns: RegExp[];
}

const FRICTION_THEME_RULES: FrictionThemeRule[] = [
  {
    theme: 'Audio / Microphone Quality',
    patterns: [
      /\b(audio|mic|microphone|sound)\b.{0,30}\b(quiet|low|echo|echoey|muffled|bad|rough|static|hiss|hum|clipping|distort|hard to hear|reverb)\b/i,
      /\b(quiet|low|echoey|muffled|static|hiss|hum|clipping)\b.{0,25}\b(audio|mic|microphone|voice|sound)\b/i,
      /\b(music|bgm|background music)\b.{0,25}\b(too loud|loud|drown|overpower)\b/i,
      /\bhard to hear\b/i,
      /\bturn up (?:the |your )?(?:mic|volume|audio)\b/i,
    ],
  },
  {
    theme: 'Slow Pacing / Long Intro',
    patterns: [
      /\b(too slow|drags?|dragging|ramble|rambling|fluff|filler|wasted time|get to the point)\b/i,
      /\b(intro|opening|beginning)\b.{0,25}\b(too long|slow|drag|boring|skip|wasted)\b/i,
      /\bskip(?:ped)?\s+to\s+\d{1,2}:\d{2}\b/i,
      /\bactual (?:content|tutorial|video) starts at\b/i,
      /\b(too fast|rushed|slow down)\b/i,
    ],
  },
  {
    theme: 'Missing Details / Unclear Explanation',
    patterns: [
      /\b(confus(?:ing|ed)|unclear|lost me|glossed over|skipped over|didn['’]t explain|did not explain|didn['’]t show|did not show|missing|incomplete|too vague)\b/i,
      /\b(wish you (?:had )?(?:shown|explained|covered)|would have loved to see|left out)\b/i,
      /\b(doesn['’]t work|didn['’]t work|threw an error|getting an error|broken)\b/i,
    ],
  },
  {
    theme: 'Title / Expectation Mismatch',
    patterns: [
      /\b(clickbait|misleading|bait and switch)\b/i,
      /\b(title|thumbnail)\b.{0,30}\b(said|says|promised|misleading|doesn['’]t match|unrelated|different)\b/i,
      /\b(thought this (?:was|would be)|expected (?:more|to see)|barely (?:covered|mentioned|touched))\b/i,
    ],
  },
  {
    theme: 'Visuals / Text Readability',
    patterns: [
      /\b(font|text|code|screen)\b.{0,25}\b(too small|tiny|blurry|unreadable|hard to (?:read|see)|cut off)\b/i,
      /\b(zoom in|can['’]t read|cannot read|hard to see)\b/i,
      /\b(lighting|too dark|out of focus|blurry)\b/i,
    ],
  },
  {
    theme: 'CTA / Sponsor Fatigue',
    patterns: [
      /\b(subscribe begging|begging for (?:likes|subs|subscribers)|too many ads|sponsor (?:too long|dragged))\b/i,
    ],
  },
];

const GENERAL_CRITIQUE_PATTERNS: RegExp[] = [
  /\b(only complaint|my only (?:issue|critique|nitpick)|constructive criticism|one criticism|please fix|next time (?:please|maybe|try)|would be (?:much )?better if)\b/i,
  /\b(felt (?:rushed|slow|repetitive|unprepared|clickbaity)|disappointed|underwhelming)\b/i,
];

const QUESTION_PATTERNS: RegExp[] = [
  /\?/,
  /^\s*(?:how|what|why|when|where|which|who|can|could|would|does|do|is|are|should|will)\b.{8,}/i,
  /\b(can you (?:make|do|cover|explain|show)|could you (?:make|do|cover|explain|show)|would you (?:make|cover|recommend)|any chance (?:you|of)|how do (?:i|you)|what about|does this work with)\b/i,
];

const PRAISE_PATTERNS: RegExp[] = [
  /\b(great video|awesome video|amazing video|love this|loved this|super helpful|really helpful|so helpful|insanely helpful|saved me|best explanation|well explained|super clear|crystal clear|finally someone|underrated|instant sub|subscribed|nailed it|clean breakdown|thank you so much|thanks for (?:making|sharing|this)|gold|banger|10\/10)\b/i,
];

const PRAISE_NEGATION_PATTERN =
  /\b(not|wasn['’]t|isn['’]t|hardly|barely|never)\s+(?:that\s+|very\s+|super\s+|really\s+)?(great|helpful|clear|good|amazing|awesome)\b/i;

const TIMESTAMP_PATTERN =
  /(?<!\d)(?:(\d{1,2}):([0-5]\d):([0-5]\d)|(\d{1,2}):([0-5]\d))(?!\d|\s?(?:am|pm)\b)/gi;

function toCategorizedComment(comment: VideoComment): CategorizedComment {
  return {
    commentId: comment.commentId,
    author: comment.author,
    text: comment.text.trim(),
    likeCount: comment.likeCount,
    replyCount: comment.replyCount,
    publishedAt: comment.publishedAt,
  };
}

function truncateExcerpt(text: string, maxLength = 160): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function extractTimestamps(text: string): Array<{ timestampText: string; timestampSeconds: number }> {
  const matches: Array<{ timestampText: string; timestampSeconds: number }> = [];
  const seen = new Set<number>();

  for (const match of text.matchAll(TIMESTAMP_PATTERN)) {
    const raw = match[0];
    let seconds: number;
    if (match[1] !== undefined && match[2] !== undefined && match[3] !== undefined) {
      const hours = Number.parseInt(match[1], 10);
      const minutes = Number.parseInt(match[2], 10);
      const secs = Number.parseInt(match[3], 10);
      if (hours > 24) continue;
      seconds = hours * 3600 + minutes * 60 + secs;
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const minutes = Number.parseInt(match[4], 10);
      const secs = Number.parseInt(match[5], 10);
      if (minutes > 180) continue;
      seconds = minutes * 60 + secs;
    } else {
      continue;
    }

    if (!seen.has(seconds)) {
      seen.add(seconds);
      matches.push({ timestampText: raw, timestampSeconds: seconds });
    }
  }

  return matches;
}

function isQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 6) return false;
  return QUESTION_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function matchFrictionThemes(text: string): string[] {
  const matched: string[] = [];
  for (const rule of FRICTION_THEME_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      matched.push(rule.theme);
    }
  }
  return matched;
}

function isCritique(text: string, matchedThemes: string[]): boolean {
  if (matchedThemes.length > 0) return true;
  return GENERAL_CRITIQUE_PATTERNS.some((pattern) => pattern.test(text));
}

function isPraise(text: string): boolean {
  if (PRAISE_NEGATION_PATTERN.test(text)) return false;
  return PRAISE_PATTERNS.some((pattern) => pattern.test(text));
}

function extractFollowUpIdea(text: string): string | null {
  const cleaned = text
    .replace(/\s+/g, ' ')
    .replace(/^(?:hey|hi|hello|yo|great video[!,.]?|awesome video[!,.]?|thanks[!,.]?|thank you[!,.]?|quick question[:,]?)\s+/i, '')
    .trim();

  // Pull the first question sentence when multiple sentences exist
  const questionMatch = cleaned.match(/[^.!?\n]*\?/);
  const candidate = (questionMatch ? questionMatch[0] : cleaned)
    .replace(/^(?:also|btw|by the way|quick question|question|curious|wondering)[,: -]*/i, '')
    .trim();

  if (candidate.length < 14) {
    return null;
  }

  return truncateExcerpt(candidate, 140);
}

function sortByEngagementDesc(a: CategorizedComment, b: CategorizedComment): number {
  if (b.likeCount !== a.likeCount) return b.likeCount - a.likeCount;
  if (b.replyCount !== a.replyCount) return b.replyCount - a.replyCount;
  return a.commentId.localeCompare(b.commentId);
}

/**
 * Categorize YouTube comments into questions, critiques, praise, timestamp callouts,
 * recurring friction themes, and candidate follow-up video ideas.
 */
export const analyzeComments: AnalyzeCommentsFn = (
  commentsResult: VideoCommentsResult,
): CommentInsights => {
  const warnings = [...commentsResult.warnings];

  if (!commentsResult.available || commentsResult.comments.length === 0) {
    if (commentsResult.available && commentsResult.comments.length === 0) {
      warnings.push('No comments available to analyze for this video.');
    }
    return {
      available: commentsResult.available,
      totalAnalyzed: 0,
      questions: [],
      critiques: [],
      praise: [],
      timestampCallouts: [],
      frictionThemes: [],
      followUpVideoIdeas: [],
      warnings,
    };
  }

  const questions: CategorizedComment[] = [];
  const critiques: CategorizedComment[] = [];
  const praise: CategorizedComment[] = [];
  const timestampCallouts: TimestampCallout[] = [];
  const themeBuckets = new Map<string, { count: number; samples: string[] }>();

  for (const rawComment of commentsResult.comments) {
    const text = rawComment.text.trim();
    if (!text) continue;

    const categorized = toCategorizedComment(rawComment);
    const matchedThemes = matchFrictionThemes(text);

    if (isQuestion(text)) {
      questions.push(categorized);
    }

    if (isCritique(text, matchedThemes)) {
      critiques.push(categorized);
      for (const theme of matchedThemes) {
        const bucket = themeBuckets.get(theme) ?? { count: 0, samples: [] };
        bucket.count += 1;
        if (bucket.samples.length < 3) {
          bucket.samples.push(truncateExcerpt(text, 160));
        }
        themeBuckets.set(theme, bucket);
      }
    }

    if (isPraise(text)) {
      praise.push(categorized);
    }

    const timestamps = extractTimestamps(text);
    for (const ts of timestamps) {
      timestampCallouts.push({
        timestampText: ts.timestampText,
        timestampSeconds: ts.timestampSeconds,
        comment: categorized,
      });
    }
  }

  questions.sort(sortByEngagementDesc);
  critiques.sort(sortByEngagementDesc);
  praise.sort(sortByEngagementDesc);
  timestampCallouts.sort((a, b) => {
    if (a.timestampSeconds !== b.timestampSeconds) {
      return a.timestampSeconds - b.timestampSeconds;
    }
    return sortByEngagementDesc(a.comment, b.comment);
  });

  const frictionThemes: CommentTheme[] = Array.from(themeBuckets.entries())
    .map(([theme, data]) => ({
      theme,
      count: data.count,
      sampleExcerpts: data.samples,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.theme.localeCompare(b.theme);
    });

  const followUpVideoIdeas: string[] = [];
  const seenIdeaKeys = new Set<string>();

  for (const q of questions) {
    const idea = extractFollowUpIdea(q.text);
    if (!idea) continue;
    const key = idea.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (key.length < 10 || seenIdeaKeys.has(key)) continue;
    seenIdeaKeys.add(key);
    followUpVideoIdeas.push(idea);
    if (followUpVideoIdeas.length >= 8) break;
  }

  return {
    available: true,
    totalAnalyzed: commentsResult.comments.length,
    questions: questions.slice(0, 25),
    critiques: critiques.slice(0, 25),
    praise: praise.slice(0, 25),
    timestampCallouts: timestampCallouts.slice(0, 25),
    frictionThemes,
    followUpVideoIdeas,
    warnings,
  };
};
