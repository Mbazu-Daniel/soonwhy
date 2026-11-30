export interface PostgresBucket {
  key_as_string?: string;
  by_instance?: {
    buckets?: Array<{
      key: string;
      by_name?: {
        buckets?: Array<{
          key: string;
          average?: { value?: number | null };
          total?: { value?: number | null };
          by_database?: { buckets?: Array<{ key: string; average?: { value?: number | null } }> };
          by_state?: { buckets?: Array<{ key: string; average?: { value?: number | null } }> };
        }>;
      };
    }>;
  };
}

export interface PostgresPoint {
  bucket: string;
  connections: number;
  locksWaiting: number;
}

export interface PostgresCurrent {
  hasConnectionSplit: boolean;
  active: number | null;
  idle: number | null;
  idleInTransaction: number | null;
  connections: number;
  maxConnections: number | null;
  connectionPercent: number | null;
  locksWaiting: number | null;
  longestTransactionSeconds: number | null;
  replicationLagSeconds: number | null;
  cacheHitPercent: number | null;
  sizeBytes: number | null;
  deadlocks: number | null;
  rollbacks: number | null;
  memoryBytes: number | null;
  documents: number | null;
  operationsPerSecond: number | null;
}

export type DatabaseEngine = "postgres" | "mysql" | "mongodb";

export interface PostgresInstance {
  name: string;
  engine: DatabaseEngine;
  current: PostgresCurrent;
  series: PostgresPoint[];
}
