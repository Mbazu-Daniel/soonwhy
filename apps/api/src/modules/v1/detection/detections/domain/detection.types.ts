import type { DetectionEvidence } from "../../../../../common/db/schema/findings";

export type FindingType =
  | "latency"
  | "error_rate"
  | "throughput"
  | "dependency_latency"
  | "trace_span"
  | "bottleneck"
  | "error_group"
  | "database_query"
  | "database_n_plus_one"
  | "database_query_volume"
  | "database_error"
  | "database_latency_contribution"
  | "database_connection_pool"
  | "database_connection_wait"
  | "database_batch"
  | "database_dependency_degradation"
  | "database_result_set"
  | "database_timeout"
  | "database_lock_contention"
  | "external_dependency_degradation"
  | "redis_degradation"
  | "queue_degradation"
  | "queue_backlog"
  | "redis_pressure"
  | "postgres_pressure"
  | "queue_throughput"
  | "webhook_degradation"
  | "websocket_degradation"
  | "runtime_degradation"
  | "seasonal_anomaly"
  | "change_point"
  | "auth_failure_spike"
  | "secret_in_logs"
  | "sensitive_data_exposure"
  | "alert_rule";

export type FindingSeverity = "warning" | "critical";

export interface DetectionWindow {
  start: Date;
  end: Date;
}

export interface DetectionFinding {
  id: string;
  projectId: string;
  serviceName: string;
  type: FindingType;
  severity: FindingSeverity;
  title: string;
  description: string;
  observedValue: number;
  threshold: number;
  unit: string;
  window: DetectionWindow;
  evidence: DetectionEvidence[];
}

export interface ErrorRange {
  buckets?: Array<{ doc_count?: number }>;
}

export const SERVER_ERROR_RANGE = { range: { field: "statusCode", ranges: [{ from: 500, to: 600 }] } } as const;

export function errorCount(bucket: { errors?: ErrorRange }): number {
  return bucket.errors?.buckets?.[0]?.doc_count ?? 0;
}

export interface ServiceBucket {
  key: string;
  doc_count: number;
  latency?: { values?: Record<string, number> };
  errors?: ErrorRange;
}

export interface EndpointBucket {
  key: string;
  doc_count: number;
  latency?: { values?: Record<string, number> };
  errors?: ErrorRange;
  methods?: { buckets?: EndpointMethodBucket[] };
}

export interface EndpointMethodBucket {
  key: string;
  doc_count: number;
  latency?: { values?: Record<string, number> };
  errors?: ErrorRange;
}

export interface EndpointServiceBucket {
  key: string;
  endpoints?: { buckets?: EndpointBucket[] };
}

export interface EndpointAggregations {
  services?: { buckets?: EndpointServiceBucket[] };
}

export interface DependencyBucket {
  key: string;
  doc_count: number;
  latency?: { values?: Record<string, number> };
  errors?: ErrorRange;
  dependencyType?: { buckets?: Array<{ key: string; doc_count: number }> };
}

export interface DependencyServiceBucket {
  key: string;
  dependencies?: { buckets?: DependencyBucket[] };
}

export interface Aggregations {
  services?: { buckets?: ServiceBucket[] };
  dependencies?: { buckets?: DependencyServiceBucket[] };
}

export interface RequestSource {
  timestamp?: string;
  service?: string;
  method?: string;
  url?: string;
  duration?: number;
  statusCode?: number;
  traceId?: string;
}

export interface MetricSource {
  timestamp?: string;
  service?: string;
  name?: string;
  value?: number;
  connectionPoolName?: string;
  connectionPoolState?: string;
  attributes?: Record<string, unknown>;
}

export interface TraceSource {
  timestamp?: string;
  service?: string;
  traceId?: string;
  duration?: number;
  parentSpanId?: string;
  spanId?: string;
  name?: string;
  statusCode?: number;
  statusMessage?: string;
  errorType?: string;
  dependencyName?: string;
  dependencyType?: string;
  dependencyOperationName?: string;
  spanKind?: number;
  dbQueryText?: string;
  dbQuerySummary?: string;
  dbOperationName?: string;
  dbSystemName?: string;
  dbCollectionName?: string;
  dbReturnedRows?: number;
  dbBatchSize?: number;
  dbResponseBytes?: number;
  httpRoute?: string;
  endpoint?: string;
}
