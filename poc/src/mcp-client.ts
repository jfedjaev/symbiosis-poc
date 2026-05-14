import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { elapsedMs, estimateTokens, recordAnalyticsEvent } from "./analytics.js";
import { config, inheritedEnv, rootDir } from "./config.js";

let clientPromise: Promise<Client> | null = null;

export async function callTool<T>(
  name: string,
  args: Record<string, unknown> = {},
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const startedAt = performance.now();
  const client = await getClient();
  try {
    const result = await client.callTool(
      { name, arguments: args },
      undefined,
      { timeout: options.timeoutMs ?? defaultTimeoutForTool(name) },
    );
    const content = (result as { content?: Array<{ type?: string; text?: string }>; isError?: boolean }).content?.[0];
    if ((result as { isError?: boolean }).isError) {
      throw new Error(content?.text ?? `MCP tool ${name} failed.`);
    }
    const structured = (result as { structuredContent?: unknown }).structuredContent;
    if (structured) {
      recordToolMetric(name, args, structured, elapsedMs(startedAt));
      return structured as T;
    }

    if (content && content.type === "text" && typeof content.text === "string") {
      const parsed = JSON.parse(content.text) as T;
      recordToolMetric(name, args, parsed, elapsedMs(startedAt));
      return parsed;
    }
    throw new Error(`MCP tool ${name} returned no JSON text content.`);
  } catch (error) {
    recordAnalyticsEvent({
      category: "mcp",
      name,
      provider: "mcp",
      status: "error",
      durationMs: elapsedMs(startedAt),
      detail: error instanceof Error ? error.message : String(error),
      estimatedInputTokens: estimateToolInputTokens(args),
    });
    throw error;
  }
}

function defaultTimeoutForTool(name: string): number {
  if (name === "index_vault") return 15 * 60_000;
  if (name === "scan_vault") return 2 * 60_000;
  if (name === "retrieve_context") return 2 * 60_000;
  return 60_000;
}

async function getClient(): Promise<Client> {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    const transport = new StdioClientTransport({
      command: "npm",
      args: ["run", "-s", "mcp"],
      cwd: rootDir,
      env: inheritedEnv(),
      stderr: "pipe",
    });
    const client = new Client({ name: "symbiosis-poc-web", version: "0.1.0" });
    await client.connect(transport);
    return client;
  })();
  return clientPromise;
}

function recordToolMetric(name: string, args: Record<string, unknown>, result: unknown, durationMs: number): void {
  const meta = toolMeta(name, result);
  recordAnalyticsEvent({
    category: "mcp",
    name,
    provider: "mcp",
    durationMs,
    estimatedInputTokens: estimateToolInputTokens(args),
    count: meta.count,
    detail: meta.detail,
    meta: meta.extra,
  });

  if (name === "retrieve_context") {
    const query = typeof args.query === "string" ? args.query : "";
    recordAnalyticsEvent({
      category: "jina.estimated",
      name: "query_embedding",
      provider: "jina",
      model: config.jinaEmbedModel,
      estimatedInputTokens: estimateTokens(query),
      detail: "Estimated query tokens sent through MCP retrieval.",
    });
    const hits: unknown[] = Array.isArray((result as { hits?: unknown[] })?.hits)
      ? ((result as { hits: unknown[] }).hits ?? [])
      : [];
    recordAnalyticsEvent({
      category: "jina.estimated",
      name: "rerank",
      provider: "jina",
      model: config.jinaRerankModel,
      estimatedInputTokens:
        estimateTokens(query) +
        hits.reduce<number>((total, hit) => total + estimateTokens(String((hit as { text?: unknown }).text ?? "")), 0),
      count: hits.length,
      detail: "Estimated rerank input tokens; Jina exact usage is not exposed by this POC path.",
    });
  }
}

function estimateToolInputTokens(args: Record<string, unknown>): number | undefined {
  const text = [args.query, args.brief, args.synthesis, args.followups]
    .filter((item): item is string => typeof item === "string")
    .join("\n");
  return text ? estimateTokens(text) : undefined;
}

function toolMeta(name: string, result: unknown): { count?: number; detail?: string; extra?: Record<string, unknown> } {
  const data = typeof result === "object" && result !== null ? (result as Record<string, unknown>) : {};
  if (name === "scan_vault") {
    const files = Array.isArray(data.files) ? data.files.length : undefined;
    return { count: files, detail: `${files ?? 0} supported files scanned.` };
  }
  if (name === "index_vault") {
    return {
      count: typeof data.chunkCount === "number" ? data.chunkCount : undefined,
      detail: `${data.chunkCount ?? 0} chunks indexed from ${data.fileCount ?? 0} files.`,
      extra: { collection: data.collection, model: data.model },
    };
  }
  if (name === "retrieve_context") {
    const hits = Array.isArray(data.hits) ? data.hits.length : undefined;
    return { count: hits, detail: `${hits ?? 0} context hits returned.` };
  }
  if (name === "write_memory") {
    return { detail: `Memory written to ${String(data.path ?? "unknown path")}.` };
  }
  if (name === "list_memory") {
    const items = Array.isArray(data.items) ? data.items.length : Array.isArray(data) ? data.length : undefined;
    return { count: items, detail: `${items ?? 0} memory items listed.` };
  }
  return {};
}
