#!/usr/bin/env node

import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareWithCompetitor } from './analysis/index.js';
import { startStdioServer } from './mcp/server.js';
import { fetchVideoAuditBundle } from './mcp/tools.js';
import { listRubrics } from './rubrics/index.js';
import { SERVER_NAME, SERVER_VERSION, type VideoAuditBundle } from './types.js';
import { createYouTubeClient } from './youtube/index.js';

const DEFAULT_DEMO_SELF_CHANNEL = '@devcraft-studio';
const DEFAULT_DEMO_COMPETITOR_CHANNEL = '@shipfast-labs';

function resolveBundledFixturesDir(): string {
  return fileURLToPath(new URL('../fixtures', import.meta.url));
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatOutlier(score: number | null): string {
  return score === null ? 'n/a' : `${score.toFixed(2)}x`;
}

function printHelp(): void {
  const helpText = `${SERVER_NAME} v${SERVER_VERSION}
Open-source MCP server for YouTube video & Shorts self-audits and competitor teardowns.

USAGE:
  yt-audit-mcp                Start the MCP stdio server (for Claude Desktop, Cursor, Windsurf, VS Code, Claude Code, Antigravity, etc.)
  yt-audit-mcp --demo         Run an offline fixture-backed audit demo (long-form + Shorts + competitor gap)
  yt-audit-mcp --version      Print server version
  yt-audit-mcp --help         Show this help message

ENVIRONMENT VARIABLES (all optional):
  YOUTUBE_API_KEY             YouTube Data API v3 key. Unset = Zero-Config Public Mode (RSS + watch page + captions + thumbnails).
                              Set = unlocks full top/recent comment analysis and structured Data API v3 queries.
  YT_AUDIT_FIXTURE_DIR        Path to a local JSON fixtures directory for deterministic offline demos/tests.

MCP CAPABILITIES:
  Tools (7):
    - resolve_channel
    - get_latest_videos
    - get_video_audit_bundle
    - get_video_transcript
    - get_video_comments
    - get_video_thumbnail        (returns MCP image content block for vision critique)
    - compare_with_competitor

  Prompts (5):
    - audit_latest_video
    - audit_latest_short
    - competitor_teardown
    - self_vs_competitor_gap
    - hook_doctor

  Resources:
    - audit://rubrics/<id>       (youtube-audit, shorts-audit, competitor-teardown, hook-doctor,
                                  self-vs-competitor, formats/tutorial, formats/vlog, formats/review, formats/shorts)
`;
  process.stdout.write(helpText);
}

function formatBundleHighlights(label: string, bundle: VideoAuditBundle): string {
  const lines: string[] = [];
  const topWeaknesses = bundle.detectedSignals
    .filter((s) => s.kind === 'weakness')
    .slice(0, 4);

  lines.push(`=== ${label} ===`);
  lines.push(`Channel:      ${bundle.channel.title} (${bundle.channel.handle ?? bundle.channel.channelId})`);
  lines.push(`Video:        "${bundle.video.title}" [${bundle.video.videoFormat}, ${formatDuration(bundle.video.durationSeconds)}]`);
  lines.push(
    `Performance:  ${bundle.video.viewCount.toLocaleString('en-US')} views vs ${Math.round(bundle.baseline.medianViews).toLocaleString('en-US')} ${bundle.baseline.baselineScope} median (${formatOutlier(bundle.benchmark.outlierScore)} — ${bundle.benchmark.performanceBand})`,
  );
  lines.push(
    `Pacing/Hook:  Overall ${bundle.transcript.overallWpm} WPM | Hook ${bundle.transcript.hookWpm} WPM | Title-Hook overlap ${Math.round(bundle.transcript.titleHookOverlapScore * 100)}% | Anti-patterns: ${bundle.transcript.hookAntiPatterns.length}`,
  );

  if (bundle.shortsDiagnostics) {
    const sd = bundle.shortsDiagnostics;
    lines.push(
      `Shorts 0-3s:  ${sd.hook0to3s.first3SecondsWordCount} words | Leading dead air: ${sd.hook0to3s.leadingDeadAirSeconds.toFixed(1)}s | Dead-air gaps: ${sd.pacing.deadAirGapCount} | Loop-friendly ending: ${sd.endingAndLoop.loopFriendlyEnding ? 'yes' : 'no'}`,
    );
    if (sd.fatalFlaws.length > 0) {
      lines.push(`Shorts Flaws: ${sd.fatalFlaws.slice(0, 3).join(' | ')}`);
    }
  }

  lines.push(
    `Comments:     ${bundle.comments.totalAnalyzed} analyzed (${bundle.comments.questions.length} questions, ${bundle.comments.critiques.length} critiques, ${bundle.comments.praise.length} praise, ${bundle.comments.timestampCallouts.length} timestamp callouts)`,
  );

  if (topWeaknesses.length > 0) {
    lines.push('Top Detected Weaknesses:');
    for (const signal of topWeaknesses) {
      const ts =
        signal.timestampSeconds !== undefined ? ` @ ${formatDuration(signal.timestampSeconds)}` : '';
      lines.push(`  - [${signal.severity.toUpperCase()} / ${signal.category}${ts}] ${signal.title}: ${signal.evidence}`);
    }
  }

  return lines.join('\n');
}

async function runDemo(args: string[]): Promise<void> {
  const fixtureDir = process.env.YT_AUDIT_FIXTURE_DIR || resolveBundledFixturesDir();
  if (!existsSync(fixtureDir)) {
    throw new Error(
      `Fixtures directory not found at "${fixtureDir}". Set YT_AUDIT_FIXTURE_DIR or ensure bundled fixtures/ exists.`,
    );
  }

  const selfTarget = args[0] ?? DEFAULT_DEMO_SELF_CHANNEL;
  const competitorTarget = args[1] ?? DEFAULT_DEMO_COMPETITOR_CHANNEL;

  const client = createYouTubeClient({ fixtureDir });
  const rubrics = await listRubrics();

  const [selfLongForm, compLongForm] = await Promise.all([
    fetchVideoAuditBundle(client, selfTarget, { contentType: 'long_form' }),
    fetchVideoAuditBundle(client, competitorTarget, { contentType: 'long_form' }),
  ]);

  const comparison = compareWithCompetitor(
    selfLongForm.bundle,
    compLongForm.bundle,
    compLongForm.recentVideos,
  );

  const output: string[] = [
    `${SERVER_NAME} v${SERVER_VERSION} — Offline Fixture Audit Demo`,
    `Fixture Dir: ${fixtureDir}`,
    `Loaded Rubrics (${rubrics.length}): ${rubrics.map((r) => r.id).join(', ')}`,
    '',
    formatBundleHighlights('1. SELF LATEST LONG-FORM AUDIT', selfLongForm.bundle),
    '',
  ];

  // Also demonstrate first-class Shorts auditing when Shorts exist in fixtures
  try {
    const selfShort = await fetchVideoAuditBundle(client, selfTarget, { contentType: 'shorts' });
    output.push(formatBundleHighlights('2. SELF LATEST SHORT AUDIT', selfShort.bundle));
    output.push('');
  } catch {
    output.push('=== 2. SELF LATEST SHORT AUDIT ===');
    output.push(`No Shorts fixtures found for ${selfTarget}.`);
    output.push('');
  }

  output.push('=== 3. SELF VS. COMPETITOR GAP SUMMARY ===');
  output.push(
    `Self: "${comparison.self.video.title}" (${formatOutlier(comparison.self.benchmark.outlierScore)}) vs Competitor: "${comparison.competitor.video.title}" (${formatOutlier(comparison.competitor.benchmark.outlierScore)})`,
  );
  if (comparison.keyDifferences.length > 0) {
    output.push('Key Differences:');
    for (const diff of comparison.keyDifferences.slice(0, 4)) {
      output.push(`  - ${diff}`);
    }
  }
  if (comparison.contentGaps.length > 0) {
    output.push('Top Unmet Viewer Demand / Content Gaps from Competitor Comments:');
    for (const gap of comparison.contentGaps.slice(0, 4)) {
      output.push(`  - [${gap.source}] ${gap.topic}: ${gap.evidence}`);
    }
  }
  if (comparison.actionableTakeaways.length > 0) {
    output.push('Actionable Next-Video Takeaways:');
    for (const takeaway of comparison.actionableTakeaways.slice(0, 4)) {
      output.push(`  - ${takeaway}`);
    }
  }

  output.push('');
  output.push(
    'Tip: Connect this server to Claude Desktop, Cursor, Windsurf, VS Code, Claude Code, or Antigravity via stdio (see docs/CLIENT_SETUP.md).',
  );

  process.stdout.write(`${output.join('\n')}\n`);
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  const first = argv[0];

  if (first === '--help' || first === '-h') {
    printHelp();
    return;
  }

  if (first === '--version' || first === '-v') {
    process.stdout.write(`${SERVER_NAME} v${SERVER_VERSION}\n`);
    return;
  }

  if (first === '--demo') {
    await runDemo(argv.slice(1));
    return;
  }

  if (first && first.startsWith('-')) {
    process.stderr.write(`Unknown option: ${first}\nRun "${SERVER_NAME} --help" for usage.\n`);
    process.exitCode = 1;
    return;
  }

  await startStdioServer();
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  const modulePath = fileURLToPath(import.meta.url);
  const entryPath = resolve(process.argv[1]);
  try {
    return realpathSync(modulePath) === realpathSync(entryPath);
  } catch {
    return modulePath === entryPath;
  }
}

if (isDirectExecution()) {
  runCli().catch((err) => {
    const message = err instanceof Error ? err.stack ?? err.message : String(err);
    process.stderr.write(`[${SERVER_NAME}] Fatal error: ${message}\n`);
    process.exit(1);
  });
}
