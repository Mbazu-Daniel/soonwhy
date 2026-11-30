import { describe, expect, it } from 'vitest';
import { connectionHint, countText, engineLabel, instanceStats, isSlowQuery, poolHealth, postgresHealth, postgresIssues, type DatabasePool, type PostgresCurrent, type SlowQuery } from './database';

const pool = (overrides: Partial<DatabasePool> = {}): DatabasePool => ({ service: 'api', pool: 'main', used: 2, idle: 8, max: 10, utilization: 20, peakPending: 0, timeouts: 0, ...overrides });
const query = (overrides: Partial<SlowQuery> = {}): SlowQuery => ({ query: 'SELECT 1', system: 'postgresql', calls: 10, totalMs: 100, avgMs: 10, p95Ms: 30, maxMs: 50, ...overrides });

describe('poolHealth', () => {
  it('is healthy at low utilization', () => expect(poolHealth(pool())).toBe('healthy'));
  it('is busy from 70 percent', () => expect(poolHealth(pool({ utilization: 75 }))).toBe('busy'));
  it('is saturated from 90 percent', () => expect(poolHealth(pool({ utilization: 95 }))).toBe('saturated'));
  it('is saturated when callers waited for a connection', () => expect(poolHealth(pool({ peakPending: 2 }))).toBe('saturated'));
  it('is saturated after a connection timeout', () => expect(poolHealth(pool({ timeouts: 1 }))).toBe('saturated'));
  it('is healthy when the maximum is unknown', () => expect(poolHealth(pool({ utilization: null }))).toBe('healthy'));
});

describe('isSlowQuery', () => {
  it('flags a high average', () => expect(isSlowQuery(query({ avgMs: 250 }))).toBe(true));
  it('flags a high p95 even with a low average', () => expect(isSlowQuery(query({ p95Ms: 500 }))).toBe(true));
  it('leaves fast queries alone', () => expect(isSlowQuery(query())).toBe(false));
});

const current = (overrides: Partial<PostgresCurrent> = {}): PostgresCurrent => ({
  active: 4, idle: 10, idleInTransaction: 0, connections: 14, maxConnections: 100, connectionPercent: 14, locksWaiting: 0,
  longestTransactionSeconds: 1, replicationLagSeconds: null, cacheHitPercent: 99, sizeBytes: 1000, deadlocks: 0, rollbacks: 0, ...overrides,
});

describe('postgresHealth', () => {
  it('is healthy when nothing is wrong', () => {
    expect(postgresHealth(current())).toBe('healthy');
    expect(postgresIssues(current())).toEqual([]);
  });
  it('needs attention when locks are waiting', () => {
    expect(postgresHealth(current({ locksWaiting: 2 }))).toBe('attention');
    expect(postgresIssues(current({ locksWaiting: 2 }))).toEqual(['2 locks waiting']);
  });
  it('is critical after a deadlock', () => expect(postgresHealth(current({ deadlocks: 1 }))).toBe('critical'));
  it('is critical when nearly out of connections', () => expect(postgresHealth(current({ connectionPercent: 97 }))).toBe('critical'));
  it('flags long transactions, replica lag and a cold cache', () => {
    const issues = postgresIssues(current({ longestTransactionSeconds: 900, replicationLagSeconds: 120, cacheHitPercent: 80 }));
    expect(issues).toHaveLength(3);
  });
  it('ignores a replica lag that was never reported', () => expect(postgresIssues(current({ replicationLagSeconds: null }))).toEqual([]));
});

describe('connectionHint', () => {
  it('describes the split when the source reports one', () => {
    expect(connectionHint({ active: 4, idleInTransaction: 1 })).toBe('4 active, 1 idle in transaction');
  });

  it('shows no hint, not zeros, when the source only reports a total', () => {
    expect(connectionHint({ active: null, idleInTransaction: null })).toBeUndefined();
  });
});

describe('values a source never reports', () => {
  const unreported = { ...current(), locksWaiting: null, longestTransactionSeconds: null, deadlocks: null, rollbacks: null };

  it('shows a dash, not zero', () => {
    expect(countText(null)).toBe('—');
    expect(countText(0)).toBe('0');
    expect(countText(42, ' s')).toBe('42 s');
  });

  it('does not flag an engine for problems it never measured', () => {
    expect(postgresIssues(unreported)).toEqual([]);
    expect(postgresHealth(unreported)).toBe('healthy');
  });

  it('still flags a real deadlock', () => {
    expect(postgresHealth({ ...unreported, deadlocks: 2 })).toBe('critical');
  });
});

describe('engineLabel', () => {
  it('names each engine and falls back to Postgres for an older response', () => {
    expect(engineLabel('mongodb')).toBe('MongoDB');
    expect(engineLabel('mysql')).toBe('MySQL');
    expect(engineLabel('postgres')).toBe('Postgres');
    expect(engineLabel(undefined)).toBe('Postgres');
  });
});

describe('instanceStats', () => {
  const current: PostgresCurrent = {
    active: 4, idle: 10, idleInTransaction: 1, connections: 15, maxConnections: 100, connectionPercent: 15, locksWaiting: 0,
    longestTransactionSeconds: 3, replicationLagSeconds: null, cacheHitPercent: 99.5, sizeBytes: 2_000_000, deadlocks: 0, rollbacks: 2,
    memoryBytes: 158_000_000, documents: 12_345, operationsPerSecond: 42.456,
  };
  const labels = (engine: 'postgres' | 'mysql' | 'mongodb') => instanceStats(engine, current).map((stat) => stat.label);

  it('shows every Postgres card', () => {
    expect(labels('postgres')).toEqual(['Connections', 'Locks waiting', 'Longest transaction', 'Cache hit', 'Deadlocks', 'Rollbacks', 'Replica lag', 'Size']);
  });

  it('shows only what MySQL reports', () => {
    expect(labels('mysql')).toEqual(['Connections', 'Cache hit']);
  });

  it('shows only what MongoDB reports, with no Postgres wording', () => {
    expect(labels('mongodb')).toEqual(['Connections', 'Operations', 'Cache hit', 'Memory', 'Documents', 'Size']);
    expect(JSON.stringify(instanceStats('mongodb', current))).not.toMatch(/transaction|lock|deadlock|replica|rollback/i);
  });

  it('treats an older response with no engine as Postgres', () => {
    expect(instanceStats(undefined, current)).toHaveLength(8);
  });

  it('keeps a reported but empty value as a dash, not a zero', () => {
    const idle = { ...current, cacheHitPercent: null, sizeBytes: null };

    expect(instanceStats('mongodb', idle).map((stat) => stat.value)).toEqual(['15 / 100', '42.5 /s', '—', '151 MB', '12,345', '—']);
  });

  it('says the limit only when one is known, and shows the connection split only for Postgres', () => {
    const [connections] = instanceStats('mongodb', { ...current, maxConnections: null });

    expect(connections!.value).toBe('15');
    expect(connections!.hint).toBeUndefined();
    expect(instanceStats('postgres', current)[0]!.hint).toBe('4 active, 1 idle in transaction');
  });
});

describe('MongoDB operations, memory and documents', () => {
  const empty = { memoryBytes: null, documents: null, operationsPerSecond: null };
  const current: PostgresCurrent = {
    active: null, idle: null, idleInTransaction: null, connections: 3, maxConnections: null, connectionPercent: null, locksWaiting: null,
    longestTransactionSeconds: null, replicationLagSeconds: null, cacheHitPercent: null, sizeBytes: null, deadlocks: null, rollbacks: null, ...empty,
  };

  it('shows a dash for each of them when the server has not reported it, and a real zero as zero', () => {
    const values = (extra: Partial<PostgresCurrent>) => instanceStats('mongodb', { ...current, ...extra }).filter((stat) => ['Operations', 'Memory', 'Documents'].includes(stat.label)).map((stat) => stat.value);

    expect(values({})).toEqual(['—', '—', '—']);
    expect(values({ operationsPerSecond: 0, documents: 0 })).toEqual(['0 /s', '—', '0']);
  });

  it('does not show them for Postgres or MySQL', () => {
    expect(instanceStats('postgres', current).map((stat) => stat.label)).not.toContain('Operations');
    expect(instanceStats('mysql', current).map((stat) => stat.label)).toEqual(['Connections', 'Cache hit']);
  });
});
