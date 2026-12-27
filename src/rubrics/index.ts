import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RUBRIC_URI_PREFIX,
  type GetRubricFn,
  type ListRubricsFn,
  type RubricCategory,
  type RubricDocument,
  type RubricSummary,
} from '../types.js';

export type { RubricCategory, RubricDocument, RubricSummary };

interface BuiltinRubricMeta {
  name: string;
  description: string;
  category: RubricCategory;
  order: number;
}

const RUBRICS_DIR = path.resolve(fileURLToPath(new URL('../../rubrics', import.meta.url)));

const BUILTIN_RUBRICS: Readonly<Record<string, BuiltinRubricMeta>> = {
  'youtube-audit': {
    name: 'YouTube Video Self-Audit Rubric',
    description:
      'Evidence-driven diagnostic framework for auditing your own YouTube video across packaging, 0–30s hook, pacing, comments, baseline performance, and CTA.',
    category: 'core',
    order: 1,
  },
  'shorts-audit': {
    name: 'YouTube Shorts Audit Rubric',
    description:
      'Official-guidance-backed audit rubric for YouTube Shorts (up to 3 minutes): 0–3s scroll-stop hook, pacing density, dead-air check, anti-outro/loop mechanics, and Shorts packaging.',
    category: 'core',
    order: 2,
  },
  'competitor-teardown': {
    name: 'Competitor Video Teardown Rubric',
    description:
      'Reverse-engineering framework to dissect competitor outliers, extract reusable hook/title formulas, and mine unmet audience demand from comments.',
    category: 'core',
    order: 3,
  },
  'hook-doctor': {
    name: 'Hook Doctor Rubric (0–30s Opening Surgery)',
    description:
      'Line-by-line surgical teardown of the first 30 seconds against the 7 Deadly Hook Killers, plus 3 camera-ready rewritten hook scripts.',
    category: 'core',
    order: 4,
  },
  'self-vs-competitor': {
    name: 'Self vs. Competitor Gap Analysis Rubric',
    description:
      'Size-normalized head-to-head comparison between your latest video and a competitor to isolate packaging, hook, pacing, and topic-demand gaps.',
    category: 'core',
    order: 5,
  },
  'formats/tutorial': {
    name: 'Format Overlay: Tutorials & Technical Walkthroughs',
    description:
      'Specialized overlay for tutorials and how-to videos: 5-second end-result demo, setup-wall bloat, step signposting, and reproducibility checks.',
    category: 'format',
    order: 10,
  },
  'formats/vlog': {
    name: 'Format Overlay: Vlogs & Creator Stories',
    description:
      'Specialized overlay for vlogs and build-in-public stories: central stakes, cold-open tension, micro-payoff pacing, and cutting diary filler.',
    category: 'format',
    order: 11,
  },
  'formats/review': {
    name: 'Format Overlay: Product, Software & Gear Reviews',
    description:
      'Specialized overlay for reviews and comparisons: real-world proof over spec sheets, clear buyer trade-offs, and handling comment objections.',
    category: 'format',
    order: 12,
  },
  'formats/shorts': {
    name: 'Format Overlay: YouTube Shorts',
    description:
      'Format overlay aligning core video audits with vertical/square Shorts physics (0–3s hook, loopable endings, concise Shorts-feed packaging).',
    category: 'format',
    order: 13,
  },
};

function normalizeRubricId(idOrUri: string): string | null {
  const trimmed = idOrUri.trim();
  if (!trimmed) {
    return null;
  }

  let candidate = trimmed;
  if (candidate.startsWith(RUBRIC_URI_PREFIX)) {
    candidate = candidate.slice(RUBRIC_URI_PREFIX.length);
  }

  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return null;
  }

  candidate = candidate.replace(/^\/+/, '').replace(/\.md$/i, '');

  if (
    !candidate ||
    candidate.includes('\0') ||
    candidate.includes('\\') ||
    candidate.includes('..') ||
    candidate.endsWith('/') ||
    !/^[a-zA-Z0-9][a-zA-Z0-9/_-]*$/.test(candidate)
  ) {
    return null;
  }

  const segments = candidate.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    return null;
  }

  return candidate;
}

function resolveRubricFilePath(id: string): string | null {
  const resolved = path.resolve(RUBRICS_DIR, `${id}.md`);
  if (!resolved.startsWith(`${RUBRICS_DIR}${path.sep}`)) {
    return null;
  }
  return resolved;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

function extractFallbackMeta(id: string, content: string): {
  name: string;
  description: string;
  category: RubricCategory;
} {
  const lines = content.split(/\r?\n/);
  let heading: string | undefined;
  let description: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === '---') {
      continue;
    }
    if (!heading && line.startsWith('# ')) {
      heading = stripInlineMarkdown(line.slice(2));
      continue;
    }
    if (heading && !line.startsWith('#') && !line.startsWith('|') && !line.startsWith('-')) {
      description = stripInlineMarkdown(line.replace(/^>\s*/, ''));
      break;
    }
  }

  const fallbackName = id
    .split('/')
    .map((part) =>
      part
        .split('-')
        .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
        .join(' '),
    )
    .join(': ');

  return {
    name: heading ?? fallbackName,
    description: description ?? `Custom Markdown audit rubric (${id}).`,
    category: id.startsWith('formats/') ? 'format' : 'core',
  };
}

function buildSummary(id: string, content?: string): RubricSummary {
  const builtin = BUILTIN_RUBRICS[id];
  if (builtin) {
    return {
      id,
      uri: `${RUBRIC_URI_PREFIX}${id}`,
      name: builtin.name,
      description: builtin.description,
      category: builtin.category,
      mimeType: 'text/markdown',
    };
  }

  const fallback = extractFallbackMeta(id, content ?? '');
  return {
    id,
    uri: `${RUBRIC_URI_PREFIX}${id}`,
    name: fallback.name,
    description: fallback.description,
    category: fallback.category,
    mimeType: 'text/markdown',
  };
}

async function scanMarkdownIds(dir: string, prefix = ''): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const ids: string[] = [];
  for (const entry of entries) {
    const relativeId = prefix ? `${prefix}/${entry.name}` : entry.name;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await scanMarkdownIds(fullPath, relativeId);
      ids.push(...nested);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const normalized = normalizeRubricId(relativeId);
      if (normalized) {
        ids.push(normalized);
      }
    }
  }

  return ids;
}

export const listRubrics: ListRubricsFn = async (): Promise<RubricSummary[]> => {
  const ids = await scanMarkdownIds(RUBRICS_DIR);

  const summaries = await Promise.all(
    ids.map(async (id) => {
      if (BUILTIN_RUBRICS[id]) {
        return buildSummary(id);
      }
      const filePath = resolveRubricFilePath(id);
      const content = filePath ? await readFile(filePath, 'utf8').catch(() => '') : '';
      return buildSummary(id, content);
    }),
  );

  summaries.sort((a, b) => {
    const orderA = BUILTIN_RUBRICS[a.id]?.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = BUILTIN_RUBRICS[b.id]?.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return a.id.localeCompare(b.id);
  });

  return summaries;
};

export const getRubric: GetRubricFn = async (idOrUri: string): Promise<RubricDocument | null> => {
  const id = normalizeRubricId(idOrUri);
  if (!id) {
    return null;
  }

  const filePath = resolveRubricFilePath(id);
  if (!filePath) {
    return null;
  }

  try {
    const content = await readFile(filePath, 'utf8');
    return {
      ...buildSummary(id, content),
      content,
    };
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === 'ENOENT'
    ) {
      return null;
    }
    throw error;
  }
};
