import { describe, expect, it } from "vitest";
import { postgresSearch, summarizePostgres } from "./postgres-metrics";
import type { PostgresBucket } from "./postgres-metrics.types";

const gauge = (key: string, average: number | null, total = average) => ({ key, average: { value: average }, total: { value: total } });
const connections = (states: Record<string, number>) => ({
  key: "postgres.connections",
  by_state: { buckets: Object.entries(states).map(([key, value]) => ({ key, average: { value } })) },
});
const bucket = (time: string, instance: string, metrics: Array<ReturnType<typeof gauge> | ReturnType<typeof connections>>): PostgresBucket => ({
  key_as_string: time,
  by_instance: { buckets: [{ key: instance, by_name: { buckets: metrics } }] },
});

describe("postgresSearch", () => {
  it("filters to the postgres metric names and groups by instance and state", () => {
    const search = postgresSearch({ from: "2026-11-23T10:00:00Z", to: "2026-11-23T11:00:00Z", interval: "nope" });
    expect(search.filter).toContain("postgres.locks.waiting");
    expect(JSON.stringify(search.aggregations)).toContain("attributes.state");
    expect(JSON.stringify(search.aggregations)).toContain('"fixed_interval":"5m"');
  });
});

describe("summarizePostgres", () => {
  it("adds up connection states and computes the share of max connections", () => {
    const [instance] = summarizePostgres([
      bucket("t1", "main", [connections({ active: 30, idle: 50, "idle in transaction": 5 }), gauge("postgres.connections.max", 100)]),
    ]);
    expect(instance!.current).toMatchObject({ active: 30, idle: 50, idleInTransaction: 5, connections: 85, maxConnections: 100, connectionPercent: 85 });
  });

  it("reports no split, not zeros, when a source only sends a total", () => {
    const [instance] = summarizePostgres([bucket("t1", "orders", [connections({ all: 12 })])]);

    expect(instance!.current).toMatchObject({ connections: 12, hasConnectionSplit: false, active: null, idle: null, idleInTransaction: null });
  });

  it("keeps a real zero as zero when the source does send a split", () => {
    const [instance] = summarizePostgres([bucket("t1", "main", [connections({ active: 3, idle: 9 })])]);

    expect(instance!.current).toMatchObject({ connections: 12, hasConnectionSplit: true, active: 3, idle: 9, idleInTransaction: 0 });
  });

  it("uses the latest value per metric and sums deadlocks", () => {
    const [instance] = summarizePostgres([
      bucket("t1", "main", [gauge("postgres.locks.waiting", 1), gauge("postgres.deadlocks", 0, 0)]),
      bucket("t2", "main", [gauge("postgres.locks.waiting", 6), gauge("postgres.deadlocks", 1, 2)]),
    ]);
    expect(instance!.current).toMatchObject({ locksWaiting: 6, deadlocks: 2 });
    expect(instance!.series.map((point) => point.locksWaiting)).toEqual([1, 6]);
  });

  it("leaves replication lag and cache hit empty when they were never reported", () => {
    const [instance] = summarizePostgres([bucket("t1", "main", [gauge("postgres.locks.waiting", 0)])]);
    expect(instance!.current).toMatchObject({ replicationLagSeconds: null, cacheHitPercent: null, sizeBytes: null, connectionPercent: null });
  });

  it("keeps instances separate and sorted", () => {
    expect(summarizePostgres([bucket("t", "b", []), bucket("t", "a", [])]).map((entry) => entry.name)).toEqual(["a", "b"]);
  });
});
