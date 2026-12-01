export const DOMINANT_SELF_SHARE = 0.5;
export const DOMINANT_CRITICAL_SHARE = 0.7;
export const DOMINANT_MIN_MS = 50;
export const SLOW_DEPENDENCY_SHARE = 0.4;
export const SLOW_DEPENDENCY_MIN_MS = 100;
export const SEQUENTIAL_MIN_CALLS = 3;
export const SEQUENTIAL_MIN_TOTAL_MS = 100;
export const SEQUENTIAL_GAP_MS = 5;
export const REPEATED_MIN_CALLS = 5;
export const REPEATED_MIN_TOTAL_MS = 50;
export const SPAN_ERROR_STATUS = 2;
export const SERVER_ERROR_STATUS = 500;
export const DATABASE_ATTRIBUTES: readonly string[] = ["db.system", "db.system.name"];
export const DEPENDENCY_ATTRIBUTES: readonly string[] = ["url.full", "http.url", "peer.service", "rpc.system", "messaging.system"];
export const SLOW_CHILD_SHARE = 0.5;
export const SLOW_CHILD_MIN_MS = 100;
export const DATABASE_STATEMENT_ATTRIBUTES: readonly string[] = ["db.statement", "db.query.text"];
export const SPAN_KIND_SERVER = 2;
export const SPAN_KIND_CONSUMER = 5;
export const N_PLUS_ONE_MIN_CALLS = 5;
export const N_PLUS_ONE_WARNING_MS = 50;
export const N_PLUS_ONE_MAX_OVERLAP_SHARE = 0.2;
export const DATABASE_CONNECTION_SPAN_NAMES: ReadonlySet<string> = new Set([
  "connect",
  "pg.connect",
  "pg-pool.connect",
  "redis-connect",
  "redis.dial",
  "sql.connector.connect",
  "sql.conn.reset_session",
  "pdo::__construct",
  "pdo::connect",
  "oracledb.getconnection",
  "oracledb.pool.getconnection",
  "oracledb.createpool",
]);
