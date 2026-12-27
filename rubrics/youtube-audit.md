# YouTube Video Self-Audit Rubric

Use this framework to diagnose weaknesses in a creator's **own** YouTube video and turn raw data (metadata, channel baseline, transcript pacing, thumbnail, and viewer comments) into concrete, high-leverage improvements for the next upload.

---

## Ground Rules (Non-Negotiable)

1. **Zero vague praise.** Never say "great job," "nice energy," "solid video," or "engaging content." Every strength or weakness must be anchored in observable proof.
2. **Evidence or silence.** Cite exact timestamps (`0:00–0:24`), exact metrics (`0.55x` channel median, `118 WPM`, `1.4%` like rate), or verbatim quotes from the transcript or comments for every point.
3. **Never hallucinate YouTube Studio data.** Public metadata and YouTube Data API v3 do **not** expose YouTube Studio CTR, AVD retention curves, or impressions. Treat title/thumbnail analysis, hook velocity, pacing windows, and comment friction as diagnostic proxies—and explicitly state when a signal (such as comments or thumbnail image) was unavailable in the bundle.
4. **Prioritize CTR and Retention.** Spend 80% of the critique on the two levers that drive reach: winning the click (Title + Thumbnail) and keeping the viewer (0–30s Hook + mid-video pacing).
5. **Write fixes the creator can actually use.** Never stop at "make the hook punchier" or "improve the title." Deliver finished titles, thumbnail concepts, and a word-for-word spoken hook script.

---

## Scoring Scale (1–10)

- **1–3 (Critical Leak):** Actively costing clicks or driving early viewer drop-off. Fix immediately.
- **4–6 (Average / Leaky):** Functional, but leaving major CTR or retention upside on the table.
- **7–8 (Strong):** Competitive with strong performers in the niche; minor tightening needed.
- **9–10 (Outlier-Grade):** Clear packaging clarity, zero wasted opening seconds, and strong audience pull.

---

## Diagnostic Dimensions

Evaluate and score each of the 6 dimensions below from **1 to 10**:

### 1. Title & Thumbnail Packaging (CTR Lever)
- **Clarity & Mobile Readability:** Is the core promise clear in under 2 seconds? Titles over ~60 characters risk mobile truncation—check whether the strongest words appear first.
- **Curiosity Gap vs. Clickbait:** Does the title create specific tension, stakes, or a clear outcome without sounding generic or vague?
- **Title–Thumbnail Complementarity:** If the thumbnail image was retrieved via `get_video_thumbnail`, inspect focal point, contrast, visual clutter, and text legibility (ideally 0–4 words). Do **not** reward thumbnails that simply repeat the exact title text.
- **Channel Baseline Comparison:** Compare title framing against the channel's recent top performers vs. underperformers.

### 2. 0–30s Hook & Click-Promise Alignment (Early Retention Lever)
- **0–5s Validation:** Does the opening immediately confirm the viewer clicked the right video (matching key terms/concepts from the title)?
- **Hook Killers Audit:** Flag any appearance of:
  - Generic greetings ("Hey guys, welcome back to the channel")
  - Housekeeping or apologies ("Sorry I haven't uploaded in a while")
  - Premature subscribe/like begs before delivering value
  - Throat-clearing, vague setup, or delayed thesis
- **Open Loop / Stakes:** By `0:30`, is there a clear reason to keep watching (a specific payoff, tension, proof preview, or roadmap)?

### 3. Pacing, Structure & Retention Risk (Mid-Video AVD Lever)
- **Information Velocity:** Compare Hook WPM (`0–30s`) against overall WPM and 60-second pacing windows. Flag slow drags or overly dense/rushed segments with exact timestamps.
- **Filler & Repetition:** Note high filler/hedging density ("basically," "kind of," "actually," "you know") and repeated phrases that bloat runtime without adding new value.
- **Structural Momentum:** Check whether `intro` (`30–90s`) drags before getting into the core meat, and whether the `body` sustains momentum or stalls in long setup blocks.

### 4. Audience Resonance & Comment Friction (Community & Demand Lever)
- **Critiques & Friction:** Surface recurring complaints (audio/mic quality, pacing too slow/fast, missing steps, misleading framing, unclear visuals) with exact comment quotes.
- **Unanswered Questions:** Extract viewer confusion or follow-up questions—these reveal gaps in the script and ideas for future uploads.
- **Timestamp Callouts (`m:ss`):** Inspect moments viewers explicitly linked in comments; they pinpoint either standout payoffs or confusing bottlenecks.
- **Praise Signals:** Identify specific elements viewers praised so the creator knows what to keep.

### 5. Performance vs. Channel Baseline (Trajectory Lever)
- **Outlier Score:** Contextualize `views / medianViews` (`underperforming` < 0.75x, `on_par` 0.75–1.35x, `outperforming` 1.35–2.5x, `breakout` > 2.5x).
- **Engagement Ratios:** Compare like rate (`likes/views`) and comment rate (`comments/views`) against the channel's median. High engagement with low views often signals a **packaging/CTR problem**; high views with weak engagement or friction comments signals a **delivery/promise problem**.
- **Duration & Cadence Context:** Compare runtime against channel median duration and note upload cadence gaps if relevant.

### 6. Outro, CTA & Next-Click Loop (Session Time Lever)
- **No Early Sign-Off Cliff:** Flag verbal cues that signal "the video is over" too early ("So yeah, that's pretty much it guys..."), which trigger immediate drop-off.
- **Single Clear CTA:** Check whether the creator asks for one contextual next action (ideally bridging directly to a related video) instead of scattering competing asks.

---

## Required Output Format

Present the audit using **these exact 7 sections**:

### 1. Executive Verdict & Scorecard
- **Blunt 2–3 sentence diagnosis:** Name the single biggest bottleneck (Packaging/CTR vs. Hook/Early Retention vs. Mid-Video Pacing vs. Topic-Audience Fit) backed by baseline metrics.
- **Scorecard Table:**

| Dimension | Score (1–10) | Primary Evidence (Timestamps / Metrics / Quotes) |
| :--- | :---: | :--- |
| Title & Thumbnail Packaging | X/10 | ... |
| 0–30s Hook & Click-Promise Alignment | X/10 | ... |
| Pacing, Structure & Retention Risk | X/10 | ... |
| Audience Resonance & Comment Friction | X/10 | ... |
| Performance vs. Channel Baseline | X/10 | ... |
| Outro, CTA & Next-Click Loop | X/10 | ... |
| **Overall Diagnostic Score** | **X.X/10** | Weighted toward Packaging (25%) & Hook (25%) |

*(If any data source was missing—for example, comments unavailable without an API key or thumbnail not inspected—state it clearly in a one-line Data Completeness Note directly beneath the table.)*

### 2. Top 5 Weaknesses Ranked by CTR & Retention Impact
Rank **#1 (Highest Impact)** to **#5**. For each weakness include:
- **Title & Lever:** e.g., `#1 Delayed Click Promise & Housekeeping Intro [Retention — High]`
- **Evidence:** Exact timestamps, metric numbers, or verbatim transcript/comment quotes.
- **Why It Costs Views:** Explain the viewer psychology or algorithm impact plainly.
- **Concrete Fix:** Exactly what to change in the edit, script, or packaging.

### 3. What Actually Worked (Keep Doing)
- List **at most 3** evidence-backed strengths (exact metric, timestamp, or comment quote). Skip fluff.

### 4. 3 Improved Title + Thumbnail Concepts
Provide **3 distinct creative angles** (e.g., *Curiosity/Stakes*, *Concrete Outcome/Proof*, *Contrarian/Mistake*). For each concept provide:
- **Title:** Ready to paste (aim for <= 60 characters, front-loaded hook words).
- **Thumbnail Visual Concept:** Clear visual scene/focal subject + emotional or before/after contrast.
- **Thumbnail Text:** 0–4 words max that complement (never repeat) the title.
- **Why It Beats the Original:** 1–2 crisp sentences.

### 5. Rewritten 30-Second Hook Script (Ready to Read)
Provide a **word-for-word spoken script** (~65–85 words, ~25–30 seconds at natural delivery) formatted in three timed beats:
- **`[0:00–0:05]` Immediate Click Confirmation & Proof/Stakes** *(include `[Visual: ...]` cue)*
- **`[0:05–0:15]` Tension / Problem / Why It Matters** *(include `[Visual: ...]` cue)*
- **`[0:15–0:30]` Open Loop & Seamless Bridge into Point #1** *(include `[Visual: ...]` cue)*

Follow the script with a 2-bullet **Before vs. After** note specifying which hook anti-patterns were cut.

### 6. Audience Pain Points & Follow-Up Video Ideas
- List 2–4 concrete follow-up video or pinned-comment ideas directly derived from viewer questions, critiques, or unanswered gaps (cite the triggering comment or transcript gap).

### 7. Next-Video Action Checklist
Provide **5–7 binary, pre-shoot / pre-publish checkboxes** tailored strictly to the weaknesses uncovered in this audit:
- [ ] ...
- [ ] ...
