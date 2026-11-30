import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { CUMULATIVE_FILTER } from "./redis-counters";
import { MAX_REDIS_INSTANCES, MAX_SLOW_COMMANDS, REDIS_METRICS, REDIS_SLOWLOG_EVENT, SUMMED_REDIS_METRICS } from "./redis-metrics.constants";
import type { RedisBucket, RedisCurrent, RedisInstance, RedisPoint, SlowCommand } from "./redis-metrics.types";

const INTERVALS = new Set(["1m", "5m", "1h", "1d"]);

export function redisSearch(range: { from: string; to: string; interval: string }): TenantSearchInput {
  return {
    filter: `(${Object.values(REDIS_METRICS).map((name) => quickwitTerm("name", name)).join(" OR ")}) AND ${CUMULATIVE_FILTER}`,
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: 0,
    aggregations: {
      over_time: {
        date_histogram: {
          field: "timestamp",
          fixed_interval: INTERVALS.has(range.interval) ? range.interval : "5m",
          min_doc_count: 1,
        },
        aggs: {
          by_instance: {
            terms: { field: "attributes.instance", size: MAX_REDIS_INSTANCES },
            aggs: {
              by_name: {
                terms: { field: "name", size: Object.keys(REDIS_METRICS).length },
                aggs: {
                  average: { avg: { field: "value" } },
                  total: { sum: { field: "value" } },
                },
              },
            },
          },
        },
      },
    },
  };
}

type Levels = Map<string, number>;

function levelsOf(entry: NonNullable<NonNullable<RedisBucket["by_instance"]>["buckets"]>[number]): Levels {
  const levels: Levels = new Map();
  for (const metric of entry.by_name?.buckets ?? []) {
    const raw = SUMMED_REDIS_METRICS.includes(metric.key) ? metric.total?.value : metric.average?.value;
    if (typeof raw === "number" && Number.isFinite(raw)) levels.set(metric.key, raw);
  }
  return levels;
}

function read(levels: Levels, name: string): number | null {
  return levels.get(name) ?? null;
}

function toPoint(bucket: string, levels: Levels): RedisPoint {
  return {
    bucket,
    memoryUsed: read(levels, REDIS_METRICS.memoryUsed) ?? 0,
    opsRate: read(levels, REDIS_METRICS.opsRate) ?? 0,
    clients: read(levels, REDIS_METRICS.clients) ?? 0,
    hitRate: read(levels, REDIS_METRICS.hitRate),
    evictions: read(levels, REDIS_METRICS.evictions) ?? 0,
  };
}

function toCurrent(levels: Levels): RedisCurrent {
  const used = read(levels, REDIS_METRICS.memoryUsed) ?? 0;
  const max = read(levels, REDIS_METRICS.memoryMax);
  return {
    memoryUsed: used,
    memoryMax: max,
    memoryPercent: max && max > 0 ? Math.min(100, (used / max) * 100) : null,
    fragmentation: read(levels, REDIS_METRICS.fragmentation),
    clients: read(levels, REDIS_METRICS.clients) ?? 0,
    blocked: read(levels, REDIS_METRICS.blocked) ?? 0,
    opsRate: read(levels, REDIS_METRICS.opsRate) ?? 0,
    keys: read(levels, REDIS_METRICS.keys) ?? 0,
    hitRate: read(levels, REDIS_METRICS.hitRate),
    evictions: read(levels, REDIS_METRICS.evictions) ?? 0,
    expired: read(levels, REDIS_METRICS.expired) ?? 0,
    latencyMs: read(levels, REDIS_METRICS.latency),
  };
}

export function summarizeRedis(buckets: RedisBucket[]): RedisInstance[] {
  const series = new Map<string, RedisPoint[]>();
  const latest = new Map<string, Levels>();
  for (const bucket of buckets) {
    for (const entry of bucket.by_instance?.buckets ?? []) {
      const levels = levelsOf(entry);
      series.set(entry.key, [...(series.get(entry.key) ?? []), toPoint(bucket.key_as_string ?? "", levels)]);
      latest.set(entry.key, new Map([...(latest.get(entry.key) ?? []), ...levels]));
    }
  }
  return [...series.entries()]
    .map(([name, points]) => ({ name, current: toCurrent(latest.get(name) ?? new Map()), series: points }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function slowCommandsSearch(range: { from: string; to: string; limit: number }): TenantSearchInput {
  return {
    filter: quickwitTerm("attributes.event", REDIS_SLOWLOG_EVENT),
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: Math.min(Math.max(range.limit, 1), MAX_SLOW_COMMANDS),
    sortBy: ["timestamp:desc"],
  };
}

function parseObject(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function toSlowCommand(row: { timestamp?: string; attributes?: unknown }): SlowCommand | undefined {
  const raw = typeof row.attributes === "string" ? parseObject(row.attributes) : row.attributes;
  if (!row.timestamp || !raw || typeof raw !== "object") return undefined;
  const attributes = raw as Record<string, unknown>;
  if (attributes.event !== REDIS_SLOWLOG_EVENT) return undefined;
  const durationMs = Number(attributes.durationMs);
  return {
    timestamp: row.timestamp,
    instance: typeof attributes.instance === "string" ? attributes.instance : "",
    command: typeof attributes.command === "string" ? attributes.command : "",
    durationMs: Number.isFinite(durationMs) ? durationMs : 0,
  };
}
