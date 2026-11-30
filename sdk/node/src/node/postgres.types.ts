import type { SoonwhyClient } from "../types.js";

export interface PostgresLike {
  query(sql: string): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface PostgresMonitorOptions {
  client: Pick<SoonwhyClient, "captureMetric">;
  name?: string;
  intervalMs?: number;
  onError?: (error: unknown) => void;
}

export interface PostgresMonitor {
  stop(): void;
}

export interface DatabaseCounters {
  hits: number;
  reads: number;
  deadlocks: number;
  rollbacks: number;
}
