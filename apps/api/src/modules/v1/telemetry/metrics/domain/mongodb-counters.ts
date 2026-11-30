import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { cacheHitFromGrowth } from "./cache-hit";
import { COUNTER_LOOKBACK_MS, MAX_COUNTER_POINTS } from "./redis-counters.constants";
import type { CounterSource } from "./redis-counters.types";
import { MONGODB_CACHE_METRIC, MONGODB_CACHE_ROLES, MONGODB_OPERATIONS_METRIC } from "./postgres-metrics.constants";
import { attributesOf, intervalMs } from "./redis-counters";
import type { PostgresInstance } from "./postgres-metrics.types";

export function mongoCounterSearch(range: { from: string; to: string }): TenantSearchInput {
  return {
    filter: `(${quickwitTerm("name", MONGODB_CACHE_METRIC)} OR ${quickwitTerm("name", MONGODB_OPERATIONS_METRIC)}) AND ${quickwitTerm("aggregationTemporality", "cumulative")}`,
    startTimestamp: quickwitTimestamp(range.from) - Math.floor(COUNTER_LOOKBACK_MS / 1000),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: MAX_COUNTER_POINTS,
    sortBy: ["timestamp:asc"],
  };
}

export function mongoCacheHitByInstance(sources: CounterSource[], range: { from: string; interval: string }): Map<string, number> {
  return cacheHitFromGrowth(sources, range, (attributes) => MONGODB_CACHE_ROLES[String(attributes.type)] ?? []);
}

export function mongoOperationsByInstance(sources: CounterSource[], range: { from: string; interval: string }): Map<string, number> {
  const step = intervalMs(range.interval);
  const start = Date.parse(range.from);
  const series = new Map<string, { instance: string; points: Array<{ at: number; value: number }> }>();
  for (const source of sources) {
    const at = Date.parse(source.timestamp ?? "");
    if (source.name !== MONGODB_OPERATIONS_METRIC || !Number.isFinite(at) || typeof source.value !== "number" || !Number.isFinite(source.value)) continue;
    const attributes = attributesOf(source.attributes);
    const instance = typeof attributes.instance === "string" ? attributes.instance : "";
    if (!instance) continue;
    const key = `${instance}|${String(attributes.operation)}`;
    const entry = series.get(key) ?? { instance, points: [] };
    entry.points.push({ at, value: source.value });
    series.set(key, entry);
  }

  const buckets = new Map<string, { instance: string; bucket: number; growth: number; seconds: Map<string, number> }>();
  for (const [key, { instance, points }] of series) {
    points.sort((left, right) => left.at - right.at);
    for (let index = 1; index < points.length; index += 1) {
      const current = points[index]!;
      const previous = points[index - 1]!;
      if (current.at < start) continue;
      const bucket = Math.floor(current.at / step) * step;
      const id = `${instance}|${bucket}`;
      const entry = buckets.get(id) ?? { instance, bucket, growth: 0, seconds: new Map() };
      entry.growth += current.value >= previous.value ? current.value - previous.value : current.value;
      entry.seconds.set(key, (entry.seconds.get(key) ?? 0) + (current.at - previous.at) / 1000);
      buckets.set(id, entry);
    }
  }

  const latest = new Map<string, { bucket: number; rate: number }>();
  for (const entry of buckets.values()) {
    const seconds = Math.max(0, ...entry.seconds.values());
    if (seconds <= 0) continue;
    const seen = latest.get(entry.instance);
    if (!seen || entry.bucket > seen.bucket) latest.set(entry.instance, { bucket: entry.bucket, rate: entry.growth / seconds });
  }
  return new Map([...latest].map(([instance, value]) => [instance, value.rate]));
}

export function withOperations(instances: PostgresInstance[], rates: Map<string, number>): PostgresInstance[] {
  if (rates.size === 0) return instances;
  return instances.map((instance) => {
    const rate = rates.get(instance.name);
    return rate === undefined ? instance : { ...instance, current: { ...instance.current, operationsPerSecond: rate } };
  });
}
