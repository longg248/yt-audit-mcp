# Changelog

All notable changes to `yt-audit-mcp` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-27

### Added
- **MCP Server (`stdio`) & CLI:** Executable `yt-audit-mcp` binary with `--help` (`-h`), `--version` (`-v`), and offline fixture-backed `--demo` mode.
- **7 MCP Tools:**
  - `resolve_channel` — Resolve `@handle`, channel URLs, `/shorts/` URLs, `/watch` URLs, channel IDs, or video IDs.
  - `get_latest_videos` — Fetch recent channel uploads with optional `content_type` filtering (`all`, `shorts`, `long_form`), channel baseline stats, and outlier scores.
  - `get_video_audit_bundle` — One-shot audit bundle combining metadata, baseline comparison, hook/intro/body/outro transcript diagnostics, WPM pacing windows, CTA/filler cues, categorized comments, Shorts diagnostics (when applicable), and ranked signals.
  - `get_video_transcript` — Timestamped captions + hook/pacing breakdown.
  - `get_video_comments` — Categorized viewer questions, critiques, praise, friction themes, and timestamp callouts.
  - `get_video_thumbnail` — Returns actual MCP `image` content blocks (base64 + `mimeType`) so vision-capable AI agents can audit thumbnail–title alignment directly.
  - `compare_with_competitor` — Size-normalized head-to-head comparison and unmet audience demand extraction from competitor comments.
- **5 Built-In MCP Prompts:**
  - `audit_latest_video`
  - `audit_latest_short`
  - `competitor_teardown`
  - `self_vs_competitor_gap`
  - `hook_doctor`
- **First-Class YouTube Shorts Auditing:**
  - Accurate Shorts detection (including YouTube's up-to-3-minute Shorts specification) and separated Short-vs-Short channel baselines.
  - Dedicated `shortsDiagnostics` (0–3s scroll-stop hook check, dead-air/pacing density, anti-outro/loop ending analysis, Shorts packaging/hashtag hygiene).
  - Official-guidance-backed `rubrics/shorts-audit.md` and `rubrics/formats/shorts.md`.
- **Editable Plain-Markdown Rubrics (`audit://rubrics/<id>`):**
  - Core rubrics: `youtube-audit`, `shorts-audit`, `competitor-teardown`, `hook-doctor`, `self-vs-competitor`.
  - Format overlays: `formats/tutorial`, `formats/vlog`, `formats/review`, `formats/shorts`.
  - Automatic runtime discovery for custom Markdown rubrics added under `rubrics/`.
- **Three Data Modes:** Zero-Config Public Mode (no API key required), YouTube Data API v3 Mode (`YOUTUBE_API_KEY`), and Offline Fixture Mode (`YT_AUDIT_FIXTURE_DIR`).
- **Open-Source Documentation & CI:** `README.md`, `CONTRIBUTING.md`, `LICENSE` (MIT), `docs/CLIENT_SETUP.md`, `docs/MAINTAINER_GUIDE.md`, `docs/ROADMAP.md`, GitHub issue/PR templates, and Node 20/22 GitHub Actions CI workflow.
