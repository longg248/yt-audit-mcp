import { describe, expect, it, vi } from 'vitest';
import { createYouTubeClient, YouTubeClientError } from '../../src/youtube/index.js';
import { TINY_FALLBACK_PNG_BASE64 } from '../../src/youtube/thumbnail.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('ApiYouTubeClient (YouTube Data API v3 mode)', () => {
  const sampleChannelItem = {
    id: 'UCDevCraftStudioDemo0001',
    snippet: {
      title: 'DevCraft Studio',
      description: 'TypeScript and AI coding tutorials',
      customUrl: '@devcraft-studio',
      thumbnails: {
        high: { url: 'https://yt3.ggpht.com/avatar-high.jpg' },
      },
    },
    statistics: {
      subscriberCount: '48200',
      videoCount: '94',
      viewCount: '3120000',
    },
    contentDetails: {
      relatedPlaylists: {
        uploads: 'UUDevCraftStudioDemo0001',
      },
    },
  };

  it('resolves channels by @handle (forHandle), UC ID, and video URL', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/channels') && url.searchParams.get('forHandle') === 'devcraft-studio') {
        return jsonResponse({ items: [sampleChannelItem] });
      }
      if (url.pathname.endsWith('/channels') && url.searchParams.get('id') === 'UCDevCraftStudioDemo0001') {
        return jsonResponse({ items: [sampleChannelItem] });
      }
      if (url.pathname.endsWith('/videos') && url.searchParams.get('id') === 'SelfVid0001') {
        return jsonResponse({
          items: [{ id: 'SelfVid0001', snippet: { channelId: 'UCDevCraftStudioDemo0001' } }],
        });
      }
      return jsonResponse({ items: [] });
    });

    const client = createYouTubeClient({
      apiKey: 'TEST_SECRET_API_KEY_123',
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(client.mode).toBe('api');

    const byHandle = await client.resolveChannel('@devcraft-studio');
    expect(byHandle.channelId).toBe('UCDevCraftStudioDemo0001');
    expect(byHandle.handle).toBe('@devcraft-studio');
    expect(byHandle.subscriberCount).toBe(48200);
    expect(byHandle.uploadsPlaylistId).toBe('UUDevCraftStudioDemo0001');

    const byVideo = await client.resolveChannel('https://www.youtube.com/watch?v=SelfVid0001');
    expect(byVideo.channelId).toBe('UCDevCraftStudioDemo0001');
  });

  it('fetches latest videos with UUSH Shorts playlist and falls back to UU when UUSH returns 404', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));

      if (init?.method === 'HEAD' && url.pathname.startsWith('/shorts/')) {
        if (url.pathname.endsWith('/Short90Sec1')) {
          return new Response(null, { status: 200 });
        }
        return new Response(null, {
          status: 303,
          headers: { location: 'https://www.youtube.com/watch?v=LongVid0001' },
        });
      }

      if (url.pathname.endsWith('/channels')) {
        return jsonResponse({ items: [sampleChannelItem] });
      }

      if (url.pathname.endsWith('/playlistItems')) {
        const playlistId = url.searchParams.get('playlistId');
        if (playlistId === 'UUSHDevCraftStudioDemo0001') {
          return jsonResponse(
            { error: { code: 404, message: 'Playlist not found', errors: [{ reason: 'playlistNotFound' }] } },
            404,
          );
        }
        return jsonResponse({
          items: [
            { contentDetails: { videoId: 'LongVid0001' } },
            { contentDetails: { videoId: 'Short90Sec1' } },
          ],
        });
      }

      if (url.pathname.endsWith('/videos')) {
        return jsonResponse({
          items: [
            {
              id: 'LongVid0001',
              snippet: {
                channelId: 'UCDevCraftStudioDemo0001',
                channelTitle: 'DevCraft Studio',
                title: 'Full TypeScript Debugging Guide',
                description: '0:00 Intro\n2:00 Deep Dive\n#typescript',
                publishedAt: '2026-12-20T15:00:00Z',
                tags: ['typescript', 'debugging'],
                categoryId: '28',
                thumbnails: { maxres: { url: 'https://i.ytimg.com/vi/LongVid0001/maxresdefault.jpg' } },
              },
              contentDetails: { duration: 'PT14M0S' },
              statistics: { viewCount: '12500', likeCount: '410', commentCount: '38' },
            },
            {
              id: 'Short90Sec1',
              snippet: {
                channelId: 'UCDevCraftStudioDemo0001',
                channelTitle: 'DevCraft Studio',
                title: '90-Second TypeScript Fix',
                description: 'Quick extended Short without hashtag',
                publishedAt: '2026-12-19T15:00:00Z',
                tags: ['typescript'],
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/Short90Sec1/hqdefault.jpg' } },
              },
              contentDetails: { duration: 'PT1M30S' },
              statistics: { viewCount: '9800', likeCount: '320', commentCount: '19' },
            },
          ],
        });
      }

      return jsonResponse({ items: [] });
    });

    const client = createYouTubeClient({
      apiKey: 'TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const allResult = await client.getLatestVideos('@devcraft-studio', { limit: 10 });
    expect(allResult.contentType).toBe('all');
    expect(allResult.videos).toHaveLength(2);
    expect(allResult.videos[0]).toMatchObject({
      videoId: 'LongVid0001',
      durationSeconds: 840,
      videoFormat: 'long_form',
      isShort: false,
      viewCount: 12500,
      likeCount: 410,
      commentCount: 38,
      hashtags: ['#typescript'],
    });
    expect(allResult.videos[0]?.chapters).toHaveLength(2);

    // 90s video verified as Short via HEAD 200 probe
    expect(allResult.videos[1]).toMatchObject({
      videoId: 'Short90Sec1',
      durationSeconds: 90,
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'shorts_head_200',
      url: 'https://www.youtube.com/shorts/Short90Sec1',
    });

    // Shorts filter falls back from 404 UUSH playlist to UU uploads and returns only the Short
    const shortsOnly = await client.getLatestVideos('@devcraft-studio', { contentType: 'shorts' });
    expect(shortsOnly.contentType).toBe('shorts');
    expect(shortsOnly.videos.map((v) => v.videoId)).toEqual(['Short90Sec1']);
  });

  it('fetches API comments, degrades gracefully on disabled comments, and maps quota errors to RATE_LIMITED', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const vid = url.searchParams.get('videoId');

      if (vid === 'SelfVid0001') {
        return jsonResponse({
          items: [
            {
              id: 'thread-1',
              snippet: {
                totalReplyCount: 3,
                topLevelComment: {
                  id: 'c-1',
                  snippet: {
                    authorDisplayName: 'MayaDev',
                    textOriginal: 'Starts at 2:15 &amp; audio is quiet.',
                    likeCount: 42,
                    publishedAt: '2026-12-20T16:00:00Z',
                  },
                },
              },
            },
          ],
        });
      }

      if (vid === 'DisabledCom') {
        return jsonResponse(
          {
            error: {
              code: 403,
              message: 'The video identified by the videoId parameter has disabled comments.',
              errors: [{ reason: 'commentsDisabled' }],
            },
          },
          403,
        );
      }

      if (vid === 'QuotaLimit1') {
        return jsonResponse(
          {
            error: {
              code: 403,
              message: 'The request cannot be completed because you have exceeded your quota.',
              errors: [{ reason: 'quotaExceeded' }],
            },
          },
          403,
        );
      }

      return jsonResponse({ error: { code: 404, message: 'Not found' } }, 404);
    });

    const client = createYouTubeClient({
      apiKey: 'TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const ok = await client.getVideoComments('SelfVid0001', { maxResults: 10, order: 'relevance' });
    expect(ok.available).toBe(true);
    expect(ok.totalFetched).toBe(1);
    expect(ok.comments[0]).toEqual({
      commentId: 'c-1',
      author: 'MayaDev',
      text: 'Starts at 2:15 & audio is quiet.',
      likeCount: 42,
      replyCount: 3,
      publishedAt: '2026-12-20T16:00:00Z',
    });

    const disabled = await client.getVideoComments('DisabledCom');
    expect(disabled.available).toBe(false);
    expect(disabled.comments).toEqual([]);
    expect(disabled.warnings[0]).toMatch(/disabled/i);

    await expect(client.getVideoComments('QuotaLimit1')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });

  it('redacts YOUTUBE_API_KEY in network timeout errors and uses public captions + thumbnail fetchers', async () => {
    const pngBytes = Buffer.from(TINY_FALLBACK_PNG_BASE64, 'base64');
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('googleapis.com')) {
        const timeoutErr = new Error('The operation was aborted due to timeout');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      if (url.includes('/maxresdefault.jpg')) {
        return new Response(pngBytes, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      if (url.includes('/watch?v=')) {
        const player = {
          playabilityStatus: { status: 'OK' },
          captions: {
            playerCaptionsTracklistRenderer: {
              captionTracks: [
                { baseUrl: 'https://www.youtube.com/api/timedtext?v=SelfVid0001', languageCode: 'en' },
              ],
            },
          },
        };
        return new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script>`, {
          status: 200,
        });
      }
      if (url.includes('/api/timedtext')) {
        return new Response('<transcript><text start="0" dur="3">Hello API mode</text></transcript>', {
          status: 200,
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    const client = createYouTubeClient({
      apiKey: 'SUPER_SECRET_KEY_DO_NOT_LEAK',
      fetchFn: fetchMock as unknown as typeof fetch,
      timeoutMs: 2500,
    });

    try {
      await client.resolveChannel('@devcraft-studio');
      expect.unreachable('should have thrown timeout error');
    } catch (err) {
      expect(err).toBeInstanceOf(YouTubeClientError);
      expect((err as YouTubeClientError).code).toBe('NETWORK_ERROR');
      expect((err as YouTubeClientError).message).not.toContain('SUPER_SECRET_KEY_DO_NOT_LEAK');
      expect((err as YouTubeClientError).message).toContain('REDACTED');
    }

    const transcript = await client.getVideoTranscript('SelfVid0001');
    expect(transcript.available).toBe(true);
    expect(transcript.fullText).toBe('Hello API mode');

    const thumb = await client.getVideoThumbnail('SelfVid0001');
    expect(thumb.base64Data).toBe(TINY_FALLBACK_PNG_BASE64);
  });
});
