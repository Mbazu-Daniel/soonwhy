import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { MAX_POOLS, MAX_QUERY_LENGTH, MAX_SLOW_QUERIES, POOL_METRICS } from "./database-metrics.constants";
import type { DatabasePool, PoolBucket, SlowQuery, SlowQueryBucket } from "./database-metrics.types";

export function slowQueriesSearch(range: { from: string; to: string }): TenantSearchInput {
  return {
    filter: quickwitTerm("dependencyType", "database"),
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: 0,
    aggregations: {
      by_query: {
        terms: { field: "dbQueryText", size: MAX_SLOW_QUERIES, order: { total: "desc" } },
        aggs: {
          total: { sum: { field: "duration" } },
          max: { max: { field: "duration" } },
          latency: { percentiles: { field: "duration", percents: [95] } },
          system: { terms: { field: "dbSystemName", size: 1 } },
        },
      },
    },
  };
}

function finite(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function summarizeSlowQueries(buckets: SlowQueryBucket[]): SlowQuery[] {
  return buckets
    .filter((bucket) => bucket.key && bucket.doc_count > 0)
    .map((bucket) => {
      const totalMs = finite(bucket.total?.value);
      return {
        query: bucket.key.slice(0, MAX_QUERY_LENGTH),
        system: bucket.system?.buckets?.[0]?.key ?? "",
        calls: bucket.doc_count,
        totalMs,
        avgMs: totalMs / bucket.doc_count,
        p95Ms: finite(bucket.latency?.values?.["95.0"]),
        maxMs: finite(bucket.max?.value),
      };
    })
    .sort((left, right) => right.totalMs - left.totalMs);
}

export function poolSearch(range: { from: string; to: string }): TenantSearchInput {
  return {
    filter: Object.values(POOL_METRICS).map((name) => quickwitTerm("name", name)).join(" OR "),
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: 0,
    aggregations: {
      by_service: {
        terms: { field: "service", size: MAX_POOLS },
        aggs: {
          by_pool: {
            terms: { field: "connectionPoolName", size: MAX_POOLS },
            aggs: {
              by_name: {
                terms: { field: "name", size: Object.keys(POOL_METRICS).length },
                aggs: {
                  average: { avg: { field: "value" } },
                  peak: { max: { field: "value" } },
                  total: { sum: { field: "value" } },
                  by_state: {
                    terms: { field: "connectionPoolState", size: 5 },
                    aggs: { average: { avg: { field: "value" } } },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

export function summarizePools(buckets: PoolBucket[]): DatabasePool[] {
  return buckets.flatMap((service) =>
    (service.by_pool?.buckets ?? []).map((pool) => {
      const byName = (name: string) => pool.by_name?.buckets?.find((entry) => entry.key === name);
      const states = byName(POOL_METRICS.count)?.by_state?.buckets ?? [];
      const state = (name: string) => finite(states.find((entry) => entry.key === name)?.average?.value);
      const maxValue = byName(POOL_METRICS.max)?.average?.value;
      const max = typeof maxValue === "number" && maxValue > 0 ? maxValue : null;
      const used = state("used");
      return {
        service: service.key,
        pool: pool.key,
        used,
        idle: state("idle"),
        max,
        utilization: max ? Math.min(100, (used / max) * 100) : null,
        peakPending: finite(byName(POOL_METRICS.pending)?.peak?.value),
        timeouts: finite(byName(POOL_METRICS.timeouts)?.total?.value),
      };
    }),
  ).sort((left, right) => (right.utilization ?? 0) - (left.utilization ?? 0));
}
