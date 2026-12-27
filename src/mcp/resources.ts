import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { getRubric, listRubrics } from '../rubrics/index.js';
import { RUBRIC_URI_PREFIX } from '../types.js';

/**
 * Exposes all Markdown audit rubrics under `audit://rubrics/<id>` (including nested
 * format rubrics such as `audit://rubrics/formats/tutorial` via RFC 6570 `{+id}`).
 */
export function registerResources(server: McpServer): void {
  const template = new ResourceTemplate(`${RUBRIC_URI_PREFIX}{+id}`, {
    list: async () => {
      const rubrics = await listRubrics();
      return {
        resources: rubrics.map((rubric) => ({
          uri: rubric.uri,
          name: rubric.name,
          description: rubric.description,
          mimeType: rubric.mimeType,
        })),
      };
    },
    complete: {
      id: async (value: string) => {
        const rubrics = await listRubrics();
        const normalized = value.trim().toLowerCase();
        return rubrics
          .map((rubric) => rubric.id)
          .filter((id) => !normalized || id.toLowerCase().includes(normalized));
      },
    },
  });

  server.registerResource(
    'audit-rubrics',
    template,
    {
      title: 'YouTube Audit Rubrics',
      description:
        'Evidence-driven Markdown rubrics for auditing YouTube long-form videos, Shorts, hooks, and competitor gaps.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const uriString = uri.toString();
      const rawId = typeof variables.id === 'string' ? decodeURIComponent(variables.id) : undefined;

      const doc = (await getRubric(uriString)) ?? (rawId ? await getRubric(rawId) : null);
      if (!doc) {
        const available = await listRubrics();
        const availableList = available.map((item) => item.uri).join(', ');
        throw new McpError(
          ErrorCode.InvalidParams,
          `Rubric resource not found: ${uriString}. Available rubrics: ${availableList || 'none'}.`,
        );
      }

      return {
        contents: [
          {
            uri: doc.uri,
            mimeType: doc.mimeType,
            text: doc.content,
          },
        ],
      };
    },
  );
}
