import { randomUUID } from "node:crypto";

export type AnalyticsEventInput = {
  category: string;
  name: string;
  provider?: string;
  model?: string;
  status?: "ok" | "warn" | "error";
  durationMs?: number;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedInputTokens?: number;
  estimatedOutputTokens?: number;
  chars?: number;
  count?: number;
  detail?: string;
  meta?: Record<string, unknown>;
};

export type AnalyticsEvent = AnalyticsEventInput & {
  id: string;
  at: string;
};

type ModelSummary = {
  provider: string;
  model: string;
  calls: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  avgDurationMs?: number;
  avgLatencyMs?: number;
};

const MAX_EVENTS = 600;
const events: AnalyticsEvent[] = [];

export function recordAnalyticsEvent(input: AnalyticsEventInput): AnalyticsEvent {
  const event: AnalyticsEvent = {
    id: randomUUID(),
    at: new Date().toISOString(),
    status: input.status ?? "ok",
    ...input,
    durationMs: round(input.durationMs),
    latencyMs: round(input.latencyMs),
  };
  events.push(event);
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  return event;
}

export function analyticsSnapshot(): {
  generatedAt: string;
  totals: {
    events: number;
    calls: number;
    errors: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    avgDurationMs?: number;
    avgLatencyMs?: number;
  };
  byModel: ModelSummary[];
  recent: AnalyticsEvent[];
} {
  const completed = events.filter((event) => event.durationMs !== undefined || event.inputTokens !== undefined);
  const durations = events.map((event) => event.durationMs).filter(isNumber);
  const latencies = events.map((event) => event.latencyMs).filter(isNumber);
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      events: events.length,
      calls: completed.length,
      errors: events.filter((event) => event.status === "error").length,
      inputTokens: sum(events, "inputTokens"),
      outputTokens: sum(events, "outputTokens"),
      totalTokens: sum(events, "totalTokens"),
      estimatedInputTokens: sum(events, "estimatedInputTokens"),
      estimatedOutputTokens: sum(events, "estimatedOutputTokens"),
      avgDurationMs: average(durations),
      avgLatencyMs: average(latencies),
    },
    byModel: summarizeByModel(events),
    recent: [...events].reverse().slice(0, 80),
  };
}

export function resetAnalytics(): void {
  events.splice(0, events.length);
}

export function estimateTokens(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/g).length;
  return Math.ceil(Math.max(clean.length / 4, words * 1.25));
}

export function openAiUsage(usage: unknown): {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
} {
  if (!usage || typeof usage !== "object") return {};
  const raw = usage as Record<string, unknown>;
  return {
    inputTokens: numberField(raw.input_tokens ?? raw.prompt_tokens),
    outputTokens: numberField(raw.output_tokens ?? raw.completion_tokens),
    totalTokens: numberField(raw.total_tokens),
  };
}

export function elapsedMs(startedAt: number): number {
  return performance.now() - startedAt;
}

function summarizeByModel(source: AnalyticsEvent[]): ModelSummary[] {
  const map = new Map<string, ModelSummary & { durationSamples: number[]; latencySamples: number[] }>();
  for (const event of source) {
    const provider = event.provider ?? event.category.split(".")[0] ?? "unknown";
    const model = event.model ?? event.name;
    const key = `${provider}:${model}`;
    const item =
      map.get(key) ??
      {
        provider,
        model,
        calls: 0,
        errors: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        durationSamples: [],
        latencySamples: [],
      };
    item.calls += 1;
    if (event.status === "error") item.errors += 1;
    item.inputTokens += event.inputTokens ?? 0;
    item.outputTokens += event.outputTokens ?? 0;
    item.totalTokens += event.totalTokens ?? 0;
    item.estimatedInputTokens += event.estimatedInputTokens ?? 0;
    item.estimatedOutputTokens += event.estimatedOutputTokens ?? 0;
    if (event.durationMs !== undefined) item.durationSamples.push(event.durationMs);
    if (event.latencyMs !== undefined) item.latencySamples.push(event.latencyMs);
    map.set(key, item);
  }

  return Array.from(map.values())
    .map(({ durationSamples, latencySamples, ...item }) => ({
      ...item,
      avgDurationMs: average(durationSamples),
      avgLatencyMs: average(latencySamples),
    }))
    .sort((a, b) => b.calls - a.calls || a.model.localeCompare(b.model));
}

function sum(source: AnalyticsEvent[], field: keyof AnalyticsEvent): number {
  return source.reduce((total, item) => total + (typeof item[field] === "number" ? item[field] : 0), 0);
}

function average(values: number[]): number | undefined {
  if (!values.length) return undefined;
  return round(values.reduce((total, value) => total + value, 0) / values.length);
}

function round(value?: number): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return Math.round(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function numberField(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
