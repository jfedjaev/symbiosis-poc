import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod/v4";
import { config } from "./config.js";
import { indexVault, retrieveContext } from "./chroma-store.js";
import { listMemory, writeMemory } from "./memory.js";
import { scanVaults } from "./vault.js";
import type { ReviewMode } from "./types.js";

const server = new McpServer({
  name: "symbiosis-second-brain-tools",
  version: "0.1.0",
});

server.registerTool(
  "scan_vault",
  {
    description: "Scan a local document vault and report files available for context indexing.",
    inputSchema: {
      vaultPath: z.string().optional(),
      vaultPaths: z.array(z.string()).optional(),
    },
  },
  async ({ vaultPath, vaultPaths }) => jsonTool(await scanVaults(resolveVaultPaths(vaultPath, vaultPaths))),
);

server.registerTool(
  "index_vault",
  {
    description: "Index a local document vault into the Chroma vector database using Jina embeddings.",
    inputSchema: {
      vaultPath: z.string().optional(),
      vaultPaths: z.array(z.string()).optional(),
    },
  },
  async ({ vaultPath, vaultPaths }) => jsonTool(await indexVault(resolveVaultPaths(vaultPath, vaultPaths))),
);

server.registerTool(
  "retrieve_context",
  {
    description: "Retrieve relevant context chunks from Chroma, using Jina query embeddings and optional reranking.",
    inputSchema: {
      query: z.string(),
      mode: z.enum(["manufacturability", "incident", "general"]).default("manufacturability"),
      limit: z.number().int().min(1).max(12).default(6),
      vaultPath: z.string().optional(),
      vaultPaths: z.array(z.string()).optional(),
    },
  },
  async ({ query, mode, limit, vaultPath, vaultPaths }) =>
    jsonTool(await retrieveContext(query, mode as ReviewMode, limit, resolveVaultPaths(vaultPath, vaultPaths))),
);

server.registerTool(
  "write_memory",
  {
    description: "Write a decision brief into the local memory folder.",
    inputSchema: {
      brief: z.string(),
      mode: z.enum(["manufacturability", "incident", "general"]).default("manufacturability"),
      synthesis: z.string(),
      followups: z.string().optional(),
      previousSynthesis: z.string().optional(),
      contexts: z
        .array(
          z.object({
            id: z.string(),
            path: z.string(),
            title: z.string(),
            text: z.string(),
            distance: z.number().optional(),
            relevance: z.number().optional(),
            source: z.enum(["chroma", "jina-rerank"]),
          }),
        )
        .default([]),
    },
  },
  async ({ brief, mode, synthesis, followups, previousSynthesis, contexts }) =>
    jsonTool(await writeMemory({ brief, mode: mode as ReviewMode, synthesis, followups, previousSynthesis, contexts })),
);

server.registerTool(
  "list_memory",
  {
    description: "List recent saved decision briefs.",
    inputSchema: {},
  },
  async () => jsonTool(await listMemory()),
);

function jsonTool(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function resolveVaultPaths(vaultPath?: string, vaultPaths?: string[]): string[] {
  if (vaultPaths?.length) return vaultPaths;
  if (vaultPath) return [vaultPath];
  return config.vaultPaths;
}

const transport = new StdioServerTransport();
await server.connect(transport);
