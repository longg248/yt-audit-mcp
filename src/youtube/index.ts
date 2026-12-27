import type { CreateYouTubeClientFn, YouTubeClient, YouTubeClientOptions } from '../types.js';
import { ApiYouTubeClient } from './api-client.js';
import {
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  type HttpRequestContext,
  YouTubeClientError,
} from './errors.js';
import { FixtureYouTubeClient } from './fixture-client.js';
import { PublicYouTubeClient } from './public-client.js';
import {
  classifyVideoFormat,
  extractChaptersFromDescription,
  extractHashtags,
  parseIso8601Duration,
  parseYouTubeInput,
} from './url-parser.js';

export {
  ApiYouTubeClient,
  classifyVideoFormat,
  extractChaptersFromDescription,
  extractHashtags,
  FixtureYouTubeClient,
  parseIso8601Duration,
  parseYouTubeInput,
  PublicYouTubeClient,
  YouTubeClientError,
};

/**
 * Creates a YouTube data client in one of three modes:
 * 1. **Fixture mode** (`options.fixtureDir` or `process.env.YT_AUDIT_FIXTURE_DIR`) — deterministic offline JSON fixtures
 * 2. **YouTube Data API v3 mode** (`options.apiKey` or `process.env.YOUTUBE_API_KEY`) — official API + public caption extraction
 * 3. **Zero-Config Public mode** (default) — public HTML, Atom RSS (incl. UUSH/UULF playlists), and watch-page metadata
 */
export const createYouTubeClient: CreateYouTubeClientFn = (
  options: YouTubeClientOptions = {},
): YouTubeClient => {
  const explicitFixtureDir = options.fixtureDir?.trim();
  if (explicitFixtureDir) {
    return new FixtureYouTubeClient(explicitFixtureDir);
  }

  const ctx: HttpRequestContext = {
    fetchFn: options.fetchFn ?? globalThis.fetch,
    timeoutMs:
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS,
    userAgent: options.userAgent?.trim() || DEFAULT_USER_AGENT,
  };

  const explicitApiKey = options.apiKey?.trim();
  if (explicitApiKey) {
    return new ApiYouTubeClient(ctx, explicitApiKey);
  }

  if (options.fixtureDir === undefined) {
    const envFixtureDir = process.env.YT_AUDIT_FIXTURE_DIR?.trim();
    if (envFixtureDir) {
      return new FixtureYouTubeClient(envFixtureDir);
    }
  }

  if (options.apiKey === undefined) {
    const envApiKey = process.env.YOUTUBE_API_KEY?.trim();
    if (envApiKey) {
      return new ApiYouTubeClient(ctx, envApiKey);
    }
  }

  return new PublicYouTubeClient(ctx);
};
