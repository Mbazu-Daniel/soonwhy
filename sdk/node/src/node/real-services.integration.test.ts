import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { WebSocket, WebSocketServer } from "ws";
import { monitorQueue } from "./queues.js";
import { monitorRedis } from "./redis.js";
import { monitorWebSocketServer } from "./websockets.js";
import { monitorWorker } from "./workers.js";

const redisUrl = process.env.REDIS_TEST_URL;

interface Metric {
  name: string;
  value: number;
  attributes?: Record<string, unknown>;
}

interface Log {
  level?: string;
  attributes?: Record<string, unknown>;
}

function recorder() {
  const metrics: Metric[] = [];
  const logs: Log[] = [];
  return {
    metrics,
    logs,
    client: {
      captureMetric: (input: Metric) => void metrics.push(input),
      captureLog: (input: Log) => void logs.push(input),
    },
  };
}

function connectionOf(url: string) {
  const parsed = new URL(url);
  return { host: parsed.hostname, port: Number(parsed.port || 6379) };
}

describe.skipIf(!redisUrl)("SDK collectors against real services", () => {
  const prefix = `it-${Date.now()}`;
  let redis: Redis;

  beforeAll(async () => {
    redis = new Redis(redisUrl!);
    await redis.config("SET", "slowlog-log-slower-than", "0");
  });

  afterAll(async () => {
    await redis.config("SET", "slowlog-log-slower-than", "10000");
    await redis.quit();
  });

  it("monitorRedis emits the gauges the API reads, with real values and slowlog entries", async () => {
    const { client, metrics, logs } = recorder();
    await redis.set(`${prefix}:k`, "v");
    const monitor = monitorRedis(redis, { client, name: "cache", intervalMs: 100 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await redis.get(`${prefix}:k`);
    await redis.get(`${prefix}:missing`);
    await waitUntil(() => logs.some((log) => log.attributes?.event === "redis.slowlog") && metrics.some((metric) => metric.name === "redis.hit_rate"));
    monitor.stop();

    const byName = (name: string) => metrics.find((metric) => metric.name === name);
    expect(byName("redis.memory.used")?.value).toBeGreaterThan(0);
    expect(byName("redis.clients.connected")?.value).toBeGreaterThanOrEqual(1);
    expect(byName("redis.keys")?.value).toBeGreaterThanOrEqual(1);
    expect(byName("redis.latency")?.value).toBeGreaterThanOrEqual(0);
    expect(metrics.every((metric) => metric.attributes?.instance === "cache")).toBe(true);
    const slow = logs.find((log) => log.attributes?.event === "redis.slowlog");
    expect(slow?.attributes).toMatchObject({ instance: "cache" });
    expect(typeof slow?.attributes?.command).toBe("string");
    expect(slow?.attributes?.durationMs).toEqual(expect.any(Number));
  });

  it("monitorQueue and monitorWorker report BullMQ depth, timings and failures", async () => {
    const { client, metrics, logs } = recorder();
    const name = `${prefix}-jobs`;
    const connection = connectionOf(redisUrl!);
    const queue = new Queue(name, { connection });
    await queue.addBulk([
      { name: "ok", data: { n: 1 } },
      { name: "ok", data: { n: 2 } },
      { name: "boom", data: { n: 3 } },
    ]);

    const queueMonitor = monitorQueue(queue as never, { client, intervalMs: 100 });
    await waitUntil(() => metrics.some((metric) => metric.name === "bullmq.queue.jobs" && metric.attributes?.state === "waiting" && metric.value === 3));

    const worker = new Worker(
      name,
      async (job) => {
        if (job.name === "boom") throw new Error("exploded");
      },
      { connection },
    );
    const workerMonitor = monitorWorker(worker as never, { client });
    await waitUntil(() => metrics.filter((metric) => metric.name === "bullmq.job.duration").length === 3 && logs.length === 1);
    await waitUntil(() => metrics.some((metric) => metric.name === "bullmq.queue.jobs" && metric.attributes?.state === "completed" && metric.value === 2));

    queueMonitor.stop();
    workerMonitor.stop();
    await worker.close();
    await queue.obliterate({ force: true });
    await queue.close();

    const waits = metrics.filter((metric) => metric.name === "bullmq.job.wait");
    expect(waits).toHaveLength(3);
    expect(waits.every((metric) => metric.value >= 0 && metric.value < 10_000)).toBe(true);
    expect(metrics.filter((metric) => metric.name === "bullmq.job.duration").every((metric) => metric.value >= 0)).toBe(true);
    expect(metrics.filter((metric) => metric.name === "bullmq.job.duration" && metric.attributes?.outcome === "failed")).toHaveLength(1);
    expect(metrics.every((metric) => metric.attributes?.queue === name)).toBe(true);
    expect(logs[0]?.attributes).toMatchObject({ event: "bullmq.job.failed", queue: name, jobName: "boom", failedReason: "exploded", willRetry: false });
  });

  it("monitorWebSocketServer counts real opens, messages and abnormal closes", async () => {
    const { client, metrics } = recorder();
    const server = new WebSocketServer({ port: 0 });
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const { port } = server.address() as { port: number };
    const monitor = monitorWebSocketServer(server, { client, name: "ws1", intervalMs: 100 });

    const open = async () => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}`);
      await new Promise((resolve) => socket.once("open", resolve));
      return socket;
    };
    const clean = await open();
    const abrupt = await open();
    clean.send("a");
    clean.send("b");
    abrupt.send("c");
    await waitUntil(() => metrics.some((metric) => metric.name === "websocket.connections" && metric.value === 2));

    clean.close(1000);
    abrupt.terminate();
    await waitUntil(() => metrics.filter((metric) => metric.name === "websocket.connection.closed").length === 2);
    await waitUntil(() => metrics.filter((metric) => metric.name === "websocket.messages").reduce((sum, metric) => sum + metric.value, 0) === 3);
    monitor.stop();
    await new Promise((resolve) => server.close(resolve));

    const named = (name: string) => metrics.filter((metric) => metric.name === name);
    expect(named("websocket.connection.opened")).toHaveLength(2);
    const closes = named("websocket.connection.closed");
    expect(closes.find((metric) => metric.attributes?.code === 1000)?.attributes?.abnormal).toBe(false);
    expect(closes.find((metric) => metric.attributes?.code === 1006)?.attributes?.abnormal).toBe(true);
    expect(closes).toHaveLength(2);
    expect(metrics.every((metric) => metric.attributes?.server === "ws1")).toBe(true);
  });
});

async function waitUntil(condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
