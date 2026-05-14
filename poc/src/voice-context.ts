import OpenAI from "openai";
import { elapsedMs, estimateTokens, openAiUsage, recordAnalyticsEvent } from "./analytics.js";
import { toolTrace } from "./chroma-store.js";
import { config, hasOpenAiKey } from "./config.js";
import { callTool } from "./mcp-client.js";
import type { ContextHit, RetrieveResult, ReviewMode, ToolTrace, VoiceContextPacket, VoiceContextResult } from "./types.js";

type VoiceContextInput = {
  transcript: string;
  mode: ReviewMode;
  limit?: number;
  fast?: boolean;
};

const MAX_TRANSCRIPT_CHARS = 2400;

export async function buildVoiceContext(input: VoiceContextInput): Promise<VoiceContextResult> {
  const transcript = input.transcript.trim().slice(-MAX_TRANSCRIPT_CHARS);
  const mode = input.mode;
  const limit = input.limit ?? 4;
  const trace: ToolTrace[] = [
    toolTrace("voice.background_worker", "ok", "Received voice transcript and started asynchronous context warming."),
  ];

  if (transcript.length < 12) {
    return {
      transcript,
      mode,
      contexts: [],
      packet: fallbackPacket(transcript, [], "low", "Need a little more transcript before retrieval is useful."),
      trace,
    };
  }

  const retrievalQuery = [
    "Realtime voice transcript. Retrieve context that could help a collaborative product/engineering response.",
    `Mode: ${mode}`,
    "Prefer concrete prior-work notes, stakeholder/product discussion notes, manufacturing wedge ideas, manufacturability shift-left, R&D/production-engineer workflow, design review companion, and saved decision briefs when relevant.",
    transcript,
  ].join("\n\n");

  const retrieved = await callTool<RetrieveResult>("retrieve_context", {
    query: retrievalQuery,
    mode,
    limit,
    vaultPaths: config.vaultPaths,
  });
  trace.push(...retrieved.trace);

  if (input.fast) {
    trace.push(toolTrace("voice.background_worker", "ok", "Returned fast retrieval packet without extra background LLM distillation."));
    return {
      transcript,
      mode,
      contexts: retrieved.hits,
      packet: fastRetrievalPacket(transcript, retrieved.hits),
      trace,
    };
  }

  const packet = await reasonOverVoiceContext(transcript, mode, retrieved.hits, trace);
  return { transcript, mode, contexts: retrieved.hits, packet, trace };
}

function fastRetrievalPacket(transcript: string, contexts: ContextHit[]): VoiceContextPacket {
  const topTitles = contexts.slice(0, 5).map((hit, index) => `[S${index + 1}] ${hit.title}`);
  const sourceFacts = contexts.slice(0, 4).map((hit, index) => {
    const excerpt = hit.text.replace(/\s+/g, " ").slice(0, 240);
    return `[S${index + 1}] ${hit.title}: ${excerpt}`;
  });
  return {
    intent: transcript ? `Answer the live recall/context turn: ${transcript.slice(-220)}` : "Answer the latest context-seeking voice turn.",
    contextSummary: topTitles.length
      ? `Fast RAG returned ${contexts.length} sources. Top candidates: ${topTitles.join("; ")}.`
      : "Fast RAG did not retrieve source candidates.",
    groundedFacts: sourceFacts.length ? sourceFacts : ["No source-grounded facts are available yet."],
    answerHints: [
      "Answer from the source excerpts first; avoid generic manufacturing advice.",
      "Name the most relevant retrieved documents or source titles.",
      "If the answer is uncertain, say which source looked closest and what is missing.",
    ],
    relevantDocuments: contexts.slice(0, 5).map((hit) => hit.title || hit.path),
    suggestedQuestion: "Which retrieved thread should we unpack next: product vision, manufacturing wedge, MVP architecture, or prior user experience?",
    riskHint: "Fast mode skips the background distillation model, so the foreground model must reason directly over excerpts.",
    confidence: contexts.length ? "medium" : "low",
    sourceIds: contexts.slice(0, 5).map((_, index) => `S${index + 1}`),
    limitations: ["Fast packet: retrieval excerpts are raw and may need a second slower synthesis pass."],
    generatedAt: new Date().toISOString(),
  };
}

async function reasonOverVoiceContext(
  transcript: string,
  mode: ReviewMode,
  contexts: ContextHit[],
  trace: ToolTrace[],
): Promise<VoiceContextPacket> {
  if (!hasOpenAiKey()) {
    trace.push(toolTrace("openai.responses.background_worker", "warn", "OPENAI_API_KEY missing; returned heuristic context packet."));
    return fallbackPacket(transcript, contexts, contexts.length ? "medium" : "low", "OpenAI background reasoning is not configured.");
  }

  try {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const sourceBlock = contexts
      .map((hit, index) => {
        const score = hit.relevance !== undefined ? `relevance ${hit.relevance.toFixed(3)}` : "no rerank score";
        return `[S${index + 1}] ${hit.title}\n${hit.path}\n${score}\n${hit.text.slice(0, 900)}`;
      })
      .join("\n\n---\n\n");

    const systemPrompt = [
      "You are a background worker for a realtime voice RAG system.",
      "Do not answer the user's whole problem.",
      "Return compact JSON only. Your job is to prepare useful context for a foreground voice interactor.",
      "If the user asks what they already discussed, what stakeholders said, what documents matter, or what prior work exists, extract concrete recall facts from the sources.",
      "Prefer concrete source-grounded facts over generic manufacturing advice.",
    ].join("\n");
    const userPrompt = [
      `Mode: ${mode}`,
      "",
      "Live transcript:",
      transcript,
      "",
      "Retrieved sources:",
      sourceBlock || "No sources retrieved.",
      "",
      "Return JSON with exactly these keys:",
      "intent, contextSummary, groundedFacts, answerHints, relevantDocuments, suggestedQuestion, riskHint, confidence, sourceIds, limitations.",
      "groundedFacts must be 3-6 concrete facts found in the retrieved sources, not generic best practices.",
      "answerHints must be 2-4 short bullets the foreground voice model can say next.",
      "relevantDocuments must name the most relevant titles or paths.",
      "confidence must be low, medium, or high. sourceIds must look like S1, S2.",
    ].join("\n");
    const startedAt = performance.now();
    const response = await openai.responses.create({
      model: config.openaiModel,
      max_output_tokens: 520,
      text: { format: { type: "json_object" } },
      input: [
        {
          role: "system",
          content: systemPrompt,
        },
        {
          role: "user",
          content: userPrompt,
        },
      ],
    });
    recordAnalyticsEvent({
      category: "openai.responses",
      name: "voice_background_context",
      provider: "openai",
      model: config.openaiModel,
      durationMs: elapsedMs(startedAt),
      ...openAiUsage(response.usage),
      estimatedInputTokens: estimateTokens(`${systemPrompt}\n${userPrompt}`),
      estimatedOutputTokens: estimateTokens(response.output_text),
      chars: response.output_text.length,
      detail: `Generated compact voice context packet from ${contexts.length} retrieved sources.`,
    });

    trace.push(
      toolTrace(
        "openai.responses.background_worker",
        "ok",
        `Generated compact voice context packet with ${config.openaiModel}.`,
      ),
    );
    return normalizePacket(JSON.parse(response.output_text), contexts);
  } catch (error) {
    recordAnalyticsEvent({
      category: "openai.responses",
      name: "voice_background_context",
      provider: "openai",
      model: config.openaiModel,
      status: "error",
      detail: error instanceof Error ? error.message : String(error),
    });
    trace.push(
      toolTrace(
        "openai.responses.background_worker",
        "warn",
        error instanceof Error ? error.message : String(error),
      ),
    );
    return fallbackPacket(transcript, contexts, contexts.length ? "medium" : "low", "Background reasoning failed; retrieval still returned source candidates.");
  }
}

function normalizePacket(raw: Record<string, unknown>, contexts: ContextHit[]): VoiceContextPacket {
  const sourceIds = Array.isArray(raw.sourceIds)
    ? raw.sourceIds.map((item) => String(item)).filter((item) => /^S\d+$/.test(item))
    : contexts.slice(0, 3).map((_, index) => `S${index + 1}`);
  const confidence = raw.confidence === "high" || raw.confidence === "medium" || raw.confidence === "low" ? raw.confidence : "medium";

  return {
    intent: stringField(raw.intent, "Infer the user's intent from the live transcript."),
    contextSummary: stringField(raw.contextSummary, "Relevant context is available, but it needs human interpretation."),
    groundedFacts: arrayField(raw.groundedFacts, contexts.slice(0, 3).map((hit, index) => `[S${index + 1}] ${hit.title}`)),
    answerHints: arrayField(raw.answerHints, ["Use the retrieved context before asking for more documents."]),
    relevantDocuments: arrayField(raw.relevantDocuments, contexts.slice(0, 3).map((hit) => hit.title || hit.path)),
    suggestedQuestion: stringField(raw.suggestedQuestion, "What should we clarify before turning this into a decision brief?"),
    riskHint: stringField(raw.riskHint, "The main risk is acting on partial voice context too early."),
    confidence,
    sourceIds,
    limitations: arrayField(raw.limitations, ["This packet is a background hint, not the final review."]),
    generatedAt: new Date().toISOString(),
  };
}

function fallbackPacket(
  transcript: string,
  contexts: ContextHit[],
  confidence: VoiceContextPacket["confidence"],
  limitation: string,
): VoiceContextPacket {
  const topTitles = contexts.slice(0, 3).map((hit, index) => `[S${index + 1}] ${hit.title}`);
  return {
    intent: transcript ? `Voice transcript appears to be exploring: ${transcript.slice(0, 180)}` : "Waiting for a usable transcript.",
    contextSummary: topTitles.length ? `Potentially relevant sources: ${topTitles.join("; ")}.` : "No retrieved context yet.",
    groundedFacts: topTitles.length ? topTitles : ["No source-grounded facts are available yet."],
    answerHints: ["Mention that retrieval has candidate sources and ask which source thread to unpack first."],
    relevantDocuments: contexts.slice(0, 3).map((hit) => hit.title || hit.path),
    suggestedQuestion: "Which decision should the assistant optimize for: product wedge, technical feasibility, or enterprise readiness?",
    riskHint: "Voice context can be incomplete; treat this as a prompt for better questions, not an authoritative answer.",
    confidence,
    sourceIds: contexts.slice(0, 3).map((_, index) => `S${index + 1}`),
    limitations: [limitation],
    generatedAt: new Date().toISOString(),
  };
}

function stringField(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function arrayField(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const items = value.map((item) => String(item).trim()).filter(Boolean);
  return items.length ? items : fallback;
}
