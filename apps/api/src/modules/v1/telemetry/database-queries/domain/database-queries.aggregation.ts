import { ERROR_STATUS_CODE, PERCENTS } from "./database-queries.constants";
import type {
  Bucket,
  CallerRow,
  MetricValue,
  PercentileValues,
  QueryChange,
  QueryRow,
  QuerySort,
  SeriesPoint,
  SlowTrace,
  TermsResult,
} from "./database-queries.types";

const number = (metric: unknown): number => {
  const value = (metric as MetricValue | undefined)?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

const percentile = (metric: unknown, percent: number): number => {
  const value = (metric as PercentileValues | undefined)?.values?.[`${percent}.0`];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

const keysOf = (terms: unknown): string[] => ((terms as TermsResult | undefined)?.buckets ?? []).map((bucket) => String(bucket.key));

export function metricAggregations() {
  return {
    total: { sum: { field: "duration" } },
    average: { avg: { field: "duration" } },
    slowest: { max: { field: "duration" } },
    latency: { percentiles: { field: "duration", percents: PERCENTS } },
    statuses: { terms: { field: "statusCode", size: 8 } },
  };
}

export function orderFor(sort: QuerySort): Record<string, "desc"> {
  if (sort === "calls") return { _count: "desc" };
  if (sort === "average") return { average: "desc" };
  if (sort === "slowest") return { slowest: "desc" };
  return { total: "desc" };
}

export function listAggregations(sort: QuerySort, size: number) {
  return {
    everything: { sum: { field: "duration" } },
    distinct: { cardinality: { field: "dbQueryFingerprint" } },
    queries: {
      terms: { field: "dbQueryFingerprint", size, order: orderFor(sort) },
      aggs: {
        ...metricAggregations(),
        shape: { terms: { field: "dbQueryShape", size: 1 } },
        system: { terms: { field: "dbSystemName", size: 1 } },
        services: { terms: { field: "service", size: 5 } },
      },
    },
  };
}

export function previousAggregations(size: number) {
  return { queries: { terms: { field: "dbQueryFingerprint", size }, aggs: metricAggregations() } };
}

export function errorsOf(bucket: Bucket): number {
  const statuses = ((bucket.statuses as TermsResult | undefined)?.buckets ?? []) as Bucket[];
  return statuses.filter((status) => Number(status.key) === ERROR_STATUS_CODE).reduce((sum, status) => sum + status.doc_count, 0);
}

export function percentChange(current: number, previous: number | undefined): number | null {
  if (previous === undefined || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

type Measured = { calls: number; totalMs: number; p95Ms: number };

export function measure(bucket: Bucket): Measured {
  return { calls: bucket.doc_count, totalMs: number(bucket.total), p95Ms: percentile(bucket.latency, 95) };
}

export function changeOf(current: Measured, previous: Measured | undefined): QueryChange {
  return {
    totalMs: percentChange(current.totalMs, previous?.totalMs),
    calls: percentChange(current.calls, previous?.calls),
    p95Ms: percentChange(current.p95Ms, previous?.p95Ms),
  };
}

export function rowOf(bucket: Bucket, grandTotalMs: number, previous: Measured | undefined): QueryRow {
  const current = measure(bucket);
  const errors = errorsOf(bucket);
  return {
    fingerprint: String(bucket.key),
    shape: keysOf(bucket.shape)[0] ?? "",
    system: keysOf(bucket.system)[0] ?? "",
    calls: current.calls,
    totalMs: current.totalMs,
    shareOfDatabaseTime: grandTotalMs > 0 ? current.totalMs / grandTotalMs : 0,
    averageMs: number(bucket.average),
    p50Ms: percentile(bucket.latency, 50),
    p95Ms: current.p95Ms,
    p99Ms: percentile(bucket.latency, 99),
    slowestMs: number(bucket.slowest),
    errors,
    errorRate: current.calls > 0 ? errors / current.calls : 0,
    services: keysOf(bucket.services),
    isNew: previous === undefined,
    change: changeOf(current, previous),
  };
}

export function sortRows(rows: QueryRow[], sort: QuerySort): QueryRow[] {
  const key: Record<QuerySort, (row: QueryRow) => number> = {
    total: (row) => row.totalMs,
    calls: (row) => row.calls,
    average: (row) => row.averageMs,
    p95: (row) => row.p95Ms,
    slowest: (row) => row.slowestMs,
  };
  return [...rows].sort((a, b) => key[sort](b) - key[sort](a) || a.fingerprint.localeCompare(b.fingerprint));
}

export function detailAggregations(interval: string, callers: number, traces: number) {
  return {
    ...metricAggregations(),
    shape: { terms: { field: "dbQueryShape", size: 1 } },
    system: { terms: { field: "dbSystemName", size: 1 } },
    services: { terms: { field: "service", size: 5 } },
    sample: { terms: { field: "dbQueryText", size: 1 } },
    series: {
      date_histogram: { field: "timestamp", fixed_interval: interval, min_doc_count: 0 },
      aggs: { total: { sum: { field: "duration" } }, average: { avg: { field: "duration" } }, latency: { percentiles: { field: "duration", percents: [95] } } },
    },
    callers: {
      terms: { field: "service", size: callers, order: { total: "desc" } },
      aggs: { total: { sum: { field: "duration" } }, average: { avg: { field: "duration" } }, statuses: { terms: { field: "statusCode", size: 8 } } },
    },
    slowest_traces: {
      terms: { field: "traceId", size: traces, order: { slowest: "desc" } },
      aggs: { slowest: { max: { field: "duration" } } },
    },
  };
}

export function seriesOf(aggregation: unknown): SeriesPoint[] {
  const buckets = ((aggregation as { buckets?: Bucket[] } | undefined)?.buckets ?? []) as Bucket[];
  return buckets.map((bucket) => ({
    time: bucket.key_as_string ?? new Date(Number(bucket.key)).toISOString(),
    calls: bucket.doc_count,
    totalMs: number(bucket.total),
    averageMs: number(bucket.average),
    p95Ms: percentile(bucket.latency, 95),
  }));
}

export function callersOf(aggregation: unknown): CallerRow[] {
  const buckets = ((aggregation as TermsResult | undefined)?.buckets ?? []) as Bucket[];
  return buckets.map((bucket) => ({
    service: String(bucket.key),
    calls: bucket.doc_count,
    totalMs: number(bucket.total),
    averageMs: number(bucket.average),
    errors: errorsOf(bucket),
  }));
}

export function slowestTracesOf(aggregation: unknown): SlowTrace[] {
  const buckets = ((aggregation as TermsResult | undefined)?.buckets ?? []) as Bucket[];
  return buckets.map((bucket) => ({ traceId: String(bucket.key), durationMs: number(bucket.slowest) }));
}

export function firstKey(terms: unknown): string {
  return keysOf(terms)[0] ?? "";
}
