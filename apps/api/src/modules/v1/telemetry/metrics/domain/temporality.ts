import type { HistogramSource } from "./percentiles.types";

function seriesKey(source: HistogramSource): string {
  const attributes = source.attributes ?? {};
  const sorted = Object.keys(attributes).sort().map((key) => [key, attributes[key]]);
  return JSON.stringify([source.service ?? "", source.histogramExplicitBounds ?? [], sorted]);
}

function increase(previous: number[], current: number[]): number[] | undefined {
  if (previous.length !== current.length) return undefined;
  const delta = current.map((count, index) => count - (previous[index] ?? 0));
  return delta.some((value) => value < 0) ? undefined : delta;
}

export function toDeltaSources(sources: HistogramSource[]): HistogramSource[] {
  const result: HistogramSource[] = [];
  const cumulative = new Map<string, HistogramSource[]>();

  for (const source of sources) {
    if (source.aggregationTemporality !== "cumulative" || !source.histogramBucketCounts) {
      result.push(source);
      continue;
    }
    const key = seriesKey(source);
    cumulative.set(key, [...(cumulative.get(key) ?? []), source]);
  }

  for (const series of cumulative.values()) {
    series.sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
    let previous: number[] | undefined;
    for (const source of series) {
      const counts = source.histogramBucketCounts ?? [];
      if (previous) {
        const delta = increase(previous, counts);
        result.push({ ...source, histogramBucketCounts: delta ?? counts });
      }
      previous = counts;
    }
  }

  return result;
}
