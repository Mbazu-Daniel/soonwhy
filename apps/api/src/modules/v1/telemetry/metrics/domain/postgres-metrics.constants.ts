export const POSTGRES_METRICS = {
  connections: "postgres.connections",
  maxConnections: "postgres.connections.max",
  locksWaiting: "postgres.locks.waiting",
  longestTransaction: "postgres.transaction.longest",
  replicationLag: "postgres.replication.lag",
  cacheHit: "postgres.cache_hit_ratio",
  size: "postgres.database.size",
  deadlocks: "postgres.deadlocks",
  rollbacks: "postgres.rollbacks",
} as const;

export const MAX_POSTGRES_INSTANCES = 20;

export const SUMMED_POSTGRES_METRICS: readonly string[] = [POSTGRES_METRICS.deadlocks, POSTGRES_METRICS.rollbacks];

export const CONNECTION_STATES = ["active", "idle", "idle in transaction"] as const;

export const TOTAL_ONLY_STATE = "all";

export const MYSQL_METRICS = {
  connections: "mysql.connections",
} as const;

export const MYSQL_METRIC_PREFIX = "mysql.";

export const MONGODB_METRICS = {
  connections: "mongodb.connections",
  available: "mongodb.connections.available",
  dataSize: "mongodb.data.size",
  memory: "mongodb.memory.resident",
  documents: "mongodb.object.count",
} as const;

export const MONGODB_METRIC_PREFIX = "mongodb.";

export const MONGODB_CACHE_METRIC = "mongodb.cache.operations";

export const MONGODB_OPERATIONS_METRIC = "mongodb.operation.count";

export const MONGODB_CACHE_ROLES: Readonly<Record<string, Array<"requests" | "misses">>> = {
  hit: ["requests"],
  miss: ["requests", "misses"],
};

export const PER_DATABASE_METRICS: readonly string[] = [MONGODB_METRICS.dataSize, MONGODB_METRICS.documents];

export const MAX_DATABASES_PER_INSTANCE = 200;

export const DATABASE_NAMESPACE_FIELD = "attributes.db.namespace";

export const CONNECTION_METRICS: readonly string[] = [POSTGRES_METRICS.connections, MYSQL_METRICS.connections, MONGODB_METRICS.connections];

export const BUFFER_POOL_METRIC = "mysql.buffer_pool.operations";

export const BUFFER_POOL_ROLES: Readonly<Record<string, Array<"requests" | "misses">>> = {
  read_requests: ["requests"],
  reads: ["misses"],
};
