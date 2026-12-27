import { describe, expect, it } from 'vitest';
import {
  classifyVideoFormat,
  extractChaptersFromDescription,
  extractHashtags,
  extractVideoIdOrThrow,
  parseIso8601Duration,
  parseYouTubeInput,
  resolveContentTypeFilter,
  toLongFormPlaylistId,
  toShortsPlaylistId,
  toUploadsPlaylistId,
} from '../../src/youtube/url-parser.js';
import { YouTubeClientError } from '../../src/youtube/errors.js';

describe('parseYouTubeInput', () => {
  it('parses bare @handle and handle URLs including tab suffixes', () => {
    expect(parseYouTubeInput('@devcraft-studio')).toEqual({
      raw: '@devcraft-studio',
      kind: 'handle',
      handle: '@devcraft-studio',
    });

    expect(parseYouTubeInput('https://www.youtube.com/@shipfast-labs')).toEqual({
      raw: 'https://www.youtube.com/@shipfast-labs',
      kind: 'handle',
      handle: '@shipfast-labs',
    });

    expect(parseYouTubeInput('https://www.youtube.com/@devcraft-studio/shorts')).toEqual({
      raw: 'https://www.youtube.com/@devcraft-studio/shorts',
      kind: 'handle',
      handle: '@devcraft-studio',
    });

    expect(parseYouTubeInput('youtube.com/@MrBeast/videos')).toEqual({
      raw: 'youtube.com/@MrBeast/videos',
      kind: 'handle',
      handle: '@MrBeast',
    });
  });

  it('parses bare channel IDs and /channel/ URLs', () => {
    expect(parseYouTubeInput('UCDevCraftStudioDemo0001')).toEqual({
      raw: 'UCDevCraftStudioDemo0001',
      kind: 'channel_id',
      channelId: 'UCDevCraftStudioDemo0001',
    });

    expect(parseYouTubeInput('UC_SELF_DEMO_001')).toEqual({
      raw: 'UC_SELF_DEMO_001',
      kind: 'channel_id',
      channelId: 'UC_SELF_DEMO_001',
    });

    expect(parseYouTubeInput('https://www.youtube.com/channel/UCDevCraftStudioDemo0001')).toEqual({
      raw: 'https://www.youtube.com/channel/UCDevCraftStudioDemo0001',
      kind: 'channel_url',
      channelId: 'UCDevCraftStudioDemo0001',
    });

    expect(parseYouTubeInput('/channel/UCShipFastLabsDemo000002/videos')).toEqual({
      raw: '/channel/UCShipFastLabsDemo000002/videos',
      kind: 'channel_url',
      channelId: 'UCShipFastLabsDemo000002',
    });
  });

  it('parses /c/ and /user/ custom channel URLs', () => {
    expect(parseYouTubeInput('https://www.youtube.com/c/DevCraftStudio')).toEqual({
      raw: 'https://www.youtube.com/c/DevCraftStudio',
      kind: 'custom_url',
      customName: 'DevCraftStudio',
    });

    expect(parseYouTubeInput('https://www.youtube.com/user/GoogleDevelopers')).toEqual({
      raw: 'https://www.youtube.com/user/GoogleDevelopers',
      kind: 'custom_url',
      customName: 'GoogleDevelopers',
    });
  });

  it('parses watch, youtu.be, shorts, embed, live, and bare 11-char video IDs', () => {
    expect(parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s')).toEqual({
      raw: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
      kind: 'video_url',
      videoId: 'dQw4w9WgXcQ',
    });

    expect(parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ?si=share123')).toEqual({
      raw: 'https://youtu.be/dQw4w9WgXcQ?si=share123',
      kind: 'video_url',
      videoId: 'dQw4w9WgXcQ',
    });

    expect(parseYouTubeInput('https://www.youtube.com/shorts/SelfShrt001?feature=share')).toEqual({
      raw: 'https://www.youtube.com/shorts/SelfShrt001?feature=share',
      kind: 'shorts_url',
      videoId: 'SelfShrt001',
    });

    expect(parseYouTubeInput('https://www.youtube.com/embed/SelfVid0001')).toEqual({
      raw: 'https://www.youtube.com/embed/SelfVid0001',
      kind: 'video_url',
      videoId: 'SelfVid0001',
    });

    expect(parseYouTubeInput('https://m.youtube.com/live/CompVid0001')).toEqual({
      raw: 'https://m.youtube.com/live/CompVid0001',
      kind: 'video_url',
      videoId: 'CompVid0001',
    });

    expect(parseYouTubeInput('dQw4w9WgXcQ')).toEqual({
      raw: 'dQw4w9WgXcQ',
      kind: 'video_id',
      videoId: 'dQw4w9WgXcQ',
    });
  });

  it('rejects empty, non-YouTube, or malformed inputs with INVALID_INPUT', () => {
    const invalidCases = [
      '',
      '   ',
      '@',
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch',
      'https://www.youtube.com/shorts/',
      'https://www.youtube.com/channel/bad',
      'https://youtu.be/',
      'not a valid youtube input',
    ];

    for (const bad of invalidCases) {
      expect(() => parseYouTubeInput(bad)).toThrowError(YouTubeClientError);
      try {
        parseYouTubeInput(bad);
      } catch (err) {
        expect(err).toBeInstanceOf(YouTubeClientError);
        expect((err as YouTubeClientError).code).toBe('INVALID_INPUT');
      }
    }
  });

  it('extractVideoIdOrThrow rejects channel inputs', () => {
    expect(extractVideoIdOrThrow('https://www.youtube.com/shorts/SelfShrt001')).toEqual({
      videoId: 'SelfShrt001',
      isShortsUrl: true,
    });
    expect(() => extractVideoIdOrThrow('@devcraft-studio')).toThrowError(YouTubeClientError);
  });
});

describe('parseIso8601Duration', () => {
  it('parses standard YouTube ISO-8601 durations accurately', () => {
    expect(parseIso8601Duration('PT45S')).toBe(45);
    expect(parseIso8601Duration('PT1M')).toBe(60);
    expect(parseIso8601Duration('PT15M33S')).toBe(933);
    expect(parseIso8601Duration('PT1H2M3S')).toBe(3723);
    expect(parseIso8601Duration('P1DT2H3M4S')).toBe(93784);
    expect(parseIso8601Duration('PT0S')).toBe(0);
    expect(parseIso8601Duration('P0D')).toBe(0);
    expect(parseIso8601Duration('')).toBe(0);
    expect(parseIso8601Duration('invalid')).toBe(0);
  });
});

describe('extractChaptersFromDescription & extractHashtags', () => {
  it('extracts sorted chapters and ignores out-of-range timestamps', () => {
    const description = [
      'Check out my workflow!',
      '0:00 Hook & Intro',
      '02:15 - Workflow 1',
      '[10:30] Deep Dive',
      '25:00 Past End',
    ].join('\n');

    expect(extractChaptersFromDescription(description, 900)).toEqual([
      { title: 'Hook & Intro', startSeconds: 0 },
      { title: 'Workflow 1', startSeconds: 135 },
      { title: 'Deep Dive', startSeconds: 630 },
    ]);
  });

  it('returns empty chapters when fewer than 2 timestamps exist', () => {
    expect(extractChaptersFromDescription('0:00 Only one timestamp')).toEqual([]);
  });

  it('extracts deduplicated lowercase #hashtags', () => {
    expect(extractHashtags('Fast tip #Shorts #TypeScript #shorts #dev_tips')).toEqual([
      '#shorts',
      '#typescript',
      '#dev_tips',
    ]);
  });
});

describe('Shorts classification & playlist helpers', () => {
  it('derives UU, UUSH, and UULF playlists from UC channel IDs', () => {
    expect(toUploadsPlaylistId('UCDevCraftStudioDemo0001')).toBe('UUDevCraftStudioDemo0001');
    expect(toShortsPlaylistId('UCDevCraftStudioDemo0001')).toBe('UUSHDevCraftStudioDemo0001');
    expect(toLongFormPlaylistId('UCDevCraftStudioDemo0001')).toBe('UULFDevCraftStudioDemo0001');
    expect(toShortsPlaylistId('invalid')).toBeNull();
  });

  it('resolves ContentTypeFilter with legacy includeShorts compatibility', () => {
    expect(resolveContentTypeFilter()).toBe('all');
    expect(resolveContentTypeFilter({ includeShorts: false })).toBe('long_form');
    expect(resolveContentTypeFilter({ contentType: 'shorts', includeShorts: false })).toBe('shorts');
  });

  it('applies official Oct 15, 2024 YouTube Shorts rules accurately', () => {
    // /shorts/ URL is definitive Short
    expect(
      classifyVideoFormat({ durationSeconds: 95, isShortsUrl: true }),
    ).toMatchObject({
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'shorts_url',
      definitive: true,
    });

    // Vertical <= 180s uploaded on/after Oct 15, 2024 => Short
    expect(
      classifyVideoFormat({
        durationSeconds: 145,
        publishedAt: '2025-03-01T00:00:00Z',
        width: 1080,
        height: 1920,
      }),
    ).toMatchObject({
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'vertical_or_square_lte_180s',
      definitive: true,
    });

    // Square 1:1 <= 180s uploaded on/after Oct 15, 2024 => Short
    expect(
      classifyVideoFormat({
        durationSeconds: 110,
        publishedAt: '2025-06-15T00:00:00Z',
        width: 1080,
        height: 1080,
      }),
    ).toMatchObject({
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'vertical_or_square_lte_180s',
      definitive: true,
    });

    // Pre-cutoff 90s vertical video remains long-form
    expect(
      classifyVideoFormat({
        durationSeconds: 90,
        publishedAt: '2024-05-01T00:00:00Z',
        width: 1080,
        height: 1920,
      }),
    ).toMatchObject({
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'pre_oct2024_over_60s',
      definitive: true,
    });

    // 16:9 landscape 90s or 45s video is NEVER classified as a Short
    expect(
      classifyVideoFormat({
        durationSeconds: 90,
        publishedAt: '2026-01-10T00:00:00Z',
        width: 1920,
        height: 1080,
      }),
    ).toMatchObject({
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'landscape_aspect_ratio',
      definitive: true,
    });

    expect(
      classifyVideoFormat({
        durationSeconds: 45,
        width: 1920,
        height: 1080,
      }),
    ).toMatchObject({
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'landscape_aspect_ratio',
    });

    // Video over 180s is always long_form
    expect(
      classifyVideoFormat({
        durationSeconds: 185,
        width: 1080,
        height: 1920,
      }),
    ).toMatchObject({
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'duration_over_180s',
    });

    // HEAD probe overrides ambiguous heuristics
    expect(
      classifyVideoFormat({
        durationSeconds: 120,
        headProbeResult: 'short',
      }),
    ).toMatchObject({
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'shorts_head_200',
      definitive: true,
    });

    expect(
      classifyVideoFormat({
        durationSeconds: 45,
        headProbeResult: 'long_form',
      }),
    ).toMatchObject({
      videoFormat: 'long_form',
      isShort: false,
      shortsDetectionReason: 'shorts_head_redirect',
      definitive: true,
    });
  });
});
