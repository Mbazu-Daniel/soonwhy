export interface WindowQuery {
  orgId: string;
  projectId: string;
  service: string;
  from: string;
  to: string;
  minutes: number;
}

export interface KeyedBuckets<T> {
  buckets?: T[];
}

export interface AvgBucket {
  key: string | number;
  doc_count: number;
  avg?: { value?: number | null };
}

interface StatusAggregation {
  buckets?: { key: string; doc_count: number }[];
}

interface LatencyAggregation {
  values?: Record<string, number>;
}

export interface RouteBucket {
  key: string | number;
  doc_count: number;
  latency?: LatencyAggregation;
  status?: StatusAggregation;
}

export interface RequestsAggregation {
  latency?: LatencyAggregation;
  status?: StatusAggregation;
  routes?: KeyedBuckets<RouteBucket>;
}
