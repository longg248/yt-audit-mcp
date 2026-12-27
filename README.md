# `yt-audit-mcp`

> **Turn any AI agent into a brutal, evidence-driven YouTube strategist.**  
> Connect your own latest videos & Shorts—and any competitor's channel—to Claude Desktop, Cursor, Windsurf, VS Code, Claude Code, Antigravity, or any MCP host.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](https://nodejs.org/)
[![MCP Compatible](https://img.shields.io/badge/MCP-stdio-6f42c1.svg)](https://modelcontextprotocol.io/)

`yt-audit-mcp` is an open-source, English-first **Model Context Protocol (MCP)** server that pulls YouTube channel baselines, timestamped transcripts, categorized audience comments, Shorts diagnostics, and **actual thumbnail images**—and pairs them with editable plain-Markdown creator rubrics so AI agents deliver concrete, timestamped critiques instead of generic praise.

---

## Why `yt-audit-mcp` vs. Generic YouTube Transcript MCPs?

Generic YouTube MCPs dump a raw wall of caption text and leave your AI guessing. `yt-audit-mcp` pre-computes creator diagnostics and feeds structured evidence + visual thumbnails + strategist rubrics straight into your agent:

| Capability | Generic Transcript MCP | `yt-audit-mcp` |
| :--- | :---: | :---: |
| Raw caption download | Yes | Yes (XML & JSON3, language preference, auto/manual detection) |
| **Channel baseline & outlier score** (`views / medianViews`) | No | **Yes** — separates long-form vs. Shorts baselines |
| **0–30s Hook & 0–3s Shorts scroll-stop diagnostics** | No | **Yes** — flags greetings, housekeeping, early subscribe begs, dead air, & title–hook mismatch |
| **Pacing, WPM & 60s retention-drag windows** | No | **Yes** — pinpoints slow drags, filler density, & repeated phrases |
| **Thumbnail visual inspection** | URL string only | **Real MCP `image` content block** (base64) for vision-capable models |
| **Categorized comment mining** (questions, critiques, timestamps) | No | **Yes** — surfaces viewer pain points & follow-up video ideas |
| **First-class YouTube Shorts diagnostics** (up to 3 min) | No | **Yes** — 0–3s hook, dead-air gaps, anti-outro loop check, hashtag hygiene |
| **Competitor teardown & unmet demand gaps** | No | **Yes** — side-by-side deltas + unanswered competitor comments |
| **Built-in strategist rubrics editable by non-coders** | No | **Yes** — 9 plain-Markdown rubrics exposed via MCP Prompts & Resources |
| **Zero-config startup (no API key needed)** | Varies | **Yes** — works immediately; optional `YOUTUBE_API_KEY` unlocks full comments |

---

## Architecture

```mermaid
flowchart LR
    Agent["MCP Host / AI Agent (Claude Desktop, Cursor, Windsurf, VS Code, Claude Code)"]
    Server["yt-audit-mcp (stdio MCP Server)"]
    YT["YouTube Data Layer (Zero-Config Public / Data API v3 / Fixtures)"]
    Engine["Pure Diagnostics Engine (Baseline, Hook, Pacing, Comments, Shorts, Gaps)"]
    Rubrics["Plain-Markdown Rubrics (rubrics/*.md and rubrics/formats/*.md)"]

    Agent <-->|"Tools, Prompts, Resources, Image Blocks"| Server
    Server --> YT
    YT --> Engine
    Engine --> Server
    Rubrics -->|"audit://rubrics/*"| Server
```

---

## Key Features

- **Audit Your Own Latest Video (One Shot):** Pass `@yourhandle` or any video URL—`yt-audit-mcp` benchmarks it against your recent channel median, analyzes your `0–30s` hook and `60s` pacing windows, categorizes comment critiques/questions, fetches your thumbnail as an image block, and guides your AI to output a scored critique, Top 5 ranked weaknesses, 3 upgraded Title + Thumbnail concepts, a rewritten 30-second hook script, and a next-video checklist.
- **First-Class YouTube Shorts Auditing:** Built around official YouTube Shorts rules (including the **up-to-3-minute vertical/square Shorts specification** and **same-format baseline comparison**): checks `0–3s` scroll-stop hooks, leading/mid-video dead-air gaps, spoken WPM, retention-killing verbal outros vs. seamless loops, concise Shorts titles/hashtags, and pairs with YouTube Studio's *Stayed to watch* & *APV* flatline triage.
- **Competitor Teardowns & Content Gaps:** Compare your latest video or Short side-by-side against a competitor using size-normalized outlier scores, hook velocity, title structure, and **unanswered questions mined from competitor comments**.
- **Built for Non-Coder Creators Too:** Every coaching playbook lives as an easy-to-edit `.md` file in [`rubrics/`](./rubrics/). Drop a new `.md` file into `rubrics/formats/` and it is automatically discovered at runtime. See [`docs/MAINTAINER_GUIDE.md`](./docs/MAINTAINER_GUIDE.md).

---

## Operating Modes: Zero-Config vs. `YOUTUBE_API_KEY` vs. Offline Demo

| Feature | Zero-Config Public Mode *(Default)* | `YOUTUBE_API_KEY` Mode *(Free Data API v3)* | Offline Fixture Mode (`YT_AUDIT_FIXTURE_DIR`) |
| :--- | :---: | :---: | :---: |
| Setup required | **None** | Free Google Cloud API key | None (uses local JSON fixtures) |
| Resolve `@handle`, channel & video URLs | Yes | Yes (faster, official) | Yes |
| Latest videos & Shorts separation (`content_type`) | Yes (public feeds + watch metadata) | Yes (official Data API v3) | Yes |
| Timestamped transcripts & hook/pacing analysis | Yes (public caption tracks) | Yes (public caption tracks) | Yes |
| Shorts diagnostics (`0–3s` hook, dead air, loop check) | Yes | Yes | Yes |
| Thumbnail MCP `image` block for vision critique | Yes (`maxres` → `hq` fallback) | Yes (`maxres` → `hq` fallback) | Yes (fixture PNG) |
| **Full top & recent comment analysis** | Limited / best-effort *(warns cleanly)* | **Full (`commentThreads.list`)** | **Full (deterministic sample comments)** |

---

## 1-Minute Quick Start

Requires **Node.js 20+**.

### Try the Offline Demo Right Now (No API Key Needed)

```bash
git clone https://github.com/longg248/yt-audit-mcp.git
cd yt-audit-mcp
npm install
npm run demo
```

Or run the compiled CLI directly after `npm run build`:

```bash
node dist/index.js --demo
node dist/index.js --help
node dist/index.js --version
```

### Connect to Your AI Client

Add this **zero-config** snippet to **Claude Desktop** (`claude_desktop_config.json`), **Cursor** (`.cursor/mcp.json`), or **Windsurf** (`mcp_config.json`):

```json
{
  "mcpServers": {
    "yt-audit": {
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"]
    }
  }
}
```

Want full comment mining (viewer questions, critiques, and timestamp callouts)? Add `"env": { "YOUTUBE_API_KEY": "your-free-youtube-data-api-v3-key" }` inside `"yt-audit"`.

**Claude Code (1-liner):**
```bash
claude mcp add yt-audit -- npx -y yt-audit-mcp
```

> See **[`docs/CLIENT_SETUP.md`](./docs/CLIENT_SETUP.md)** for full copy-paste configs for **Claude Desktop, Cursor, Windsurf, VS Code (Copilot MCP), Claude Code, and generic MCP hosts** (both Zero-Config and `YOUTUBE_API_KEY` modes, plus local clone paths).

### What to Ask Your AI Agent Immediately
- *"Use `audit_latest_video` on `@myhandle` with format `tutorial`."*
- *"Run `audit_latest_short` on `@myhandle` and tell me why my latest Short flatlined."*
- *"Use `hook_doctor` on `https://www.youtube.com/watch?v=...` and rewrite my first 30 seconds."*
- *"Run `competitor_teardown` on `@competitor` for my indie dev SaaS niche."*
- *"Use `self_vs_competitor_gap` comparing `@myhandle` against `@competitor` on `shorts`."*

---

## MCP Reference

### Tools (7)

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `resolve_channel` | `input` | Resolve a `@handle`, channel URL, `/watch` or `/shorts` URL, `UC...` channel ID, or 11-char video ID to canonical channel info. |
| `get_latest_videos` | `channel_or_video`, `limit?` (1–25, default 10), `content_type?` (`all` \| `shorts` \| `long_form`) | Fetch recent uploads plus channel baseline statistics and per-video outlier scores. |
| `get_video_audit_bundle` | `channel_or_video`, `content_type?`, `language?` (default `"en"`), `max_comments?` (1–100, default 50), `recent_videos_limit?` (2–25, default 10) | **One-shot audit bundle** for a specific video/Short OR the latest upload of a channel: metadata, baseline comparison, hook/intro/body/outro transcript diagnostics, WPM pacing windows, filler/CTA cues, categorized comments, `shortsDiagnostics` (when a Short), and ranked `detectedSignals`. |
| `get_video_transcript` | `video_or_channel`, `content_type?`, `language?`, `include_segments?` (default `true`) | Timestamped transcript segments plus hook, pacing, filler, and CTA breakdown. |
| `get_video_comments` | `video_or_channel`, `content_type?`, `max_results?` (1–100, default 50), `order?` (`relevance` \| `time`) | Top or recent comments categorized into `questions`, `critiques`, `praise`, `timestampCallouts`, `frictionThemes`, and `followUpVideoIdeas`. |
| `get_video_thumbnail` | `video_or_channel`, `content_type?` | Returns an actual **MCP `image` content block** (`base64` + `mimeType`) alongside resolution/URL metadata so vision-capable agents can critique thumbnail–title alignment directly. |
| `compare_with_competitor` | `my_channel_or_video`, `competitor_channel_or_video`, `content_type?`, `language?`, `max_comments?` | Side-by-side comparison of your latest video/Short vs. a competitor: outlier & engagement deltas, title patterns, duration & hook WPM gaps, and unmet viewer demand mined from competitor comments. |

### Prompts (5)

| Prompt | Arguments | What It Does |
| :--- | :--- | :--- |
| `audit_latest_video` | `channel_or_video`, `format?` (`tutorial` \| `vlog` \| `review` \| `shorts`), `goal?` | Full self-audit workflow injecting `youtube-audit` (or `shorts-audit`) + optional format overlay and instructing the agent to fetch both the audit bundle and thumbnail image. |
| `audit_latest_short` | `channel_or_video`, `goal?`, `competitor_channel?` | Dedicated YouTube Shorts audit grounded in official Google/YouTube Shorts rules, 0–3s scroll-stop hooks, loop endings, and optional Shorts-vs-Shorts competitor comparison. |
| `competitor_teardown` | `competitor_channel_or_video`, `my_niche?`, `content_type?` | Reverse-engineers a competitor's outlier video/Short and mines their comments for counter-positioning angles tailored to your niche. |
| `self_vs_competitor_gap` | `my_channel`, `competitor_channel`, `content_type?` | Head-to-head gap analysis comparing packaging, thumbnails, hooks, pacing, and audience demand between your channel and a competitor. |
| `hook_doctor` | `channel_or_video`, `content_type?` | Line-by-line surgical teardown of `0–30s` (or `0–3s` for Shorts) with 3 ready-to-read replacement hook scripts. |

### Resources (`audit://rubrics/<id>`)

All 9 built-in rubrics live as plain Markdown files under `rubrics/` and are exposed via MCP Resources (plus any custom `.md` file you add to `rubrics/` or `rubrics/formats/`):

- **Core Rubrics:** `audit://rubrics/youtube-audit`, `audit://rubrics/shorts-audit`, `audit://rubrics/competitor-teardown`, `audit://rubrics/hook-doctor`, `audit://rubrics/self-vs-competitor`
- **Format Overlays:** `audit://rubrics/formats/tutorial`, `audit://rubrics/formats/vlog`, `audit://rubrics/formats/review`, `audit://rubrics/formats/shorts`

### CLI Flags & Environment Variables

- **CLI Flags:** `--help` (`-h`), `--version` (`-v`), `--demo` (runs an offline fixture-backed long-form + Shorts + competitor gap demo).
- **Environment Variables** (see [`.env.example`](./.env.example)):
  - `YOUTUBE_API_KEY` *(optional)* — YouTube Data API v3 key for full comment threads and structured API queries.
  - `YT_AUDIT_FIXTURE_DIR` *(optional)* — Directory path for deterministic offline JSON fixtures.

---

## Example Audit Output

Below is a condensed excerpt of what an AI agent produces when running `audit_latest_video` with `yt-audit-mcp`:

```markdown
### 1. Executive Verdict & Scorecard
This upload is underperforming your long-form baseline at **0.55x median views** (11,200 vs. 20,400 median),
driven primarily by an early retention leak: the first 21 seconds are spent on greetings, upload apologies,
and a premature subscribe ask before mentioning the title's subject (`titleHookOverlapScore: 0.14`).

| Dimension | Score | Primary Evidence |
| :--- | :---: | :--- |
| Title & Thumbnail Packaging | 5/10 | 74-char title truncates on mobile; thumbnail repeats 5 title words |
| 0–30s Hook & Click-Promise | 3/10 | `0:00–0:21` "Hey guys welcome back... sorry for the late upload... hit subscribe" (112 WPM) |
| Pacing & Retention Risk | 5/10 | Slow setup drag at `2:00–3:00` (104 WPM vs. 148 overall); 4.8 fillers / 100 words |
| Audience & Comment Friction | 6/10 | 4 comments flag low mic volume (`"hard to hear at 3:40"`); 6 unanswered questions on deployment |
| Performance vs. Baseline | 4/10 | `0.55x` median views (`underperforming`), like rate `-18%` vs. channel median |
| Outro & Next-Click Loop | 5/10 | Early sign-off cue at `11:02` ("So yeah, that's pretty much it...") leaves 48s tail drop |
| **Overall Diagnostic Score** | **4.6/10** | Biggest lever: cut 0–21s housekeeping + sharpen title under 58 chars |

### 2. Top 5 Weaknesses Ranked by CTR & Retention Impact
1. **Delayed Click Promise & Housekeeping Intro `[Retention — High]`**
   - Evidence: `0:00–0:21` contains `generic_greeting`, `housekeeping`, and `early_subscribe_beg`; title promise isn't confirmed until `0:24`.
   - Fix: Delete `0:00–0:21` completely; open on the working result at `0:00`.
2. **Mobile-Truncated, Low-Curiosity Title `[CTR — High]`**
   ...

### 4. 3 Improved Title + Thumbnail Concepts
1. **Outcome / Proof:** `I Replaced 4 APIs with 1 Local MCP Server (Zero Cost)`
   - **Thumbnail:** Split diagram (`4 red X icons → 1 glowing green box`) | **Text:** `1 SERVER`
...

### 5. Rewritten 30-Second Hook Script (Ready to Read)
- **[0:00–0:05]** `[Visual: Live terminal running 1-command audit]` "In 30 seconds, this single local MCP server audited my entire YouTube channel without an API key."
- **[0:05–0:15]** `[Visual: Messy copy-paste transcript window]` "Normally, pasting raw transcripts into ChatGPT gives you generic fluff—because it can't see your channel baseline, pacing drags, or thumbnail."
- **[0:15–0:30]** `[Visual: Scorecard + Step 1 screen]` "I'll show you the exact 3-file setup I built so your AI flags real retention leaks—starting with the baseline engine."

### 7. Next-Video Action Checklist
- [ ] First sentence validates title & thumbnail promise within 5 seconds (zero greeting/apology)
- [ ] Normalize vocal audio to -14 LUFS before export (fixes 4 viewer mic-volume critiques)
- [ ] Keep title <= 58 chars with <= 3 words on thumbnail that complement (not repeat) the title
```

---

## First-Class Shorts Auditing & Official Google/YouTube References

Our Shorts diagnostics (`shortsDiagnostics`) and [`rubrics/shorts-audit.md`](./rubrics/shorts-audit.md) are grounded directly in official Google & YouTube documentation:

- **Up-to-3-Minute Shorts Specification (Oct 2024):** Square (`1:1`) or vertical (`9:16`) uploads up to 180 seconds qualify as Shorts ([YouTube Help: 3-minute Shorts](https://support.google.com/youtube/answer/15424877?hl=en), [YouTube Blog](https://blog.youtube/news-and-events/tall-updates-coming-to-shorts/)). Shorts over 60 seconds with active Content ID claims are globally blocked ([Audio & Content ID rules](https://support.google.com/youtube/answer/13486873?hl=en)).
- **Views vs. Engaged Views (Mar 2025 / Aug 2026):** Public `views` count every play/replay from frame 1, while retention and monetization remain anchored on **Engaged Views** ([Shorts View Counting Update](https://support.google.com/youtube/thread/333869549/a-change-to-how-we-count-views-on-shorts?hl=en), [Engaged Views Explained](https://blog.youtube/inside-youtube/engaged-views-youtube-explained/)).
- **Ranking Signals, Same-Format Baselines & Originality:** YouTube ranks Shorts by *Stayed to watch*, AVD, APV/rewatches, likes, and satisfaction surveys, explicitly advising creators to compare same-format videos only ([Shorts Discovery FAQ](https://support.google.com/youtube/answer/11914225?hl=en&co=YOUTUBE._YTVideoType%3Dshorts), [Shorts Performance](https://support.google.com/youtube/answer/12942217?hl=en&co=YOUTUBE._YTVideoType%3Dshorts), [Prioritizing Original Content](https://support.google.com/youtube/thread/470890423?hl=en)).
- **Creative & Packaging Specs:** 1–2 second hooks (*Shock → Intrigue → Satisfy*) ([YouTube Shorts Deep Dive](https://blog.youtube/creator-and-artist-stories/youtube-shorts-deep-dive/)), `9:16` thumbnails ([Thumbnails Help](https://support.google.com/youtube/answer/72431?hl=en)), hashtag caps (`> 60` ignored; up to 3 shown) ([Hashtag Policy](https://support.google.com/youtube/answer/6390658?hl=en)), UI Safe Zones ([Visual Guides](https://support.google.com/youtube/answer/16215842?hl=en&co=GENIE.Platform%3DAndroid)), and Related Video linking ([Related Video Help](https://support.google.com/youtube/answer/14075157?hl=en)).

---

## Roadmap (v2: YouTube Analytics OAuth)

Public endpoints and YouTube Data API v3 cannot expose private YouTube Studio retention graphs or impressions CTR. **v2.0** adds optional local OAuth 2.0 integration with the [YouTube Analytics API](https://developers.google.com/youtube/analytics/metrics) for your own channel to unlock:

- **True Audience Retention Curves** (`audienceWatchRatio`) aligned line-by-line with transcript timestamps.
- **Real Impressions & CTR** to cleanly separate packaging problems from opening retention leaks.
- **Official Shorts Analytics** (`engagedViews`, `averageViewPercentage`, and `creatorContentType==SHORTS` rewatch curves).

Read the full plan in **[`docs/ROADMAP.md`](./docs/ROADMAP.md)**.

---

## Contributing & Maintainer Guides

- **Non-coder founder or creator?** Read **[`docs/MAINTAINER_GUIDE.md`](./docs/MAINTAINER_GUIDE.md)** to customize rubrics in plain Markdown, test with `npm run demo`, and accept community PRs.
- **Want to contribute a rubric, bug fix, or feature?** Read **[`CONTRIBUTING.md`](./CONTRIBUTING.md)**—no coding required for rubric PRs!

---

## License

MIT License — see [`LICENSE`](./LICENSE).
