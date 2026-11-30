export const MIN_SAMPLES = 3;
export const LOCKS_WAITING_WARNING = 3;
export const LOCKS_WAITING_CRITICAL = 10;
export const CONNECTION_WARNING_PERCENT = 90;
export const CONNECTION_CRITICAL_PERCENT = 97;
export const REPLICATION_LAG_WARNING_SECONDS = 30;
export const REPLICATION_LAG_CRITICAL_SECONDS = 120;
export const LONG_TRANSACTION_WARNING_SECONDS = 300;
export const LONG_TRANSACTION_CRITICAL_SECONDS = 1800;
export const CRITICAL_DEADLOCKS = 5;

export const POSTGRES_PRESSURE_METRICS = [
  "postgres.locks.waiting",
  "postgres.deadlocks",
  "postgres.connections",
  "postgres.connections.max",
  "postgres.replication.lag",
  "postgres.transaction.longest",
];
