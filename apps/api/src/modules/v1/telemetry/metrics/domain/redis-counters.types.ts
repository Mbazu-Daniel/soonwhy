export interface CounterSource {
  timestamp?: string;
  name?: string;
  value?: number | null;
  attributes?: unknown;
}

export interface CounterDelta {
  instance: string;
  bucket: number;
  evictions: number;
  expired: number;
  hits: number;
  misses: number;
}
