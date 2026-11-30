import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { COUNTER_LOOKBACK_MS, DEFAULT_INTERVAL, INTERVAL_MS, KEYSPACE_HITS_METRIC, KEYSPACE_MISSES_METRIC, MAX_COUNTER_POINTS, REDIS_COUNTER_METRICS } from "./redis-counters.constants";
import type { CounterDelta, CounterSource } from "./redis-counters.types";
import { REDIS_METRICS } from "./redis-metrics.constants";
import type { RedisInstance, RedisPoint } from "./redis-metrics.types";

export const CUMULATIVE_FILTER = `NOT ${quickwitTerm("aggregationTemporality", "cumulative")}`;

export function cumulativeCounterSearch(range: { from: string; to: string }): TenantSearchInput {
  const names = REDIS_COUNTER_METRICS.map((name) => quickwitTerm("name", name)).join(" OR ");
  return {
    filter: `(${names}) AND ${quickwitTerm("aggregationTemporality", "cumulative")}`,
    startTimestamp: quickwitTimestamp(range.from) - Math.floor(COUNTER_LOOKBACK_MS / 1000),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: MAX_COUNTER_POINTS,
    sortBy: ["timestamp:asc"],
  };
}

export function attributesOf(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return attributesOf(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

export function intervalMs(interval: string): number {
  return INTERVAL_MS[interval] ?? INTERVAL_MS[DEFAULT_INTERVAL]!;
}

export function counterDeltas(sources: CounterSource[], range: { from: string; interval: string }): CounterDelta[] {
  const step = intervalMs(range.interval);
  const start = Date.parse(range.from);
  const series = new Map<string, Array<{ at: number; value: number; instance: string; name: string }>>();

  for (const source of sources) {
    const at = Date.parse(source.timestamp ?? "");
    if (!Number.isFinite(at) || typeof source.value !== "number" || !Number.isFinite(source.value) || !source.name) continue;
    const attributes = attributesOf(source.attributes);
    const instance = typeof attributes.instance === "string" ? attributes.instance : "";
    const key = JSON.stringify([source.name, Object.entries(attributes).sort(([left], [right]) => left.localeCompare(right))]);
    series.set(key, [...(series.get(key) ?? []), { at, value: source.value, instance, name: source.name }]);
  }

  const buckets = new Map<string, CounterDelta>();
  for (const points of series.values()) {
    points.sort((left, right) => left.at - right.at);
    for (let index = 1; index < points.length; index += 1) {
      const current = points[index]!;
      const previous = points[index - 1]!;
      if (current.at < start) continue;
      const growth = current.value >= previous.value ? current.value - previous.value : current.value;
      const bucket = Math.floor(current.at / step) * step;
      const id = `${current.instance}|${bucket}`;
      const delta = buckets.get(id) ?? { instance: current.instance, bucket, evictions: 0, expired: 0, hits: 0, misses: 0 };
      if (current.name === REDIS_METRICS.evictions) delta.evictions += growth;
      else if (current.name === REDIS_METRICS.expired) delta.expired += growth;
      else if (current.name === KEYSPACE_HITS_METRIC) delta.hits += growth;
      else if (current.name === KEYSPACE_MISSES_METRIC) delta.misses += growth;
      buckets.set(id, delta);
    }
  }
  return [...buckets.values()];
}

function hitRateOf(delta: CounterDelta): number | null {
  const lookups = delta.hits + delta.misses;
  return lookups > 0 ? (delta.hits / lookups) * 100 : null;
}

export function withCounterDeltas(instances: RedisInstance[], deltas: CounterDelta[]): RedisInstance[] {
  if (deltas.length === 0) return instances;
  const byName = new Map(instances.map((instance) => [instance.name, instance]));
  for (const delta of deltas) {
    const name = delta.instance;
    if (!name) continue;
    const instance = byName.get(name) ?? { name, current: emptyCurrent(), series: [] };
    byName.set(name, instance);
    const label = new Date(delta.bucket).toISOString();
    const existing = instance.series.find((point) => Date.parse(point.bucket) === delta.bucket);
    const point: RedisPoint = existing ?? { bucket: label, memoryUsed: 0, opsRate: 0, clients: 0, hitRate: null, evictions: 0 };
    point.evictions += delta.evictions;
    point.hitRate = hitRateOf(delta) ?? point.hitRate;
    if (!existing) instance.series.push(point);
  }
  for (const instance of byName.values()) {
    instance.series.sort((left, right) => Date.parse(left.bucket) - Date.parse(right.bucket));
    const latest = deltas.filter((delta) => delta.instance === instance.name).sort((left, right) => right.bucket - left.bucket)[0];
    if (!latest) continue;
    instance.current = {
      ...instance.current,
      evictions: instance.current.evictions + latest.evictions,
      expired: instance.current.expired + latest.expired,
      hitRate: hitRateOf(latest) ?? instance.current.hitRate,
    };
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function emptyCurrent(): RedisInstance["current"] {
  return { memoryUsed: 0, memoryMax: null, memoryPercent: null, fragmentation: null, clients: 0, blocked: 0, opsRate: 0, keys: 0, hitRate: null, evictions: 0, expired: 0, latencyMs: null };
}
