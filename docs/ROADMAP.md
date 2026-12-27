# `yt-audit-mcp` Roadmap

`yt-audit-mcp` is built in deliberate phases so creators can get value **immediately with zero OAuth setup**, while laying a clean foundation for deeper YouTube Studio analytics in v2.

---

## v0.1 — Zero-Config Diagnostics, Shorts & Competitor Intelligence (Current)

- **Zero-Config + Optional API Key Architecture**
  - Works out of the box with public YouTube feeds, watch-page metadata, captions/transcripts, and thumbnails.
  - Optional `YOUTUBE_API_KEY` (YouTube Data API v3) unlocks full comment mining, richer statistics, and higher reliability.
  - Offline fixture mode (`YT_AUDIT_FIXTURE_DIR`) for deterministic demos and automated CI testing.
- **Self-Audit & Competitor Teardown Tools**
  - Channel resolution (`@handle`, URLs, `/shorts/`, channel IDs, video IDs).
  - Channel baseline & outlier scoring (`underperforming`, `on_par`, `outperforming`, `breakout`), with separate long-form vs. Shorts baseline awareness.
  - One-shot video audit bundle: 0–30s hook anti-pattern detection, WPM & 60-second pacing windows, filler/CTA cues, comment categorization (questions, critiques, praise, timestamp callouts), and ranked diagnostic signals.
  - Actual MCP `image` content blocks for thumbnails so vision-capable AI agents can critique thumbnail–title alignment directly.
  - Side-by-side self vs. competitor comparison & unmet audience demand extraction.
- **First-Class YouTube Shorts Auditing**
  - Dedicated Shorts detection, Shorts-specific diagnostics (0–3s scroll-stop hook, dead-air/pacing density, anti-outro & seamless loop analysis, title/hashtag hygiene), and official-guidance-backed Shorts audit rubric.
- **Editable Plain-Markdown Rubrics**
  - Core rubrics + format overlays (`tutorial`, `vlog`, `review`, `shorts`) exposed as MCP Resources and Prompts so non-coders can evolve the coaching brain without touching TypeScript.

---

## v0.2 — Deeper Content Craft & Workflow Ergonomics (Planned)

- **Multi-Video Trend Audits:** Compare your last 5–10 uploads to spot recurring hook or title habits across your channel rather than auditing one video at a time.
- **Thumbnail Gallery Comparison:** Side-by-side thumbnail fetches against a competitor's recent top 3 outliers so vision agents can audit visual differentiation in Suggested Feeds.
- **More Community Format Rubrics:** Niche overlays contributed by creators—e.g., `formats/podcast-clips.md`, `formats/gaming.md`, `formats/essay.md`, `formats/finance.md`, `formats/faceless.md`.
- **Chapter & Retention-Beat Mapping:** Automatically align video chapters with transcript pacing valleys and comment timestamp spikes.
- **Exportable Audit Reports:** Optional Markdown/JSON report saving to track improvements upload over upload.

---

## v2.0 — YouTube Analytics OAuth Integration (True Studio Retention & CTR)

Today (v0.1), public YouTube endpoints and YouTube Data API v3 cannot access private YouTube Studio metrics. **v2.0** will introduce optional, local-only OAuth 2.0 integration with the **YouTube Analytics API** for your own channel:

- **True Retention Curves (`elapsedVideoTimeRatio` / `audienceWatchRatio`):** Match exact drop-off cliffs in your retention graph directly to the exact sentence spoken in the transcript!
- **Real Impressions & Click-Through Rate (CTR):** Separate packaging problems (low CTR, high AVD) from delivery problems (high CTR, sharp 0–30s drop-off) with zero guesswork.
- **Official Shorts Analytics & Retention Metrics:** Pull `views`, **`engagedViews`** (so `engagedViews / views` proxies stay-past-opening), `averageViewDuration`, `averageViewPercentage`, and `audienceWatchRatio` (100-bucket retention curves where `> 1.0` reveals rewatches/loops) filtered by `creatorContentType==SHORTS` via the YouTube Analytics API. *(Note: YouTube Studio's "Shown in feed" and "Viewed vs. swiped away / Stayed to watch" percentages are currently Studio-only and not exposed in public APIs—we will pair them with guided Studio check-ins until YouTube exposes them via API.)*
- **Traffic Source Breakdown:** Diagnose whether Browse, Suggested, Search, or Shorts Feed drove performance—and tailor title/thumbnail rewrites to the right discovery surface.
- **Pre-Publish Packaging Sandbox:** Feed draft titles, thumbnail images, and draft scripts into the same MCP server to score them *before* you hit publish.

---

## Want to Shape the Roadmap?

- Suggest a new rubric or niche overlay using the [Rubric Suggestion template](../.github/ISSUE_TEMPLATE/rubric-suggestion.md).
- Open an issue or pull request—non-coder creator perspectives are just as valuable as code!
