import { afterEach, describe, expect, it, vi } from "vitest";
import { monitorRedis, parseRedisInfo, parseSlowlog } from "./redis";

afterEach(() => vi.useRealTimers());

const info = (overrides: Record<string, string | number> = {}) => {
  const values = {
    used_memory: 1000,
    maxmemory: 4000,
    mem_fragmentation_ratio: 1.2,
    connected_clients: 7,
    blocked_clients: 1,
    instantaneous_ops_per_sec: 300,
    keyspace_hits: 90,
    keyspace_misses: 10,
    evicted_keys: 0,
    expired_keys: 5,
    ...overrides,
  };
  return ["# Memory", ...Object.entries(values).map(([key, value]) => `${key}:${value}`), "# Keyspace", "db0:keys=10,expires=2,avg_ttl=0", "db1:keys=5,expires=0,avg_ttl=0", ""].join("\r\n");
};

function setup(infos: string[], slowlog?: unknown[]) {
  const captureMetric = vi.fn();
  const captureLog = vi.fn();
  const redis = {
    info: vi.fn(async () => infos.shift() ?? infos[0] ?? ""),
    ...(slowlog ? { slowlog: vi.fn(async () => slowlog) } : {}),
  };
  return { captureMetric, captureLog, redis };
}

const names = (captureMetric: ReturnType<typeof vi.fn>) => captureMetric.mock.calls.map(([metric]) => metric.name);

describe("parseRedisInfo", () => {
  it("reads memory, clients, ops and sums keys across databases", () => {
    expect(parseRedisInfo(info())).toMatchObject({ usedMemory: 1000, maxMemory: 4000, clients: 7, opsPerSecond: 300, keys: 15, hits: 90 });
  });

  it("leaves absent fields undefined", () => {
    expect(parseRedisInfo("# Server\r\nredis_version:7.0\r\n")).toMatchObject({ keys: 0, usedMemory: undefined });
  });
});

describe("parseSlowlog", () => {
  it("keeps the command name only and converts microseconds", () => {
    expect(parseSlowlog([[4, 1700000000, 25000, ["get", "user:secret-token"], "127.0.0.1:1", ""]])).toEqual([
      { id: 4, durationMs: 25, command: "GET" },
    ]);
  });

  it("ignores malformed rows", () => {
    expect(parseSlowlog("nope")).toEqual([]);
    expect(parseSlowlog([["bad"]])).toEqual([]);
  });
});

describe("monitorRedis", () => {
  it("emits gauges tagged with the instance, skipping max memory when unlimited", async () => {
    const { captureMetric, captureLog, redis } = setup([info({ maxmemory: 0 })]);
    const monitor = monitorRedis(redis, { client: { captureMetric, captureLog }, name: "cache" });
    await vi.waitFor(() => expect(captureMetric).toHaveBeenCalled());
    monitor.stop();

    expect(names(captureMetric)).toContain("redis.memory.used");
    expect(names(captureMetric)).not.toContain("redis.memory.max");
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "redis.keys", value: 15, attributes: { instance: "cache" } }));
  });

  it("derives hit rate and evictions from counter deltas on the second poll", async () => {
    vi.useFakeTimers();
    const { captureMetric, captureLog, redis } = setup([info(), info({ keyspace_hits: 150, keyspace_misses: 50, evicted_keys: 8 })]);
    const monitor = monitorRedis(redis, { client: { captureMetric, captureLog }, intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(1100);
    monitor.stop();

    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "redis.hit_rate", value: 60 }));
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "redis.evictions", value: 8 }));
  });

  it("does not report a hit rate on the first poll", async () => {
    const { captureMetric, captureLog, redis } = setup([info()]);
    const monitor = monitorRedis(redis, { client: { captureMetric, captureLog } });
    await vi.waitFor(() => expect(captureMetric).toHaveBeenCalled());
    monitor.stop();

    expect(names(captureMetric)).not.toContain("redis.hit_rate");
  });

  it("logs only slowlog entries that appear after the first poll", async () => {
    vi.useFakeTimers();
    const old = [1, 1700000000, 20000, ["KEYS", "*"], "", ""];
    const fresh = [2, 1700000100, 30000, ["SMEMBERS", "big-set"], "", ""];
    const { captureMetric, captureLog, redis } = setup([info()]);
    const slowlog = vi.fn().mockResolvedValueOnce([old]).mockResolvedValue([fresh, old]);
    const monitor = monitorRedis({ ...redis, slowlog }, { client: { captureMetric, captureLog }, intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(1100);
    monitor.stop();

    expect(captureLog).toHaveBeenCalledTimes(1);
    expect(captureLog).toHaveBeenCalledWith(expect.objectContaining({
      attributes: expect.objectContaining({ event: "redis.slowlog", command: "SMEMBERS", durationMs: 30 }),
    }));
    expect(JSON.stringify(captureLog.mock.calls)).not.toContain("big-set");
  });

  it("times a PING and reports it in milliseconds when the client supports it", async () => {
    const { captureMetric, captureLog, redis } = setup([info()]);
    const ping = vi.fn().mockResolvedValue("PONG");
    const monitor = monitorRedis({ ...redis, ping }, { client: { captureMetric, captureLog } });
    await vi.waitFor(() => expect(names(captureMetric)).toContain("redis.latency"));
    monitor.stop();

    expect(ping).toHaveBeenCalledTimes(1);
    expect(captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "redis.latency", unit: "ms", attributes: { instance: "redis" } }));
  });

  it("skips latency when the client has no ping", async () => {
    const { captureMetric, captureLog, redis } = setup([info()]);
    const monitor = monitorRedis(redis, { client: { captureMetric, captureLog } });
    await vi.waitFor(() => expect(captureMetric).toHaveBeenCalled());
    monitor.stop();

    expect(names(captureMetric)).not.toContain("redis.latency");
  });

  it("reports failures without throwing", async () => {
    const onError = vi.fn();
    const redis = { info: vi.fn().mockRejectedValue(new Error("down")) };
    const monitor = monitorRedis(redis, { client: { captureMetric: vi.fn(), captureLog: vi.fn() }, onError });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    monitor.stop();
  });
});
