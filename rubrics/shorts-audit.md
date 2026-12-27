# YouTube Shorts Audit Rubric

Use this framework to run an evidence-driven diagnostic audit on a **YouTube Short** (your own latest Short or a competitor's Short), grounded in **official Google / YouTube Shorts specifications and ranking signals**.

---

## Ground Rules (Non-Negotiable)

1. **Zero vague praise.** Never say "fun energy," "nice vibes," or "engaging clip." Every claim must cite exact timestamps (`0:00–0:03`, `0:14.2`), exact metrics (`168 WPM`, `1.8s` dead air, `0.62x` Shorts median), or verbatim quotes from the transcript or comments.
2. **Apply current Shorts physics (up to 3 minutes).** Since **October 15, 2024** (and Dec 8, 2025 for Official Artist Channels), any **vertical (`9:16`) or square (`1:1`)** upload **≤ 3 minutes (180 seconds)** is categorized as a Short. If a Short runs **61–180 seconds**, hold it to a stricter narrative retention bar and flag the official **>60s Content ID global-block risk** for claimed music.
3. **Compare Shorts ONLY against Shorts.** Per YouTube's official analytics guidance, audience behavior differs fundamentally across formats—always benchmark against the channel's **Shorts baseline**, never a blended or long-form median.
4. **Account for Frame-1 `Views` vs. `Engaged Views`.** Since **March 31, 2025** (and standardized across formats on **August 24, 2026**), public Shorts `views` count every play/replay from the first frame with no minimum watch duration, while retention and monetization remain anchored on **Engaged Views** (excluding quick swipes and loops). Because public `views` include brief plays and loops, public like/comment-to-view ratios on post-March-2025 Shorts are structurally lower than on long-form videos—never compare them blindly.
5. **Never fabricate YouTube Studio metrics.** Public data and YouTube Data API v3 do **not** expose Studio's **"Stayed to watch" (Viewed vs. swiped away %)**, **Engaged Views**, or **Average Percentage Viewed (APV)** curve. Use transcript `0–3s` hook checks, dead-air gaps, WPM, ending/loop structure, and comments as observable v1 proxies, and explicitly state when data (like comments or captions) is unavailable.
6. **Respect Originality & Seed-Audience Mechanics.** Per YouTube's **October 1, 2026** Shorts originality update, unedited re-uploads/aggregations without original commentary, edits, or POV face reduced reach. A Short flatlining at ~500–2,000 views usually indicates a failed **seed-audience test** (hook or retention miss)—never advise repeatedly deleting and re-uploading the same clip.

---

## Scoring Scale (1–10)

- **1–3 (Immediate Swipe-Away Risk):** Dead air at `0:00`, generic greeting, slow outro killing loops, or zero tension.
- **4–6 (Seed-Test Plateau):** Passable topic, but leaks attention in `0–3s`, drags in the middle, or misses rewatch/comment mechanics.
- **7–8 (Strong Feed Contender):** Fast hook, punchy cadence, clean ending, clear audience fit.
- **9–10 (Outlier / High-APV Craft):** Instant 1–2s scroll-stop (`Shock → Intrigue → Satisfy`), tight momentum, seamless loop or punchy payoff, and strong comment pull.

---

## Diagnostic Dimensions (Score Each 1–10)

### 1. 0–3s Scroll-Stop Hook *(Highest Weight — 30%)*
- **First 1–2 Seconds (`0:00–0:03`):** YouTube's official Shorts creative guidance emphasizes hooking scrollers in **1–2 seconds** (*Shock → Intrigue → Satisfy*). Inspect the exact `0–3s` transcript text (`first3SecondsText`) and word count (target **5–10 crisp words**).
- **Leading Dead Air:** Flag any leading silence **`> 0.8s`** before the first spoken word (high severity if **`> 1.5s`**).
- **Instant Swipe Killers:** Flag greetings ("Hey guys," "What's up," "Welcome back"), throat-clearing ("In today's video," "So I wanted to talk about"), or premature subscribe begs in `0–3s`.
- **Positive Hook Triggers:** Look for direct `"you"` framing, immediate curiosity/open loop, contrast/negation ("Stop doing X," "Never...", "The mistake..."), or immediate visual proof/stakes matching the title.

### 2. Pacing, Clarity & Retention Architecture *(20%)*
- **Spoken Velocity (WPM):** Strong spoken Shorts typically land around **150–185 WPM** (flag `< 125 WPM` as low-energy drag for the Shorts feed; `> 220 WPM` as cluttered/hard to follow).
- **Dead-Air Gaps:** Cite exact timestamps for any inter-segment silence **`>= 1.2s`**.
- **Sentence & Beat Tightness:** Flag bloated sentences (`avg > 15 words`) and check for rapid narrative pivots ("but," "except," "until," "here's why") maintaining momentum every 5–8 seconds.
- **Mute-Safe Captions & UI Safe Zones:** Remind the creator to verify on-screen text/captions avoid YouTube's right-side action buttons (Like/Comment/Share) and bottom title/handle overlay using Shorts Visual Guides.
- **Extended Shorts (`61–180s`):** If over 60 seconds, verify multi-beat storytelling justifies the length—and warn about Content ID global blocking on claimed audio over 60s.

### 3. Payoff & Seamless Loop Ending *(20%)*
- **Zero Verbal Outro:** Flag retention-killing sign-offs in the final 3–5 seconds ("Thanks for watching," "Like and subscribe," "See you in the next one"). Signaling the end triggers immediate swipe-away *before* 100% completion and destroys rewatch APV (`>100%`).
- **Trailing Dead Air:** Flag trailing silence **`> 1.5s`** after the final spoken word.
- **Loop / Abrupt Punchline Mechanics:** Check whether the final line lands directly on the payoff or syntactically bridges back into `0:00` (e.g., `"and that's why..."` flowing directly into the opening clause) to earn organic rewatches.
- **Long-Form Funnel (`Related Video`):** Note whether a clean handoff to YouTube's clickable **Related Video** link (below the channel handle) makes sense without adding a sluggish verbal goodbye.

### 4. Shorts Packaging, Title, Hashtags & Branding Frame *(10%)*
- **Title Conciseness:** YouTube allows up to 100 characters, but Shorts feed overlays truncate long strings—target **≤ 55 characters** with front-loaded curiosity/clarity. Never use hashtag-only titles.
- **Hashtag Hygiene:** YouTube displays up to **3 hashtags** near the title; target **2–4 specific topical hashtags**. Flag spam tags (`#viral`, `#fyp`, `#foryou`, `#trending`), clutter (`> 6`), over-tagging (`> 15`), and policy violations (**`> 60` hashtags causes ALL hashtags to be ignored** and risks misleading-metadata removal).
- **`9:16` Thumbnail / Frame Selection:** Low impact inside the auto-playing Shorts Feed, **high impact** on Channel Page grids, Search, and Home shelves. Avoid `16:9` thumbnails on vertical uploads (YouTube auto-crops/replaces them on shelves).

### 5. Comment Trigger & Reply-with-Short Leverage *(10%)*
- **Reactive Comment Depth:** Check `commentRate` against the channel's Shorts median and inspect actual viewer questions, debates, and confusion.
- **Reply-with-Short Sequels:** Identify specific viewer comments that can be turned directly into follow-up **Reply-with-Short** videos.

### 6. Originality & Seed-Audience Fit *(10%)*
- **Distinct POV / Transformation:** Verify clear creator commentary, demonstration, or original framing (aligned with YouTube's Oct 2026 Shorts originality prioritization).
- **Seed-Audience Alignment:** Check whether the first 3 seconds clearly signal *who this Short is for* so YouTube's initial Explore-and-Exploit seed audience stays rather than swiping away.

---

## Required Output Format

Present every Shorts audit using **these exact 6 sections**:

### 1. Executive Verdict, Scorecard & Flatline Triage Guide
- **Blunt 2–3 sentence verdict:** Identify the #1 leak (e.g., `0–3s` swipe-away risk, mid-Short dead air, goodbye outro killing APV, or weak packaging/seed fit) backed by exact `shortsDiagnostics` and Shorts-only baseline numbers.
- **Scorecard Table:**

| Dimension | Weight | Score (1–10) | Primary Evidence (`0–3s` Text / WPM / Dead Air / Metrics) |
| :--- | :---: | :---: | :--- |
| 0–3s Scroll-Stop Hook | 30% | X/10 | ... |
| Pacing, Clarity & Retention | 20% | X/10 | ... |
| Payoff & Seamless Loop Ending | 20% | X/10 | ... |
| Packaging, Title & Hashtags | 10% | X/10 | ... |
| Comment Trigger & Sequels | 10% | X/10 | ... |
| Originality & Seed-Audience Fit | 10% | X/10 | ... |
| **Overall Shorts Score** | **100%** | **X.X/10** | Shorts baseline delta: `X.XXx` median |

- **Studio Metrics Pairing & Flatline Triage Matrix** *(1 concise table so the creator can cross-check YouTube Studio alongside this public-data audit)*:
  - **Low "Stayed to watch" (`< 50%` high risk; `50–69%` average; `≥ 70%` strong):** Fix the `0:00–0:03` visual + verbal hook first.
  - **Strong "Stayed to watch" (`≥ 70%`) + Low APV:** Cut mid-Short dead air (`>= 1.2s` gaps), tighten pacing, and kill any verbal outro.
  - **Strong "Stayed to watch" + Strong APV (`≥ 85–100%+`) but flat views:** Likely topic breadth, competition, or seasonality—test a broader adjacent angle rather than deleting and re-uploading.

### 2. Top 5 Weaknesses Ranked by Swipe-Away & Retention Impact
Rank **#1 (Highest Impact)** to **#5**. For each weakness specify:
- **Weakness & Lever:** `[Scroll-Stop (0–3s) | Retention/APV | Loop/Rewatch | Packaging | Originality]` + Severity `[High | Medium | Low]`
- **Evidence:** Exact second marks (`0:00–0:03`, `0:19.4`), WPM, dead-air duration, hashtag count, or verbatim quote.
- **Why It Costs Reach:** Link directly to Viewed-vs-Swiped-Away, APV, or seed-audience expansion.
- **Concrete Fix:** Exact edit or rewrite to apply.

### 3. 3 Improved Shorts Titles + First-Frame (`9:16`) Concepts
Provide **3 distinct angles**. For each include:
- **Title:** `<= 55 characters` + **2–3 specific topical hashtags** (zero spam tags like `#fyp`/`#viral`).
- **Frame-1 Visual Hook & Thumbnail Concept (`9:16`):** Exact opening frame motion/subject + safe-zone placement (clear of right-side icons & bottom overlay).
- **On-Screen Hook Text:** 2–4 punchy words visible at `0:00`.
- **Why It Beats the Original:** 1 crisp sentence.

### 4. Rewritten 0–3s Hooks + Ready-to-Read 30-Second Loopable Short Script
- **3 Alternative 0–3s Scroll-Stop Hooks (`≤ 10 words` each, zero greeting):**
  1. *Shock / Bold Claim:* "..."
  2. *Pain-Point / Mistake:* "..."
  3. *Immediate Visual Proof:* "..."
- **Complete Ready-to-Read 30-Second Rewritten Short Script (~75–90 words, ~165 WPM):**
  - **`[0:00–0:03]` Scroll-Stop Hook** *(with `[Visual + Safe-Zone Caption: ...]`)*
  - **`[0:03–0:14]` Escalation / Proof Beat** *(with `[Visual: ...]`)*
  - **`[0:14–0:26]` Core Payoff / Twist** *(with `[Visual: ...]`)*
  - **`[0:26–0:30]` Seamless Loop-Bridge Line** *(syntactically connects directly back into `[0:00]` with zero goodbye!)*
- **Timestamped Edit Cut List (For Already-Shot Footage):** 2–4 concrete trims (e.g., *"Trim `0:00–0:02.1` leading silence," "Hard-cut at `0:27.5` before 'thanks for watching'"*).

### 5. Comment Demand, Reply-with-Short Sequels & Related Video Funnel
- List 2–3 concrete **Reply-with-Short** sequel ideas sourced from comments (or if comments were unavailable, propose 2 sharp comment-trigger closing questions/pinned-comment prompts).
- Recommend 1 specific **Related Video** link bridge (connecting this Short to a deeper long-form upload) if relevant.

### 6. Next-Short Action Checklist
Provide **6–7 binary pre-record / pre-publish checkboxes** tailored strictly to this Short's findings:
- [ ] First spoken word lands at `0:00` (`< 0.5s` leading silence) with ≤ 10 words and zero greeting
- [ ] No dead-air gaps `>= 1.2s` anywhere in the edit
- [ ] Zero verbal outro ("thanks for watching" / "subscribe"); ends cleanly on payoff or seamless loop
- [ ] On-screen captions checked against Shorts UI Safe Zones (clear of right icons and bottom title)
- [ ] Title `<= 55 chars` with 2–4 topical hashtags (no `#fyp`/`#viral` spam)
- [ ] *(If 61–180s)* Audio verified copyright-safe to avoid >60s Content ID global block

---

## Verified Official Google & YouTube References

- [Understand 3-minute YouTube Shorts](https://support.google.com/youtube/answer/15424877?hl=en) & [Official YouTube Blog: Tall updates coming to Shorts](https://blog.youtube/news-and-events/tall-updates-coming-to-shorts/) (Oct 2024 3-minute vertical/square Shorts specification)
- [Audio & Content ID rules for Shorts over 60 seconds](https://support.google.com/youtube/answer/13486873?hl=en)
- [A change to how we count views on Shorts (Views vs. Engaged Views)](https://support.google.com/youtube/thread/333869549/a-change-to-how-we-count-views-on-shorts?hl=en) & [Engaged Views Explained](https://blog.youtube/inside-youtube/engaged-views-youtube-explained/)
- [How YouTube counts engagement metrics](https://support.google.com/youtube/answer/2991785?hl=en)
- [YouTube Shorts Discovery & Ranking FAQ](https://support.google.com/youtube/answer/11914225?hl=en&co=YOUTUBE._YTVideoType%3Dshorts) & [Understanding Shorts Performance & Same-Format Comparison](https://support.google.com/youtube/answer/12942217?hl=en&co=YOUTUBE._YTVideoType%3Dshorts)
- [How YouTube Search & Discovery Systems Work](https://support.google.com/youtube/answer/15086271?hl=en)
- [TeamYouTube: Prioritizing Original Content on Shorts (Oct 2026)](https://support.google.com/youtube/thread/470890423?hl=en)
- [Measure Audience Retention & Rewatch Curves](https://support.google.com/youtube/answer/9314415?hl=en)
- [YouTube Blog: Shorts Creative Deep Dive (1-Second Hook & Shock → Intrigue → Satisfy)](https://blog.youtube/creator-and-artist-stories/youtube-shorts-deep-dive/) & [YouTube Creators: Grow & Shorts Resources](https://www.youtube.com/creators/create/shorts/)
- [Shorts Custom Thumbnails (`9:16`)](https://support.google.com/youtube/answer/72431?hl=en), [Hashtag Policy (≤ 60 cap, top 3 shown)](https://support.google.com/youtube/answer/6390658?hl=en), [Captions & Safe-Zone Visual Guides](https://support.google.com/youtube/answer/16215842?hl=en&co=GENIE.Platform%3DAndroid), and [Link a Related Video to a Short](https://support.google.com/youtube/answer/14075157?hl=en)
- [YouTube Analytics API Metrics & Dimensions (v2 OAuth Reference)](https://developers.google.com/youtube/analytics/metrics)
