export interface SlowQueryBucket {
  key: string;
  doc_count: number;
  total?: { value?: number | null };
  max?: { value?: number | null };
  latency?: { values?: Record<string, number | null> };
  system?: { buckets?: Array<{ key: string }> };
}

export interface PoolBucket {
  key: string;
  by_pool?: {
    buckets?: Array<{
      key: string;
      by_name?: {
        buckets?: Array<{
          key: string;
          average?: { value?: number | null };
          peak?: { value?: number | null };
          total?: { value?: number | null };
          by_state?: {
            buckets?: Array<{ key: string; average?: { value?: number | null } }>;
          };
        }>;
      };
    }>;
  };
}

export interface SlowQuery {
  query: string;
  system: string;
  calls: number;
  totalMs: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface DatabasePool {
  service: string;
  pool: string;
  used: number;
  idle: number;
  max: number | null;
  utilization: number | null;
  peakPending: number;
  timeouts: number;
}
