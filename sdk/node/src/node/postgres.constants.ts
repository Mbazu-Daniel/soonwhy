export const PG_CONNECTIONS_METRIC = "postgres.connections";
export const PG_MAX_CONNECTIONS_METRIC = "postgres.connections.max";
export const PG_LOCKS_WAITING_METRIC = "postgres.locks.waiting";
export const PG_LONGEST_TXN_METRIC = "postgres.transaction.longest";
export const PG_REPLICATION_LAG_METRIC = "postgres.replication.lag";
export const PG_CACHE_HIT_METRIC = "postgres.cache_hit_ratio";
export const PG_DATABASE_SIZE_METRIC = "postgres.database.size";
export const PG_DEADLOCKS_METRIC = "postgres.deadlocks";
export const PG_ROLLBACKS_METRIC = "postgres.rollbacks";

export const DEFAULT_PG_INSTANCE = "postgres";
export const DEFAULT_PG_POLL_INTERVAL_MS = 30_000;

export const CONNECTIONS_SQL = "SELECT coalesce(state, 'background') AS state, count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1";
export const MAX_CONNECTIONS_SQL = "SELECT current_setting('max_connections')::int AS value";
export const LOCKS_SQL = "SELECT count(*)::int AS value FROM pg_locks WHERE NOT granted";
export const LONGEST_TXN_SQL = "SELECT coalesce(max(extract(epoch FROM now() - xact_start)), 0)::float AS value FROM pg_stat_activity WHERE datname = current_database() AND xact_start IS NOT NULL AND state <> 'idle'";
export const REPLICATION_SQL = "SELECT CASE WHEN pg_is_in_recovery() THEN coalesce(extract(epoch FROM now() - pg_last_xact_replay_timestamp()), 0)::float ELSE NULL END AS value";
export const DATABASE_SQL = "SELECT blks_hit::float AS hits, blks_read::float AS reads, deadlocks::float AS deadlocks, xact_rollback::float AS rollbacks, pg_database_size(current_database())::float AS size FROM pg_stat_database WHERE datname = current_database()";
