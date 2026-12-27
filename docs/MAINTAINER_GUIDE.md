# Maintainer Guide (No Coding Required)

Welcome! `yt-audit-mcp` was designed so a **non-coder creator or founder** can steer the project, customize the AI coaching frameworks, verify changes safely, publish the repository to GitHub, and accept community contributions with confidence.

You never have to touch TypeScript to make the audits smarter.

---

## 1. Map of the Repository (What Actually Matters to You)

| Folder / File | What It Does | Safe for Non-Coders to Edit? |
| :--- | :--- | :---: |
| `rubrics/*.md` | The core coaching playbooks AI agents follow (`youtube-audit.md`, `shorts-audit.md`, `competitor-teardown.md`, `hook-doctor.md`, `self-vs-competitor.md`) | **Yes — edit freely!** |
| `rubrics/formats/*.md` | Niche overlays (`tutorial.md`, `vlog.md`, `review.md`, `shorts.md`) | **Yes — edit freely!** |
| `README.md` | The front page of your GitHub repo | **Yes** |
| `docs/*.md` | Setup guides, roadmap, and this maintainer guide | **Yes** |
| `CHANGELOG.md` | Release notes summarizing what changed in each version | **Yes** |
| `src/` & `tests/` | TypeScript server code and automated tests | Ask a developer / AI assistant before editing |
| `package.json` | Project metadata, version number, and dependencies | Only bump `"version"` during releases |

---

## 2. How to Customize the Audit Rubrics

Every audit rubric is just a plain **Markdown (`.md`)** file—the exact same simple formatting used in Notion, Obsidian, or GitHub (`#` for headings, `**bold**`, `-` for bullet points).

### Option A: Edit on Your Computer
1. Open any file inside `rubrics/` (for example, `rubrics/youtube-audit.md` or `rubrics/shorts-audit.md`) in any editor (VS Code, Cursor, Obsidian, Notepad, TextEdit).
2. Add, tweak, or tighten any rule! For example:
   - Want the AI to always check whether your title stays under **52 characters**? Change `<= 60 characters` to `<= 52 characters`.
   - Want the AI to always propose **5 titles instead of 3**? Update section `#4` in `rubrics/youtube-audit.md`.
   - Want to add a rule specific to your channel (like *"Always flag when I explain code without showing the live result first"*)? Drop it right under **Ground Rules** or **Diagnostic Dimensions**.
3. Save the file. Because `yt-audit-mcp` reads the `.md` files directly at runtime, your MCP client will pick up the updated rubric on the next prompt call—**no rebuild needed for edits to existing `.md` files**!

### Option B: Edit Directly in GitHub (Browser Only)
1. Navigate to `rubrics/youtube-audit.md` in your GitHub repository.
2. Click the **pencil icon** in the top-right corner of the file viewer.
3. Make your changes and click **Commit changes...**.
4. Write a short description like `Tighten Shorts hook word-count guidance` and commit directly to `main` (or open a Pull Request to double-check CI first).

> **Tip:** Want to add a brand-new niche rubric (like `rubrics/formats/gaming.md` or `rubrics/formats/podcast.md`)? Just drop a new `.md` file starting with a `# Title` and a short intro sentence into `rubrics/` or `rubrics/formats/`—`yt-audit-mcp` automatically discovers new Markdown rubrics at runtime and exposes them as `audit://rubrics/<name>` resources!

---

## 3. How to Verify Your Changes (`npm run demo` & `npm test`)

Before pushing changes or publishing an update, run two quick terminal commands inside the `yt-audit-mcp` folder to verify everything works cleanly:

1. **Run the offline demo** (uses built-in sample channel data—no API key or internet required):
   ```bash
   npm run demo
   ```
   You should see a clean, readable audit summary printed in your terminal without any red error stack traces.

2. **Run the automated test suite** (checks TypeScript types, builds the package, and runs every unit + MCP integration test):
   ```bash
   npm run typecheck && npm run build && npm test
   ```
   If every test prints a green checkmark (`PASS`), you are good to ship!

---

## 4. How to Create Your GitHub Repo & Push for the First Time

When you are ready to open-source `yt-audit-mcp`:

### Step 1: Create an Empty Repository on GitHub
1. Go to [github.com/new](https://github.com/new).
2. Name the repository `yt-audit-mcp`.
3. Add a crisp description, e.g.:
   > Open-source MCP server for auditing your latest YouTube videos & Shorts and tearing down competitors in any AI agent.
4. Choose **Public**.
5. Leave **"Add a README"**, **".gitignore"**, and **"Choose a license"** **UNCHECKED** (your local folder already includes all three!).
6. Click **Create repository**.

### Step 2: Push Your Local Folder to GitHub
Open a terminal inside `/path/to/yt-audit-mcp` and run (replace `<your-username>` with your GitHub username):

```bash
git init
git add .
git commit -m "feat: initial open-source release of yt-audit-mcp v0.1.0"
git branch -M main
git remote add origin https://github.com/<your-username>/yt-audit-mcp.git
git push -u origin main
```

> **Prefer not to use Git in the terminal?** You can install [GitHub Desktop](https://desktop.github.com/), choose **File → Add Local Repository**, pick the `yt-audit-mcp` folder, commit your files, and click **Publish repository**.

### Step 3: Update Placeholder Links
Once your repo is live, do a quick Find & Replace in `README.md` and `CONTRIBUTING.md` if any `<your-org>` placeholder remains so clone URLs point to your actual GitHub repository.

### Step 4: Confirm Automated Checks Turned Green
Click the **Actions** tab on your new GitHub repo. Within ~1 minute, the **CI** workflow (`.github/workflows/ci.yml`) will automatically run on Node.js 20 and 22. A green checkmark confirms your repo installs, compiles, and passes every test on a clean machine.

---

## 5. How to Review & Accept Community Pull Requests (PRs)

When creators or developers open Pull Requests on your repo, you do **not** need to be a senior engineer to review them safely:

### For Rubric or Documentation PRs (`.md` files only)
1. Click the **Files changed** tab on the PR.
2. Verify that only `.md` files under `rubrics/` or `docs/` (or `README.md`) were touched.
3. Read the plain-English edits:
   - Are the rules concrete, evidence-driven, and anti-fluff?
   - Do they fit creators broadly (not overly tied to one hyper-specific personal catchphrase)?
4. Confirm the **CI check at the bottom is green**.
5. Click **Squash and merge** and leave a quick thank-you comment!

### For Code PRs (`src/**`, `tests/**`, `package.json`)
1. **Never merge a PR with failing (red) CI checks.** Ask the author to fix failing tests or typecheck errors first.
2. **Check `package.json` carefully:** Be cautious of PRs that add heavy or unfamiliar third-party dependencies—`yt-audit-mcp` intentionally stays lightweight (`@modelcontextprotocol/sdk` + `zod` + native Node `fetch`).
3. **Use an AI reviewer as your copilot:** Paste the PR link or diff into your AI coding assistant and ask: *"Review this PR for security issues, stdout logging bugs (MCP uses stdio), missing tests, or doc drift."*
4. Confirm the PR includes automated tests (in `tests/`) and updates `README.md` if it changes any tool, prompt, or setting.
5. Once checks are green and everything looks clean, click **Squash and merge**!

---

## 6. Cutting a New Version (Optional)

When you have accumulated meaningful rubric or feature improvements:
1. Add a dated summary section at the top of `CHANGELOG.md` (for example, `## [0.2.0] - YYYY-MM-DD`).
2. Bump `"version"` in `package.json`.
3. Push to `main`, then go to **Releases → Draft a new release** on GitHub, tag `v0.2.0`, paste the changelog notes, and click **Publish release**.
