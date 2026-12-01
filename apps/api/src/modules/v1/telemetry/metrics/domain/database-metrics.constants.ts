export const POOL_METRICS = {
  count: "db.client.connection.count",
  max: "db.client.connection.max",
  pending: "db.client.connection.pending_requests",
  timeouts: "db.client.connection.timeouts",
} as const;

export const MAX_SLOW_QUERIES = 25;

export const MAX_POOLS = 50;

export const MAX_QUERY_LENGTH = 500;
