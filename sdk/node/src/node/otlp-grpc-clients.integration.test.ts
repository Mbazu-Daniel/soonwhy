import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-grpc";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-grpc";
import { BasicTracerProvider, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { MeterProvider, PeriodicExportingMetricReader, AggregationTemporality } from "@opentelemetry/sdk-metrics";
import { LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { OtlpGrpcServer } from "../../../../packages/ingest/src/grpc/otlp-grpc.server";

const key = { projectId: "p1", organizationId: "o1", scopes: ["ingest"], captureSettings: {} };

interface Published {
  subject: string;
  batch: { signal: string; items: Array<Record<string, unknown>> };
}

describe("real OpenTelemetry gRPC exporters against the receiver", () => {
  const published: Published[] = [];
  let server: OtlpGrpcServer;
  let url = "";
  const resource = resourceFromAttributes({ "service.name": "grpc-demo", "service.version": "9.9.9", "deployment.environment": "test" });

  beforeAll(async () => {
    process.env.OTEL_EXPORTER_OTLP_HEADERS = "authorization=Bearer good";
    const stats = { beginRequest: vi.fn(), endRequest: vi.fn(), recordAccepted: vi.fn(), recordRejected: vi.fn(), recordLatency: vi.fn(), recordError: vi.fn(), recordPublished: vi.fn() };
    server = new OtlpGrpcServer(
      { authenticate: async (authorization?: string) => (authorization === "Bearer good" ? { ok: true, key } : { ok: false, reason: "invalid", message: "Invalid or expired API key" }) } as never,
      { checkRateLimit: async () => true } as never,
      { publishWithAck: async (subject: string, data: Uint8Array) => (published.push({ subject, batch: JSON.parse(new TextDecoder().decode(data)) }), true) } as never,
      stats as never,
      { tryAcquire: () => true, release: () => undefined } as never,
    );
    url = `http://127.0.0.1:${await server.start(0)}`;
  });

  afterAll(async () => {
    delete process.env.OTEL_EXPORTER_OTLP_HEADERS;
    await server.onApplicationShutdown();
  });

  it("receives spans from the standard trace exporter", async () => {
    const provider = new BasicTracerProvider({ resource, spanProcessors: [new SimpleSpanProcessor(new OTLPTraceExporter({ url }))] });
    const span = provider.getTracer("demo").startSpan("GET /orders", { attributes: { "http.request.method": "GET" } });
    span.end();
    await provider.forceFlush();
    await vi.waitFor(() => expect(published.some((entry) => entry.batch.signal === "trace")).toBe(true), { timeout: 10_000 });
    await provider.shutdown();

    const item = published.find((entry) => entry.batch.signal === "trace")!.batch.items[0]!;
    expect(published.find((entry) => entry.batch.signal === "trace")!.subject).toBe("ingest.p1.trace");
    expect(JSON.stringify(item)).toContain("GET /orders");
    expect(JSON.stringify(item)).toContain("grpc-demo");
  });

  it("receives gauges and histograms from the standard metrics exporter", async () => {
    const exporter = new OTLPMetricExporter({ url, temporalityPreference: AggregationTemporality.CUMULATIVE });
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 });
    const provider = new MeterProvider({ resource, readers: [reader] });
    const meter = provider.getMeter("demo");
    meter.createHistogram("demo.latency", { unit: "ms" }).record(120, { route: "/pay" });
    meter.createUpDownCounter("demo.queue.depth").add(7, { queue: "emails" });
    await reader.forceFlush();
    await vi.waitFor(() => expect(published.some((entry) => entry.batch.signal === "metric")).toBe(true), { timeout: 10_000 });
    await provider.shutdown();

    const items = published.filter((entry) => entry.batch.signal === "metric").flatMap((entry) => entry.batch.items);
    const names = items.map((item) => item.metricName);
    expect(names).toEqual(expect.arrayContaining(["demo.latency", "demo.queue.depth"]));
    expect(items.find((item) => item.metricName === "demo.latency")?.metricType).toBe("histogram");
  });

  it("receives log records from the standard logs exporter", async () => {
    const provider = new LoggerProvider({ resource, processors: [new SimpleLogRecordProcessor({ exporter: new OTLPLogExporter({ url }) })] });
    provider.getLogger("demo").emit({ body: "payment failed over grpc", severityText: "ERROR", severityNumber: 17 });
    await provider.forceFlush();
    await vi.waitFor(() => expect(published.some((entry) => entry.batch.signal === "log")).toBe(true), { timeout: 10_000 });
    await provider.shutdown();

    const items = published.filter((entry) => entry.batch.signal === "log").flatMap((entry) => entry.batch.items);
    expect(JSON.stringify(items)).toContain("payment failed over grpc");
  });
});
