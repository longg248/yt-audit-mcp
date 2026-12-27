import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createYouTubeClient, YouTubeClientError } from '../../src/youtube/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '../../fixtures');

describe('FixtureYouTubeClient (offline deterministic mode)', () => {
  const originalFixtureEnv = process.env.YT_AUDIT_FIXTURE_DIR;
  const originalApiKeyEnv = process.env.YOUTUBE_API_KEY;

  afterEach(() => {
    if (originalFixtureEnv === undefined) {
      delete process.env.YT_AUDIT_FIXTURE_DIR;
    } else {
      process.env.YT_AUDIT_FIXTURE_DIR = originalFixtureEnv;
    }
    if (originalApiKeyEnv === undefined) {
      delete process.env.YOUTUBE_API_KEY;
    } else {
      process.env.YOUTUBE_API_KEY = originalApiKeyEnv;
    }
  });

  it('activates fixture mode from YT_AUDIT_FIXTURE_DIR even when YOUTUBE_API_KEY is also set', () => {
    process.env.YT_AUDIT_FIXTURE_DIR = FIXTURES_DIR;
    process.env.YOUTUBE_API_KEY = 'SHOULD_NOT_OVERRIDE_FIXTURES';

    const client = createYouTubeClient();
    expect(client.mode).toBe('fixture');
  });

  it('resolves self and competitor channels by handle, channelId, alias, and video/Shorts URL', async () => {
    const client = createYouTubeClient({ fixtureDir: FIXTURES_DIR });

    const selfByHandle = await client.resolveChannel('@devcraft-studio');
    expect(selfByHandle.channelId).toBe('UCDevCraftStudioDemo0001');
    expect(selfByHandle.mode).toBe('fixture');
    expect(selfByHandle.resolvedFrom).toBe('@devcraft-studio');

    const selfByAlias = await client.resolveChannel('UC_SELF_DEMO_001');
    expect(selfByAlias.channelId).toBe('UCDevCraftStudioDemo0001');

    const selfByShortsUrl = await client.resolveChannel(
      'https://www.youtube.com/shorts/SelfShrt001',
    );
    expect(selfByShortsUrl.channelId).toBe('UCDevCraftStudioDemo0001');

    const compByUrl = await client.resolveChannel('https://www.youtube.com/@shipfast-labs');
    expect(compByUrl.channelId).toBe('UCShipFastLabsDemo000002');
    expect(compByUrl.handle).toBe('@shipfast-labs');
  });

  it('filters getLatestVideos accurately across all, shorts, long_form, and legacy includeShorts', async () => {
    const client = createYouTubeClient({ fixtureDir: FIXTURES_DIR });

    const all = await client.getLatestVideos('@devcraft-studio', { limit: 20 });
    expect(all.contentType).toBe('all');
    expect(all.videos).toHaveLength(10);
    expect(all.videos[0]?.videoId).toBe('SelfVid0001');

    const shorts = await client.getLatestVideos('@devcraft-studio', { contentType: 'shorts' });
    expect(shorts.contentType).toBe('shorts');
    expect(shorts.videos).toHaveLength(4);
    expect(shorts.videos.every((v) => v.isShort && v.videoFormat === 'short')).toBe(true);
    expect(shorts.videos[0]?.videoId).toBe('SelfShrt001');

    const longForm = await client.getLatestVideos('@devcraft-studio', { contentType: 'long_form' });
    expect(longForm.contentType).toBe('long_form');
    expect(longForm.videos).toHaveLength(6);
    expect(longForm.videos.every((v) => !v.isShort && v.videoFormat === 'long_form')).toBe(true);

    const legacyNoShorts = await client.getLatestVideos('@devcraft-studio', {
      includeShorts: false,
      limit: 3,
    });
    expect(legacyNoShorts.contentType).toBe('long_form');
    expect(legacyNoShorts.videos).toHaveLength(3);
    expect(legacyNoShorts.videos.every((v) => !v.isShort)).toBe(true);
  });

  it('loads metadata, transcripts, sorted comments, and valid PNG base64 thumbnails offline', async () => {
    const client = createYouTubeClient({ fixtureDir: FIXTURES_DIR });

    const meta = await client.getVideoMetadata('SelfShrt001');
    expect(meta.isShort).toBe(true);
    expect(meta.videoFormat).toBe('short');

    const transcript = await client.getVideoTranscript('SelfVid0001', { language: 'es' });
    expect(transcript.available).toBe(true);
    expect(transcript.segments.length).toBeGreaterThan(5);
    expect(transcript.warnings[0]).toMatch(/not present in fixture/i);

    const byRelevance = await client.getVideoComments('SelfVid0001', {
      maxResults: 3,
      order: 'relevance',
    });
    expect(byRelevance.available).toBe(true);
    expect(byRelevance.totalFetched).toBe(3);
    expect(byRelevance.comments).toHaveLength(3);

    const byTime = await client.getVideoComments('SelfVid0001', {
      maxResults: 5,
      order: 'time',
    });
    expect(byTime.order).toBe('time');
    expect(Date.parse(byTime.comments[0]!.publishedAt)).toBeGreaterThanOrEqual(
      Date.parse(byTime.comments[1]!.publishedAt),
    );

    const longThumb = await client.getVideoThumbnail('SelfVid0001');
    expect(longThumb.mimeType).toBe('image/png');
    expect(longThumb.quality).toBe('fixture');
    const decodedLong = Buffer.from(longThumb.base64Data, 'base64');
    // Verify PNG magic signature: 89 50 4E 47
    expect(decodedLong[0]).toBe(0x89);
    expect(decodedLong[1]).toBe(0x50);
    expect(decodedLong[2]).toBe(0x4e);
    expect(decodedLong[3]).toBe(0x47);

    const shortThumb = await client.getVideoThumbnail('https://www.youtube.com/shorts/CompShrt001');
    expect(shortThumb.mimeType).toBe('image/png');
    expect(shortThumb.height).toBeGreaterThan(shortThumb.width ?? 0);
  });

  it('throws structured NOT_FOUND, INVALID_INPUT, and FIXTURE_ERROR errors cleanly', async () => {
    const client = createYouTubeClient({ fixtureDir: FIXTURES_DIR });

    await expect(client.resolveChannel('@nonexistent-channel-xyz')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.getVideoMetadata('UnknownVid1')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.resolveChannel('')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });

    const brokenClient = createYouTubeClient({ fixtureDir: '/nonexistent/path/to/fixtures' });
    await expect(brokenClient.resolveChannel('@devcraft-studio')).rejects.toBeInstanceOf(
      YouTubeClientError,
    );
    await expect(brokenClient.resolveChannel('@devcraft-studio')).rejects.toMatchObject({
      code: 'FIXTURE_ERROR',
    });
  });

  it('defensively clones cached fixtures so caller mutations do not leak across calls', async () => {
    const client = createYouTubeClient({ fixtureDir: FIXTURES_DIR });

    const first = await client.resolveChannel('@devcraft-studio');
    first.warnings.push('mutated-by-caller');
    first.title = 'MUTATED';

    const second = await client.resolveChannel('@devcraft-studio');
    expect(second.warnings).toEqual([]);
    expect(second.title).toBe('DevCraft Studio');
  });
});
