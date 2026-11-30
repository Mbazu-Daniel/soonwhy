export const HOST_SAMPLE_COUNT_METRIC = "host.metrics.sample.count";

export const QUEUE_WAITING_METRIC = "bullmq.queue.waiting";

export const QUEUE_FAILED_METRIC = "bullmq.queue.failed";

export const REDIS_MEMORY_PERCENT_METRIC = "redis.memory.percent";

export const REDIS_HIT_RATE_METRIC = "redis.hit_rate";

export const POSTGRES_LOCKS_METRIC = "postgres.locks.waiting";

export const POSTGRES_CONNECTIONS_PERCENT_METRIC = "postgres.connections.percent";

export const REDIS_ALERT_METRICS: readonly string[] = [REDIS_MEMORY_PERCENT_METRIC, REDIS_HIT_RATE_METRIC];

export const POSTGRES_ALERT_METRICS: readonly string[] = [POSTGRES_LOCKS_METRIC, POSTGRES_CONNECTIONS_PERCENT_METRIC];
