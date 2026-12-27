# Contributing to `yt-audit-mcp`

Thank you for helping make YouTube video diagnostics sharper, more honest, and accessible to every creator!

**You do NOT need to be a programmer to contribute.** Some of the highest-impact contributions to `yt-audit-mcp` are plain-English improvements to our Markdown audit rubrics (`rubrics/*.md`), niche format overlays (`rubrics/formats/*.md`), documentation, and real-world creator feedback.

---

## Ways to Contribute

### 1. Improve or Add Audit Rubrics (No Coding Required!)
All evaluation frameworks live as plain Markdown files under [`rubrics/`](./rubrics/):
- Core rubrics: `youtube-audit.md`, `shorts-audit.md`, `competitor-teardown.md`, `hook-doctor.md`, `self-vs-competitor.md`
- Format overlays: `rubrics/formats/` (`tutorial.md`, `vlog.md`, `review.md`, `shorts.md`)

**What makes a great rubric contribution?**
- Sharp, evidence-driven criteria (e.g., specific pacing signals, hook failure patterns, thumbnail alignment checks, or niche-specific retention traps).
- Anti-fluff rules that force AI agents to cite timestamps, numbers, and comment quotes rather than generic praise.
- Real creator craft backed by official YouTube guidance or repeatable field results.

**How to submit a rubric improvement right from GitHub (zero terminal needed):**
1. Open the file you want to improve inside `rubrics/` on GitHub.
2. Click the **pencil icon** ("Edit this file").
3. Make your edits in plain Markdown.
4. Click **Commit changes...** → choose **Create a new branch and start a pull request**.
5. Fill out the short PR checklist and submit!

Prefer to suggest a new niche rubric (like Gaming, Podcast Clips, Finance, or Cooking) first? Open a [Rubric Suggestion issue](./.github/ISSUE_TEMPLATE/rubric-suggestion.md).

### 2. Improve Documentation & Setup Guides
- Clarify setup steps in [`README.md`](./README.md) or [`docs/CLIENT_SETUP.md`](./docs/CLIENT_SETUP.md).
- Add copy-paste MCP configs for newly supported AI clients.
- Fix typos, broken links, or confusing examples.

### 3. Report Bugs or Edge Cases
YouTube occasionally changes public page HTML, caption track formats, or Shorts layouts. If a channel handle, URL format, transcript, or Shorts detection breaks:
1. Open a [Bug Report](./.github/ISSUE_TEMPLATE/bug-report.md).
2. Share the input format (e.g., `@handle`, `/shorts/...`), whether you used Zero-Config mode or `YOUTUBE_API_KEY`, and your Node.js version.

### 4. Contribute Code (TypeScript / Node.js)
We welcome PRs improving YouTube data extraction, transcript/comment diagnostics, Shorts heuristics, MCP tools/prompts, and test coverage.

---

## Local Development Setup (For Code Contributors)

**Requirements:** Node.js 20+ (Node 22 recommended) and `npm`.

```bash
git clone https://github.com/longg248/yt-audit-mcp.git
cd yt-audit-mcp
npm install
```

### Useful Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run typecheck` | Run TypeScript strict type checking (`tsc --noEmit`) |
| `npm run build` | Compile TypeScript into `dist/` |
| `npm test` | Run all unit and MCP stdio integration tests (offline via fixtures) |
| `npm run demo` | Print a deterministic fixture-backed audit summary to verify end-to-end output |
| `npm run dev` | Run the MCP server directly from TypeScript source |

### Engineering Standards
- **Never write logs to `stdout` in MCP server mode.** Stdout is reserved strictly for JSON-RPC frames; use `stderr` for diagnostics.
- **Keep tests 100% deterministic and offline.** Mock `fetch` or use fixture files in `fixtures/` so CI never relies on live YouTube requests.
- **Degrade gracefully.** Missing captions, disabled comments, private videos, or rate limits should return structured warnings or clear actionable error messages—never unhandled crashes.
- **Keep docs synchronized.** If you add or rename an MCP tool, prompt, resource URI, CLI flag, or environment variable, update `README.md` and `docs/CLIENT_SETUP.md` in the same PR.

---

## Pull Request Checklist

Before opening a PR, please check:
- [ ] For code changes: `npm run typecheck`, `npm run build`, and `npm test` all pass locally.
- [ ] For rubric changes: criteria stay concise, evidence-driven, and avoid vague praise.
- [ ] Documentation matches any new tools, prompts, rubrics, or flags.
- [ ] Changes stay focused on one clear improvement.

---

## Community Standards

Be respectful, direct, and constructive. Critique ideas and videos with evidence, never attack people. By participating in this repository, you agree to keep this project welcoming for both non-technical YouTube creators and open-source engineers.
