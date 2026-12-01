import type { ExemplarSource, MetricExemplar } from "./exemplars.types";

export function collectExemplars(sources: ExemplarSource[], limit: number): MetricExemplar[] {
  const seen = new Set<string>();
  const found: MetricExemplar[] = [];
  for (const source of sources) {
    for (const exemplar of source.exemplars ?? []) {
      if (!exemplar.traceId || !exemplar.spanId || !Number.isFinite(exemplar.value)) continue;
      const key = `${exemplar.traceId}:${exemplar.spanId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({
        traceId: exemplar.traceId,
        spanId: exemplar.spanId,
        value: exemplar.value as number,
        timestamp: exemplar.timestamp ?? source.timestamp ?? "",
        service: source.service ?? "",
      });
    }
  }
  return found.sort((a, b) => b.value - a.value).slice(0, limit);
}
