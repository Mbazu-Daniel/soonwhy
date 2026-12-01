import { describe, expect, it } from "vitest";
import { counterDeltas, cumulativeCounterSearch, withCounterDeltas } from "./redis-counters";
import { redisSearch } from "./redis-metrics";
import type { CounterSource } from "./redis-counters.types";

const range = { from: "2026-11-28T10:00:00Z", interval: "5m" };
const at = (minutes: number) => new Date(Date.parse("2026-11-28T10:00:00Z") + minutes * 60_000).toISOString();
const point = (minutes: number, name: string, value: number, instance = "cache"): CounterSource => ({ timestamp: at(minutes), name, value, attributes: { instance } });

describe("counterDeltas", () => {
  it("turns cumulative exports into the growth in each interval", () => {
    const deltas = counterDeltas([point(-1, "redis.evictions", 100), point(1, "redis.evictions", 130), point(6, "redis.evictions", 135)], range);

    expect(deltas.map((delta) => [delta.bucket, delta.evictions])).toEqual([[Date.parse(at(0)), 30], [Date.parse(at(5)), 5]]);
  });

  it("uses the export before the window as the starting point and never counts it itself", () => {
    const deltas = counterDeltas([point(-2, "redis.expired", 500), point(1, "redis.expired", 510)], range);

    expect(deltas).toHaveLength(1);
    expect(deltas[0]!.expired).toBe(10);
  });

  it("treats a counter reset after a Redis restart as a fresh start", () => {
    const deltas = counterDeltas([point(0, "redis.evictions", 900), point(1, "redis.evictions", 12)], range);

    expect(deltas[0]!.evictions).toBe(12);
  });

  it("keeps instances and attribute series apart and reads attributes stored as text", () => {
    const deltas = counterDeltas([
      point(0, "redis.evictions", 1, "a"), point(1, "redis.evictions", 4, "a"),
      point(0, "redis.evictions", 10, "b"), point(1, "redis.evictions", 11, "b"),
      { timestamp: at(0), name: "redis.expired", value: 0, attributes: JSON.stringify({ instance: "c" }) },
      { timestamp: at(1), name: "redis.expired", value: 7, attributes: JSON.stringify({ instance: "c" }) },
    ], range);

    expect(Object.fromEntries(deltas.map((delta) => [delta.instance, delta.evictions || delta.expired]))).toEqual({ a: 3, b: 1, c: 7 });
  });

  it("ignores points that are not numbers", () => {
    expect(counterDeltas([point(0, "redis.evictions", Number.NaN), { name: "redis.evictions", value: 1 }], range)).toEqual([]);
  });
});

describe("withCounterDeltas", () => {
  it("computes the hit rate from hits and misses in the interval, not from the running totals", () => {
    const deltas = counterDeltas([
      point(0, "redis.keyspace.hits", 1000), point(1, "redis.keyspace.hits", 1090),
      point(0, "redis.keyspace.misses", 1000), point(1, "redis.keyspace.misses", 1010),
    ], range);
    const [cache] = withCounterDeltas([], deltas);

    expect(cache!.current.hitRate).toBeCloseTo(90, 5);
    expect(cache!.series[0]!.hitRate).toBeCloseTo(90, 5);
  });

  it("adds evictions and expired keys to the current values and series", () => {
    const deltas = counterDeltas([point(0, "redis.evictions", 5), point(1, "redis.evictions", 15), point(0, "redis.expired", 0), point(1, "redis.expired", 20)], range);
    const [cache] = withCounterDeltas([], deltas);

    expect(cache!.current).toMatchObject({ evictions: 10, expired: 20 });
    expect(cache!.series[0]).toMatchObject({ evictions: 10 });
  });

  it("returns the list unchanged when there are no counters", () => {
    const instances = [{ name: "cache", current: {} as never, series: [] }];
    expect(withCounterDeltas(instances, [])).toBe(instances);
  });
});

describe("queries", () => {
  it("keeps cumulative points out of the plain sum and asks for them separately", () => {
    const plain = redisSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z", interval: "5m" });
    const cumulative = cumulativeCounterSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z" });

    expect(plain.filter).toContain('NOT aggregationTemporality:"cumulative"');
    expect(cumulative.filter).toContain('AND aggregationTemporality:"cumulative"');
    expect(cumulative.sortBy).toEqual(["timestamp:asc"]);
    expect(cumulative.startTimestamp).toBeLessThan(Math.floor(Date.parse("2026-11-28T10:00:00Z") / 1000));
  });
});
