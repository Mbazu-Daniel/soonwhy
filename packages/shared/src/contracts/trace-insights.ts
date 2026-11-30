export type TraceInsightKind =
  | "dominant_span"
  | "slow_dependency"
  | "sequential_calls"
  | "repeated_calls"
  | "n_plus_one"
  | "slow_child"
  | "error_origin";

export type TraceInsightSeverity = "info" | "warning" | "critical";

export type TraceInsight = {
  kind: TraceInsightKind;
  severity: TraceInsightSeverity;
  title: string;
  detail: string;
  spanIds: string[];
  impactMs: number;
  count?: number;
  parentSpanId?: string;
};

export type CriticalPathStep = {
  spanId: string;
  name: string;
  service: string;
  durationMs: number;
  selfMs: number;
};

export type TraceContributions = {
  databaseMs: number;
  dependencyMs: number;
  applicationMs: number;
  databaseShare: number;
  dependencyShare: number;
};

export type TraceInsights = {
  durationMs: number;
  rootCount?: number;
  criticalPath: CriticalPathStep[];
  contributions?: TraceContributions;
  findings: TraceInsight[];
};
