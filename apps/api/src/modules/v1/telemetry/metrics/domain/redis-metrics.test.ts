import { describe, expect, it } from "vitest";
import { redisSearch, slowCommandsSearch, summarizeRedis, toSlowCommand } from "./redis-metrics";
import type { RedisBucket } from "./redis-metrics.types";

const metric = (key: string, average: number | null, total = average) => ({ key, average: { value: average }, total: { value: total } });

const bucket = (time: string, instance: string, metrics: ReturnType<typeof metric>[]): RedisBucket => ({
  key_as_string: time,
  by_instance: { buckets: [{ key: instance, by_name: { buckets: metrics } }] },
});

describe("redisSearch", () => {
  it("filters to the redis metric names and groups by instance", () => {
    const search = redisSearch({ from: "2026-11-23T10:00:00Z", to: "2026-11-23T11:00:00Z", interval: "bogus" });
    expect(search.filter).toContain("redis.memory.used");
    expect(JSON.stringify(search.aggregations)).toContain("attributes.instance");
    expect(JSON.stringify(search.aggregations)).toContain('"fixed_interval":"5m"');
  });
});

describe("summarizeRedis", () => {
  it("takes the latest value per metric and computes memory percent", () => {
    const [instance] = summarizeRedis([
      bucket("t1", "cache", [metric("redis.memory.used", 100), metric("redis.memory.max", 400)]),
      bucket("t2", "cache", [metric("redis.memory.used", 300), metric("redis.hit_rate", 91)]),
    ]);

    expect(instance!.current).toMatchObject({ memoryUsed: 300, memoryMax: 400, memoryPercent: 75, hitRate: 91 });
    expect(instance!.series).toHaveLength(2);
  });

  it("sums evictions instead of averaging them", () => {
    const [instance] = summarizeRedis([bucket("t1", "cache", [metric("redis.evictions", 2, 12)])]);
    expect(instance!.current.evictions).toBe(12);
  });

  it("has no memory percent when maxmemory is unlimited", () => {
    const [instance] = summarizeRedis([bucket("t1", "cache", [metric("redis.memory.used", 100)])]);
    expect(instance!.current.memoryPercent).toBeNull();
  });

  it("keeps instances separate and sorted", () => {
    const names = summarizeRedis([bucket("t1", "b", []), bucket("t1", "a", [])]).map((entry) => entry.name);
    expect(names).toEqual(["a", "b"]);
  });
});

describe("slow commands", () => {
  it("caps the requested limit", () => {
    expect(slowCommandsSearch({ from: "2026-11-23T10:00:00Z", to: "2026-11-23T11:00:00Z", limit: 9999 }).maxHits).toBe(100);
  });

  it("parses attributes stored as a JSON string", () => {
    const attributes = JSON.stringify({ event: "redis.slowlog", instance: "cache", command: "KEYS", durationMs: 42 });
    expect(toSlowCommand({ timestamp: "t", attributes })).toEqual({ timestamp: "t", instance: "cache", command: "KEYS", durationMs: 42 });
  });

  it("ignores other log rows", () => {
    expect(toSlowCommand({ timestamp: "t", attributes: { event: "other" } })).toBeUndefined();
  });
});
