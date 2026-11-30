import type { CriticalPathStep, TraceContributions, TraceInsight, TraceInsights } from "@soonwhy/shared/contracts";

export type { CriticalPathStep, TraceContributions, TraceInsight, TraceInsights };

export type InsightSpan = {
  spanId: string;
  parentSpanId: string;
  name: string;
  service: string;
  duration: number;
  timestamp: string;
  statusCode?: number | string;
  statusMessage?: string;
  exceptionMessage?: string;
  attributes?: Record<string, unknown>;
  spanKind?: number;
};

export type SpanNode = InsightSpan & { start: number; end: number; children: SpanNode[]; selfMs: number };

export type PathEntry = { node: SpanNode; from: number; to: number; selfMs: number };
