import { config } from "./config.js";

type JinaEmbeddingResponse = {
  data?: Array<{ embedding?: number[] }>;
  detail?: unknown;
  message?: string;
};

type JinaRerankResponse = {
  results?: Array<{ index: number; relevance_score?: number; document?: { text?: string } | string }>;
  detail?: unknown;
  message?: string;
};

export async function embedTexts(input: string[], task: "retrieval.passage" | "retrieval.query"): Promise<number[][]> {
  const apiKey = process.env.JINA_API_KEY;
  if (!apiKey) throw new Error("JINA_API_KEY is missing. Export it before indexing or retrieval.");
  if (input.length === 0) return [];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch("https://api.jina.ai/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.jinaEmbedModel,
        task,
        normalized: true,
        embedding_type: "float",
        truncate: true,
        input,
      }),
    });

    const json = (await response.json()) as JinaEmbeddingResponse;
    if (response.ok && json.data) {
      return json.data.map((item, index) => {
        if (!item.embedding) throw new Error(`Jina embedding response missing vector at index ${index}`);
        return item.embedding;
      });
    }

    const detail = JSON.stringify(json.detail ?? json.message ?? json);
    if (attempt < 2 && /rate limit/i.test(detail)) {
      await sleep(65_000);
      continue;
    }
    throw new Error(`Jina embeddings failed: ${detail}`);
  }

  throw new Error("Jina embeddings failed after retries.");
}

export async function rerankTexts(
  query: string,
  documents: string[],
  topN: number,
): Promise<Array<{ index: number; score: number }>> {
  const apiKey = process.env.JINA_API_KEY;
  if (!apiKey || documents.length === 0) return [];

  const response = await fetch("https://api.jina.ai/v1/rerank", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.jinaRerankModel,
      query,
      documents,
      top_n: topN,
    }),
  });

  const json = (await response.json()) as JinaRerankResponse;
  if (!response.ok || !json.results) {
    throw new Error(`Jina rerank failed: ${JSON.stringify(json.detail ?? json.message ?? json)}`);
  }

  return json.results.map((item) => ({
    index: item.index,
    score: item.relevance_score ?? 0,
  }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
