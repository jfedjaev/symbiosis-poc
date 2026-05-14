export type ReviewMode = "manufacturability" | "incident" | "general";

export type VaultFile = {
  path: string;
  bytes: number;
  modifiedAt: string;
};

export type VaultChunk = {
  id: string;
  path: string;
  title: string;
  chunkIndex: number;
  text: string;
  wordCount: number;
};

export type ContextHit = {
  id: string;
  path: string;
  title: string;
  text: string;
  distance?: number;
  relevance?: number;
  source: "chroma" | "jina-rerank";
};

export type ToolTrace = {
  tool: string;
  status: "ok" | "warn" | "error";
  detail: string;
  at: string;
};

export type IndexResult = {
  vault: string;
  vaults?: string[];
  fileCount: number;
  chunkCount: number;
  collection: string;
  model: string;
  indexedAt: string;
};

export type RetrieveResult = {
  query: string;
  mode: ReviewMode;
  hits: ContextHit[];
  trace: ToolTrace[];
};

export type ReviewMemoryInput = {
  brief: string;
  mode: ReviewMode;
  synthesis: string;
  contexts: ContextHit[];
  followups?: string;
  previousSynthesis?: string;
};

export type VoiceContextPacket = {
  intent: string;
  contextSummary: string;
  groundedFacts?: string[];
  answerHints?: string[];
  relevantDocuments?: string[];
  suggestedQuestion: string;
  riskHint: string;
  confidence: "low" | "medium" | "high";
  sourceIds: string[];
  limitations: string[];
  generatedAt: string;
};

export type VoiceContextResult = {
  transcript: string;
  mode: ReviewMode;
  contexts: ContextHit[];
  packet: VoiceContextPacket;
  trace: ToolTrace[];
};
