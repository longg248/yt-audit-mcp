# MCP Client Setup Guide

`yt-audit-mcp` speaks standard **Model Context Protocol (MCP) over `stdio`**, so it works with any MCP-compatible AI app.

Choose one of two operating modes:
- **Zero-Config Public Mode (Default):** Works immediately with **no API key**. Resolves channels, fetches latest videos & Shorts via public feeds/watch metadata, pulls timestamped captions/transcripts, and returns thumbnail images.
- **Full API Mode (`YOUTUBE_API_KEY`):** Adds a free YouTube Data API v3 key to unlock full top/recent comment mining (questions, critiques, timestamp callouts) and faster structured video statistics.

> **Using a local clone instead of `npx`?** Replace `"command": "npx", "args": ["-y", "yt-audit-mcp"]` in any config below with:
> ```json
> "command": "node",
> "args": ["/absolute/path/to/yt-audit-mcp/dist/index.js"]
> ```
> (Run `npm install && npm run build` inside your local clone first.)

---

## Optional: Get a Free `YOUTUBE_API_KEY` (2 Minutes)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create (or select) a project.
2. Go to **APIs & Services → Library**, search for **YouTube Data API v3**, and click **Enable**.
3. Go to **APIs & Services → Credentials → Create Credentials → API key**.
4. Copy the key and place it in the `"env"` block of your MCP client config below. *(Never commit your API key to Git.)*

---

## 1. Claude Desktop

Open your Claude Desktop configuration file:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

### Zero-Config Mode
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

### With `YOUTUBE_API_KEY` (Full Comments + Metadata)
```json
{
  "mcpServers": {
    "yt-audit": {
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"],
      "env": {
        "YOUTUBE_API_KEY": "YOUR_YOUTUBE_DATA_API_V3_KEY"
      }
    }
  }
}
```

Restart Claude Desktop completely. You should see `yt-audit` tools and prompts (like `audit_latest_video` and `audit_latest_short`) available in the composer.

---

## 2. Cursor

Add to `.cursor/mcp.json` (project-level) or `~/.cursor/mcp.json` (global):

### Zero-Config Mode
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

### With `YOUTUBE_API_KEY`
```json
{
  "mcpServers": {
    "yt-audit": {
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"],
      "env": {
        "YOUTUBE_API_KEY": "YOUR_YOUTUBE_DATA_API_V3_KEY"
      }
    }
  }
}
```

Open **Cursor Settings → MCP** and verify `yt-audit` shows a green status indicator.

---

## 3. Windsurf

Add to `~/.codeium/windsurf/mcp_config.json`:

### Zero-Config Mode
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

### With `YOUTUBE_API_KEY`
```json
{
  "mcpServers": {
    "yt-audit": {
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"],
      "env": {
        "YOUTUBE_API_KEY": "YOUR_YOUTUBE_DATA_API_V3_KEY"
      }
    }
  }
}
```

Click **Refresh** in Windsurf's MCP panel to load tools, prompts, and rubric resources.

---

## 4. VS Code (GitHub Copilot MCP)

Create or edit `.vscode/mcp.json` in your workspace (or user-level `mcp.json` via **MCP: Open User Configuration**):

### Zero-Config Mode
```json
{
  "servers": {
    "yt-audit": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"]
    }
  }
}
```

### With `YOUTUBE_API_KEY` (Using Secure Input Prompt)
```json
{
  "inputs": [
    {
      "id": "youtube_api_key",
      "type": "promptString",
      "description": "YouTube Data API v3 Key",
      "password": true
    }
  ],
  "servers": {
    "yt-audit": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"],
      "env": {
        "YOUTUBE_API_KEY": "${input:youtube_api_key}"
      }
    }
  }
}
```

Switch Copilot Chat to **Agent** mode to call `yt-audit` tools directly.

---

## 5. Claude Code

Add `yt-audit` in one terminal command:

### Zero-Config Mode
```bash
claude mcp add yt-audit -- npx -y yt-audit-mcp
```

### With `YOUTUBE_API_KEY`
```bash
claude mcp add yt-audit -e YOUTUBE_API_KEY=YOUR_YOUTUBE_DATA_API_V3_KEY -- npx -y yt-audit-mcp
```

Or add it to your project's `.mcp.json`:
```json
{
  "mcpServers": {
    "yt-audit": {
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"],
      "env": {
        "YOUTUBE_API_KEY": "YOUR_YOUTUBE_DATA_API_V3_KEY"
      }
    }
  }
}
```

---

## 6. Generic MCP Hosts (Antigravity, Open-Source Hosts, Custom SDK Clients)

Any MCP host supporting `stdio` transport can launch `yt-audit-mcp`.

### Zero-Config Mode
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

### With `YOUTUBE_API_KEY` (or Offline Fixture Mode)
```json
{
  "mcpServers": {
    "yt-audit": {
      "command": "npx",
      "args": ["-y", "yt-audit-mcp"],
      "env": {
        "YOUTUBE_API_KEY": "YOUR_YOUTUBE_DATA_API_V3_KEY"
      }
    }
  }
}
```

*(For offline fixture testing instead of live YouTube requests, omit `YOUTUBE_API_KEY` and set `"YT_AUDIT_FIXTURE_DIR": "/absolute/path/to/yt-audit-mcp/fixtures"`.)*

### Environment Variables Reference

| Variable | Required? | Purpose |
| :--- | :---: | :--- |
| `YOUTUBE_API_KEY` | Optional | Enables YouTube Data API v3 for full top/recent comment analysis and faster channel/video queries. Leave unset for Zero-Config Public Mode. |
| `YT_AUDIT_FIXTURE_DIR` | Optional | Points the server to a local JSON fixtures directory (e.g., `./fixtures`) for deterministic offline demos or testing without hitting YouTube. |

---

## Quick Verification & Troubleshooting

1. **Test from your terminal first:**
   ```bash
   npx -y yt-audit-mcp --version
   npx -y yt-audit-mcp --demo
   ```
   *(Or from a local clone: `node dist/index.js --version` and `npm run demo`.)*
2. **Require Node.js 20+:** Run `node -v`. If your client spawns an older Node binary (common with `nvm`), point `"command"` directly to your Node 20/22 binary path (e.g., `/usr/local/bin/node`).
3. **Comments missing in Zero-Config Mode?** Public watch pages do not reliably expose full comment threads without an API key; the tool will return a clear warning rather than failing. Set `YOUTUBE_API_KEY` to enable full comment mining.
4. **Thumbnail image critique:** Make sure your AI model supports vision inputs and prompt it to call `get_video_thumbnail` alongside `get_video_audit_bundle` (our built-in MCP prompts instruct the agent to do this automatically!).
