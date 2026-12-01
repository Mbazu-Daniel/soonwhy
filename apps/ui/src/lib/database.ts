import { formatBytes } from './redis';
export interface SlowQuery {
  query: string;
  system: string;
  calls: number;
  totalMs: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface DatabasePool {
  service: string;
  pool: string;
  used: number;
  idle: number;
  max: number | null;
  utilization: number | null;
  peakPending: number;
  timeouts: number;
}

export type PoolHealth = 'healthy' | 'busy' | 'saturated';

const BUSY_PERCENT = 70;
const SATURATED_PERCENT = 90;

export function poolHealth(pool: DatabasePool): PoolHealth {
  if (pool.timeouts > 0 || pool.peakPending > 0 || (pool.utilization ?? 0) >= SATURATED_PERCENT) return 'saturated';
  if ((pool.utilization ?? 0) >= BUSY_PERCENT) return 'busy';
  return 'healthy';
}

export const POOL_HEALTH_LABEL: Record<PoolHealth, string> = {
  healthy: 'Healthy',
  busy: 'Busy',
  saturated: 'Saturated',
};

export const POOL_HEALTH_DOT: Record<PoolHealth, string> = {
  healthy: 'bg-[#16931F]',
  busy: 'bg-[#F59E0B]',
  saturated: 'bg-[#DC2626]',
};

const SLOW_AVG_MS = 200;

export function isSlowQuery(query: SlowQuery): boolean {
  return query.avgMs >= SLOW_AVG_MS || query.p95Ms >= SLOW_AVG_MS * 2;
}

export interface PostgresCurrent {
  hasConnectionSplit?: boolean;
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
  memoryBytes?: number | null;
  documents?: number | null;
  operationsPerSecond?: number | null;
}

export type DatabaseEngine = 'postgres' | 'mysql' | 'mongodb';

export const ENGINE_LABEL: Record<DatabaseEngine, string> = { postgres: 'Postgres', mysql: 'MySQL', mongodb: 'MongoDB' };

export function engineLabel(engine: DatabaseEngine | undefined): string {
  return ENGINE_LABEL[engine ?? 'postgres'] ?? ENGINE_LABEL.postgres;
}

export interface PostgresInstance {
  name: string;
  engine?: DatabaseEngine;
  current: PostgresCurrent;
  series: Array<{ bucket: string; connections: number; locksWaiting: number }>;
}

export type PostgresHealth = 'healthy' | 'attention' | 'critical';

const LONG_TRANSACTION_SECONDS = 300;
const REPLICATION_LAG_SECONDS = 30;
const LOW_CACHE_HIT_PERCENT = 95;

export function postgresIssues(current: PostgresCurrent): string[] {
  const issues: string[] = [];
  const deadlocks = current.deadlocks ?? 0;
  const locksWaiting = current.locksWaiting ?? 0;
  if (deadlocks > 0) issues.push(`${deadlocks} deadlock${deadlocks === 1 ? '' : 's'}`);
  if (locksWaiting > 0) issues.push(`${locksWaiting} lock${locksWaiting === 1 ? '' : 's'} waiting`);
  if ((current.connectionPercent ?? 0) >= 90) issues.push('connections near the limit');
  if ((current.longestTransactionSeconds ?? 0) >= LONG_TRANSACTION_SECONDS) issues.push('a transaction has been open for over 5 minutes');
  if ((current.replicationLagSeconds ?? 0) >= REPLICATION_LAG_SECONDS) issues.push('replica is lagging');
  if (current.cacheHitPercent !== null && current.cacheHitPercent < LOW_CACHE_HIT_PERCENT) issues.push('low cache hit ratio');
  return issues;
}

export function postgresHealth(current: PostgresCurrent): PostgresHealth {
  if ((current.deadlocks ?? 0) > 0 || (current.connectionPercent ?? 0) >= 95) return 'critical';
  return postgresIssues(current).length > 0 ? 'attention' : 'healthy';
}

export const POSTGRES_HEALTH_LABEL: Record<PostgresHealth, string> = {
  healthy: 'Healthy',
  attention: 'Needs attention',
  critical: 'Critical',
};

export const POSTGRES_HEALTH_DOT: Record<PostgresHealth, string> = {
  healthy: 'bg-[#16931F]',
  attention: 'bg-[#F59E0B]',
  critical: 'bg-[#DC2626]',
};

export function connectionHint(current: Pick<PostgresCurrent, 'active' | 'idleInTransaction'>): string | undefined {
  if (current.active === null || current.idleInTransaction === null) return undefined;
  return `${current.active.toFixed(0)} active, ${current.idleInTransaction.toFixed(0)} idle in transaction`;
}

export function countText(value: number | null, suffix = ''): string {
  return value === null ? '—' : `${value.toFixed(0)}${suffix}`;
}

export interface InstanceStat {
  label: string;
  value: string;
  hint?: string;
}

const POSTGRES_STATS = ['connections', 'locks', 'longestTransaction', 'cacheHit', 'deadlocks', 'rollbacks', 'replicaLag', 'size'] as const;

type StatKey = (typeof POSTGRES_STATS)[number] | 'operations' | 'memory' | 'documents';

const ENGINE_STATS: Record<DatabaseEngine, readonly StatKey[]> = {
  postgres: POSTGRES_STATS,
  mysql: ['connections', 'cacheHit'],
  mongodb: ['connections', 'operations', 'cacheHit', 'memory', 'documents', 'size'],
};

function statOf(key: StatKey, engine: DatabaseEngine, current: PostgresCurrent): InstanceStat {
  const percent = (value: number | null) => (value === null ? '—' : `${value.toFixed(1)}%`);
  switch (key) {
    case 'connections':
      return {
        label: 'Connections',
        value: `${current.connections.toFixed(0)}${current.maxConnections ? ` / ${current.maxConnections.toFixed(0)}` : ''}`,
        hint: engine === 'postgres' ? connectionHint(current) : undefined,
      };
    case 'locks':
      return { label: 'Locks waiting', value: countText(current.locksWaiting) };
    case 'longestTransaction':
      return { label: 'Longest transaction', value: countText(current.longestTransactionSeconds, ' s') };
    case 'cacheHit':
      return { label: 'Cache hit', value: percent(current.cacheHitPercent) };
    case 'deadlocks':
      return { label: 'Deadlocks', value: countText(current.deadlocks) };
    case 'rollbacks':
      return { label: 'Rollbacks', value: countText(current.rollbacks) };
    case 'replicaLag':
      return { label: 'Replica lag', value: current.replicationLagSeconds === null ? 'primary' : `${current.replicationLagSeconds.toFixed(0)} s` };
    case 'operations':
      return { label: 'Operations', value: current.operationsPerSecond == null ? '—' : `${Number(current.operationsPerSecond.toPrecision(3))} /s` };
    case 'memory':
      return { label: 'Memory', value: current.memoryBytes == null ? '—' : formatBytes(current.memoryBytes) };
    case 'documents':
      return { label: 'Documents', value: current.documents == null ? '—' : current.documents.toLocaleString('en-US') };
    case 'size':
      return { label: 'Size', value: current.sizeBytes === null ? '—' : formatBytes(current.sizeBytes) };
  }
}

export function instanceStats(engine: DatabaseEngine | undefined, current: PostgresCurrent): InstanceStat[] {
  const kind = engine ?? 'postgres';
  return [...(ENGINE_STATS[kind] ?? POSTGRES_STATS)].map((key) => statOf(key, kind, current));
}
