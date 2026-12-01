import {
  CONNECTIONS_SQL,
  DATABASE_SQL,
  DEFAULT_PG_INSTANCE,
  DEFAULT_PG_POLL_INTERVAL_MS,
  LOCKS_SQL,
  LONGEST_TXN_SQL,
  MAX_CONNECTIONS_SQL,
  PG_CACHE_HIT_METRIC,
  PG_CONNECTIONS_METRIC,
  PG_DATABASE_SIZE_METRIC,
  PG_DEADLOCKS_METRIC,
  PG_LOCKS_WAITING_METRIC,
  PG_LONGEST_TXN_METRIC,
  PG_MAX_CONNECTIONS_METRIC,
  PG_REPLICATION_LAG_METRIC,
  PG_ROLLBACKS_METRIC,
  REPLICATION_SQL,
} from "./postgres.constants.js";
import type { DatabaseCounters, PostgresLike, PostgresMonitor, PostgresMonitorOptions } from "./postgres.types.js";

function numberOf(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function monitorPostgres(pg: PostgresLike, options: PostgresMonitorOptions): PostgresMonitor {
  const instance = options.name ?? DEFAULT_PG_INSTANCE;
  const intervalMs = options.intervalMs ?? DEFAULT_PG_POLL_INTERVAL_MS;
  let previous: DatabaseCounters | undefined;

  function gauge(name: string, value: number | undefined, unit: string, timestamp: number, extra: Record<string, string> = {}): void {
    if (value === undefined) return;
    options.client.captureMetric({ name, value, unit, timestamp, attributes: { instance, ...extra } });
  }

  async function single(sql: string): Promise<number | undefined> {
    const result = await pg.query(sql);
    return numberOf(result.rows[0]?.value);
  }

  async function sample(): Promise<void> {
    try {
      const timestamp = Date.now();
      const connections = await pg.query(CONNECTIONS_SQL);
      for (const row of connections.rows) {
        gauge(PG_CONNECTIONS_METRIC, numberOf(row.count), "connections", timestamp, { state: String(row.state) });
      }
      gauge(PG_MAX_CONNECTIONS_METRIC, await single(MAX_CONNECTIONS_SQL), "connections", timestamp);
      gauge(PG_LOCKS_WAITING_METRIC, await single(LOCKS_SQL), "locks", timestamp);
      gauge(PG_LONGEST_TXN_METRIC, await single(LONGEST_TXN_SQL), "s", timestamp);
      gauge(PG_REPLICATION_LAG_METRIC, await single(REPLICATION_SQL), "s", timestamp);

      const database = (await pg.query(DATABASE_SQL)).rows[0];
      const hits = numberOf(database?.hits);
      const reads = numberOf(database?.reads);
      const deadlocks = numberOf(database?.deadlocks);
      const rollbacks = numberOf(database?.rollbacks);
      gauge(PG_DATABASE_SIZE_METRIC, numberOf(database?.size), "By", timestamp);

      if (hits !== undefined && reads !== undefined && deadlocks !== undefined && rollbacks !== undefined) {
        const current = { hits, reads, deadlocks, rollbacks };
        if (previous && hits >= previous.hits && reads >= previous.reads) {
          const lookups = hits - previous.hits + (reads - previous.reads);
          if (lookups > 0) gauge(PG_CACHE_HIT_METRIC, ((hits - previous.hits) / lookups) * 100, "%", timestamp);
          gauge(PG_DEADLOCKS_METRIC, Math.max(0, deadlocks - previous.deadlocks), "deadlocks", timestamp);
          gauge(PG_ROLLBACKS_METRIC, Math.max(0, rollbacks - previous.rollbacks), "transactions", timestamp);
        }
        previous = current;
      }
    } catch (error) {
      options.onError?.(error);
    }
  }

  void sample();
  const timer = setInterval(() => void sample(), intervalMs);
  timer.unref();

  return { stop: () => clearInterval(timer) };
}
