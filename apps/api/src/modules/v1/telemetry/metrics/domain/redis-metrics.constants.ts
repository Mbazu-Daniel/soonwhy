export const REDIS_METRICS = {
  memoryUsed: "redis.memory.used",
  memoryMax: "redis.memory.max",
  fragmentation: "redis.memory.fragmentation",
  clients: "redis.clients.connected",
  blocked: "redis.clients.blocked",
  opsRate: "redis.ops.rate",
  keys: "redis.keys",
  hitRate: "redis.hit_rate",
  evictions: "redis.evictions",
  expired: "redis.expired",
  latency: "redis.latency",
} as const;

export const REDIS_SLOWLOG_EVENT = "redis.slowlog";

export const MAX_REDIS_INSTANCES = 20;

export const MAX_SLOW_COMMANDS = 100;

export const SUMMED_REDIS_METRICS: readonly string[] = [REDIS_METRICS.evictions, REDIS_METRICS.expired];
