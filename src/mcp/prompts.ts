import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getRubric } from '../rubrics/index.js';
import {
  auditLatestShortPromptArgs,
  auditLatestVideoPromptArgs,
  competitorTeardownPromptArgs,
  hookDoctorPromptArgs,
  selfVsCompetitorGapPromptArgs,
} from './schemas.js';

async function loadRubricSection(rubricId: string, fallbackHeading: string): Promise<string> {
  const doc = await getRubric(rubricId);
  if (!doc) {
    return `## ${fallbackHeading}\n(Rubric "${rubricId}" was not found on disk; apply strict evidence-based YouTube creator diagnostics citing exact timestamps, metrics, and viewer comments.)`;
  }
  return `<!-- Source rubric: ${doc.uri} -->\n${doc.content.trim()}`;
}

/**
 * Registers all 5 guided YouTube creator audit prompts on the MCP server.
 * Each prompt dynamically embeds the live Markdown rubric(s) from `rubrics/` so
 * maintainers can refine audit frameworks without writing code.
 */
export function registerPrompts(server: McpServer): void {
  // 1. audit_latest_video
  server.registerPrompt(
    'audit_latest_video',
    {
      title: 'Audit Latest YouTube Video',
      description:
        'Run a brutally honest, evidence-driven audit of your latest YouTube video (or a specific video URL) with ranked weaknesses, rewritten titles/thumbnails, rewritten hook script, and next-video checklist.',
      argsSchema: auditLatestVideoPromptArgs,
    },
    async ({ channel_or_video, format, goal }) => {
      const isShortsFormat = format === 'shorts';
      const primaryRubricId = isShortsFormat ? 'shorts-audit' : 'youtube-audit';
      const primaryRubric = await loadRubricSection(primaryRubricId, 'YouTube Video Audit Rubric');
      const formatRubric = format
        ? await loadRubricSection(`formats/${format}`, `Format Overlay: ${format}`)
        : null;

      const contentTypeHint = isShortsFormat ? 'shorts' : 'all';
      const goalLine = goal ? `- Primary creator goal: **${goal}**` : '- Primary creator goal: maximize CTR, early retention, and viewer satisfaction.';
      const formatLine = format ? `- Content format lens: **${format}**` : '- Content format lens: infer from video metadata (`videoFormat` / `isShort`, duration, and transcript).';

      const sections = [
        `You are an elite, no-fluff YouTube growth strategist auditing \`${channel_or_video}\`.`,
        '',
        '### Step 1 — Gather Real Evidence via MCP Tools (Required)',
        `1. Call \`get_video_audit_bundle\` with \`{ "channel_or_video": "${channel_or_video}", "content_type": "${contentTypeHint}" }\`.`,
        `2. Call \`get_video_thumbnail\` with \`{ "video_or_channel": "${channel_or_video}", "content_type": "${contentTypeHint}" }\` so you can visually inspect the thumbnail alongside the title.`,
        '3. If `video.isShort` is true and you did not load the Shorts rubric below, also read resource `audit://rubrics/shorts-audit`.',
        '',
        '### Context',
        formatLine,
        goalLine,
        '',
        '### Step 2 — Apply Rubric Strictly',
        'Do NOT give generic praise or speculation. Every critique must cite exact metrics (outlier score, baseline delta, WPM, title-hook overlap), timestamps, or verbatim transcript/comment quotes from the tool output. If any data was unavailable (check `warnings`), state that transparently instead of guessing.',
        '',
        primaryRubric,
      ];

      if (formatRubric) {
        sections.push('', '---', '', '### Format-Specific Overlay', '', formatRubric);
      }

      return {
        description: `Evidence-backed YouTube audit workflow for ${channel_or_video}`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: sections.join('\n'),
            },
          },
        ],
      };
    },
  );

  // 2. audit_latest_short
  server.registerPrompt(
    'audit_latest_short',
    {
      title: 'Audit Latest YouTube Short',
      description:
        'First-class YouTube Shorts audit grounded in official YouTube Shorts rules (up to 3 min vertical/square, 0–3s scroll-stop hook, pacing/dead-air, anti-outro seamless loop, Shorts-only baseline, and flatline triage).',
      argsSchema: auditLatestShortPromptArgs,
    },
    async ({ channel_or_video, goal, competitor_channel }) => {
      const shortsRubric = await loadRubricSection('shorts-audit', 'YouTube Shorts Audit Rubric');
      const goalLine = goal
        ? `- Primary Shorts goal: **${goal}**`
        : '- Primary Shorts goal: maximize "Stayed to watch" (0–3s scroll-stop), Average % Viewed / rewatches (looping), and engaged views.';

      const toolSteps = [
        `1. Call \`get_video_audit_bundle\` with \`{ "channel_or_video": "${channel_or_video}", "content_type": "shorts" }\`.`,
        `2. Call \`get_video_thumbnail\` with \`{ "video_or_channel": "${channel_or_video}", "content_type": "shorts" }\` (evaluate frame branding for Channel Page grid & Search, noting that the Shorts Feed auto-plays frame 1).`,
      ];

      if (competitor_channel) {
        toolSteps.push(
          `3. Call \`compare_with_competitor\` with \`{ "my_channel_or_video": "${channel_or_video}", "competitor_channel_or_video": "${competitor_channel}", "content_type": "shorts" }\` to benchmark Shorts hook speed, duration, and unmet comment demand.`,
        );
      }

      const text = [
        `You are a specialist YouTube Shorts strategist auditing the latest Short for \`${channel_or_video}\`.`,
        '',
        '### Step 1 — Gather Shorts Evidence via MCP Tools (Required)',
        ...toolSteps,
        '',
        '### Context',
        goalLine,
        competitor_channel ? `- Benchmark competitor: \`${competitor_channel}\` (Shorts-vs-Shorts).` : '- Compare strictly against the channel\'s Shorts baseline (`baseline.baselineScope`), never mixing long-form medians.',
        '',
        '### Step 2 — Apply Official Shorts Audit Framework',
        'Cite exact `shortsDiagnostics` values (`0:00–0:03` hook text, leading dead air, WPM, dead-air gap timestamps, ending/outro check, hashtag count, Shorts outlier score) and comment quotes. Clearly separate public/Data API evidence from YouTube Studio-only metrics ("Viewed vs. swiped away" / "Engaged views" / APV) when providing flatline triage.',
        '',
        shortsRubric,
      ].join('\n');

      return {
        description: `First-class YouTube Shorts audit workflow for ${channel_or_video}`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text,
            },
          },
        ],
      };
    },
  );

  // 3. competitor_teardown
  server.registerPrompt(
    'competitor_teardown',
    {
      title: 'Competitor Video Teardown',
      description:
        'Reverse-engineer why a competitor video or channel is outperforming (packaging, hook mechanics, pacing) and mine their comments for unmet viewer demand you can win with.',
      argsSchema: competitorTeardownPromptArgs,
    },
    async ({ competitor_channel_or_video, my_niche, content_type }) => {
      const effectiveContentType = content_type ?? 'all';
      const teardownRubric = await loadRubricSection(
        'competitor-teardown',
        'Competitor Video Teardown Rubric',
      );
      const shortsOverlay =
        effectiveContentType === 'shorts'
          ? await loadRubricSection('shorts-audit', 'YouTube Shorts Audit Rubric')
          : null;

      const sections = [
        `You are a competitive YouTube strategist tearing down \`${competitor_channel_or_video}\`.`,
        '',
        '### Step 1 — Gather Competitor Intelligence via MCP Tools (Required)',
        `1. Call \`get_latest_videos\` with \`{ "channel_or_video": "${competitor_channel_or_video}", "limit": 10, "content_type": "${effectiveContentType}" }\` to identify their channel baseline and recent outliers.`,
        `2. Call \`get_video_audit_bundle\` with \`{ "channel_or_video": "${competitor_channel_or_video}", "content_type": "${effectiveContentType}" }\` to inspect their hook, pacing, and comment questions/critiques.`,
        `3. Call \`get_video_thumbnail\` with \`{ "video_or_channel": "${competitor_channel_or_video}", "content_type": "${effectiveContentType}" }\` to analyze their visual packaging and title alignment.`,
        '',
        '### Context',
        my_niche
          ? `- My channel niche / target audience: **${my_niche}** — tailor every counter-programming angle and follow-up idea to this niche.`
          : '- Tailor counter-programming angles to a creator competing for the same viewer intent.',
        `- Target content filter: \`${effectiveContentType}\`.`,
        '',
        '### Step 2 — Deliver Actionable Teardown',
        'Separate what is replicable (hook structure, angle, pacing, unanswered viewer questions) from non-replicable channel advantages (existing subscriber scale). Cite exact metrics, timestamps, and verbatim competitor comments.',
        '',
        teardownRubric,
      ];

      if (shortsOverlay) {
        sections.push('', '---', '', '### Shorts Teardown Lens', '', shortsOverlay);
      }

      return {
        description: `Competitor teardown workflow for ${competitor_channel_or_video}`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: sections.join('\n'),
            },
          },
        ],
      };
    },
  );

  // 4. self_vs_competitor_gap
  server.registerPrompt(
    'self_vs_competitor_gap',
    {
      title: 'Self vs. Competitor Gap Analysis',
      description:
        'Side-by-side comparison of your latest video (or Short) against a competitor to pinpoint packaging, hook, pacing, engagement, and content-gap opportunities.',
      argsSchema: selfVsCompetitorGapPromptArgs,
    },
    async ({ my_channel, competitor_channel, content_type }) => {
      const effectiveContentType = content_type ?? 'all';
      const gapRubric = await loadRubricSection(
        'self-vs-competitor',
        'Self vs. Competitor Gap Rubric',
      );

      const text = [
        `You are a YouTube growth strategist comparing \`${my_channel}\` (creator's own channel/video) against \`${competitor_channel}\` (competitor).`,
        '',
        '### Step 1 — Gather Side-by-Side Evidence via MCP Tools (Required)',
        `1. Call \`compare_with_competitor\` with \`{ "my_channel_or_video": "${my_channel}", "competitor_channel_or_video": "${competitor_channel}", "content_type": "${effectiveContentType}" }\`.`,
        `2. Call \`get_video_thumbnail\` for \`${my_channel}\` (with \`content_type: "${effectiveContentType}"\`) AND \`get_video_thumbnail\` for \`${competitor_channel}\` (with \`content_type: "${effectiveContentType}"\`) so you can directly compare visual clarity, contrast, and click promise.`,
        '3. If either video is a Short (`videoFormat === "short"`), ensure you evaluate 0–3s scroll-stop hooks and loop endings (read `audit://rubrics/shorts-audit` if helpful).',
        '',
        '### Step 2 — Produce High-Impact Gap Diagnosis',
        'Focus on controllable execution gaps (title clarity, thumbnail curiosity, opening hook speed, pacing, unanswered competitor comments) rather than raw subscriber count differences. Back every point with exact numbers and quotes.',
        '',
        gapRubric,
      ].join('\n');

      return {
        description: `Side-by-side gap audit comparing ${my_channel} vs ${competitor_channel}`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text,
            },
          },
        ],
      };
    },
  );

  // 5. hook_doctor
  server.registerPrompt(
    'hook_doctor',
    {
      title: 'Hook Doctor (0–30s / 0–3s Opening Surgery)',
      description:
        'Deep surgical teardown and word-for-word rewrite of a video opening hook (0–30s for long-form, 0–3s scroll-stop for Shorts) aligned tightly with its title and thumbnail promise.',
      argsSchema: hookDoctorPromptArgs,
    },
    async ({ channel_or_video, content_type }) => {
      const effectiveContentType = content_type ?? 'all';
      const hookRubric = await loadRubricSection('hook-doctor', 'Hook Doctor Rubric');

      const text = [
        `You are the "Hook Doctor" — a specialist in YouTube opening retention diagnosing \`${channel_or_video}\`.`,
        '',
        '### Step 1 — Gather Opening Evidence via MCP Tools (Required)',
        `1. Call \`get_video_transcript\` with \`{ "video_or_channel": "${channel_or_video}", "content_type": "${effectiveContentType}", "include_segments": true }\`.`,
        `2. Call \`get_video_audit_bundle\` with \`{ "channel_or_video": "${channel_or_video}", "content_type": "${effectiveContentType}" }\` to verify title-hook overlap, anti-patterns, and Shorts 0–3s diagnostics if applicable.`,
        `3. Call \`get_video_thumbnail\` with \`{ "video_or_channel": "${channel_or_video}", "content_type": "${effectiveContentType}" }\` to check click-promise continuity from thumbnail + title into second 0:00.`,
        '',
        '### Step 2 — Perform Hook Surgery',
        'Quote the exact existing opening line-by-line with timestamps, diagnose every friction point (greeting, housekeeping, dead air, delayed payoff, click mismatch, early subscribe beg), and write 3 ready-to-read replacement hooks (tailored to 0–30s for long-form OR 0–3s + 15s mini-arc for Shorts) with visual cues and target word counts.',
        '',
        hookRubric,
      ].join('\n');

      return {
        description: `Opening hook surgical audit and rewrite for ${channel_or_video}`,
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text,
            },
          },
        ],
      };
    },
  );
}
