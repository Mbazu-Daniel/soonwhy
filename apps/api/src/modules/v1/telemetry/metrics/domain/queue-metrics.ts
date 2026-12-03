import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { JOB_COMPLETED_EVENT, JOB_DURATION_METRIC, JOB_FAILED_EVENT, JOB_WAIT_METRIC, MAX_FAILED_JOBS, MAX_QUEUES, MAX_TIMING_HISTOGRAM_HITS, QUEUE_JOBS_METRIC, QUEUE_STATES } from "./queue-metrics.constants";
import { histogramPercentile, mergeHistogramSources } from "./percentiles";
import type { HistogramSource } from "./percentiles.types";
import { toDeltaSources } from "./temporality";
import type { CompletedJob, FailedJob, QueueBucket, QueueCounts, QueuePoint, QueueState, QueueSummary, QueueTimingBucket, QueueTimings } from "./queue-metrics.types";

const INTERVALS = new Set(["1m", "5m", "1h", "1d"]);

export function queueSearch(range: { from: string; to: string; interval: string }): TenantSearchInput {
  return {
    filter: quickwitTerm("name", QUEUE_JOBS_METRIC),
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
          by_queue: {
            terms: { field: "attributes.queue", size: MAX_QUEUES },
            aggs: {
              by_state: {
                terms: { field: "attributes.state", size: QUEUE_STATES.length },
                aggs: { average: { avg: { field: "value" } } },
              },
            },
          },
        },
      },
    },
  };
}

function emptyCounts(): QueueCounts {
  return { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0 };
}

function isQueueState(value: string): value is QueueState {
  return (QUEUE_STATES as readonly string[]).includes(value);
}

export function summarizeQueues(buckets: QueueBucket[]): QueueSummary[] {
  const byName = new Map<string, QueuePoint[]>();
  for (const bucket of buckets) {
    for (const queue of bucket.by_queue?.buckets ?? []) {
      const point: QueuePoint = { bucket: bucket.key_as_string ?? "", ...emptyCounts() };
      for (const state of queue.by_state?.buckets ?? []) {
        const value = state.average?.value;
        if (isQueueState(state.key) && typeof value === "number" && Number.isFinite(value)) {
          point[state.key] = Math.round(value);
        }
      }
      byName.set(queue.key, [...(byName.get(queue.key) ?? []), point]);
    }
  }

  return [...byName.entries()]
    .map(([name, series]) => {
      const latest = series[series.length - 1];
      const { bucket: _bucket, ...current } = latest ?? { bucket: "", ...emptyCounts() };
      return { name, current, series };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

function timingNames(): string {
  return [JOB_DURATION_METRIC, JOB_WAIT_METRIC].map((name) => quickwitTerm("name", name)).join(" OR ");
}

export function histogramTimingSearch(range: { from: string; to: string }): TenantSearchInput {
  return {
    filter: `(${timingNames()}) AND ${quickwitTerm("metricType", "histogram")}`,
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: MAX_TIMING_HISTOGRAM_HITS,
    sortBy: ["timestamp:desc"],
  };
}

export function timingSearch(range: { from: string; to: string }): TenantSearchInput {
  return {
    filter: `(${timingNames()}) AND NOT ${quickwitTerm("metricType", "histogram")}`,
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: 0,
    aggregations: {
      by_queue: {
        terms: { field: "attributes.queue", size: MAX_QUEUES },
        aggs: {
          by_name: {
            terms: { field: "name", size: 2 },
            aggs: { latency: { percentiles: { field: "value", percents: [50, 95] } } },
          },
        },
      },
    },
  };
}

function percentile(values: Record<string, number | null> | undefined, key: string): number {
  const value = values?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function timingsByQueue(buckets: QueueTimingBucket[]): Map<string, QueueTimings> {
  const timings = new Map<string, QueueTimings>();
  for (const queue of buckets) {
    const duration = queue.by_name?.buckets?.find((entry) => entry.key === JOB_DURATION_METRIC);
    const wait = queue.by_name?.buckets?.find((entry) => entry.key === JOB_WAIT_METRIC);
    timings.set(queue.key, {
      jobs: duration?.doc_count ?? 0,
      durationP50: percentile(duration?.latency?.values, "50.0"),
      durationP95: percentile(duration?.latency?.values, "95.0"),
      waitP95: percentile(wait?.latency?.values, "95.0"),
    });
  }
  return timings;
}

export function withTimings(queues: QueueSummary[], timings: Map<string, QueueTimings>): QueueSummary[] {
  return queues.map((queue) => {
    const found = timings.get(queue.name);
    return found ? { ...queue, timings: found } : queue;
  });
}

export function failedJobsSearch(range: { from: string; to: string; queue?: string; limit: number }): TenantSearchInput {
  return jobEventSearch(JOB_FAILED_EVENT, range);
}

export function completedJobsSearch(range: { from: string; to: string; queue?: string; limit: number }): TenantSearchInput {
  return jobEventSearch(JOB_COMPLETED_EVENT, range);
}

function jobEventSearch(event: string, range: { from: string; to: string; queue?: string; limit: number }): TenantSearchInput {
  const filters = [quickwitTerm("attributes.event", event)];
  if (range.queue) filters.push(quickwitTerm("attributes.queue", range.queue));
  return {
    filter: filters.join(" AND "),
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: Math.min(Math.max(range.limit, 1), MAX_FAILED_JOBS),
    sortBy: ["timestamp:desc"],
  };
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberOf(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function toFailedJob(row: { timestamp?: string; attributes?: unknown }): FailedJob | undefined {
  const raw = typeof row.attributes === "string" ? parseObject(row.attributes) : row.attributes;
  if (!row.timestamp || !raw || typeof raw !== "object") return undefined;
  const attributes = raw as Record<string, unknown>;
  if (attributes.event !== JOB_FAILED_EVENT) return undefined;
  const jobData = textOf(attributes.jobData);
  const stacktrace = textOf(attributes.stacktrace);
  return {
    timestamp: row.timestamp,
    queue: textOf(attributes.queue),
    jobId: textOf(attributes.jobId),
    jobName: textOf(attributes.jobName),
    attemptsMade: numberOf(attributes.attemptsMade),
    maxAttempts: numberOf(attributes.maxAttempts),
    willRetry: attributes.willRetry === true,
    failedReason: textOf(attributes.failedReason),
    ...(jobData ? { jobData } : {}),
    ...(stacktrace ? { stacktrace } : {}),
    ...optionalDurations(attributes),
  };
}

export function toCompletedJob(row: { timestamp?: string; attributes?: unknown }): CompletedJob | undefined {
  const raw = typeof row.attributes === "string" ? parseObject(row.attributes) : row.attributes;
  if (!row.timestamp || !raw || typeof raw !== "object") return undefined;
  const attributes = raw as Record<string, unknown>;
  if (attributes.event !== JOB_COMPLETED_EVENT) return undefined;
  return {
    timestamp: row.timestamp,
    queue: textOf(attributes.queue),
    jobId: textOf(attributes.jobId),
    jobName: textOf(attributes.jobName),
    attemptsMade: numberOf(attributes.attemptsMade),
    ...optionalDurations(attributes),
  };
}

function optionalDurations(attributes: Record<string, unknown>): { durationMs?: number; waitMs?: number } {
  const durationMs = Number(attributes.durationMs);
  const waitMs = Number(attributes.waitMs);
  return {
    ...(attributes.durationMs !== undefined && Number.isFinite(durationMs) ? { durationMs } : {}),
    ...(attributes.waitMs !== undefined && Number.isFinite(waitMs) ? { waitMs } : {}),
  };
}

function parseObject(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

export function histogramTimingsByQueue(sources: HistogramSource[]): Map<string, QueueTimings> {
  const grouped = new Map<string, { duration: HistogramSource[]; wait: HistogramSource[] }>();
  for (const source of toDeltaSources(sources)) {
    const queue = source.attributes?.queue;
    if (typeof queue !== "string") continue;
    const entry = grouped.get(queue) ?? { duration: [], wait: [] };
    if (source.name === JOB_DURATION_METRIC) entry.duration.push(source);
    else if (source.name === JOB_WAIT_METRIC) entry.wait.push(source);
    grouped.set(queue, entry);
  }

  const timings = new Map<string, QueueTimings>();
  for (const [queue, entry] of grouped) {
    const duration = mergeHistogramSources(entry.duration);
    const wait = mergeHistogramSources(entry.wait);
    timings.set(queue, {
      jobs: duration.counts.reduce((sum, count) => sum + count, 0),
      durationP50: histogramPercentile(duration.bounds, duration.counts, 50),
      durationP95: histogramPercentile(duration.bounds, duration.counts, 95),
      waitP95: histogramPercentile(wait.bounds, wait.counts, 95),
    });
  }
  return timings;
}

export function combineTimings(events: Map<string, QueueTimings>, histograms: Map<string, QueueTimings>): Map<string, QueueTimings> {
  const combined = new Map<string, QueueTimings>();
  for (const queue of new Set([...events.keys(), ...histograms.keys()])) {
    const fromEvents = events.get(queue);
    const fromHistograms = histograms.get(queue);
    if (!fromEvents || !fromHistograms) {
      combined.set(queue, (fromEvents ?? fromHistograms)!);
      continue;
    }
    const lead = fromHistograms.jobs >= fromEvents.jobs ? fromHistograms : fromEvents;
    combined.set(queue, { ...lead, jobs: fromEvents.jobs + fromHistograms.jobs });
  }
  return combined;
}
