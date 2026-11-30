import type { FindingType } from "./detection.types";
import type { LinkBasis, LinkConfidence } from "./detection.causal-links.types";

export const FINDING_LAYER: Partial<Record<FindingType, number>> = {
  runtime_degradation: 0,
  redis_degradation: 0,
  redis_pressure: 0,
  postgres_pressure: 0,
  external_dependency_degradation: 0,
  dependency_latency: 0,
  queue_degradation: 0,
  database_query: 0,
  database_latency_contribution: 0,
  database_connection_pool: 0,
  database_connection_wait: 0,
  database_dependency_degradation: 0,
  database_timeout: 0,
  database_lock_contention: 0,
  database_error: 0,
  queue_backlog: 1,
  queue_throughput: 1,
  webhook_degradation: 2,
  websocket_degradation: 2,
  latency: 2,
  error_rate: 2,
};

export const BASIS_CONFIDENCE: Record<LinkBasis, LinkConfidence> = {
  "shared-trace": "high",
  "same-service": "medium",
  "same-window": "low",
};

export const CONFIDENCE_RANK: Record<LinkConfidence, number> = { high: 3, medium: 2, low: 1 };

export const SEVERITY_RANK = { critical: 2, warning: 1 } as const;

export const MAX_CAUSES_PER_EFFECT = 2;

export const BASIS_TEXT: Record<LinkBasis, string> = {
  "shared-trace": "both findings appear in the same traces",
  "same-service": "both findings are on the same service",
  "same-window": "both findings were detected in the same window, with no direct service or trace link",
};
