export interface TimedValue {
  timestampMs: number;
  value: number;
}

export interface WindowSpec {
  startMs: number;
  endMs: number;
  stepMs: number;
}

export interface WindowBucket {
  startMs: number;
  count: number;
  sum: number;
  avg: number | null;
  min: number | null;
  max: number | null;
}

export interface Baseline {
  count: number;
  mean: number;
  median: number;
  stdDev: number;
  p95: number;
}

export interface Comparison {
  before: number;
  after: number;
  absoluteChange: number;
  percentChange: number | null;
}
