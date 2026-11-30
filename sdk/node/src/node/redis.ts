import {
  DEFAULT_REDIS_INSTANCE,
  DEFAULT_REDIS_POLL_INTERVAL_MS,
  MAX_COMMAND_LENGTH,
  REDIS_BLOCKED_CLIENTS_METRIC,
  REDIS_CLIENTS_METRIC,
  REDIS_EVICTIONS_METRIC,
  REDIS_EXPIRED_METRIC,
  REDIS_HIT_RATE_METRIC,
  REDIS_LATENCY_METRIC,
  REDIS_KEYS_METRIC,
  REDIS_MEMORY_FRAGMENTATION_METRIC,
  REDIS_MEMORY_MAX_METRIC,
  REDIS_MEMORY_USED_METRIC,
  REDIS_OPS_METRIC,
  REDIS_SLOWLOG_EVENT,
  SLOWLOG_BATCH,
} from "./redis.constants.js";
import type { RedisCounters, RedisInfo, RedisLike, RedisMonitor, RedisMonitorOptions, SlowlogEntry } from "./redis.types.js";

function field(fields: Map<string, string>, key: string): number | undefined {
  const raw = fields.get(key);
  if (raw === undefined || raw === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

export function parseRedisInfo(text: string): RedisInfo {
  const fields = new Map<string, string>();
  let keys = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator);
    const value = line.slice(separator + 1);
    if (/^db\d+$/.test(key)) {
      const match = /(?:^|,)keys=(\d+)/.exec(value);
      if (match) keys += Number(match[1]);
      continue;
    }
    fields.set(key, value.trim());
  }

  return {
    usedMemory: field(fields, "used_memory"),
    maxMemory: field(fields, "maxmemory"),
    fragmentation: field(fields, "mem_fragmentation_ratio"),
    clients: field(fields, "connected_clients"),
    blockedClients: field(fields, "blocked_clients"),
    opsPerSecond: field(fields, "instantaneous_ops_per_sec"),
    keys,
    hits: field(fields, "keyspace_hits"),
    misses: field(fields, "keyspace_misses"),
    evictedKeys: field(fields, "evicted_keys"),
    expiredKeys: field(fields, "expired_keys"),
  };
}

export function parseSlowlog(raw: unknown): SlowlogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!Array.isArray(entry)) return [];
    const [id, , micros, args] = entry as unknown[];
    if (typeof id !== "number" || typeof micros !== "number") return [];
    const first = Array.isArray(args) ? String(args[0] ?? "") : "";
    return [{ id, durationMs: micros / 1000, command: first.toUpperCase().slice(0, MAX_COMMAND_LENGTH) }];
  });
}

function counters(info: RedisInfo): RedisCounters | undefined {
  if (info.hits === undefined || info.misses === undefined) return undefined;
  return {
    hits: info.hits,
    misses: info.misses,
    evictedKeys: info.evictedKeys ?? 0,
    expiredKeys: info.expiredKeys ?? 0,
  };
}

export function monitorRedis(redis: RedisLike, options: RedisMonitorOptions): RedisMonitor {
  const instance = options.name ?? DEFAULT_REDIS_INSTANCE;
  const intervalMs = options.intervalMs ?? DEFAULT_REDIS_POLL_INTERVAL_MS;
  let previous: RedisCounters | undefined;
  let lastSlowlogId = -1;
  let slowlogPrimed = false;

  function gauge(name: string, value: number | undefined, unit: string, timestamp: number): void {
    if (value === undefined || !Number.isFinite(value)) return;
    options.client.captureMetric({ name, value, unit, timestamp, attributes: { instance } });
  }

  async function sampleSlowlog(): Promise<void> {
    if (!redis.slowlog) return;
    const entries = parseSlowlog(await redis.slowlog("GET", SLOWLOG_BATCH)).sort((left, right) => left.id - right.id);
    const fresh = entries.filter((entry) => entry.id > lastSlowlogId);
    if (entries.length > 0) lastSlowlogId = Math.max(lastSlowlogId, entries[entries.length - 1]!.id);
    if (!slowlogPrimed) {
      slowlogPrimed = true;
      return;
    }
    for (const entry of fresh) {
      options.client.captureLog({
        level: "warn",
        message: `Slow Redis command ${entry.command} took ${entry.durationMs.toFixed(1)}ms`,
        attributes: {
          event: REDIS_SLOWLOG_EVENT,
          instance,
          command: entry.command,
          durationMs: entry.durationMs,
          entryId: entry.id,
        },
      });
    }
  }

  async function sample(): Promise<void> {
    try {
      const info = parseRedisInfo(await redis.info());
      const timestamp = Date.now();
      if (redis.ping) {
        const pingStarted = performance.now();
        await redis.ping();
        gauge(REDIS_LATENCY_METRIC, performance.now() - pingStarted, "ms", timestamp);
      }
      gauge(REDIS_MEMORY_USED_METRIC, info.usedMemory, "By", timestamp);
      if (info.maxMemory) gauge(REDIS_MEMORY_MAX_METRIC, info.maxMemory, "By", timestamp);
      gauge(REDIS_MEMORY_FRAGMENTATION_METRIC, info.fragmentation, "ratio", timestamp);
      gauge(REDIS_CLIENTS_METRIC, info.clients, "clients", timestamp);
      gauge(REDIS_BLOCKED_CLIENTS_METRIC, info.blockedClients, "clients", timestamp);
      gauge(REDIS_OPS_METRIC, info.opsPerSecond, "ops/s", timestamp);
      gauge(REDIS_KEYS_METRIC, info.keys, "keys", timestamp);

      const current = counters(info);
      if (current && previous && current.hits >= previous.hits && current.misses >= previous.misses) {
        const lookups = current.hits - previous.hits + (current.misses - previous.misses);
        if (lookups > 0) gauge(REDIS_HIT_RATE_METRIC, ((current.hits - previous.hits) / lookups) * 100, "%", timestamp);
        gauge(REDIS_EVICTIONS_METRIC, Math.max(0, current.evictedKeys - previous.evictedKeys), "keys", timestamp);
        gauge(REDIS_EXPIRED_METRIC, Math.max(0, current.expiredKeys - previous.expiredKeys), "keys", timestamp);
      }
      previous = current;

      await sampleSlowlog();
    } catch (error) {
      options.onError?.(error);
    }
  }

  void sample();
  const timer = setInterval(() => void sample(), intervalMs);
  timer.unref();

  return { stop: () => clearInterval(timer) };
}
