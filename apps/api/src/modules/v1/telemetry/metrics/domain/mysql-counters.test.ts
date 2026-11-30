import { describe, expect, it } from "vitest";
import { bufferPoolSearch, cacheHitByInstance, withCacheHit } from "./mysql-counters";
import { summarizePostgres } from "./postgres-metrics";
import type { CounterSource } from "./redis-counters.types";

const range = { from: "2026-11-28T10:00:00Z", interval: "5m" };
const at = (minutes: number) => new Date(Date.parse("2026-11-28T10:00:00Z") + minutes * 60_000).toISOString();
const op = (minutes: number, operation: string, value: number, instance = "db:3306"): CounterSource => ({ timestamp: at(minutes), name: "mysql.buffer_pool.operations", value, attributes: { instance, operation } });

describe("cacheHitByInstance", () => {
  it("computes the hit rate from the growth in the interval, not from lifetime totals", () => {
    const hits = cacheHitByInstance([op(-1, "read_requests", 1000), op(1, "read_requests", 2000), op(-1, "reads", 900), op(1, "reads", 910)], range);

    expect(hits.get("db:3306")).toBeCloseTo(99, 5);
  });

  it("treats a counter reset after a restart as a fresh start", () => {
    const hits = cacheHitByInstance([op(0, "read_requests", 5000), op(1, "read_requests", 100), op(0, "reads", 400), op(1, "reads", 10)], range);

    expect(hits.get("db:3306")).toBeCloseTo(90, 5);
  });

  it("reports nothing when no reads were requested in the interval", () => {
    expect(cacheHitByInstance([op(0, "read_requests", 10), op(1, "read_requests", 10)], range).size).toBe(0);
  });

  it("keeps servers apart and ignores other operations", () => {
    const hits = cacheHitByInstance([op(0, "read_requests", 0, "a"), op(1, "read_requests", 100, "a"), op(0, "reads", 0, "a"), op(1, "reads", 50, "a"), op(0, "write_requests", 0, "b"), op(1, "write_requests", 9, "b")], range);

    expect([...hits]).toEqual([["a", 50]]);
  });
});

describe("withCacheHit", () => {
  const instance = (name: string) => ({ name, engine: "mysql" as const, current: { cacheHitPercent: null } as never, series: [] });

  it("fills the cache hit only for the instance that has one", () => {
    const [first, second] = withCacheHit([instance("a"), instance("b")], new Map([["a", 97.5]]));

    expect(first!.current.cacheHitPercent).toBe(97.5);
    expect(second!.current.cacheHitPercent).toBeNull();
  });

  it("returns the list unchanged when there is nothing to add", () => {
    const instances = [instance("a")];
    expect(withCacheHit(instances, new Map())).toBe(instances);
  });

  it("asks only for cumulative buffer pool points, oldest first", () => {
    const search = bufferPoolSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z" });

    expect(search.filter).toContain("mysql.buffer_pool.operations");
    expect(search.filter).toContain('aggregationTemporality:"cumulative"');
    expect(search.sortBy).toEqual(["timestamp:asc"]);
  });
});

describe("summarizePostgres engines", () => {
  const bucket = (instance: string, names: string[]) => ({
    key_as_string: "t1",
    by_instance: { buckets: [{ key: instance, by_name: { buckets: names.map((key) => ({ key, average: { value: 7 }, by_state: { buckets: [{ key: "all", average: { value: 7 } }] } })) } }] },
  });

  it("reports nothing, not zero, for what a MySQL source never sends", () => {
    const [mysql] = summarizePostgres([bucket("m:3306", ["mysql.connections"])] as never);

    expect(mysql!.current).toMatchObject({ locksWaiting: null, longestTransactionSeconds: null, deadlocks: null, rollbacks: null, maxConnections: null });
  });

  it("keeps a real zero when the source does send the metric", () => {
    const [pg] = summarizePostgres([{
      key_as_string: "t",
      by_instance: { buckets: [{ key: "p:5432", by_name: { buckets: [{ key: "postgres.deadlocks", average: { value: 0 }, total: { value: 0 } }, { key: "postgres.locks.waiting", average: { value: 0 }, total: { value: 0 } }] } }] },
    }] as never);

    expect(pg!.current).toMatchObject({ deadlocks: 0, locksWaiting: 0, rollbacks: null });
  });

  it("tells MySQL and Postgres instances apart and counts MySQL connections", () => {
    const [mysql, postgres] = summarizePostgres([bucket("m:3306", ["mysql.connections"]), bucket("p:5432", ["postgres.connections"])] as never);

    expect(mysql).toMatchObject({ name: "m:3306", engine: "mysql" });
    expect(mysql!.current.connections).toBe(7);
    expect(postgres).toMatchObject({ name: "p:5432", engine: "postgres" });
  });
});
