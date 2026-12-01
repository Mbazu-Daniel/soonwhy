import { POSTGRES_LOCKS_METRIC, QUEUE_FAILED_METRIC, REDIS_HIT_RATE_METRIC, REDIS_MEMORY_PERCENT_METRIC } from "../domain/alert-metric-values.constants";
import type { PostgresInstance } from "../../telemetry/metrics/domain/postgres-metrics.types";
import type { RedisInstance } from "../../telemetry/metrics/domain/redis-metrics.types";
import type { QueueSummary } from "../../telemetry/metrics/domain/queue-metrics.types";
import type { MetricsBucket } from "../../telemetry/metrics/domain/metrics.repository.types";

const COUNT_METRICS = new Set(["http.server.request.count"]);

function isCountMetric(metric: string): boolean {
  return COUNT_METRICS.has(metric);
}

export function metricValues(
  metric: string,
  latest: MetricsBucket | undefined,
): Record<string, unknown> {
  if (!latest) return isCountMetric(metric) ? { value: 0, requestCount: 0 } : {};
  switch (metric) {
    case "http.server.request.duration.p50":
      return { value: latest.p50, p50: latest.p50 };
    case "http.server.request.duration.p99":
      return { value: latest.p99, p99: latest.p99 };
    case "http.server.request.errors.rate": {
      const total = (latest._2xx ?? 0) + (latest._3xx ?? 0) + (latest._4xx ?? 0) + (latest._5xx ?? 0);
      const errors = (latest._4xx ?? 0) + (latest._5xx ?? 0);
      const value = total ? (errors / total) * 100 : 0;
      return { value, errorRate: value };
    }
    case "http.server.request.count":
      return { value: latest.count, requestCount: latest.count };
    case "http.server.request.duration.p95":
    default:
      return { value: latest.p95, p95: latest.p95 };
  }
}

export function hostSampleValues(count: number): Record<string, unknown> {
  return { value: count, sampleCount: count };
}

export function atMetricPath(metric: string, values: Record<string, unknown>): Record<string, unknown> {
  if (!("value" in values)) return values;
  const nested = metric
    .split(".")
    .reverse()
    .reduce<unknown>((inner, key) => ({ [key]: inner }), values.value) as Record<string, unknown>;
  return { ...values, ...nested };
}

export function queueValues(metric: string, queues: QueueSummary[]): Record<string, unknown> {
  const state = metric === QUEUE_FAILED_METRIC ? "failed" : "waiting";
  const value = queues.reduce((highest, queue) => Math.max(highest, queue.current[state]), 0);
  return { value, queueCount: queues.length };
}

function extreme(values: number[], pick: (a: number, b: number) => number): Record<string, unknown> {
  if (values.length === 0) return {};
  return { value: values.reduce((best, value) => pick(best, value)), instanceCount: values.length };
}

export function redisValues(metric: string, instances: RedisInstance[]): Record<string, unknown> {
  if (metric === REDIS_HIT_RATE_METRIC) {
    return extreme(instances.flatMap((instance) => (instance.current.hitRate === null ? [] : [instance.current.hitRate])), Math.min);
  }
  if (metric === REDIS_MEMORY_PERCENT_METRIC) {
    return extreme(instances.flatMap((instance) => (instance.current.memoryPercent === null ? [] : [instance.current.memoryPercent])), Math.max);
  }
  return {};
}

export function postgresValues(metric: string, instances: PostgresInstance[]): Record<string, unknown> {
  const pick = (read: (instance: PostgresInstance) => number | null) =>
    extreme(instances.flatMap((instance) => {
      const value = read(instance);
      return value === null ? [] : [value];
    }), Math.max);
  return metric === POSTGRES_LOCKS_METRIC
    ? pick((instance) => instance.current.locksWaiting)
    : pick((instance) => instance.current.connectionPercent);
}
