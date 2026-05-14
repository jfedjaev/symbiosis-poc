import type { ContextHit, ReviewMode } from "./types.js";

export function buildSystemPrompt(): string {
  return [
    "You are Symbiosis Second-Brain, a collaborative thinking companion.",
    "Your job is not to automate the human away. Your job is to improve the quality of human thinking.",
    "Use the retrieved context, but be honest about limits. Do not imply that CAD, SAP, sensor, audio, or screen data was parsed unless it appears in the provided context.",
    "Always preserve human intent, judgment, taste, and accountability.",
    "Cite retrieved sources with bracketed source ids such as [S1] whenever a claim depends on retrieved context.",
    "When you make an inference beyond the retrieved context, label it as an inference instead of presenting it as sourced fact.",
    "Write concise, practical Markdown for an expert product/engineering audience.",
  ].join("\n");
}

export function buildUserPrompt(input: {
  brief: string;
  mode: ReviewMode;
  contexts: ContextHit[];
  followups?: string;
  previousSynthesis?: string;
}): string {
  const contextBlock = input.contexts
    .map(
      (hit, index) =>
        `[S${index + 1}] ${hit.path} / ${hit.title}\nSource: ${hit.source}${
          hit.relevance !== undefined ? `, relevance ${hit.relevance.toFixed(3)}` : ""
        }\n${hit.text}`,
    )
    .join("\n\n---\n\n");

  const refinementBlock =
    input.followups?.trim() || input.previousSynthesis?.trim()
      ? [
          "",
          "Refinement context:",
          input.previousSynthesis?.trim()
            ? ["Previous synthesis to improve, not blindly repeat:", input.previousSynthesis.trim()].join("\n")
            : "No previous synthesis supplied.",
          "",
          input.followups?.trim()
            ? ["Human answers / additional context:", input.followups.trim()].join("\n")
            : "No human follow-up answers supplied.",
          "",
          "Use the human answers to update the risks, alternatives, and decision brief. If an answer changes a recommendation, say so plainly.",
        ].join("\n")
      : "";

  return [
    `Mode: ${input.mode}`,
    "",
    "User brief:",
    input.brief,
    refinementBlock,
    "",
    "Retrieved context:",
    contextBlock || "No context retrieved.",
    "",
    "Citation rules:",
    "- Use [S1], [S2], etc. next to source-grounded claims.",
    "- Every risk, alternative, and recommendation should either cite at least one source or say \"Inference\" / \"Missing source\".",
    "- Do not cite a source that does not support the sentence.",
    "- Keep citations compact; do not turn the answer into a bibliography.",
    "",
    "Produce exactly these sections:",
    "## Clarifying Questions",
    "Ask 4-6 questions that make the human smarter, not merely collect missing fields. Each question should explain why it matters.",
    "",
    "## Risk Map",
    "List key risks with why they matter, evidence/source hints with citations, and what would falsify each risk.",
    "",
    "## Alternative Concepts",
    "Offer 3-5 alternative directions, including at least one that reframes the problem. Cite source-grounded alternatives.",
    "",
    "## Decision Brief",
    "Give a compact recommendation, next experiment, success metric, and what the human should decide.",
    "",
    "## Next Experiments",
    "List concrete next experiments with owner type, required data, and expected learning signal.",
    "",
    "## Limitations & Next Stage",
    "Explain what this POC did not know and what enterprise-grade context/tooling would be needed next.",
  ].join("\n");
}
