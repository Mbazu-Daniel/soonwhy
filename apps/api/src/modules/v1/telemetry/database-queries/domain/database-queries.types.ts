import type { QUERY_SORTS } from "./database-queries.constants";

export type QuerySort = (typeof QUERY_SORTS)[number];

export type QueryChange = {
  totalMs: number | null;
  calls: number | null;
  p95Ms: number | null;
};

export type QueryRow = {
  fingerprint: string;
  shape: string;
  system: string;
  calls: number;
  totalMs: number;
  shareOfDatabaseTime: number;
  averageMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  slowestMs: number;
  errors: number;
  errorRate: number;
  services: string[];
  isNew: boolean;
  change: QueryChange;
};

export type QueriesResult = {
  from: string;
  to: string;
  totalCalls: number;
  totalMs: number;
  queryCount: number;
  shownShare: number;
  rows: QueryRow[];
};

export type SeriesPoint = { time: string; calls: number; totalMs: number; averageMs: number; p95Ms: number };
export type CallerRow = { service: string; calls: number; totalMs: number; averageMs: number; errors: number };
export type SlowTrace = { traceId: string; durationMs: number };

export type QueryDetail = {
  query: QueryRow;
  sampleText: string;
  series: SeriesPoint[];
  callers: CallerRow[];
  slowestTraces: SlowTrace[];
};

export type Bucket = { key: string | number; key_as_string?: string; doc_count: number; [name: string]: unknown };
export type MetricValue = { value?: number | null };
export type PercentileValues = { values?: Record<string, number | null> };
export type TermsResult = { buckets?: Bucket[]; sum_other_doc_count?: number };
