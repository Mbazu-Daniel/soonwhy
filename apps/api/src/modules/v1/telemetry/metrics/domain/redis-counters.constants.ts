import { REDIS_METRICS } from "./redis-metrics.constants";

export const KEYSPACE_HITS_METRIC = "redis.keyspace.hits";

export const KEYSPACE_MISSES_METRIC = "redis.keyspace.misses";

export const REDIS_COUNTER_METRICS: readonly string[] = [
  REDIS_METRICS.evictions,
  REDIS_METRICS.expired,
  KEYSPACE_HITS_METRIC,
  KEYSPACE_MISSES_METRIC,
];

export const COUNTER_LOOKBACK_MS = 5 * 60_000;

export const MAX_COUNTER_POINTS = 10_000;

export const INTERVAL_MS: Record<string, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "1h": 3_600_000,
  "1d": 86_400_000,
};

export const DEFAULT_INTERVAL = "5m";
