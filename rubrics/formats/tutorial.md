# Format Overlay Rubric: Tutorials, How-Tos & Technical Walkthroughs

Apply this format-specific overlay alongside the core `youtube-audit` (or `competitor-teardown`) rubric when auditing **tutorials, coding walkthroughs, software guides, or step-by-step instructional videos**.

---

## Ground Rules (Tutorial-Specific)

1. **Show the end result in the first 5 seconds.** Tutorial viewers have high intent and low patience—they click to solve a concrete problem. Never make them wait 90 seconds to see what they are building or fixing.
2. **Evidence-first, zero fluff.** Cite exact timestamps (`0:00–1:15`), pacing drags, setup bloat, and verbatim comment questions ("what version of Node?", "why did step 3 fail?").
3. **Audit for "Setup Wall" drop-off.** The #1 retention killer in tutorials is spending 2–4 minutes on installation, boilerplate, or background theory before showing a real working step.
4. **Check reproducibility & completeness.** Flag missing prerequisites, skipped version numbers, unmentioned links/repos, or unexplained magic leaps that force viewers to ask in comments.

---

## Tutorial-Specific Diagnostic Dimensions (Score Each 1–10)

Add or weight these 5 tutorial criteria in your scorecard:

1. **End-Result Demo & Problem Clarity (0–15s):** Does the viewer immediately see the finished output, working demo, or exact broken state being fixed?
2. **Time-to-First-Actionable-Step:** How many seconds pass before Step 1 actually starts? (Target: `<= 45s` for most tutorials; flag anything > `60s` as a Retention Risk.)
3. **Step Signposting & Structure:** Are steps clearly numbered, chaptered, and logically ordered—or do steps blur together in a rambling monologue?
4. **Pacing & Cognitive Load Balance:** Check 60-second pacing windows for monotonous slow setup vs. rushed key moments where viewers must pause/rewind (check timestamp callouts in comments!).
5. **Reproducibility & Comment Friction:** Surface every comment reporting missing versions, broken commands, skipped edge cases, or audio/readability issues.

---

## Mandatory Output Requirements

When used standalone or layered onto `youtube-audit`, ensure your final output strictly includes:
- **1–10 Dimension Scorecard** incorporating the tutorial dimensions above with exact timestamps, metrics, and comment quotes.
- **Top 5 Weaknesses Ranked by CTR & Retention Impact** (explicitly calling out any delayed demo, setup bloat, missing chapters/prerequisites, or unclear explanations).
- **3 Improved Tutorial Title + Thumbnail Concepts** (pair clear outcome + timeframe/constraint in the title `<= 60 chars`, with a concrete "Result / Architecture / Before-After" thumbnail visual and `<= 4` words of text).
- **Ready-to-Read 30-Second Tutorial Hook Script** following the proven tutorial beat structure:
  - `[0:00–0:05]` Show the finished working result + confirm title promise (`[Visual: Live demo/output]`)
  - `[0:05–0:15]` Name the exact pain point or old messy way (`[Visual: Broken/slow alternative]`)
  - `[0:15–0:30]` Give the crisp 3-step roadmap + launch straight into Step 1 (`[Visual: Step 1 screen]`)
- **Next-Video Tutorial Action Checklist** (5–7 binary pre-record/pre-upload checkboxes covering demo-first hook, zoom/legibility, chapters, pinned prerequisites/versions, and cutting boilerplate).
