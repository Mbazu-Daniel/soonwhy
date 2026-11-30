import { describe, expect, it } from "vitest";
import { detectRedisPressure } from "./redis-pressure.detector";
import type { RedisMetricSample } from "./redis-pressure.detector.types";

let minute = 0;
const sample = (name: string, value: number, instance = "cache"): RedisMetricSample => ({
  timestamp: new Date(Date.UTC(2026, 10, 23, 10, minute++)).toISOString(),
  service: "api",
  instance,
  name,
  value,
});

const memory = (used: number, max = 100) => [
  sample("redis.memory.max", max), sample("redis.memory.used", used), sample("redis.memory.used", used), sample("redis.memory.used", used),
];
const hitRates = (...values: number[]) => values.map((value) => sample("redis.hit_rate", value));

const latencies = (...values: number[]) => values.map((value) => sample("redis.latency", value));

describe("detectRedisPressure latency", () => {
  it("flags a sustained jump over the previous window", () => {
    expect(detectRedisPressure(latencies(40, 50, 45), latencies(5, 6, 5))[0]).toMatchObject({ kind: "latency", severity: "warning" });
  });

  it("is critical at 100ms", () => {
    expect(detectRedisPressure(latencies(150, 160, 170), latencies(5, 5, 5))[0]!.severity).toBe("critical");
  });

  it("ignores a slow Redis that has always been slow, unless it is very slow", () => {
    expect(detectRedisPressure(latencies(30, 32, 31), latencies(28, 29, 30))).toEqual([]);
    expect(detectRedisPressure(latencies(130, 130, 130), latencies(120, 120, 120))[0]!.severity).toBe("critical");
  });

  it("needs several samples and a high enough value", () => {
    expect(detectRedisPressure(latencies(90, 95), latencies(5, 5, 5))).toEqual([]);
    expect(detectRedisPressure(latencies(8, 9, 10), latencies(1, 1, 1))).toEqual([]);
  });
});

describe("detectRedisPressure", () => {
  it("flags memory near the limit", () => {
    const [candidate] = detectRedisPressure(memory(92), []);
    expect(candidate).toMatchObject({ kind: "memory", severity: "warning", serviceName: "api", instance: "cache" });
  });

  it("is critical at 97 percent", () => {
    expect(detectRedisPressure(memory(98), [])[0]!.severity).toBe("critical");
  });

  it("ignores memory when no limit is set", () => {
    expect(detectRedisPressure([sample("redis.memory.used", 99), sample("redis.memory.used", 99), sample("redis.memory.used", 99)], [])).toEqual([]);
  });

  it("needs several memory samples", () => {
    expect(detectRedisPressure([sample("redis.memory.max", 100), sample("redis.memory.used", 99)], [])).toEqual([]);
  });

  it("flags any eviction and sums them across the window", () => {
    const [candidate] = detectRedisPressure([sample("redis.evictions", 40), sample("redis.evictions", 70)], []);
    expect(candidate).toMatchObject({ kind: "evictions", observed: 110, severity: "critical" });
  });

  it("flags a hit rate that fell well below the previous window", () => {
    const [candidate] = detectRedisPressure(hitRates(55, 50, 52), hitRates(95, 94, 96));
    expect(candidate).toMatchObject({ kind: "hit_rate", severity: "warning" });
  });

  it("does not flag a hit rate that was already low", () => {
    expect(detectRedisPressure(hitRates(55, 50, 52), hitRates(58, 60, 57))).toEqual([]);
  });

  it("does not flag a hit rate without a baseline", () => {
    expect(detectRedisPressure(hitRates(30, 30, 30), [])).toEqual([]);
  });

  it("keeps instances separate", () => {
    const candidates = detectRedisPressure([...memory(95), ...memory(10).map((entry) => ({ ...entry, instance: "sessions" }))], []);
    expect(candidates.map((candidate) => candidate.instance)).toEqual(["cache"]);
  });

  it("returns nothing for a healthy instance", () => {
    expect(detectRedisPressure([...memory(40), ...hitRates(95, 96, 97)], hitRates(95, 95, 95))).toEqual([]);
  });
});
