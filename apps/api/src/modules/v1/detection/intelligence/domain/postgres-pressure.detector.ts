import { createTelemetryIdentity } from "@soonwhy/shared";
import {
  CONNECTION_CRITICAL_PERCENT,
  CONNECTION_WARNING_PERCENT,
  CRITICAL_DEADLOCKS,
  LOCKS_WAITING_CRITICAL,
  LOCKS_WAITING_WARNING,
  LONG_TRANSACTION_CRITICAL_SECONDS,
  LONG_TRANSACTION_WARNING_SECONDS,
  MIN_SAMPLES,
  REPLICATION_LAG_CRITICAL_SECONDS,
  REPLICATION_LAG_WARNING_SECONDS,
} from "./postgres-pressure.detector.constants";
import type { PostgresMetricSample, PostgresPressureCandidate, PostgresPressureKind } from "./postgres-pressure.detector.types";

const GUIDANCE: Record<PostgresPressureKind, string> = {
  deadlocks: "Transactions are deadlocking. Make concurrent code take row and table locks in the same order, keep transactions short, and check the Postgres log for the statements involved.",
  locks: "Queries are waiting on locks. Find the blocking transaction in pg_stat_activity, look for long-running or idle-in-transaction sessions, and check recent migrations or bulk updates.",
  connections: "Postgres is close to max_connections. Look for connection leaks and idle sessions, size the application pools to fit, and consider a pooler such as PgBouncer.",
  replication_lag: "The replica is behind the primary. Check replica load, long queries on the replica, network throughput and write volume on the primary before reading from it.",
  long_transaction: "A transaction has been open for a long time. It holds locks and blocks vacuum. Find it in pg_stat_activity, commit or cancel it, and fix the code path that leaves transactions open.",
};

interface Group {
  service: string;
  instance: string;
  locks: number[];
  deadlocks: number;
  connectionsByTime: Map<string, number>;
  maxConnections: number | undefined;
  replicationLag: number | undefined;
  longestTransaction: number | undefined;
}

function group(samples: PostgresMetricSample[]): Map<string, Group> {
  const ordered = [...samples].sort((left, right) => left.timestamp.localeCompare(right.timestamp));
  const groups = new Map<string, Group>();
  for (const sample of ordered) {
    if (!sample.service || !sample.instance || !Number.isFinite(sample.value)) continue;
    const key = `${sample.service}|${sample.instance}`;
    const entry: Group = groups.get(key) ?? {
      service: sample.service,
      instance: sample.instance,
      locks: [],
      deadlocks: 0,
      connectionsByTime: new Map(),
      maxConnections: undefined,
      replicationLag: undefined,
      longestTransaction: undefined,
    };
    if (sample.name === "postgres.locks.waiting") entry.locks.push(sample.value);
    else if (sample.name === "postgres.deadlocks") entry.deadlocks += sample.value;
    else if (sample.name === "postgres.connections") {
      entry.connectionsByTime.set(sample.timestamp, (entry.connectionsByTime.get(sample.timestamp) ?? 0) + sample.value);
    } else if (sample.name === "postgres.connections.max") entry.maxConnections = sample.value;
    else if (sample.name === "postgres.replication.lag") entry.replicationLag = sample.value;
    else if (sample.name === "postgres.transaction.longest") entry.longestTransaction = sample.value;
    groups.set(key, entry);
  }
  return groups;
}

function latestConnections(entry: Group): number | undefined {
  const times = [...entry.connectionsByTime.keys()].sort();
  const latest = times[times.length - 1];
  return latest === undefined ? undefined : entry.connectionsByTime.get(latest);
}

export function detectPostgresPressure(current: PostgresMetricSample[]): PostgresPressureCandidate[] {
  return [...group(current).values()].flatMap((entry) => {
    const found: PostgresPressureCandidate[] = [];
    const add = (kind: PostgresPressureKind, critical: boolean, observed: number, threshold: number, unit: string, summary: string) => {
      found.push({
        serviceName: entry.service,
        instance: entry.instance,
        kind,
        severity: critical ? "critical" : "warning",
        observed,
        threshold,
        unit,
        summary,
        identity: createTelemetryIdentity({
          domain: "dependency",
          serviceName: entry.service,
          operationName: entry.instance,
          identityAttributes: { dependencyType: "database", postgresInstance: entry.instance, postgresSignal: kind },
        }),
        recommendation: GUIDANCE[kind],
      });
    };

    const connections = latestConnections(entry);
    if (connections !== undefined && entry.maxConnections && entry.maxConnections > 0) {
      const percent = (connections / entry.maxConnections) * 100;
      if (percent >= CONNECTION_WARNING_PERCENT) {
        add("connections", percent >= CONNECTION_CRITICAL_PERCENT, percent, CONNECTION_WARNING_PERCENT, "% of max_connections",
          `Postgres ${entry.instance} is using ${Math.round(connections)} of ${Math.round(entry.maxConnections)} connections.`);
      }
    }

    if (entry.deadlocks >= 1) {
      add("deadlocks", entry.deadlocks >= CRITICAL_DEADLOCKS, entry.deadlocks, 1, "deadlocks",
        `Postgres ${entry.instance} recorded ${Math.round(entry.deadlocks)} deadlock${entry.deadlocks === 1 ? "" : "s"}.`);
    }

    const sustained = entry.locks.length >= MIN_SAMPLES ? entry.locks.slice(-MIN_SAMPLES) : [];
    if (sustained.length > 0 && sustained.every((value) => value >= LOCKS_WAITING_WARNING)) {
      const peak = Math.max(...sustained);
      add("locks", peak >= LOCKS_WAITING_CRITICAL, peak, LOCKS_WAITING_WARNING, "locks waiting",
        `Postgres ${entry.instance} has had at least ${LOCKS_WAITING_WARNING} queries waiting on locks across the last ${MIN_SAMPLES} samples.`);
    }

    if (entry.replicationLag !== undefined && entry.replicationLag >= REPLICATION_LAG_WARNING_SECONDS) {
      add("replication_lag", entry.replicationLag >= REPLICATION_LAG_CRITICAL_SECONDS, entry.replicationLag, REPLICATION_LAG_WARNING_SECONDS, "s behind",
        `Postgres replica ${entry.instance} is ${Math.round(entry.replicationLag)}s behind the primary.`);
    }

    if (entry.longestTransaction !== undefined && entry.longestTransaction >= LONG_TRANSACTION_WARNING_SECONDS) {
      add("long_transaction", entry.longestTransaction >= LONG_TRANSACTION_CRITICAL_SECONDS, entry.longestTransaction, LONG_TRANSACTION_WARNING_SECONDS, "s open",
        `A transaction on Postgres ${entry.instance} has been open for ${Math.round(entry.longestTransaction)}s.`);
    }

    return found;
  });
}
