import { trace } from "@opentelemetry/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { initNode, shutdown } from "./client.js";
import { startOtlpSink } from "./otlp-sink.test-support";
import type { OtlpSink } from "./otlp-sink.types.test-support";

function loggedRecords(sink: OtlpSink): Array<{ traceId?: string; spanId?: string; message: string }> {
  return sink.requests.filter((request) => request.signal === "log").flatMap((request) => request.items as Array<{ traceId?: string; spanId?: string; message: string }>);
}

describe("trace correlation", () => {
  let sink: OtlpSink;
  beforeAll(async () => {
    sink = await startOtlpSink();
  });
  afterAll(async () => {
    await shutdown().catch(() => undefined);
    await sink.close();
  });

  it("links captured errors and logs to the active span, and keeps explicit ids", async () => {
    const client = initNode({
      apiKey: "sk_test_trace",
      endpoint: sink.endpoint,
      serviceName: "trace-example",
      flushIntervalMs: 0,
      timeoutMs: 2000,
      registerShutdownHandlers: false,
      captureUncaughtErrors: false,
      instrumentations: { http: false, express: false, nestjs: false, postgres: false, redis: false, ioredis: false },
    });

    const explicit = "a".repeat(32);
    let expected = { traceId: "", spanId: "" };
    trace.getTracer("test").startActiveSpan("request", (span) => {
      expected = { traceId: span.spanContext().traceId, spanId: span.spanContext().spanId };
      client.captureError({ error: new Error("in-span") });
      client.captureLog({ message: "log-in-span" });
      client.captureLog({ message: "explicit", traceId: explicit });
      span.end();
    });
    client.captureError({ error: new Error("outside") });
    await client.flush();

    const byMessage = new Map(loggedRecords(sink).map((record) => [record.message, record]));
    expect(expected.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(expected.traceId).not.toBe("0".repeat(32));
    expect(byMessage.get("in-span")).toMatchObject(expected);
    expect(byMessage.get("log-in-span")).toMatchObject(expected);
    expect(byMessage.get("explicit")?.traceId).toBe(explicit);
    expect(byMessage.get("outside")?.traceId).toBeFalsy();
  }, 30_000);
});
