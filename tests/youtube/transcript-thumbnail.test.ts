import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  type HttpRequestContext,
  YouTubeClientError,
} from '../../src/youtube/errors.js';
import {
  detectImageDimensions,
  fetchVideoThumbnail,
  TINY_FALLBACK_PNG_BASE64,
} from '../../src/youtube/thumbnail.js';
import {
  fetchTranscriptFromPlayerResponse,
  parseTranscriptJson3,
  parseTranscriptXml,
  selectBestCaptionTrack,
} from '../../src/youtube/transcript.js';

function makeCtx(fetchFn: typeof fetch): HttpRequestContext {
  return {
    fetchFn,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    userAgent: DEFAULT_USER_AGENT,
  };
}

describe('transcript XML & JSON3 parsers', () => {
  it('parses standard timedtext XML and decodes HTML entities', () => {
    const xml = `
      <transcript>
        <text start="0.25" dur="3.5">Don&#39;t use &quot;any&quot; &amp; fix it &#x1F525;</text>
        <text start="4.0">Second line <i>with tags</i></text>
        <text start="7.5" dur="2.0">   </text>
        <text start="8.0" dur="2.5">Final segment</text>
      </transcript>
    `;

    const segments = parseTranscriptXml(xml);
    expect(segments).toEqual([
      { startSeconds: 0.25, durationSeconds: 3.5, text: 'Don\'t use "any" & fix it 🔥' },
      { startSeconds: 4, durationSeconds: 4, text: 'Second line with tags' },
      { startSeconds: 8, durationSeconds: 2.5, text: 'Final segment' },
    ]);
  });

  it('parses srv3 XML (<p t d><s>...</s></p>) payloads', () => {
    const srv3 = `
      <timedtext><body>
        <p t="500" d="2500"><s>Stop</s><s> scrolling!</s></p>
        <p t="3200" d="1800">Here&#39;s the trick.</p>
      </body></timedtext>
    `;

    expect(parseTranscriptXml(srv3)).toEqual([
      { startSeconds: 0.5, durationSeconds: 2.5, text: 'Stop scrolling!' },
      { startSeconds: 3.2, durationSeconds: 1.8, text: "Here's the trick." },
    ]);
  });

  it('parses JSON3 caption events and skips newline-only entries', () => {
    const json3 = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 2400, segs: [{ utf8: 'This one bug ' }, { utf8: 'cost $10k.' }] },
        { tStartMs: 2400, dDurationMs: 100, segs: [{ utf8: '\n' }] },
        { tStartMs: 2600, dDurationMs: 3100, segs: [{ utf8: 'Here is how we caught it.' }] },
      ],
    });

    expect(parseTranscriptJson3(json3)).toEqual([
      { startSeconds: 0, durationSeconds: 2.4, text: 'This one bug cost $10k.' },
      { startSeconds: 2.6, durationSeconds: 3.1, text: 'Here is how we caught it.' },
    ]);
  });
});

describe('selectBestCaptionTrack & fetchTranscriptFromPlayerResponse', () => {
  const tracks = [
    { baseUrl: 'https://example.test/es-asr', languageCode: 'es', kind: 'asr' },
    { baseUrl: 'https://example.test/en-asr', languageCode: 'en', kind: 'asr' },
    { baseUrl: 'https://example.test/en-us-manual', languageCode: 'en-US' },
    { baseUrl: 'https://example.test/fr-manual', languageCode: 'fr' },
  ];

  it('prefers manual captions over auto-generated in requested language and falls back to English', () => {
    expect(selectBestCaptionTrack(tracks, 'en')?.baseUrl).toBe(
      'https://example.test/en-us-manual',
    );
    expect(selectBestCaptionTrack(tracks, 'fr')?.baseUrl).toBe('https://example.test/fr-manual');
    expect(selectBestCaptionTrack(tracks, 'es')?.baseUrl).toBe('https://example.test/es-asr');
    // Unavailable requested language falls back to manual English
    expect(selectBestCaptionTrack(tracks, 'ja')?.baseUrl).toBe(
      'https://example.test/en-us-manual',
    );
  });

  it('degrades gracefully when captions are missing or video is unplayable', async () => {
    const ctx = makeCtx(vi.fn() as unknown as typeof fetch);

    const noCaptions = await fetchTranscriptFromPlayerResponse(ctx, 'VidNoCaps01', {
      playabilityStatus: { status: 'OK' },
    });
    expect(noCaptions.available).toBe(false);
    expect(noCaptions.warnings[0]).toMatch(/No caption tracks/i);

    const privateVideo = await fetchTranscriptFromPlayerResponse(ctx, 'VidPriv0001', {
      playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'This video is private' },
    });
    expect(privateVideo.available).toBe(false);
    expect(privateVideo.warnings[0]).toMatch(/private/i);
  });

  it('falls back to fmt=json3 when primary caption URL returns empty text', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('fmt=json3')) {
        return new Response(
          JSON.stringify({
            events: [{ tStartMs: 100, dDurationMs: 2000, segs: [{ utf8: 'Recovered JSON3 hook.' }] }],
          }),
          { status: 200 },
        );
      }
      return new Response('', { status: 200 });
    });

    const result = await fetchTranscriptFromPlayerResponse(
      makeCtx(fetchMock as unknown as typeof fetch),
      'VidFallback1',
      {
        playabilityStatus: { status: 'OK' },
        captions: {
          playerCaptionsTracklistRenderer: {
            captionTracks: [
              { baseUrl: 'https://www.youtube.com/api/timedtext?v=VidFallback1', languageCode: 'en' },
            ],
          },
        },
      },
      { language: 'de' },
    );

    expect(result.available).toBe(true);
    expect(result.language).toBe('en');
    expect(result.fullText).toBe('Recovered JSON3 hook.');
    expect(result.warnings.some((w) => w.includes('fell back to "en"'))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('fetchVideoThumbnail', () => {
  const pngBytes = Buffer.from(TINY_FALLBACK_PNG_BASE64, 'base64');

  it('detects PNG dimensions from binary header', () => {
    expect(detectImageDimensions(pngBytes)).toEqual({ width: 1, height: 1 });
  });

  it('downloads maxresdefault when available with no fallback warnings', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('/maxresdefault.jpg');
      return new Response(pngBytes, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    });

    const result = await fetchVideoThumbnail(
      makeCtx(fetchMock as unknown as typeof fetch),
      'SelfVid0001',
    );

    expect(result.quality).toBe('maxres');
    expect(result.mimeType).toBe('image/png');
    expect(result.base64Data).toBe(TINY_FALLBACK_PNG_BASE64);
    expect(result.width).toBe(1);
    expect(result.height).toBe(1);
    expect(result.warnings).toEqual([]);
  });

  it('falls back from maxresdefault (404) and sddefault (404) to hqdefault (200)', async () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x01, 0x68, 0x01, 0xe0, 0xff, 0xd9]);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('hqdefault.jpg')) {
        return new Response(jpegBytes, {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    const result = await fetchVideoThumbnail(
      makeCtx(fetchMock as unknown as typeof fetch),
      'SelfShrt001',
    );

    expect(result.quality).toBe('hq');
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.width).toBe(480);
    expect(result.height).toBe(360);
    expect(result.warnings[0]).toMatch(/fell back to hqdefault\.jpg/i);
  });

  it('throws NOT_FOUND when every thumbnail candidate fails', async () => {
    const fetchMock = vi.fn(async () => new Response('Not Found', { status: 404 }));

    await expect(
      fetchVideoThumbnail(makeCtx(fetchMock as unknown as typeof fetch), 'MissingVid1'),
    ).rejects.toThrowError(YouTubeClientError);
  });
});
