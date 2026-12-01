import { describe, expect, it } from "vitest";
import { atMetricPath, metricValues, postgresValues, queueValues, redisValues } from "./alert-metric-values";

const bucket = { bucket: "t", count: 12, p50: 10, p95: 40, p99: 90, _2xx: 8, _3xx: 0, _4xx: 2, _5xx: 2 };

describe("metricValues", () => {
  it("reads zero requests when nothing arrived, so a silence rule can fire", () => {
    expect(metricValues("http.server.request.count", undefined)).toEqual({ value: 0, requestCount: 0 });
  });

  it("keeps other metrics as no data when nothing arrived", () => {
    expect(metricValues("http.server.request.duration.p95", undefined)).toEqual({});
    expect(metricValues("http.server.request.errors.rate", undefined)).toEqual({});
  });

  it("computes the usual values from the latest bucket", () => {
    expect(metricValues("http.server.request.count", bucket)).toMatchObject({ value: 12 });
    expect(metricValues("http.server.request.errors.rate", bucket)).toMatchObject({ value: 33.33333333333333 });
    expect(metricValues("http.server.request.duration.p99", bucket)).toMatchObject({ value: 90 });
    expect(metricValues("unknown.metric", bucket)).toMatchObject({ value: 40 });
  });
});

describe("hostSampleValues", () => {
  it("passes the sample count through, including zero", async () => {
    const { hostSampleValues } = await import("./alert-metric-values");
    expect(hostSampleValues(0)).toEqual({ value: 0, sampleCount: 0 });
    expect(hostSampleValues(30)).toEqual({ value: 30, sampleCount: 30 });
  });
});

describe("atMetricPath", () => {
  it("makes the fetched value reachable at the rule's metric name", () => {
    const shaped = atMetricPath("http.server.request.errors.rate", { value: 12, errorRate: 12 });
    expect(shaped).toMatchObject({ value: 12, errorRate: 12, http: { server: { request: { errors: { rate: 12 } } } } });
  });

  it("leaves no-data results empty so they still count as no data", () => {
    expect(atMetricPath("http.server.request.errors.rate", {})).toEqual({});
  });
});

describe("queueValues", () => {
  const zero = { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0 };
  const queues = [
    { name: "emails", current: { ...zero, waiting: 40, failed: 2 }, series: [] },
    { name: "reports", current: { ...zero, waiting: 5, failed: 9 }, series: [] },
  ];

  it("uses the highest waiting count across queues", () => {
    expect(queueValues("bullmq.queue.waiting", queues)).toEqual({ value: 40, queueCount: 2 });
  });

  it("uses the highest failed count across queues", () => {
    expect(queueValues("bullmq.queue.failed", queues)).toEqual({ value: 9, queueCount: 2 });
  });

  it("reads zero when no queue reported", () => {
    expect(queueValues("bullmq.queue.waiting", [])).toEqual({ value: 0, queueCount: 0 });
  });
});

describe("redisValues", () => {
  const instance = (name: string, hitRate: number | null, memoryPercent: number | null) =>
    ({ name, series: [], current: { hitRate, memoryPercent } }) as never;

  it("uses the lowest hit rate across instances", () => {
    expect(redisValues("redis.hit_rate", [instance("a", 95, null), instance("b", 40, null)])).toEqual({ value: 40, instanceCount: 2 });
  });

  it("uses the highest memory percent across instances", () => {
    expect(redisValues("redis.memory.percent", [instance("a", null, 30), instance("b", null, 88)])).toEqual({ value: 88, instanceCount: 2 });
  });

  it("is no data when nothing reported, so a missing monitor never looks like a 0% hit rate", () => {
    expect(redisValues("redis.hit_rate", [])).toEqual({});
    expect(redisValues("redis.hit_rate", [instance("a", null, null)])).toEqual({});
    expect(redisValues("redis.memory.percent", [instance("a", 90, null)])).toEqual({});
  });
});

describe("postgresValues", () => {
  const instance = (locksWaiting: number, connectionPercent: number | null) =>
    ({ name: "main", series: [], current: { locksWaiting, connectionPercent } }) as never;

  it("uses the highest waiting locks and connection share", () => {
    expect(postgresValues("postgres.locks.waiting", [instance(2, 10), instance(7, 20)])).toEqual({ value: 7, instanceCount: 2 });
    expect(postgresValues("postgres.connections.percent", [instance(2, 10), instance(7, 20)])).toEqual({ value: 20, instanceCount: 2 });
  });

  it("is no data without instances or without a max_connections reading", () => {
    expect(postgresValues("postgres.locks.waiting", [])).toEqual({});
    expect(postgresValues("postgres.connections.percent", [instance(1, null)])).toEqual({});
  });
});
