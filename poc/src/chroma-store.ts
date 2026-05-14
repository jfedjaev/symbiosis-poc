import { ChromaClient } from "chromadb";
import { config } from "./config.js";
import { embedTexts, rerankTexts } from "./jina.js";
import { loadChunksFromVaults, scanVaults } from "./vault.js";
import type { ContextHit, IndexResult, RetrieveResult, ReviewMode, ToolTrace, VaultChunk } from "./types.js";

type ChromaMetadata = {
  path?: string;
  title?: string;
  chunkIndex?: number;
  wordCount?: number;
};

export async function indexVault(vaultPaths = config.vaultPaths): Promise<IndexResult> {
  const vaults = normalizeVaultPaths(vaultPaths);
  const chunks = await loadChunksFromVaults(vaults);
  const client = chromaClient();

  await client.deleteCollection({ name: config.chromaCollection }).catch(() => undefined);
  const collection = await client.createCollection({
    name: config.chromaCollection,
    metadata: {
      source: "symbiosis-poc",
      vault: vaults.join("; "),
      embeddingModel: config.jinaEmbedModel,
    },
    embeddingFunction: null,
  });

  for (const batch of batchChunks(chunks, config.jinaIndexBatchSize)) {
    const embeddings = await embedTexts(
      batch.map((chunk) => `${chunk.title}\n${chunk.text}`),
      "retrieval.passage",
    );
    await collection.upsert({
      ids: batch.map((chunk) => chunk.id),
      embeddings,
      documents: batch.map((chunk) => chunk.text),
      metadatas: batch.map((chunk) => ({
        path: chunk.path,
        title: chunk.title,
        chunkIndex: chunk.chunkIndex,
        wordCount: chunk.wordCount,
      })),
    });
    if (config.jinaIndexBatchDelayMs > 0) await sleep(config.jinaIndexBatchDelayMs);
  }

  const scan = await scanVaults(vaults);
  return {
    vault: scan.vault,
    vaults: scan.vaults,
    fileCount: scan.files.length,
    chunkCount: chunks.length,
    collection: config.chromaCollection,
    model: config.jinaEmbedModel,
    indexedAt: new Date().toISOString(),
  };
}

export async function retrieveContext(
  query: string,
  mode: ReviewMode,
  limit = 6,
  vaultPaths = config.vaultPaths,
): Promise<RetrieveResult> {
  const trace: ToolTrace[] = [];
  const client = chromaClient();
  const vaults = normalizeVaultPaths(vaultPaths);

  let collection = await client.getCollection({ name: config.chromaCollection, embeddingFunction: undefined }).catch(
    () => null,
  );
  if (!collection) {
    trace.push(toolTrace("index_vault", "warn", "Collection missing; indexing vault before retrieval."));
    await indexVault(vaults);
    collection = await client.getCollection({ name: config.chromaCollection, embeddingFunction: undefined });
  }

  const queryEmbedding = await embedTexts([`${mode}\n${query}`], "retrieval.query");
  const result = await collection.query<ChromaMetadata>({
    queryEmbeddings: queryEmbedding,
    nResults: Math.max(limit * 2, limit),
    include: ["documents", "metadatas", "distances"],
  });

  const rows = result.rows()[0] ?? [];
  let hits: ContextHit[] = rows.map((row) => ({
    id: row.id,
    path: row.metadata?.path ?? "unknown",
    title: row.metadata?.title ?? "Untitled",
    text: row.document ?? "",
    distance: row.distance ?? undefined,
    source: "chroma",
  }));
  trace.push(toolTrace("retrieve_context", "ok", `${hits.length} Chroma candidates returned.`));

  try {
    const reranked = await rerankTexts(
      query,
      hits.map((hit) => hit.text),
      limit,
    );
    if (reranked.length > 0) {
      const rerankedHits: ContextHit[] = [];
      for (const item of reranked) {
        const hit = hits[item.index];
        if (hit) rerankedHits.push({ ...hit, relevance: item.score, source: "jina-rerank" });
      }
      hits = rerankedHits;
      trace.push(toolTrace("jina_rerank", "ok", `${hits.length} candidates reranked with ${config.jinaRerankModel}.`));
    }
  } catch (error) {
    trace.push(toolTrace("jina_rerank", "warn", error instanceof Error ? error.message : String(error)));
  }

  return { query, mode, hits: hits.slice(0, limit), trace };
}

export async function chromaStatus(): Promise<{ ok: boolean; version?: string; url: string; error?: string }> {
  try {
    const client = chromaClient();
    return { ok: true, version: await client.version(), url: config.chromaUrl };
  } catch (error) {
    return { ok: false, url: config.chromaUrl, error: error instanceof Error ? error.message : String(error) };
  }
}

export function toolTrace(tool: string, status: ToolTrace["status"], detail: string): ToolTrace {
  return { tool, status, detail, at: new Date().toISOString() };
}

function chromaClient(): ChromaClient {
  const url = new URL(config.chromaUrl);
  return new ChromaClient({
    host: url.hostname,
    port: Number(url.port || (url.protocol === "https:" ? 443 : 80)),
    ssl: url.protocol === "https:",
  });
}

function normalizeVaultPaths(vaultPaths: string | string[]): string[] {
  return Array.isArray(vaultPaths) ? vaultPaths : [vaultPaths];
}

function batchChunks(chunks: VaultChunk[], size: number): VaultChunk[][] {
  const batches: VaultChunk[][] = [];
  for (let index = 0; index < chunks.length; index += size) {
    batches.push(chunks.slice(index, index + size));
  }
  return batches;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
