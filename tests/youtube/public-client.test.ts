import { describe, expect, it, vi } from 'vitest';
import { PUBLIC_COMMENTS_API_KEY_WARNING } from '../../src/youtube/comments.js';
import { createYouTubeClient, YouTubeClientError } from '../../src/youtube/index.js';
import { parseYouTubeRssFeed } from '../../src/youtube/public-client.js';

function makeChannelHtml(opts: {
  channelId: string;
  title: string;
  handle: string;
  subs?: string;
}): string {
  const initialData = {
    metadata: {
      channelMetadataRenderer: {
        externalId: opts.channelId,
        title: opts.title,
        description: 'Channel description',
        vanityChannelUrl: `http://www.youtube.com/${opts.handle}`,
        avatar: { thumbnails: [{ url: 'https://yt3.ggpht.com/avatar.jpg' }] },
      },
    },
    header: {
      c4TabbedHeaderRenderer: {
        subscriberCountText: { simpleText: opts.subs ?? '48.2K subscribers' },
      },
    },
  };
  return `<!doctype html><html><head><link rel="canonical" href="https://www.youtube.com/channel/${opts.channelId}"></head><body><script>var ytInitialData = ${JSON.stringify(initialData)};</script></body></html>`;
}

function makeWatchHtml(opts: {
  videoId: string;
  channelId: string;
  channelTitle: string;
  title: string;
  durationSeconds: number;
  viewCount: number;
  width: number;
  height: number;
  publishedAt?: string;
  description?: string;
  likeText?: string;
  commentText?: string;
  canonicalUrl?: string;
  innertubeKey?: string;
  commentsToken?: string;
}): string {
  const playerResponse = {
    playabilityStatus: { status: 'OK' },
    videoDetails: {
      videoId: opts.videoId,
      channelId: opts.channelId,
      author: opts.channelTitle,
      title: opts.title,
      lengthSeconds: String(opts.durationSeconds),
      viewCount: String(opts.viewCount),
      shortDescription: opts.description ?? '0:00 Hook\n1:30 Core Tip\n#typescript',
      keywords: ['typescript', 'youtube'],
      thumbnail: {
        thumbnails: [{ url: `https://i.ytimg.com/vi/${opts.videoId}/maxresdefault.jpg` }],
      },
    },
    microformat: {
      playerMicroformatRenderer: {
        publishDate: opts.publishedAt ?? '2026-12-20T15:00:00Z',
        category: 'Science & Technology',
        ownerProfileUrl: 'http://www.youtube.com/@devcraft-studio',
        embed: { width: opts.width, height: opts.height },
      },
    },
  };

  const initialData: Record<string, unknown> = {
    contents: {
      twoColumnWatchNextResults: {
        results: {
          results: {
            contents: [
              {
                factoidRenderer: {
                  label: { simpleText: 'Likes' },
                  value: { simpleText: opts.likeText ?? '1.5K' },
                },
              },
              {
                commentsEntryPointHeaderRenderer: {
                  commentCount: { simpleText: opts.commentText ?? '84' },
                },
              },
              ...(opts.commentsToken
                ? [
                    {
                      itemSectionRenderer: {
                        targetId: 'comments-section',
                        contents: [
                          {
                            continuationItemRenderer: {
                              continuationEndpoint: {
                                continuationCommand: { token: opts.commentsToken },
                              },
                            },
                          },
                        ],
                      },
                    },
                  ]
                : []),
            ],
          },
        },
      },
    },
  };

  const canonical = opts.canonicalUrl
    ? `<link rel="canonical" href="${opts.canonicalUrl}">`
    : `<link rel="canonical" href="https://www.youtube.com/watch?v=${opts.videoId}">`;

  const innertube = opts.innertubeKey
    ? `"INNERTUBE_API_KEY":"${opts.innertubeKey}","INNERTUBE_CLIENT_VERSION":"2.20260101.00.00"`
    : '';

  return `<!doctype html><html><head>${canonical}</head><body><script>${innertube}; var ytInitialPlayerResponse = ${JSON.stringify(playerResponse)}; var ytInitialData = ${JSON.stringify(initialData)};</script></body></html>`;
}

const SAMPLE_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>UCDevCraftStudioDemo0001</yt:channelId>
  <title>DevCraft Studio</title>
  <entry>
    <id>yt:video:PubLong0001</id>
    <yt:videoId>PubLong0001</yt:videoId>
    <yt:channelId>UCDevCraftStudioDemo0001</yt:channelId>
    <title>Debugging &amp; Profiling Node 22</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=PubLong0001"/>
    <author><name>DevCraft Studio</name></author>
    <published>2026-12-20T15:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/PubLong0001/hqdefault.jpg"/>
      <media:description>0:00 Hook
1:30 Core Tip</media:description>
      <media:community><media:statistics views="14200"/></media:community>
    </media:group>
  </entry>
  <entry>
    <id>yt:video:PubShrt0001</id>
    <yt:videoId>PubShrt0001</yt:videoId>
    <yt:channelId>UCDevCraftStudioDemo0001</yt:channelId>
    <title>Fix Slow Builds in 20 Seconds</title>
    <link rel="alternate" href="https://www.youtube.com/shorts/PubShrt0001"/>
    <author><name>DevCraft Studio</name></author>
    <published>2026-12-18T17:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/PubShrt0001/hqdefault.jpg"/>
      <media:description>Quick tip #shorts #typescript</media:description>
      <media:community><media:statistics views="9300"/></media:community>
    </media:group>
  </entry>
</feed>`;

describe('parseYouTubeRssFeed', () => {
  it('extracts entries, Shorts link flags, decoded titles, and RSS view counts', () => {
    const parsed = parseYouTubeRssFeed(SAMPLE_RSS_XML);
    expect(parsed.channelId).toBe('UCDevCraftStudioDemo0001');
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[0]).toMatchObject({
      videoId: 'PubLong0001',
      title: 'Debugging & Profiling Node 22',
      isShortsUrl: false,
      viewCount: 14200,
    });
    expect(parsed.entries[1]).toMatchObject({
      videoId: 'PubShrt0001',
      isShortsUrl: true,
      viewCount: 9300,
    });
  });
});

describe('PublicYouTubeClient (Zero-Config Public mode)', () => {
  it('resolves @handle HTML, parses RSS, enriches watch-page metadata, and handles graceful fallback on watch failure', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('/@devcraft-studio') || url.includes('/%40devcraft-studio')) {
        return new Response(
          makeChannelHtml({
            channelId: 'UCDevCraftStudioDemo0001',
            title: 'DevCraft Studio',
            handle: '@devcraft-studio',
            subs: '48.2K subscribers',
          }),
          { status: 200 },
        );
      }

      if (url.includes('feeds/videos.xml?channel_id=UCDevCraftStudioDemo0001')) {
        return new Response(SAMPLE_RSS_XML, { status: 200 });
      }

      if (url.includes('/watch?v=PubLong0001')) {
        return new Response(
          makeWatchHtml({
            videoId: 'PubLong0001',
            channelId: 'UCDevCraftStudioDemo0001',
            channelTitle: 'DevCraft Studio',
            title: 'Debugging & Profiling Node 22',
            durationSeconds: 780,
            viewCount: 14250,
            width: 1920,
            height: 1080,
            likeText: '1.5K',
            commentText: '84',
          }),
          { status: 200 },
        );
      }

      // Simulate transient watch-page failure on the second video -> must fall back to RSS entry cleanly
      if (url.includes('/watch?v=PubShrt0001')) {
        return new Response('Service Unavailable', { status: 503 });
      }

      return new Response('Not Found', { status: 404 });
    });

    const client = createYouTubeClient({
      fixtureDir: '',
      apiKey: '',
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(client.mode).toBe('public');

    const channel = await client.resolveChannel('@devcraft-studio');
    expect(channel.channelId).toBe('UCDevCraftStudioDemo0001');
    expect(channel.title).toBe('DevCraft Studio');
    expect(channel.handle).toBe('@devcraft-studio');
    expect(channel.subscriberCount).toBe(48200);

    const latest = await client.getLatestVideos('@devcraft-studio', { limit: 10 });
    expect(latest.mode).toBe('public');
    expect(latest.videos).toHaveLength(2);

    // First video enriched from watch page
    expect(latest.videos[0]).toMatchObject({
      videoId: 'PubLong0001',
      durationSeconds: 780,
      viewCount: 14250,
      likeCount: 1500,
      commentCount: 84,
      videoFormat: 'long_form',
      isShort: false,
    });
    expect(latest.videos[0]?.chapters).toHaveLength(2);

    // Second video degraded gracefully to RSS summary while preserving Shorts classification from RSS URL
    expect(latest.videos[1]).toMatchObject({
      videoId: 'PubShrt0001',
      videoFormat: 'short',
      isShort: true,
      shortsDetectionReason: 'shorts_url',
      viewCount: 9300,
    });
    expect(latest.videos[1]?.warnings[0]).toMatch(/RSS summary/i);
  });

  it('classifies vertical <=180s video as Short and landscape 90s video as long_form', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('Vert120Sec1')) {
        return new Response(
          makeWatchHtml({
            videoId: 'Vert120Sec1',
            channelId: 'UCDevCraftStudioDemo0001',
            channelTitle: 'DevCraft Studio',
            title: '2-Minute Vertical Breakdown',
            durationSeconds: 120,
            viewCount: 5000,
            width: 1080,
            height: 1920,
            publishedAt: '2025-11-10T10:00:00Z',
          }),
          { status: 200 },
        );
      }
      if (url.includes('Land090Sec1')) {
        return new Response(
          makeWatchHtml({
            videoId: 'Land090Sec1',
            channelId: 'UCDevCraftStudioDemo0001',
            channelTitle: 'DevCraft Studio',
            title: '90-Second Landscape Trailer',
            durationSeconds: 90,
            viewCount: 5000,
            width: 1920,
            height: 1080,
            publishedAt: '2025-11-10T10:00:00Z',
          }),
          { status: 200 },
        );
      }
      if (url.includes('PrivateVid1')) {
        return new Response(
          `<script>var ytInitialPlayerResponse = ${JSON.stringify({
            playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Private video' },
          })};</script>`,
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const client = createYouTubeClient({
      fixtureDir: '',
      apiKey: '',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const verticalShort = await client.getVideoMetadata('Vert120Sec1');
    expect(verticalShort.videoFormat).toBe('short');
    expect(verticalShort.isShort).toBe(true);
    expect(verticalShort.shortsDetectionReason).toBe('vertical_or_square_lte_180s');

    const landscapeClip = await client.getVideoMetadata('Land090Sec1');
    expect(landscapeClip.videoFormat).toBe('long_form');
    expect(landscapeClip.isShort).toBe(false);
    expect(landscapeClip.shortsDetectionReason).toBe('landscape_aspect_ratio');

    await expect(client.getVideoMetadata('PrivateVid1')).rejects.toThrowError(YouTubeClientError);
  });

  it('fetches best-effort public comments via Innertube and gracefully falls back with YOUTUBE_API_KEY guidance when unavailable', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('/watch?v=WithPubCom1')) {
        return new Response(
          makeWatchHtml({
            videoId: 'WithPubCom1',
            channelId: 'UCDevCraftStudioDemo0001',
            channelTitle: 'DevCraft Studio',
            title: 'Public Comments Video',
            durationSeconds: 300,
            viewCount: 1000,
            width: 1920,
            height: 1080,
            innertubeKey: 'AIzaPublicKey',
            commentsToken: 'CONTINUATION_TOKEN_123',
          }),
          { status: 200 },
        );
      }

      if (url.includes('/youtubei/v1/next')) {
        return new Response(
          JSON.stringify({
            frameworkUpdates: {
              entityBatchUpdate: {
                mutations: [
                  {
                    payload: {
                      commentEntityPayload: {
                        properties: {
                          commentId: 'pub-c1',
                          content: { content: 'Can you share your tsconfig?' },
                          publishedTime: '2 days ago',
                        },
                        author: { displayName: '@alexdev' },
                        toolbar: { likeCountNotliked: '1.2K', replyCount: '4' },
                      },
                    },
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      // Watch page with no continuation token -> graceful fallback
      return new Response('<html><body>No comments data</body></html>', { status: 200 });
    });

    const client = createYouTubeClient({
      fixtureDir: '',
      apiKey: '',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const fetched = await client.getVideoComments('WithPubCom1');
    expect(fetched.available).toBe(true);
    expect(fetched.comments).toEqual([
      {
        commentId: 'pub-c1',
        author: '@alexdev',
        text: 'Can you share your tsconfig?',
        likeCount: 1200,
        replyCount: 4,
        publishedAt: '2 days ago',
      },
    ]);

    const fallback = await client.getVideoComments('NoPubCom001');
    expect(fallback.available).toBe(false);
    expect(fallback.comments).toEqual([]);
    expect(fallback.warnings).toContain(PUBLIC_COMMENTS_API_KEY_WARNING);
  });
});
