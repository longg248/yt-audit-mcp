import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createYouTubeClient } from '../youtube/index.js';
import {
  SERVER_NAME,
  SERVER_VERSION,
  type YouTubeClient,
  type YouTubeClientOptions,
} from '../types.js';
import { registerPrompts } from './prompts.js';
import { registerResources } from './resources.js';
import { registerTools } from './tools.js';

export interface AuditMcpServerOptions {
  /** Inject an existing YouTubeClient (primarily for tests). */
  client?: YouTubeClient;
  /** Options forwarded to `createYouTubeClient` when `client` is not supplied. */
  youtube?: YouTubeClientOptions;
}

export interface AuditMcpServerInstance {
  server: McpServer;
  client: YouTubeClient;
}

/**
 * Constructs and wires the `yt-audit-mcp` server with all 7 tools, 5 prompts,
 * and dynamic Markdown rubric resources.
 */
export function createAuditMcpServer(
  options: AuditMcpServerOptions = {},
): AuditMcpServerInstance {
  const client = options.client ?? createYouTubeClient(options.youtube);
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        prompts: {},
        resources: {},
      },
    },
  );

  registerTools(server, client);
  registerPrompts(server);
  registerResources(server);

  return { server, client };
}

/**
 * Starts the MCP server over stdio.
 * IMPORTANT: Never write diagnostics to `stdout` in MCP mode — `stdout` is
 * strictly reserved for JSON-RPC frames. All diagnostic output uses `stderr`.
 */
export async function startStdioServer(
  options: AuditMcpServerOptions = {},
): Promise<AuditMcpServerInstance> {
  const instance = createAuditMcpServer(options);
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    try {
      await instance.server.close();
    } catch {
      // Ignore close errors during process exit.
    }
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });

  await instance.server.connect(transport);
  process.stderr.write(
    `[${SERVER_NAME}] v${SERVER_VERSION} ready on stdio (mode=${instance.client.mode})\n`,
  );

  return instance;
}
