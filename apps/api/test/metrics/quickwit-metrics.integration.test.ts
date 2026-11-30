import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUICKWIT_INDEX_CONFIG, QUICKWIT_INDEXES, QuickwitService } from "@soonwhy/shared";
import { LogsRepository } from "../../src/modules/v1/telemetry/logs/infrastructure/logs.repository";
import { TelemetryQueryService } from "../../src/common/telemetry/telemetry-query.service";
import { MetricsRepository } from "../../src/modules/v1/telemetry/metrics/infrastructure/metrics.repository";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1";
const baseUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");

const orgId = `it-org-${randomUUID()}`;
const projectId = `it-project-${randomUUID()}`;
const start = Date.parse("2026-01-10T10:00:00.000Z");
const range = { orgId, projectId, from: "2026-01-10T09:55:00.000Z", to: "2026-01-10T10:20:00.000Z", interval: "5m" };

function at(minutes: number): string {
  return new Date(start + minutes * 60_000).toISOString();
}

function tenant() {
  return { org_id: orgId, project_id: projectId };
}

async function ingestForced(index: string, documents: Record<string, unknown>[]): Promise<void> {
  const response = await fetch(`${baseUrl}/api/v1/${index}/ingest?commit=force`, {
    method: "POST",
    headers: { "content-type": "application/x-ndjson" },
    body: documents.map((document) => JSON.stringify(document)).join("\n"),
  });
  if (!response.ok) throw new Error(`ingest ${index} failed: ${response.status} ${await response.text()}`);
}

function queueGauge(minutes: number, queue: string, state: string, value: number) {
  return { ...tenant(), timestamp: at(minutes), name: "bullmq.queue.jobs", value, attributes: { queue, state } };
}

function queueTiming(minutes: number, queue: string, name: string, value: number) {
  return { ...tenant(), timestamp: at(minutes), name, value, attributes: { queue } };
}

function queueHistogram(minutes: number, queue: string, name: string, counts: number[]) {
  return {
    ...tenant(), timestamp: at(minutes), name, service: "worker", metricType: "histogram", aggregationTemporality: "delta", value: 1,
    attributes: { queue }, histogramExplicitBounds: [10, 50, 100, 500], histogramBucketCounts: counts,
  };
}

function gauge(minutes: number, name: string, value: number, attributes: Record<string, string>) {
  return { ...tenant(), timestamp: at(minutes), name, value, attributes };
}

function exemplarPoint(minutes: number, service: string, exemplars: Array<Record<string, unknown>>) {
  return { ...tenant(), timestamp: at(minutes), name: "http.server.request.duration", service, metricType: "histogram", value: 1, attributes: {}, exemplars };
}

const redisGauges = [
  gauge(1, "redis.memory.used", 400, { instance: "cache" }),
  gauge(1, "redis.memory.max", 1000, { instance: "cache" }),
  gauge(1, "redis.evictions", 3, { instance: "cache" }),
  gauge(2, "redis.evictions", 4, { instance: "cache" }),
  gauge(2, "redis.hit_rate", 0.9, { instance: "cache" }),
  gauge(7, "redis.memory.used", 500, { instance: "cache" }),
  gauge(7, "redis.clients.connected", 12, { instance: "cache" }),
];

function cumulativeSum(minutes: number, name: string, value: number) {
  return { ...tenant(), timestamp: at(minutes), name, value, metricType: "sum", aggregationTemporality: "cumulative", attributes: { instance: "collector" } };
}

const collectorRedisCounters = [
  cumulativeSum(-3, "redis.evictions", 100), cumulativeSum(1, "redis.evictions", 130), cumulativeSum(6, "redis.evictions", 135),
  cumulativeSum(-3, "redis.expired", 40), cumulativeSum(1, "redis.expired", 60),
  cumulativeSum(-3, "redis.keyspace.hits", 1000), cumulativeSum(1, "redis.keyspace.hits", 1090),
  cumulativeSum(-3, "redis.keyspace.misses", 500), cumulativeSum(1, "redis.keyspace.misses", 510),
];

const postgresGauges = [
  gauge(1, "postgres.connections", 6, { instance: "primary", state: "active" }),
  gauge(1, "postgres.connections", 14, { instance: "primary", state: "idle" }),
  gauge(1, "postgres.connections.max", 100, { instance: "primary" }),
  gauge(1, "postgres.deadlocks", 1, { instance: "primary" }),
  gauge(2, "postgres.deadlocks", 2, { instance: "primary" }),
  gauge(2, "postgres.locks.waiting", 3, { instance: "primary" }),
];

const hostGauges = [
  gauge(1, "system.cpu.utilization", 0.8, { state: "idle" }),
  gauge(2, "system.cpu.utilization", 0.6, { state: "idle" }),
  gauge(2, "system.cpu.utilization", 0.1, { state: "user" }),
  gauge(1, "system.memory.utilization", 0.5, { state: "used" }),
  gauge(1, "system.memory.utilization", 0.99, { state: "free" }),
  gauge(1, "system.filesystem.utilization", 0.25, {}),
  gauge(1, "system.network.io", 100, { direction: "receive" }),
  gauge(2, "system.network.io", 200, { direction: "receive" }),
  gauge(2, "system.network.io", 50, { direction: "transmit" }),
];

function socket(minutes: number, name: string, value: number, attributes: Record<string, unknown> = {}) {
  return { ...tenant(), timestamp: at(minutes), service: "chat", name, value, attributes: { server: "ws1", ...attributes } };
}

const websocketGauges = [
  socket(1, "websocket.connections", 7),
  socket(2, "websocket.connections", 9),
  socket(7, "websocket.connections", 4),
  socket(1, "websocket.connection.opened", 5),
  socket(2, "websocket.connection.opened", 3),
  socket(2, "websocket.connection.closed", 1, { abnormal: false }),
  socket(3, "websocket.connection.closed", 1, { abnormal: true }),
  socket(3, "websocket.connection.closed", 1, { abnormal: true }),
  socket(2, "websocket.errors", 1),
  socket(1, "websocket.messages", 10),
  socket(2, "websocket.messages", 20),
  socket(7, "websocket.messages", 5),
];

function slowCommand(minutes: number, command: string, durationMs: number) {
  return {
    ...tenant(),
    timestamp: at(minutes),
    message: "redis slowlog",
    attributes: { event: "redis.slowlog", instance: "cache", command, durationMs },
  };
}

function serverSpan(minutes: number, durationMs: number, httpStatusCode: number, statusCode = 0) {
  return {
    ...tenant(),
    timestamp: at(minutes),
    service: "checkout-api",
    traceId: randomUUID().replaceAll("-", ""),
    spanId: randomUUID().replaceAll("-", "").slice(0, 16),
    parentSpanId: "",
    spanKind: 2,
    duration: durationMs,
    httpStatusCode,
    statusCode,
  };
}

describe.skipIf(!enabled)("MetricsRepository against a real Quickwit", () => {
  const quickwit = new QuickwitService();
  const repository = new MetricsRepository(quickwit);

  beforeAll(async () => {
    for (const indexId of Object.values(QUICKWIT_INDEXES)) {
      await quickwit.ensureIndex(indexId, { ...QUICKWIT_INDEX_CONFIG });
    }

    await ingestForced(QUICKWIT_INDEXES.metrics, [
      queueGauge(1, "emails", "waiting", 10),
      queueGauge(2, "emails", "waiting", 30),
      queueGauge(2, "emails", "active", 4),
      queueGauge(7, "emails", "waiting", 5),
      queueGauge(7, "emails", "failed", 2),
      queueGauge(1, "billing", "waiting", 1),
      queueGauge(1, "payments", "waiting", 2),
      queueHistogram(1, "payments", "bullmq.job.duration", [0, 2, 6, 0, 0]),
      queueHistogram(2, "payments", "bullmq.job.duration", [0, 0, 2, 0, 0]),
      queueHistogram(1, "payments", "bullmq.job.wait", [10, 0, 0, 0, 0]),
      ...[100, 200, 300, 400, 500].map((value, index) => queueTiming(index, "emails", "bullmq.job.duration", value)),
      ...[10, 20, 30, 40, 50].map((value, index) => queueTiming(index, "emails", "bullmq.job.wait", value)),
      ...redisGauges,
      ...collectorRedisCounters,
      ...postgresGauges,
      ...hostGauges,
      ...websocketGauges,
      ...[[1, [10, 0]], [2, [20, 0]], [3, [30, 60]]].map(([minutes, counts]) => ({
        ...tenant(), timestamp: at(minutes as number), name: "cumulative.latency", service: "api", metricType: "histogram",
        aggregationTemporality: "cumulative", value: 1, attributes: { route: "/pay" },
        histogramExplicitBounds: [100], histogramBucketCounts: counts,
      })),
      exemplarPoint(1, "api", [{ traceId: "a".repeat(32), spanId: "b".repeat(16), value: 120, timestamp: at(1) }]),
      exemplarPoint(2, "api", [{ traceId: "c".repeat(32), spanId: "d".repeat(16), value: 900, timestamp: at(2) }, { traceId: "e".repeat(32), spanId: "f".repeat(16), value: 300, timestamp: at(2) }]),
      exemplarPoint(3, "worker", [{ traceId: "1".repeat(32), spanId: "2".repeat(16), value: 5000, timestamp: at(3) }]),
    ]);

    await ingestForced(QUICKWIT_INDEXES.logs, [
      slowCommand(3, "KEYS *", 250),
      slowCommand(9, "SMEMBERS big", 900),
    ]);

    await ingestForced(QUICKWIT_INDEXES.traces, [
      serverSpan(1, 100, 200),
      serverSpan(2, 200, 200),
      serverSpan(3, 300, 404),
      serverSpan(4, 400, 500, 2),
      serverSpan(7, 50, 200),
      serverSpan(8, 60, 200),
    ]);
  }, 60_000);

  afterAll(async () => {
    if (!enabled) return;
    const query = `org_id:"${orgId}"`;
    await Promise.allSettled([
      quickwit.purgeByQuery(QUICKWIT_INDEXES.metrics, query),
      quickwit.purgeByQuery(QUICKWIT_INDEXES.traces, query),
    ]);
  });

  it("reports queue depth per state from the latest bucket and the timing percentiles", async () => {
    const queues = await repository.queryQueueMetrics(range);
    const emails = queues.find((queue) => queue.name === "emails");
    const billing = queues.find((queue) => queue.name === "billing");

    expect(queues.map((queue) => queue.name)).toEqual(["billing", "emails", "payments"]);
    expect(billing?.current.waiting).toBe(1);
    expect(emails?.series).toHaveLength(2);
    expect(emails?.series[0]).toMatchObject({ waiting: 20, active: 4 });
    expect(emails?.current).toMatchObject({ waiting: 5, failed: 2, active: 0 });
    expect(emails?.timings).toMatchObject({ jobs: 5 });
    expect(emails?.timings?.durationP50).toBeCloseTo(300, -1);
    expect(emails?.timings?.durationP95).toBeGreaterThan(emails?.timings?.durationP50 ?? 0);
    expect(emails?.timings?.durationP95).toBeLessThanOrEqual(500);
    expect(emails?.timings?.waitP95).toBeLessThanOrEqual(50);
  });

  it("reads job timings from standard histogram points and does not count them as events", async () => {
    const queues = await repository.queryQueueMetrics(range);
    const payments = queues.find((queue) => queue.name === "payments");

    expect(payments?.timings?.jobs).toBe(10);
    expect(payments?.timings?.durationP50).toBeGreaterThan(50);
    expect(payments?.timings?.durationP95).toBeLessThanOrEqual(100);
    expect(payments?.timings?.waitP95).toBeLessThanOrEqual(10);
  });

  it("buckets request counts, status classes and latency percentiles", async () => {
    const buckets = await repository.queryMetrics({ ...range, service: "checkout-api" });
    const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
    const first = buckets.find((bucket) => bucket.bucket.startsWith("2026-01-10T10:00"));

    expect(total).toBe(6);
    expect(first?.count).toBe(4);
    expect(first?.p50).toBeGreaterThanOrEqual(100);
    expect(first?.p99).toBeLessThanOrEqual(400);
    expect(first?.p50).toBeLessThan(first?.p99 ?? 0);
  });

  it("summarizes redis gauges, summing counters and averaging levels", async () => {
    const [cache] = await repository.queryRedis(range);

    expect(cache?.name).toBe("cache");
    expect(cache?.current).toMatchObject({ memoryUsed: 500, memoryMax: 1000, memoryPercent: 50, clients: 12 });
    expect(cache?.series.reduce((sum, point) => sum + point.evictions, 0)).toBe(7);
    expect(cache?.series).toHaveLength(2);
  });

  it("turns cumulative Collector Redis counters into per-interval values and a hit rate", async () => {
    const instances = await repository.queryRedis(range);
    const collector = instances.find((instance) => instance.name === "collector");

    expect(collector?.series.map((point) => point.evictions)).toEqual([30, 5]);
    expect(collector?.series[0]?.hitRate).toBeCloseTo(90, 5);
    expect(collector?.current).toMatchObject({ evictions: 5, expired: 0 });
    expect(instances.find((instance) => instance.name === "cache")?.series.reduce((sum, point) => sum + point.evictions, 0)).toBe(7);
  });

  it("returns slow redis commands newest first", async () => {
    const commands = await repository.querySlowCommands({ ...range, limit: 10 });

    expect(commands.map((command) => command.command)).toEqual(["SMEMBERS big", "KEYS *"]);
    expect(commands[0]).toMatchObject({ instance: "cache", durationMs: 900 });
  });

  it("honours explicit sort directions, which Quickwit ignores in field:direction form", async () => {
    const query = `org_id:"${orgId}"`;
    const times = async (sortBy: string[]) =>
      (await quickwit.search<{ timestamp: string }>(QUICKWIT_INDEXES.logs, { query, sortBy, maxHits: 10 })).hits.map((hit) => hit.timestamp ?? hit._source?.timestamp);

    expect(await times(["timestamp:asc"])).toEqual([at(3).replace(".000Z", "Z"), at(9).replace(".000Z", "Z")]);
    expect(await times(["timestamp:desc"])).toEqual([at(9).replace(".000Z", "Z"), at(3).replace(".000Z", "Z")]);
  });

  it("derives host cpu from idle, ignores other states, and sums network bytes per direction", async () => {
    const buckets = await repository.queryHostMetrics(range);
    const first = buckets.find((bucket) => bucket.bucket.startsWith("2026-01-10T10:00"));

    expect(first?.cpu_percent).toBeCloseTo(30, 5);
    expect(first?.memory_percent).toBeCloseTo(50, 5);
    expect(first?.disk_percent).toBeCloseTo(25, 5);
    expect(first).toMatchObject({ network_in_bytes: 300, network_out_bytes: 50 });
    expect(await repository.countHostSamples(range)).toBe(3);
  });

  it("summarizes websocket totals, abnormal closes and the per-bucket series", async () => {
    const [server] = await repository.queryWebSockets(range);

    expect(server).toMatchObject({ service: "chat", server: "ws1", opened: 8, closed: 3, abnormalCloses: 2, errors: 1, messages: 35 });
    expect(server?.series.map((point) => ({ connections: point.connections, messages: point.messages }))).toEqual([
      { connections: 8, messages: 30 },
      { connections: 4, messages: 5 },
    ]);
  });

  it("returns the log lines nearest the anchor on both sides when more exist than requested", async () => {
    const logs = new LogsRepository(new TelemetryQueryService(quickwit));
    const anchorMs = start + 600 * 60_000;
    const lines = Array.from({ length: 20 }, (_, index) => ({
      ...tenant(),
      timestamp: new Date(anchorMs + (index - 10) * 60_000 + 30_000).toISOString(),
      message: `line-${index - 10}`,
      service: "ctx",
    }));
    await ingestForced(QUICKWIT_INDEXES.logs, lines);

    const context = await logs.queryContext({ orgId, projectId, field: "service", value: "ctx", anchorMs, lines: 3 });
    const rows = (rowsOf: Array<{ message?: string }>) => rowsOf.map((row) => row.message);

    expect(rows(context.after).slice(0, 3)).toEqual(["line-0", "line-1", "line-2"]);
    expect(rows(context.before).slice(0, 3)).toEqual(["line--1", "line--2", "line--3"]);
  });

  it("summarizes postgres connection states, limits and summed counters", async () => {
    const [primary] = await repository.queryPostgres(range);

    expect(primary?.name).toBe("primary");
    expect(primary?.current).toMatchObject({ active: 6, idle: 14, connections: 20, maxConnections: 100, connectionPercent: 20, locksWaiting: 3 });
    expect(primary?.current.deadlocks).toBe(3);
  });

  it("returns nothing for a tenant that has no data", async () => {
    const queues = await repository.queryQueueMetrics({ ...range, orgId: `empty-${randomUUID()}` });
    expect(queues).toEqual([]);
  });

  it("returns exemplars slowest first, each linking a trace", async () => {
    const found = await repository.queryMetricExemplars({ ...range, metricName: "http.server.request.duration", limit: 10 });

    expect(found.map((exemplar) => exemplar.value)).toEqual([5000, 900, 300, 120]);
    expect(found[0]).toMatchObject({ traceId: "1".repeat(32), spanId: "2".repeat(16), service: "worker" });
  });

  it("narrows exemplars by service and limit", async () => {
    const api = await repository.queryMetricExemplars({ ...range, metricName: "http.server.request.duration", service: "api", limit: 2 });

    expect(api.map((exemplar) => exemplar.value)).toEqual([900, 300]);
  });

  it("counts a cumulative histogram once, not once per export", async () => {
    const result = await repository.queryMetricPercentiles({ ...range, metricName: "cumulative.latency" });

    expect(result.count).toBe(80);
  });
});
