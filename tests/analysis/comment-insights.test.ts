import { describe, expect, it } from 'vitest';
import { analyzeComments } from '../../src/analysis/index.js';
import type { VideoCommentsResult } from '../../src/types.js';

describe('analyzeComments', () => {
  it('categorizes questions, critiques, praise, timestamp callouts, friction themes, and follow-up ideas', () => {
    const input: VideoCommentsResult = {
      videoId: 'TestVid0001',
      totalFetched: 6,
      order: 'relevance',
      available: true,
      warnings: [],
      comments: [
        {
          commentId: 'c1',
          author: 'AudioFan',
          text: 'Audio is super quiet and echoey around 1:45 — please fix your mic levels.',
          likeCount: 55,
          replyCount: 4,
          publishedAt: '2026-12-20T10:00:00Z',
        },
        {
          commentId: 'c2',
          author: 'DevMaya',
          text: 'Actual tutorial starts at 2:15, intro was way too slow and rambling.',
          likeCount: 70,
          replyCount: 7,
          publishedAt: '2026-12-20T11:00:00Z',
        },
        {
          commentId: 'c3',
          author: 'CuriousDev',
          text: 'How do you run this workflow on a private enterprise repo without leaking secrets?',
          likeCount: 92,
          replyCount: 10,
          publishedAt: '2026-12-20T12:00:00Z',
        },
        {
          commentId: 'c4',
          author: 'HappySub',
          text: 'The breakdown at 1:02:10 was crystal clear and saved me hours, instant sub!',
          likeCount: 40,
          replyCount: 2,
          publishedAt: '2026-12-20T13:00:00Z',
        },
        {
          commentId: 'c5',
          author: 'SkepticalViewer',
          text: 'Honestly this was not helpful and felt misleading compared to what the title promised.',
          likeCount: 30,
          replyCount: 1,
          publishedAt: '2026-12-20T14:00:00Z',
        },
        {
          commentId: 'c6',
          author: 'MorningViewer',
          text: 'Watched at 10:30am! Can you make a follow-up video covering CI/CD flaky tests?',
          likeCount: 25,
          replyCount: 0,
          publishedAt: '2026-12-20T15:00:00Z',
        },
      ],
    };

    const insights = analyzeComments(input);

    expect(insights.available).toBe(true);
    expect(insights.totalAnalyzed).toBe(6);

    // Questions sorted by likes desc
    expect(insights.questions.map((q) => q.commentId)).toEqual(['c3', 'c6']);
    expect(insights.followUpVideoIdeas.length).toBe(2);
    expect(insights.followUpVideoIdeas[0]).toContain('private enterprise repo');

    // Critiques
    expect(insights.critiques.map((c) => c.commentId)).toEqual(['c2', 'c1', 'c5']);

    // Praise excludes negated "not helpful"
    expect(insights.praise.map((p) => p.commentId)).toEqual(['c4']);

    // Timestamps: 1:45 (105s), 2:15 (135s), 1:02:10 (3730s); ignores 10:30am
    expect(insights.timestampCallouts.map((t) => t.timestampSeconds)).toEqual([
      105, 135, 3730,
    ]);
    expect(insights.timestampCallouts[2]?.timestampText).toBe('1:02:10');

    // Friction themes
    const themes = insights.frictionThemes.map((t) => t.theme);
    expect(themes).toContain('Audio / Microphone Quality');
    expect(themes).toContain('Slow Pacing / Long Intro');
    expect(themes).toContain('Title / Expectation Mismatch');
  });

  it('handles empty and unavailable comment results gracefully', () => {
    const empty = analyzeComments({
      videoId: 'Empty000001',
      totalFetched: 0,
      order: 'relevance',
      available: true,
      comments: [],
      warnings: [],
    });
    expect(empty.available).toBe(true);
    expect(empty.totalAnalyzed).toBe(0);
    expect(empty.questions).toEqual([]);
    expect(empty.warnings.length).toBeGreaterThan(0);

    const unavailable = analyzeComments({
      videoId: 'Unavail0001',
      totalFetched: 0,
      order: 'relevance',
      available: false,
      comments: [],
      warnings: ['Set YOUTUBE_API_KEY to fetch comments.'],
    });
    expect(unavailable.available).toBe(false);
    expect(unavailable.totalAnalyzed).toBe(0);
    expect(unavailable.warnings).toContain('Set YOUTUBE_API_KEY to fetch comments.');
  });
});
