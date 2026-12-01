export type QuerySort = 'total' | 'calls' | 'average' | 'p95' | 'slowest';

export interface QueryChange { totalMs: number | null; calls: number | null; p95Ms: number | null }

export interface QueryRow {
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
}

export interface QueriesResult {
  from: string;
  to: string;
  totalCalls: number;
  totalMs: number;
  queryCount: number;
  shownShare: number;
  rows: QueryRow[];
}

export interface QueryDetail {
  query: QueryRow;
  sampleText: string;
  series: Array<{ time: string; calls: number; totalMs: number; averageMs: number; p95Ms: number }>;
  callers: Array<{ service: string; calls: number; totalMs: number; averageMs: number; errors: number }>;
  slowestTraces: Array<{ traceId: string; durationMs: number }>;
}
