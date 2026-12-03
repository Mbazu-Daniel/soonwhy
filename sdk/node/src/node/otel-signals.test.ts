import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOtelSignals } from "./otel-signals.js";
import { resolveNodeOptions } from "./config.js";
import { startOtlpSink } from "./otlp-sink.test-support";
import type { OtlpSink } from "./otlp-sink.types.test-support";
import type { OtelSignals } from "./otel-signals.types.js";

type Point = { metricName: string; metricType: string; value: number | null; aggregationTemporality?: string; scopeName?: string; resource?: { scopeName?: string }; attributes: Record<string, unknown>; histogram?: { count: number; sum: number; min: number; max: number } };

describe("metrics and logs through the standard OpenTelemetry exporters", () => {
  let sink: OtlpSink;
  let signals: OtelSignals;

  beforeAll(async () => {
    sink = await startOtlpSink();
    const options = resolveNodeOptions({ apiKey: "sk_signals", endpoint: sink.endpoint, serviceName: "signals-demo", flushIntervalMs: 0, timeoutMs: 2000 });
    signals = createOtelSignals(options, { attributes: {} } as never);
  });
  afterAll(async () => {
    await signals.shutdown();
    await sink.close();
  });

  function points(name: string): Point[] {
    return sink.requests.filter((request) => request.signal === "metric").flatMap((request) => request.items as unknown as Point[]).filter((point) => point.metricName === name);
  }

  it("keeps the metric name, unit and attributes and sends gauges as gauges", async () => {
    signals.captureMetric({ name: "bullmq.queue.jobs", value: 4, unit: "jobs", attributes: { queue: "emails", state: "waiting" } });
    await signals.flush();

    const [point] = points("bullmq.queue.jobs");
    expect(point).toMatchObject({ metricType: "gauge", value: 4, attributes: { queue: "emails", state: "waiting" } });
    expect(sink.requests.find((request) => request.signal === "metric")?.authorization).toBe("Bearer sk_signals");
  });

  it("adds counter events together as delta sums so totals stay correct", async () => {
    for (let index = 0; index < 3; index += 1) signals.captureMetric({ name: "websocket.connection.opened", value: 1, kind: "counter", attributes: { server: "ws1" } });
    await signals.flush();

    const sent = points("websocket.connection.opened");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ metricType: "sum", value: 3, aggregationTemporality: "delta", attributes: { server: "ws1" } });
  });

  it("sends per-event timings as one histogram that keeps the count and sum", async () => {
    for (const value of [100, 200, 300]) signals.captureMetric({ name: "bullmq.job.duration", value, unit: "ms", kind: "histogram", attributes: { queue: "emails", outcome: "completed" } });
    await signals.flush();

    const sent = points("bullmq.job.duration");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ metricType: "histogram", aggregationTemporality: "delta", attributes: { queue: "emails", outcome: "completed" } });
    expect(sent[0]).toMatchObject({ histogram: { count: 3, sum: 600, min: 100, max: 300 } });
  });

  it("redacts sensitive attributes on metrics and logs", async () => {
    signals.captureMetric({ name: "redis.keys", value: 1, attributes: { instance: "cache", password: "hunter2" } });
    signals.captureLog({ level: "warn", message: "slow", attributes: { token: "abc", command: "GET" } });
    await signals.flush();

    expect(points("redis.keys")[0]?.attributes).toMatchObject({ instance: "cache", password: "[REDACTED]" });
    const log = sink.requests.filter((request) => request.signal === "log").flatMap((request) => request.items as Array<Record<string, unknown>>).find((item) => item.message === "slow");
    expect(log).toMatchObject({ severityText: "WARN", severityNumber: 13, attributes: { command: "GET", token: "[REDACTED]" } });
  });

  it("counts what was really sent", async () => {
    signals.captureLog({ message: "counted" });
    const result = await signals.flush();
    expect(result).toMatchObject({ sent: 1, dropped: 0 });
    expect(signals.getStats().queued).toBe(0);
  });
});

describe("default timing options", () => {
  it("starts with the default flush interval shorter than the default timeout", async () => {
    const options = resolveNodeOptions({ apiKey: "sk_defaults", endpoint: "http://127.0.0.1:1/v1", serviceName: "defaults-demo" });
    expect(options.flushIntervalMs).toBeLessThan(options.timeoutMs);

    const signals = createOtelSignals(options, { attributes: {} } as never);

    await signals.shutdown().catch(() => undefined);
  });
});
