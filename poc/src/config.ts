import { existsSync } from "node:fs";
import { resolve } from "node:path";

export const rootDir = resolve(process.cwd());
const primaryVaultPath = resolve(process.env.SYMBIOSIS_VAULT ?? "input");
const configuredVaultPaths = process.env.SYMBIOSIS_VAULTS
  ? uniqueResolvedPaths(splitPathList(process.env.SYMBIOSIS_VAULTS))
  : existingPaths(
      uniqueResolvedPaths([
        primaryVaultPath,
        ...(process.env.SYMBIOSIS_EXTRA_VAULTS ? splitPathList(process.env.SYMBIOSIS_EXTRA_VAULTS) : []),
      ]),
    );

export const config = {
  rootDir,
  port: numberFromEnv("PORT", 8765),
  vaultPath: configuredVaultPaths[0] ?? primaryVaultPath,
  vaultPaths: configuredVaultPaths.length ? configuredVaultPaths : [primaryVaultPath],
  memoryPath: resolve("poc/memory"),
  staticPath: resolve("poc/static"),
  chromaUrl: process.env.CHROMA_URL ?? "http://127.0.0.1:8000",
  chromaCollection: process.env.CHROMA_COLLECTION ?? "symbiosis_second_brain",
  openaiModel: process.env.OPENAI_MODEL ?? "gpt-4.1-mini",
  openaiVisionModel: process.env.OPENAI_VISION_MODEL ?? process.env.OPENAI_MODEL ?? "gpt-4.1-mini",
  openaiRealtimeModel: process.env.OPENAI_REALTIME_MODEL ?? "gpt-realtime-mini",
  openaiRealtimeVoice: process.env.OPENAI_REALTIME_VOICE ?? "marin",
  openaiRealtimeTranscriptModel: process.env.OPENAI_REALTIME_TRANSCRIPT_MODEL ?? "gpt-4o-mini-transcribe",
  jinaEmbedModel: process.env.JINA_EMBED_MODEL ?? "jina-embeddings-v3",
  jinaRerankModel: process.env.JINA_RERANK_MODEL ?? "jina-reranker-v2-base-multilingual",
  jinaIndexBatchSize: numberFromEnv("JINA_INDEX_BATCH_SIZE", 8),
  jinaIndexBatchDelayMs: numberFromEnv("JINA_INDEX_BATCH_DELAY_MS", 1200),
};

export function hasOpenAiKey(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function hasJinaKey(): boolean {
  return Boolean(process.env.JINA_API_KEY);
}

export function inheritedEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  return env;
}

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function splitPathList(value?: string): string[] {
  if (!value) return [];
  return value
    .split(/[;\n]/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueResolvedPaths(paths: string[]): string[] {
  return Array.from(new Set(paths.map((item) => resolve(item))));
}

function existingPaths(paths: string[]): string[] {
  return paths.filter((item) => existsSync(item));
}
