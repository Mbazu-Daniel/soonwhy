import { createTelemetryIdentity } from "@soonwhy/shared";
import {
  CRITICAL_EVICTIONS,
  CRITICAL_HIT_RATE_PERCENT,
  HIT_RATE_DROP_POINTS,
  LATENCY_BASELINE_RATIO,
  LATENCY_CRITICAL_MS,
  LATENCY_WARNING_MS,
  LOW_HIT_RATE_PERCENT,
  MEMORY_CRITICAL_PERCENT,
  MEMORY_WARNING_PERCENT,
  MIN_EVICTIONS,
  MIN_SAMPLES,
} from "./redis-pressure.detector.constants";
import type { RedisMetricSample, RedisPressureCandidate, RedisPressureKind } from "./redis-pressure.detector.types";

const GUIDANCE: Record<RedisPressureKind, string> = {
  memory: "Redis is close to its memory limit. Find the largest keys and the ones without a TTL, set an eviction policy that fits the data, or raise maxmemory before writes start failing.",
  evictions: "Redis is evicting keys to stay under its memory limit, so cached or session data is disappearing early. Add memory, shorten key lifetimes or stop caching large values.",
  latency: "Redis commands are taking longer to answer. Check for slow commands such as KEYS or large range reads in the slowlog, big keys, CPU saturation on the Redis host, and network distance between the app and Redis.",
  hit_rate: "Fewer lookups are finding their key. Check for recent key-format or TTL changes, evictions, and a cold cache after a restart or deploy.",
};

interface Group {
  service: string;
  instance: string;
  used: number[];
  max: number[];
  hitRate: number[];
  latency: number[];
  evictions: number;
}

function group(samples: RedisMetricSample[]): Map<string, Group> {
  const ordered = [...samples].sort((left, right) => left.timestamp.localeCompare(right.timestamp));
  const groups = new Map<string, Group>();
  for (const sample of ordered) {
    if (!sample.service || !sample.instance || !Number.isFinite(sample.value)) continue;
    const key = `${sample.service}|${sample.instance}`;
    const entry = groups.get(key) ?? { service: sample.service, instance: sample.instance, used: [], max: [], hitRate: [], latency: [], evictions: 0 };
    if (sample.name === "redis.memory.used") entry.used.push(sample.value);
    else if (sample.name === "redis.memory.max") entry.max.push(sample.value);
    else if (sample.name === "redis.hit_rate") entry.hitRate.push(sample.value);
    else if (sample.name === "redis.latency") entry.latency.push(sample.value);
    else if (sample.name === "redis.evictions") entry.evictions += sample.value;
    groups.set(key, entry);
  }
  return groups;
}

function mean(values: number[]): number | undefined {
  return values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function build(
  entry: Group,
  kind: RedisPressureKind,
  critical: boolean,
  observed: number,
  threshold: number,
  unit: string,
  summary: string,
): RedisPressureCandidate {
  return {
    serviceName: entry.service,
    instance: entry.instance,
    kind,
    severity: critical ? "critical" : "warning",
    observed,
    threshold,
    unit,
    summary,
    identity: createTelemetryIdentity({
      domain: "dependency",
      serviceName: entry.service,
      operationName: entry.instance,
      identityAttributes: { dependencyType: "redis", redisInstance: entry.instance, redisSignal: kind },
    }),
    recommendation: GUIDANCE[kind],
  };
}

export function detectRedisPressure(
  current: RedisMetricSample[],
  baseline: RedisMetricSample[],
): RedisPressureCandidate[] {
  const before = group(baseline);
  const candidates: RedisPressureCandidate[] = [];

  for (const [key, entry] of group(current)) {
    const used = entry.used[entry.used.length - 1];
    const max = entry.max[entry.max.length - 1];
    if (used !== undefined && max && max > 0 && entry.used.length >= MIN_SAMPLES) {
      const percent = (used / max) * 100;
      if (percent >= MEMORY_WARNING_PERCENT) {
        candidates.push(build(entry, "memory", percent >= MEMORY_CRITICAL_PERCENT, percent, MEMORY_WARNING_PERCENT, "% of maxmemory",
          `Redis ${entry.instance} is using ${percent.toFixed(0)}% of its memory limit.`));
      }
    }

    if (entry.evictions >= MIN_EVICTIONS) {
      candidates.push(build(entry, "evictions", entry.evictions >= CRITICAL_EVICTIONS, entry.evictions, MIN_EVICTIONS, "keys evicted",
        `Redis ${entry.instance} evicted ${Math.round(entry.evictions)} keys.`));
    }

    const latency = mean(entry.latency);
    const priorLatency = mean(before.get(key)?.latency ?? []);
    if (latency !== undefined && entry.latency.length >= MIN_SAMPLES && latency >= LATENCY_WARNING_MS
      && (priorLatency === undefined || latency >= priorLatency * LATENCY_BASELINE_RATIO || latency >= LATENCY_CRITICAL_MS)) {
      candidates.push(build(entry, "latency", latency >= LATENCY_CRITICAL_MS, latency, LATENCY_WARNING_MS, "ms round trip",
        `Redis ${entry.instance} is answering in ${latency.toFixed(0)}ms on average${priorLatency !== undefined ? ` (was ${priorLatency.toFixed(0)}ms)` : ""}.`));
    }

    const hitRate = mean(entry.hitRate);
    const priorHitRate = mean(before.get(key)?.hitRate ?? []);
    if (hitRate !== undefined && entry.hitRate.length >= MIN_SAMPLES && hitRate < LOW_HIT_RATE_PERCENT
      && priorHitRate !== undefined && priorHitRate - hitRate >= HIT_RATE_DROP_POINTS) {
      candidates.push(build(entry, "hit_rate", hitRate < CRITICAL_HIT_RATE_PERCENT, hitRate, LOW_HIT_RATE_PERCENT, "% hit rate",
        `Redis ${entry.instance} hit rate fell from ${priorHitRate.toFixed(0)}% to ${hitRate.toFixed(0)}%.`));
    }
  }

  return candidates;
}
