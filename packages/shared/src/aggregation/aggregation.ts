import type { Baseline, Comparison, TimedValue, WindowBucket, WindowSpec } from "./aggregation.types";

export function finiteValues(values: readonly number[]): number[] {
  return values.filter((value) => Number.isFinite(value));
}

export function quantile(values: readonly number[], rank: number): number | undefined {
  const sorted = finiteValues(values).sort((left, right) => left - right);
  if (sorted.length === 0 || !Number.isFinite(rank)) return undefined;
  const clamped = Math.min(1, Math.max(0, rank));
  const index = (sorted.length - 1) * clamped;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (index - lower);
}

export function windowAggregate(points: readonly TimedValue[], spec: WindowSpec): WindowBucket[] {
  if (!(spec.stepMs > 0) || spec.endMs <= spec.startMs) return [];
  const count = Math.ceil((spec.endMs - spec.startMs) / spec.stepMs);
  const buckets: WindowBucket[] = Array.from({ length: count }, (_, index) => ({
    startMs: spec.startMs + index * spec.stepMs,
    count: 0,
    sum: 0,
    avg: null,
    min: null,
    max: null,
  }));
  for (const point of points) {
    if (!Number.isFinite(point.value) || point.timestampMs < spec.startMs || point.timestampMs >= spec.endMs) continue;
    const bucket = buckets[Math.floor((point.timestampMs - spec.startMs) / spec.stepMs)]!;
    bucket.count += 1;
    bucket.sum += point.value;
    bucket.min = bucket.min === null ? point.value : Math.min(bucket.min, point.value);
    bucket.max = bucket.max === null ? point.value : Math.max(bucket.max, point.value);
  }
  for (const bucket of buckets) bucket.avg = bucket.count > 0 ? bucket.sum / bucket.count : null;
  return buckets;
}

export function computeBaseline(values: readonly number[], minimumSamples = 2): Baseline | undefined {
  const finite = finiteValues(values);
  if (finite.length < Math.max(1, minimumSamples)) return undefined;
  const mean = finite.reduce((sum, value) => sum + value, 0) / finite.length;
  const squares = finite.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return {
    count: finite.length,
    mean,
    median: quantile(finite, 0.5)!,
    stdDev: finite.length > 1 ? Math.sqrt(squares / (finite.length - 1)) : 0,
    p95: quantile(finite, 0.95)!,
  };
}

export function compareBeforeAfter(before: number, after: number): Comparison {
  return {
    before,
    after,
    absoluteChange: after - before,
    percentChange: before === 0 ? null : ((after - before) / Math.abs(before)) * 100,
  };
}
