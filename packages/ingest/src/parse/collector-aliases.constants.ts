export const COLLECTOR_METRIC_ALIASES: Readonly<Record<string, { name: string; state?: string }>> = {
  "postgresql.backends": { name: "postgres.connections", state: "all" },
  "postgresql.connection.max": { name: "postgres.connections.max" },
  "postgresql.deadlocks": { name: "postgres.deadlocks" },
  "postgresql.rollbacks": { name: "postgres.rollbacks" },
  "postgresql.db_size": { name: "postgres.database.size" },
  "redis.memory.fragmentation_ratio": { name: "redis.memory.fragmentation" },
  "redis.keys.evicted": { name: "redis.evictions" },
  "redis.keys.expired": { name: "redis.expired" },
  "redis.maxmemory": { name: "redis.memory.max" },
  "redis.commands": { name: "redis.ops.rate" },
};

export interface AttributeAlias {
  metric: string;
  attribute: string;
  value: string;
  name: string;
  state?: string;
}

export const COLLECTOR_ATTRIBUTE_ALIASES: readonly AttributeAlias[] = [
  { metric: "mysql.threads", attribute: "kind", value: "connected", name: "mysql.connections", state: "all" },
  { metric: "mongodb.connection.count", attribute: "type", value: "current", name: "mongodb.connections", state: "all" },
  { metric: "mongodb.connection.count", attribute: "type", value: "available", name: "mongodb.connections.available" },
  { metric: "mongodb.memory.usage", attribute: "type", value: "resident", name: "mongodb.memory.resident" },
];

export const COLLECTOR_INSTANCE_ATTRIBUTES = ["postgresql.database.name", "postgresql.instance.name", "redis.instance.name", "server.address"] as const;

export const REDIS_METRIC_PREFIX = "redis.";

export const POSTGRES_METRIC_PREFIX = "postgresql.";

export const MYSQL_METRIC_PREFIX = "mysql.";

export const MONGODB_METRIC_PREFIX = "mongodb.";

export const DEFAULT_REDIS_INSTANCE = "redis";

export const RESOURCE_ADDRESS_KEY = "server.address";

export const RESOURCE_PORT_KEY = "server.port";
