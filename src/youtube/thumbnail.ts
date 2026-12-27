import type { ThumbnailQuality, VideoThumbnailResult } from '../types.js';
import { fetchWithTimeout, type HttpRequestContext, YouTubeClientError } from './errors.js';

interface ThumbnailCandidate {
  quality: Exclude<ThumbnailQuality, 'fixture'>;
  filename: string;
  defaultWidth: number;
  defaultHeight: number;
}

const THUMBNAIL_CANDIDATES: readonly ThumbnailCandidate[] = [
  { quality: 'maxres', filename: 'maxresdefault.jpg', defaultWidth: 1280, defaultHeight: 720 },
  { quality: 'sd', filename: 'sddefault.jpg', defaultWidth: 640, defaultHeight: 480 },
  { quality: 'hq', filename: 'hqdefault.jpg', defaultWidth: 480, defaultHeight: 360 },
  { quality: 'default', filename: 'default.jpg', defaultWidth: 120, defaultHeight: 90 },
];

/**
 * Valid 1x1 transparent PNG (base64 without data URI prefix) used as an offline fallback
 * when a fixture entry omits explicit thumbnail bytes.
 */
export const TINY_FALLBACK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

export function buildDefaultThumbnailUrl(
  videoId: string,
  filename: string = 'hqdefault.jpg',
): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${filename}`;
}

/**
 * Attempts to inspect image dimensions from PNG or JPEG binary headers.
 */
export function detectImageDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  // PNG: 8-byte signature + IHDR chunk (width at 16..19, height at 20..23)
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }

  // JPEG: starts with SOI (FF D8), scan for SOF0/SOF1/SOF2 markers
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        break;
      }
      const marker = bytes[offset + 1]!;
      offset += 2;

      if (marker === 0xd9 || marker === 0xda) {
        break;
      }
      if (marker >= 0xd0 && marker <= 0xd8) {
        continue;
      }
      if (offset + 2 > bytes.length) {
        break;
      }

      const segmentLength = (bytes[offset]! << 8) | bytes[offset + 1]!;
      if (segmentLength < 2 || offset + segmentLength > bytes.length) {
        break;
      }

      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSof && offset + 7 < bytes.length) {
        const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
        const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
        if (width > 0 && height > 0) {
          return { width, height };
        }
      }

      offset += segmentLength;
    }
  }

  return null;
}

function normalizeMimeType(headerValue: string | null, bytes: Uint8Array): string {
  if (headerValue) {
    const primary = headerValue.split(';')[0]?.trim().toLowerCase();
    if (primary && primary.startsWith('image/')) {
      return primary;
    }
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46
  ) {
    return 'image/webp';
  }
  return 'image/jpeg';
}

/**
 * Downloads the highest-resolution YouTube thumbnail available (`maxresdefault` -> `sddefault` ->
 * `hqdefault` -> `default`) and returns raw base64 + mimeType suitable for MCP `image` blocks.
 */
export async function fetchVideoThumbnail(
  ctx: HttpRequestContext,
  videoId: string,
): Promise<VideoThumbnailResult> {
  const warnings: string[] = [];
  const failedCandidates: string[] = [];
  let lastError: unknown;

  for (const candidate of THUMBNAIL_CANDIDATES) {
    const url = buildDefaultThumbnailUrl(videoId, candidate.filename);

    let response: Response;
    try {
      response = await fetchWithTimeout(ctx, url);
    } catch (error) {
      lastError = error;
      failedCandidates.push(`${candidate.filename} (network error)`);
      continue;
    }

    if (!response.ok) {
      failedCandidates.push(`${candidate.filename} (HTTP ${response.status})`);
      continue;
    }

    const contentType = response.headers.get('content-type');
    if (contentType && !contentType.toLowerCase().startsWith('image/')) {
      failedCandidates.push(`${candidate.filename} (non-image content-type: ${contentType})`);
      continue;
    }

    const arrayBuffer = await response.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.byteLength === 0) {
      failedCandidates.push(`${candidate.filename} (empty body)`);
      continue;
    }

    const parsedDimensions = detectImageDimensions(bytes);
    const mimeType = normalizeMimeType(contentType, bytes);

    if (candidate.quality !== 'maxres') {
      warnings.push(
        `High-resolution thumbnail maxresdefault.jpg was unavailable; fell back to ${candidate.filename}.`,
      );
    }

    return {
      videoId,
      url,
      mimeType,
      base64Data: Buffer.from(bytes).toString('base64'),
      width: parsedDimensions?.width ?? candidate.defaultWidth,
      height: parsedDimensions?.height ?? candidate.defaultHeight,
      quality: candidate.quality,
      warnings,
    };
  }

  throw new YouTubeClientError(
    'NOT_FOUND',
    `Could not download any thumbnail for YouTube video "${videoId}" (tried: ${failedCandidates.join(', ')}).`,
    { cause: lastError },
  );
}
