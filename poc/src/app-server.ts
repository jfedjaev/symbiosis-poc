import { createServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import OpenAI from "openai";
import {
  analyticsSnapshot,
  elapsedMs,
  estimateTokens,
  openAiUsage,
  recordAnalyticsEvent,
  resetAnalytics,
} from "./analytics.js";
import { chromaStatus } from "./chroma-store.js";
import { config, hasJinaKey, hasOpenAiKey } from "./config.js";
import { callTool } from "./mcp-client.js";
import { buildSystemPrompt, buildUserPrompt } from "./prompt.js";
import { buildVoiceContext } from "./voice-context.js";
import type { ContextHit, IndexResult, RetrieveResult, ReviewMode, ToolTrace, VaultFile } from "./types.js";
import type { AnalyticsEventInput } from "./analytics.js";

type ScanResult = { vault: string; vaults?: string[]; files: VaultFile[]; ignored: string[] };
type ReviewRequest = {
  brief?: string;
  mode?: ReviewMode;
  limit?: number;
  reindex?: boolean;
  followups?: string;
  previousSynthesis?: string;
};
type VoiceContextRequest = {
  transcript?: string;
  mode?: ReviewMode;
  limit?: number;
  fast?: boolean;
};
type ScreenAnalyzeRequest = {
  imageDataUrl?: string;
  prompt?: string;
  transcript?: string;
  mode?: ReviewMode;
  limit?: number;
  useRag?: boolean;
};

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
    if (request.method === "GET" && url.pathname === "/api/status") {
      return sendJson(response, {
        openaiKey: hasOpenAiKey(),
        jinaKey: hasJinaKey(),
        openaiModel: config.openaiModel,
        openaiVisionModel: config.openaiVisionModel,
        openaiRealtimeModel: config.openaiRealtimeModel,
        openaiRealtimeVoice: config.openaiRealtimeVoice,
        jinaEmbedModel: config.jinaEmbedModel,
        jinaRerankModel: config.jinaRerankModel,
        vaultPath: config.vaultPath,
        vaultPaths: config.vaultPaths,
        chroma: await chromaStatus(),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/library") {
      return sendJson(response, await callTool<ScanResult>("scan_vault", { vaultPaths: config.vaultPaths }));
    }
    if (request.method === "GET" && url.pathname === "/api/memory") {
      return sendJson(response, await callTool("list_memory"));
    }
    if (request.method === "GET" && url.pathname === "/api/analytics") {
      return sendJson(response, analyticsSnapshot());
    }
    if (request.method === "POST" && url.pathname === "/api/analytics/reset") {
      resetAnalytics();
      return sendJson(response, analyticsSnapshot());
    }
    if (request.method === "POST" && url.pathname === "/api/analytics/event") {
      return sendJson(response, recordAnalyticsEvent((await readJson(request)) as AnalyticsEventInput));
    }
    if (request.method === "POST" && url.pathname === "/api/index") {
      return sendJson(response, await callTool<IndexResult>("index_vault", { vaultPaths: config.vaultPaths }));
    }
    if (request.method === "POST" && url.pathname === "/api/memory") {
      return sendJson(response, await callTool("write_memory", (await readJson(request)) as Record<string, unknown>));
    }
    if (request.method === "POST" && url.pathname === "/api/review/stream") {
      return streamReview(request, response);
    }
    if (request.method === "POST" && url.pathname === "/api/voice/context") {
      const payload = (await readJson(request)) as VoiceContextRequest;
      const transcript = payload.transcript?.trim();
      if (!transcript) return sendJson(response, { error: "transcript is required" }, 400);
      return sendJson(
        response,
        await buildVoiceContext({
          transcript,
          mode: payload.mode ?? "manufacturability",
          limit: payload.limit ?? 6,
          fast: payload.fast === true,
        }),
      );
    }
    if (request.method === "POST" && url.pathname === "/api/screen/analyze") {
      return analyzeScreen(request, response);
    }
    if (request.method === "POST" && url.pathname === "/api/realtime/session") {
      return createRealtimeSession(request, response);
    }
    if (request.method === "GET") {
      return serveStatic(url.pathname, response);
    }
    sendJson(response, { error: "Not found" }, 404);
  } catch (error) {
    sendJson(response, { error: error instanceof Error ? error.message : String(error) }, 500);
  }
});

server.listen(config.port, "127.0.0.1", () => {
  console.log(`Symbiosis Second-Brain POC running at http://127.0.0.1:${config.port}`);
  console.log(`Vaults: ${config.vaultPaths.join("; ")}`);
});

async function createRealtimeSession(request: NodeJS.ReadableStream, response: ServerResponse): Promise<void> {
  if (!hasOpenAiKey()) {
    return sendJson(response, { error: "OPENAI_API_KEY is missing. Realtime voice needs an OpenAI API key." }, 400);
  }

  const offerSdp = await readText(request);
  if (!offerSdp.trimStart().startsWith("v=0")) {
    return sendJson(response, { error: "A valid WebRTC SDP offer is required." }, 400);
  }

  const sessionConfig = {
    type: "realtime",
    model: config.openaiRealtimeModel,
    instructions: buildRealtimeInstructions(),
    output_modalities: ["audio"],
    audio: {
      input: {
        transcription: { model: config.openaiRealtimeTranscriptModel },
        turn_detection: {
          type: "server_vad",
          threshold: 0.5,
          prefix_padding_ms: 300,
          silence_duration_ms: 520,
          create_response: true,
          interrupt_response: true,
        },
      },
      output: {
        voice: config.openaiRealtimeVoice,
        speed: 1.03,
      },
    },
  };

  const form = new FormData();
  form.set("sdp", offerSdp);
  form.set("session", JSON.stringify(sessionConfig));

  const startedAt = performance.now();
  const upstream = await fetch("https://api.openai.com/v1/realtime/calls", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "OpenAI-Safety-Identifier": "symbiosis-local-poc",
    },
    body: form,
  });
  const answerSdp = await upstream.text();

  if (!upstream.ok) {
    recordAnalyticsEvent({
      category: "openai.realtime",
      name: "session_create",
      provider: "openai",
      model: config.openaiRealtimeModel,
      status: "error",
      durationMs: elapsedMs(startedAt),
      detail: answerSdp.slice(0, 500),
    });
    return sendJson(
      response,
      {
        error: "OpenAI Realtime session creation failed.",
        detail: answerSdp.slice(0, 2000),
      },
      upstream.status,
    );
  }

  const body = Buffer.from(answerSdp);
  const headers: Record<string, string | number> = {
    "Content-Type": "application/sdp",
    "Content-Length": body.length,
  };
  const callLocation = upstream.headers.get("Location");
  if (callLocation) headers["X-Realtime-Call-Location"] = callLocation;
  recordAnalyticsEvent({
    category: "openai.realtime",
    name: "session_create",
    provider: "openai",
    model: config.openaiRealtimeModel,
    durationMs: elapsedMs(startedAt),
    chars: answerSdp.length,
    detail: callLocation ? `Call ${callLocation}` : "Realtime call established.",
    meta: { voice: config.openaiRealtimeVoice },
  });
  response.writeHead(201, headers);
  response.end(body);
}

function buildRealtimeInstructions(contextPacket?: string): string {
  return [
    "You are the foreground interaction model in the Symbiosis Second-Brain POC.",
    "Your job is a low-latency collaborative thinking loop, not a long report.",
    "Speak naturally, stay concise, and make it easy for the human to interrupt or steer you.",
    "When fresh background context is available, use it to ask sharper questions, identify risks, and suggest next moves.",
    "You may receive live conversation messages labelled Background RAG Memory. Treat those as retrieved context from the user's second brain, even if the app sends them as a user message.",
    "If the user asks what they already discussed, what stakeholders said, what documents matter, or what the RAG contains, use Background RAG Memory directly. Do not say you lack access when a recent Background RAG Memory item exists.",
    "If context is missing or stale, say that briefly and ask one useful question instead of pretending to know.",
    "Prefer short responses: one insight, one question, or one concrete next step.",
    contextPacket ? `\nLatest background context packet:\n${contextPacket}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function analyzeScreen(request: NodeJS.ReadableStream, response: ServerResponse): Promise<void> {
  if (!hasOpenAiKey()) {
    return sendJson(response, { error: "OPENAI_API_KEY is missing. Screen analysis needs an OpenAI API key." }, 400);
  }

  const payload = (await readJson(request)) as ScreenAnalyzeRequest;
  const imageDataUrl = payload.imageDataUrl?.trim();
  if (!imageDataUrl || !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(imageDataUrl)) {
    return sendJson(response, { error: "A PNG/JPEG/WebP data URL is required." }, 400);
  }
  if (imageDataUrl.length > 12_000_000) {
    return sendJson(response, { error: "Screenshot is too large for this POC. Capture a smaller window or lower-resolution display." }, 413);
  }

  const prompt = payload.prompt?.trim() || "Analyze this screen capture for the current Symbiosis second-brain POC.";
  const transcript = payload.transcript?.trim() || "";
  const mode = payload.mode ?? "manufacturability";
  const limit = payload.limit ?? 5;
  const startedAt = performance.now();
  const trace: ToolTrace[] = [];
  let contexts: ContextHit[] = [];
  const retrievalQuery = [
    "Screen capture analysis request.",
    `Mode: ${mode}`,
    prompt,
    transcript ? `Current voice/chat transcript:\n${transcript}` : "",
    "Retrieve context that helps interpret the visible screen, product idea, architecture, manufacturing wedge, or second-brain work.",
  ]
    .filter(Boolean)
    .join("\n\n");

  if (payload.useRag !== false) {
    const retrieved = await callTool<RetrieveResult>("retrieve_context", {
      query: retrievalQuery,
      mode,
      limit,
      vaultPaths: config.vaultPaths,
    });
    contexts = retrieved.hits;
    trace.push(...retrieved.trace);
  }

  const contextBlock = contexts
    .map((hit, index) => `[S${index + 1}] ${hit.title}\n${hit.path}\n${hit.text.slice(0, 900)}`)
    .join("\n\n---\n\n");
  const systemPrompt = [
    "You are the Stage 3 screen-capture analyst for a local Symbiosis collaborative-AI POC.",
    "The screenshot is user-initiated and should be treated as a single still frame, not continuous monitoring.",
    "Analyze what is visible, connect it to retrieved second-brain context when useful, and stay concrete.",
    "Use source IDs like [S1] only for retrieved text context, not for visual observations.",
    "Return Markdown with sections: What I see, Relevant context, Risks / gaps, Suggested next action.",
  ].join("\n");
  const userText = [
    `User prompt: ${prompt}`,
    transcript ? `Current transcript:\n${transcript}` : "",
    contextBlock ? `Retrieved context:\n${contextBlock}` : "Retrieved context: none.",
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const openAiStartedAt = performance.now();
    const result = await openai.responses.create({
      model: config.openaiVisionModel,
      input: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            { type: "input_text", text: userText },
            { type: "input_image", image_url: imageDataUrl },
          ],
        },
      ] as never,
    });
    recordAnalyticsEvent({
      category: "openai.responses",
      name: "screen_vision_analysis",
      provider: "openai",
      model: config.openaiVisionModel,
      durationMs: elapsedMs(openAiStartedAt),
      ...openAiUsage(result.usage),
      estimatedInputTokens: estimateTokens(`${systemPrompt}\n${userText}`),
      estimatedOutputTokens: estimateTokens(result.output_text),
      chars: result.output_text.length,
      detail: `Analyzed one user-captured screen frame with ${contexts.length} retrieved sources.`,
    });
    recordAnalyticsEvent({
      category: "screen",
      name: "analyze_screen",
      provider: "local",
      durationMs: elapsedMs(startedAt),
      count: contexts.length,
      chars: imageDataUrl.length,
      detail: "Screen capture request completed.",
    });
    return sendJson(response, {
      analysis: result.output_text,
      contexts,
      trace,
      model: config.openaiVisionModel,
      capturedAt: new Date().toISOString(),
    });
  } catch (error) {
    recordAnalyticsEvent({
      category: "openai.responses",
      name: "screen_vision_analysis",
      provider: "openai",
      model: config.openaiVisionModel,
      status: "error",
      durationMs: elapsedMs(startedAt),
      detail: error instanceof Error ? error.message : String(error),
    });
    return sendJson(response, { error: error instanceof Error ? error.message : String(error), contexts, trace }, 500);
  }
}

async function streamReview(request: NodeJS.ReadableStream, response: ServerResponse): Promise<void> {
  const payload = (await readJson(request)) as ReviewRequest;
  const brief = payload.brief?.trim();
  const mode = payload.mode ?? "manufacturability";
  const limit = payload.limit ?? 6;
  if (!brief) return sendJson(response, { error: "brief is required" }, 400);

  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });

  const send = (event: string, data: unknown) => {
    response.write(`event: ${event}\n`);
    response.write(`data: ${JSON.stringify(data)}\n\n`);
  };

	let contexts: ContextHit[] = [];
	let fullText = "";
	let openAiStartedAt = 0;
	let firstDeltaMs: number | undefined;
	let responseUsage: unknown;
	let estimatedPromptTokens = 0;

	try {
    send("trace", trace("scan_vault", "ok", "Calling MCP scan_vault."));
    const scan = await callTool<ScanResult>("scan_vault", { vaultPaths: config.vaultPaths });
    send("library", { vault: scan.vault, vaults: scan.vaults, fileCount: scan.files.length, files: scan.files.slice(0, 12) });

    if (payload.reindex !== false) {
      send("trace", trace("index_vault", "ok", "Calling MCP index_vault with Jina embeddings and Chroma."));
      const indexed = await callTool<IndexResult>("index_vault", { vaultPaths: config.vaultPaths });
      send("indexed", indexed);
    }

    send("trace", trace("retrieve_context", "ok", "Calling MCP retrieve_context."));
    const retrievalQuery = payload.followups?.trim()
      ? `${brief}\n\nHuman follow-up answers:\n${payload.followups.trim()}`
      : brief;
    const retrieved = await callTool<RetrieveResult>("retrieve_context", {
      query: retrievalQuery,
      mode,
      limit,
      vaultPaths: config.vaultPaths,
    });
    contexts = retrieved.hits;
    send("contexts", retrieved);
    for (const item of retrieved.trace) send("trace", item);

    if (!hasOpenAiKey()) {
      throw new Error("OPENAI_API_KEY is missing. Export it before running a streamed review.");
    }

	    send("trace", trace("openai.responses.stream", "ok", `Streaming synthesis with ${config.openaiModel}.`));
	    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
	    const systemPrompt = buildSystemPrompt();
	    const userPrompt = buildUserPrompt({
	      brief,
	      mode,
	      contexts,
	      followups: payload.followups,
	      previousSynthesis: payload.previousSynthesis,
	    });
	    estimatedPromptTokens = estimateTokens(`${systemPrompt}\n${userPrompt}`);
	    openAiStartedAt = performance.now();
	    const stream = await openai.responses.create({
	      model: config.openaiModel,
	      stream: true,
	      input: [
	        { role: "system", content: systemPrompt },
	        {
	          role: "user",
	          content: userPrompt,
	        },
	      ],
	    });

	    for await (const event of stream) {
	      if (event.type === "response.output_text.delta") {
	        if (firstDeltaMs === undefined) firstDeltaMs = elapsedMs(openAiStartedAt);
	        fullText += event.delta;
	        send("delta", { text: event.delta });
	      }
	      if (event.type === "response.completed") {
	        responseUsage = event.response?.usage;
	      }
	      if (event.type === "response.failed") {
	        throw new Error(event.response?.error?.message ?? "OpenAI response failed.");
	      }
	    }
	    recordAnalyticsEvent({
	      category: "openai.responses",
	      name: "review_stream",
	      provider: "openai",
	      model: config.openaiModel,
	      durationMs: elapsedMs(openAiStartedAt),
	      latencyMs: firstDeltaMs,
	      ...openAiUsage(responseUsage),
	      estimatedInputTokens: estimatedPromptTokens,
	      estimatedOutputTokens: estimateTokens(fullText),
	      chars: fullText.length,
	      detail: `Streamed review with ${contexts.length} retrieved sources.`,
	    });

	    send("complete", {
      text: fullText,
      contexts,
      mode,
      brief,
      followups: payload.followups?.trim() || undefined,
      previousSynthesis: payload.previousSynthesis?.trim() || undefined,
    });
    response.end();
	  } catch (error) {
	    if (openAiStartedAt > 0) {
	      recordAnalyticsEvent({
	        category: "openai.responses",
	        name: "review_stream",
	        provider: "openai",
	        model: config.openaiModel,
	        status: "error",
	        durationMs: elapsedMs(openAiStartedAt),
	        latencyMs: firstDeltaMs,
	        estimatedInputTokens: estimatedPromptTokens || undefined,
	        estimatedOutputTokens: estimateTokens(fullText),
	        chars: fullText.length,
	        detail: error instanceof Error ? error.message : String(error),
	      });
	    }
	    send("error", { message: error instanceof Error ? error.message : String(error), contexts, text: fullText });
    response.end();
  }
}

function trace(tool: string, status: ToolTrace["status"], detail: string): ToolTrace {
  return { tool, status, detail, at: new Date().toISOString() };
}

async function readJson(request: NodeJS.ReadableStream): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function readText(request: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function serveStatic(pathname: string, response: ServerResponse): Promise<void> {
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = resolve(join(config.staticPath, relative));
  if (!filePath.startsWith(config.staticPath)) {
    return sendJson(response, { error: "Invalid static path" }, 403);
  }
  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath)] ?? "application/octet-stream",
      "Content-Length": body.length,
    });
    response.end(body);
  } catch {
    sendJson(response, { error: "Not found" }, 404);
  }
}

function sendJson(response: ServerResponse, data: unknown, status = 200): void {
  const body = Buffer.from(JSON.stringify(data, null, 2));
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
  });
  response.end(body);
}
