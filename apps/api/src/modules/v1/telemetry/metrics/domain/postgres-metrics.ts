import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { CONNECTION_METRICS, DATABASE_NAMESPACE_FIELD, MAX_DATABASES_PER_INSTANCE, MAX_POSTGRES_INSTANCES, MONGODB_METRICS, MONGODB_METRIC_PREFIX, MYSQL_METRICS, MYSQL_METRIC_PREFIX, PER_DATABASE_METRICS, POSTGRES_METRICS, SUMMED_POSTGRES_METRICS, TOTAL_ONLY_STATE } from "./postgres-metrics.constants";
import type { DatabaseEngine, PostgresBucket, PostgresInstance, PostgresPoint } from "./postgres-metrics.types";

const INTERVALS = new Set(["1m", "5m", "1h", "1d"]);

export function postgresSearch(range: { from: string; to: string; interval: string }): TenantSearchInput {
  return {
    filter: [...Object.values(POSTGRES_METRICS), ...Object.values(MYSQL_METRICS), ...Object.values(MONGODB_METRICS)].map((name) => quickwitTerm("name", name)).join(" OR "),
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
            terms: { field: "attributes.instance", size: MAX_POSTGRES_INSTANCES },
            aggs: {
              by_name: {
                terms: { field: "name", size: Object.keys(POSTGRES_METRICS).length + Object.keys(MYSQL_METRICS).length + Object.keys(MONGODB_METRICS).length },
                aggs: {
                  average: { avg: { field: "value" } },
                  total: { sum: { field: "value" } },
                  by_database: {
                    terms: { field: DATABASE_NAMESPACE_FIELD, size: MAX_DATABASES_PER_INSTANCE },
                    aggs: { average: { avg: { field: "value" } } },
                  },
                  by_state: {
                    terms: { field: "attributes.state", size: 10 },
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

interface Levels {
  values: Map<string, number>;
  states: Map<string, number>;
}

type InstanceBucket = NonNullable<NonNullable<PostgresBucket["by_instance"]>["buckets"]>[number];

function finite(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function levelsOf(entry: InstanceBucket): Levels {
  const values = new Map<string, number>();
  const states = new Map<string, number>();
  for (const metric of entry.by_name?.buckets ?? []) {
    if (CONNECTION_METRICS.includes(metric.key)) {
      for (const state of metric.by_state?.buckets ?? []) {
        if (finite(state.average?.value)) states.set(state.key, state.average.value);
      }
      continue;
    }
    if (PER_DATABASE_METRICS.includes(metric.key)) {
      const databases = (metric.by_database?.buckets ?? []).map((database) => database.average?.value).filter(finite);
      if (databases.length > 0) values.set(metric.key, databases.reduce((sum, value) => sum + value, 0));
      continue;
    }
    const raw = SUMMED_POSTGRES_METRICS.includes(metric.key) ? metric.total?.value : metric.average?.value;
    if (finite(raw)) values.set(metric.key, raw);
  }
  return { values, states };
}

function totalConnections(levels: Levels): number {
  return [...levels.states.values()].reduce((sum, value) => sum + value, 0);
}

function merge(previous: Levels | undefined, next: Levels): Levels {
  return {
    values: new Map([...(previous?.values ?? []), ...next.values]),
    states: new Map([...(previous?.states ?? []), ...next.states]),
  };
}

function toCurrent(levels: Levels) {
  const connections = totalConnections(levels);
  const available = levels.values.get(MONGODB_METRICS.available);
  const max = levels.values.get(POSTGRES_METRICS.maxConnections) ?? (available === undefined ? null : connections + available);
  const split = [...levels.states.keys()].some((state) => state !== TOTAL_ONLY_STATE);
  const byState = (state: string): number | null => (split ? (levels.states.get(state) ?? 0) : null);
  return {
    hasConnectionSplit: split,
    active: byState("active"),
    idle: byState("idle"),
    idleInTransaction: byState("idle in transaction"),
    connections,
    maxConnections: max,
    connectionPercent: max && max > 0 ? Math.min(100, (connections / max) * 100) : null,
    locksWaiting: levels.values.get(POSTGRES_METRICS.locksWaiting) ?? null,
    longestTransactionSeconds: levels.values.get(POSTGRES_METRICS.longestTransaction) ?? null,
    replicationLagSeconds: levels.values.get(POSTGRES_METRICS.replicationLag) ?? null,
    cacheHitPercent: levels.values.get(POSTGRES_METRICS.cacheHit) ?? null,
    sizeBytes: levels.values.get(POSTGRES_METRICS.size) ?? levels.values.get(MONGODB_METRICS.dataSize) ?? null,
    deadlocks: levels.values.get(POSTGRES_METRICS.deadlocks) ?? null,
    rollbacks: levels.values.get(POSTGRES_METRICS.rollbacks) ?? null,
    memoryBytes: levels.values.get(MONGODB_METRICS.memory) ?? null,
    documents: levels.values.get(MONGODB_METRICS.documents) ?? null,
    operationsPerSecond: null,
  };
}

function engineOf(entry: InstanceBucket): DatabaseEngine {
  const names = (entry.by_name?.buckets ?? []).map((metric) => metric.key);
  if (names.some((name) => name.startsWith(MONGODB_METRIC_PREFIX))) return "mongodb";
  return names.some((name) => name.startsWith(MYSQL_METRIC_PREFIX)) ? "mysql" : "postgres";
}

export function summarizePostgres(buckets: PostgresBucket[]): PostgresInstance[] {
  const series = new Map<string, PostgresPoint[]>();
  const latest = new Map<string, Levels>();
  const engines = new Map<string, DatabaseEngine>();
  for (const bucket of buckets) {
    for (const entry of bucket.by_instance?.buckets ?? []) {
      const levels = levelsOf(entry);
      const engine = engineOf(entry);
      if (engine !== "postgres") engines.set(entry.key, engine);
      series.set(entry.key, [
        ...(series.get(entry.key) ?? []),
        { bucket: bucket.key_as_string ?? "", connections: totalConnections(levels), locksWaiting: levels.values.get(POSTGRES_METRICS.locksWaiting) ?? 0 },
      ]);
      latest.set(entry.key, merge(latest.get(entry.key), levels));
    }
  }
  return [...series.entries()]
    .map(([name, points]) => ({ name, engine: engines.get(name) ?? "postgres", current: toCurrent(latest.get(name) ?? { values: new Map(), states: new Map() }), series: points }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
