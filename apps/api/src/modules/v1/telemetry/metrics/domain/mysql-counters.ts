import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { COUNTER_LOOKBACK_MS, MAX_COUNTER_POINTS } from "./redis-counters.constants";
import { cacheHitFromGrowth } from "./cache-hit";
import type { CounterSource } from "./redis-counters.types";
import { BUFFER_POOL_METRIC, BUFFER_POOL_ROLES } from "./postgres-metrics.constants";
import type { PostgresInstance } from "./postgres-metrics.types";

export function bufferPoolSearch(range: { from: string; to: string }): TenantSearchInput {
  return {
    filter: `${quickwitTerm("name", BUFFER_POOL_METRIC)} AND ${quickwitTerm("aggregationTemporality", "cumulative")}`,
    startTimestamp: quickwitTimestamp(range.from) - Math.floor(COUNTER_LOOKBACK_MS / 1000),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: MAX_COUNTER_POINTS,
    sortBy: ["timestamp:asc"],
  };
}

export function cacheHitByInstance(sources: CounterSource[], range: { from: string; interval: string }): Map<string, number> {
  return cacheHitFromGrowth(sources, range, (attributes) => BUFFER_POOL_ROLES[String(attributes.operation)] ?? []);
}

export function withCacheHit(instances: PostgresInstance[], hits: Map<string, number>): PostgresInstance[] {
  if (hits.size === 0) return instances;
  return instances.map((instance) => {
    const percent = hits.get(instance.name);
    return percent === undefined ? instance : { ...instance, current: { ...instance.current, cacheHitPercent: percent } };
  });
}
