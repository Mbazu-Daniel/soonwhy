import { describe, expect, it } from "vitest";
import { mongoCacheHitByInstance, mongoCounterSearch, mongoOperationsByInstance } from "./mongodb-counters";
import { postgresSearch, summarizePostgres } from "./postgres-metrics";
import type { CounterSource } from "./redis-counters.types";

const metric = (key: string, value: number, extra: Record<string, unknown> = {}) => ({ key, average: { value }, total: { value }, ...extra });
const bucket = (instance: string, metrics: Array<ReturnType<typeof metric>>, at = "t1") => ({
  key_as_string: at,
  by_instance: { buckets: [{ key: instance, by_name: { buckets: metrics } }] },
});

describe("MongoDB instances", () => {
  it("shows a MongoDB server with its connections and the limit worked out from the available ones", () => {
    const [server] = summarizePostgres([
      bucket("mongo:27017", [
        metric("mongodb.connections", 12, { by_state: { buckets: [{ key: "all", average: { value: 12 } }] } }),
        metric("mongodb.connections.available", 88),
      ]),
    ] as never);

    expect(server).toMatchObject({ name: "mongo:27017", engine: "mongodb" });
    expect(server!.current).toMatchObject({ connections: 12, maxConnections: 100, connectionPercent: 12 });
  });

  it("leaves everything a source does not send empty, not zero", () => {
    const [server] = summarizePostgres([bucket("mongo:27017", [metric("mongodb.connections", 3, { by_state: { buckets: [{ key: "all", average: { value: 3 } }] } })])] as never);

    expect(server!.current).toMatchObject({ maxConnections: null, connectionPercent: null, locksWaiting: null, longestTransactionSeconds: null, replicationLagSeconds: null, cacheHitPercent: null, sizeBytes: null, deadlocks: null, rollbacks: null });
  });

  it("adds up the size of every database on the server", () => {
    const [server] = summarizePostgres([
      bucket("mongo:27017", [metric("mongodb.data.size", 0, { by_database: { buckets: [{ key: "shop", average: { value: 1000 } }, { key: "admin", average: { value: 250 } }] } })]),
    ] as never);

    expect(server!.current.sizeBytes).toBe(1250);
  });

  it("keeps a MongoDB server apart from a Postgres and a MySQL one", () => {
    const connections = (name: string) => metric(name, 1, { by_state: { buckets: [{ key: "all", average: { value: 1 } }] } });
    const result = summarizePostgres([
      { key_as_string: "t", by_instance: { buckets: [{ key: "a", by_name: { buckets: [connections("postgres.connections")] } }, { key: "b", by_name: { buckets: [connections("mysql.connections")] } }, { key: "c", by_name: { buckets: [connections("mongodb.connections")] } }] } },
    ] as never);

    expect(result.map((entry) => [entry.name, entry.engine])).toEqual([["a", "postgres"], ["b", "mysql"], ["c", "mongodb"]]);
  });

  it("shows resident memory and adds up the documents of every database", () => {
    const [server] = summarizePostgres([
      bucket("mongo:27017", [
        metric("mongodb.memory.resident", 158_000_000),
        metric("mongodb.object.count", 0, { by_database: { buckets: [{ key: "shop", average: { value: 2000 } }, { key: "local", average: { value: 30 } }] } }),
      ]),
    ] as never);

    expect(server!.current).toMatchObject({ memoryBytes: 158_000_000, documents: 2030 });
  });

  it("leaves memory, documents and operations empty for engines that do not send them", () => {
    const [server] = summarizePostgres([bucket("a", [metric("postgres.deadlocks", 0)])] as never);

    expect(server!.current).toMatchObject({ memoryBytes: null, documents: null, operationsPerSecond: null });
  });

  it("asks for the MongoDB metrics and for the size per database", () => {
    const search = postgresSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z", interval: "5m" });
    const text = JSON.stringify(search);

    expect(search.filter).toContain("mongodb.connections");
    expect(search.filter).toContain("mongodb.connections.available");
    expect(search.filter).toContain("mongodb.data.size");
    expect(search.filter).toContain("mongodb.memory.resident");
    expect(search.filter).toContain("mongodb.object.count");
    expect(text).toContain("attributes.db.namespace");
  });
});

describe("MongoDB cache hit", () => {
  const range = { from: "2026-11-28T10:00:00Z", interval: "5m" };
  const at = (minutes: number) => new Date(Date.parse("2026-11-28T10:00:00Z") + minutes * 60_000).toISOString();
  const op = (minutes: number, type: string, value: number, instance = "mongo:27017"): CounterSource => ({ timestamp: at(minutes), name: "mongodb.cache.operations", value, attributes: { instance, type } });

  it("computes the hit rate from the growth in the interval", () => {
    const hits = mongoCacheHitByInstance([op(-1, "hit", 1000), op(1, "hit", 1990), op(-1, "miss", 100), op(1, "miss", 110)], range);

    expect(hits.get("mongo:27017")).toBeCloseTo(99, 5);
  });

  it("treats a counter reset after a restart as a fresh start", () => {
    const hits = mongoCacheHitByInstance([op(0, "hit", 9000), op(1, "hit", 90), op(0, "miss", 500), op(1, "miss", 10)], range);

    expect(hits.get("mongo:27017")).toBeCloseTo(90, 5);
  });

  it("reports nothing for an idle server", () => {
    expect(mongoCacheHitByInstance([op(0, "hit", 10), op(1, "hit", 10), op(0, "miss", 1), op(1, "miss", 1)], range).size).toBe(0);
  });

  it("keeps servers apart", () => {
    const hits = mongoCacheHitByInstance([op(0, "hit", 0, "a"), op(1, "hit", 50, "a"), op(0, "miss", 0, "a"), op(1, "miss", 50, "a"), op(0, "hit", 0, "b"), op(1, "hit", 10, "b"), op(0, "miss", 0, "b"), op(1, "miss", 0, "b")], range);

    expect([...hits].sort()).toEqual([["a", 50], ["b", 100]]);
  });

  it("asks only for cumulative cache operations, oldest first", () => {
    const search = mongoCounterSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z" });

    expect(search.filter).toContain("mongodb.cache.operations");
    expect(search.filter).toContain("mongodb.operation.count");
    expect(search.filter).toContain('aggregationTemporality:"cumulative"');
    expect(search.sortBy).toEqual(["timestamp:asc"]);
  });
});

describe("MongoDB operations per second", () => {
  const range = { from: "2026-11-28T10:00:00Z", interval: "5m" };
  const at = (seconds: number) => new Date(Date.parse("2026-11-28T10:00:00Z") + seconds * 1000).toISOString();
  const count = (seconds: number, operation: string, value: number, instance = "mongo:27017"): CounterSource => ({ timestamp: at(seconds), name: "mongodb.operation.count", value, attributes: { instance, operation } });

  it("adds every kind of operation and divides by the time between readings", () => {
    const rates = mongoOperationsByInstance([count(10, "query", 100), count(20, "query", 300), count(10, "insert", 0), count(20, "insert", 100)], range);

    expect(rates.get("mongo:27017")).toBeCloseTo(30, 5);
  });

  it("treats a counter reset after a restart as a fresh start", () => {
    const rates = mongoOperationsByInstance([count(10, "query", 9000), count(20, "query", 50)], range);

    expect(rates.get("mongo:27017")).toBeCloseTo(5, 5);
  });

  it("reports nothing with a single reading, and zero for an idle server", () => {
    expect(mongoOperationsByInstance([count(10, "query", 100)], range).size).toBe(0);
    expect(mongoOperationsByInstance([count(10, "query", 100), count(20, "query", 100)], range).get("mongo:27017")).toBe(0);
  });

  it("keeps servers apart and ignores other metrics", () => {
    const other = [10, 20].map((seconds, index): CounterSource => ({ timestamp: at(seconds), name: "mongodb.cache.operations", value: index * 5000, attributes: { instance: "a", operation: "query", type: "hit" } }));
    const rates = mongoOperationsByInstance([count(10, "query", 0, "a"), count(20, "query", 100, "a"), count(10, "query", 0, "b"), count(20, "query", 10, "b"), ...other], range);

    expect([...rates].sort()).toEqual([["a", 10], ["b", 1]]);
  });
});
