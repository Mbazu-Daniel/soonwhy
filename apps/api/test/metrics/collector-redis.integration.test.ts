import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QUICKWIT_INDEX_CONFIG, QUICKWIT_INDEXES, QuickwitService } from "@soonwhy/shared";
import { MetricsRepository } from "../../src/modules/v1/telemetry/metrics/infrastructure/metrics.repository";
import { mapMetricToRow } from "../../../../packages/ingest/src/parse/mappers";
import { startOtlpSink } from "../../../../sdk/node/src/node/otlp-sink.test-support";
import type { OtlpSink } from "../../../../sdk/node/src/node/otlp-sink.types.test-support";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1" && process.env.RUN_COLLECTOR_TESTS === "1";
const baseUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");
const image = process.env.COLLECTOR_IMAGE ?? "otel/opentelemetry-collector-contrib:0.164.0";
const redisPort = 6398;
const suffix = randomUUID().slice(0, 8);
const redisName = `okt67-redis-${suffix}`;
const collectorName = `okt67-collector-${suffix}`;
const orgId = `it-org-${randomUUID()}`;
const projectId = `it-project-${randomUUID()}`;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" });
}

function benchmark(...args: string[]): void {
  docker("exec", redisName, "redis-benchmark", "-q", ...args);
}

function collectorConfig(sinkEndpoint: string): string {
  return `receivers:
  redis:
    endpoint: 127.0.0.1:${redisPort}
    collection_interval: 2s
    metrics:
      redis.keys.evicted: { enabled: true }
      redis.keys.expired: { enabled: true }
      redis.keyspace.hits: { enabled: true }
      redis.keyspace.misses: { enabled: true }
      redis.maxmemory: { enabled: true }
      redis.commands: { enabled: true }
exporters:
  otlphttp:
    endpoint: ${sinkEndpoint}
    tls: { insecure: true }
service:
  pipelines:
    metrics: { receivers: [redis], exporters: [otlphttp] }
`;
}

describe.skipIf(!enabled)("a real Collector redisreceiver against a real Redis, stored and read back", () => {
  const quickwit = new QuickwitService();
  const repository = new MetricsRepository(quickwit);
  let sink: OtlpSink;
  const startedAt = Date.now();

  beforeAll(async () => {
    sink = await startOtlpSink();
    docker("run", "-d", "--rm", "--name", redisName, "--network", "host", "redis:7-alpine", "redis-server", "--port", String(redisPort), "--maxmemory", "8mb", "--maxmemory-policy", "allkeys-lru");
    const directory = mkdtempSync(join(tmpdir(), "collector-"));
    const config = join(directory, "config.yaml");
    writeFileSync(config, collectorConfig(sink.endpoint.replace(/\/v1$/, "")));
    docker("run", "-d", "--rm", "--name", collectorName, "--network", "host", "-v", `${config}:/etc/otelcol/config.yaml:ro`, image, "--config", "/etc/otelcol/config.yaml");

    await new Promise((resolve) => setTimeout(resolve, 5_000));
    benchmark("-p", String(redisPort), "-n", "30000", "-d", "512", "-r", "200000", "-t", "set");
    benchmark("-p", String(redisPort), "-n", "5000", "-r", "400000", "-t", "get");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    benchmark("-p", String(redisPort), "-n", "30000", "-d", "512", "-r", "200000", "-t", "set");
    await new Promise((resolve) => setTimeout(resolve, 7_000));
  }, 120_000);

  afterAll(async () => {
    for (const name of [collectorName, redisName]) {
      try {
        docker("rm", "-f", name);
      } catch {
        // already gone
      }
    }
    await sink?.close();
    await quickwit.purgeByQuery(QUICKWIT_INDEXES.metrics, `org_id:"${orgId}"`).catch(() => undefined);
  });

  it("sends the metric names and cumulative temporality the API converts", () => {
    const points = sink.requests.filter((request) => request.signal === "metric").flatMap((request) => request.items as Array<Record<string, unknown>>);
    const evicted = points.filter((point) => point.metricName === "redis.keys.evicted");

    expect(evicted.length).toBeGreaterThanOrEqual(3);
    expect(evicted[0]).toMatchObject({ metricType: "sum", aggregationTemporality: "cumulative" });
    for (const name of ["redis.keyspace.hits", "redis.keyspace.misses", "redis.maxmemory", "redis.commands"]) {
      expect(points.some((point) => point.metricName === name), name).toBe(true);
    }
  });

  it("fills the Redis page with per-interval values, not running totals", { timeout: 60_000 }, async () => {
    const points = sink.requests.filter((request) => request.signal === "metric").flatMap((request) => request.items);
    const organization = { organizationId: orgId, projectId, captureSettings: {} } as never;
    const rows = points.map((point) => mapMetricToRow(point as never, organization));
    for (const index of Object.values(QUICKWIT_INDEXES)) await quickwit.ensureIndex(index, { ...QUICKWIT_INDEX_CONFIG });
    const response = await fetch(`${baseUrl}/api/v1/${QUICKWIT_INDEXES.metrics}/ingest?commit=force`, {
      method: "POST",
      headers: { "content-type": "application/x-ndjson" },
      body: rows.map((row) => JSON.stringify(row)).join("\n"),
    });
    expect(response.ok).toBe(true);

    const evictedValues = rows.filter((row) => row.name === "redis.evictions").map((row) => Number(row.value)).sort((left, right) => left - right);
    const growth = evictedValues[evictedValues.length - 1]! - evictedValues[0]!;
    expect(growth).toBeGreaterThan(0);

    const [instance] = await repository.queryRedis({
      orgId, projectId, from: new Date(startedAt - 60_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), interval: "1m",
    });
    const total = instance!.series.reduce((sum, point) => sum + point.evictions, 0);

    expect(instance!.series.length).toBeGreaterThan(0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(growth);
    expect(total).toBeLessThan(evictedValues.reduce((sum, value) => sum + value, 0));
    const rates = instance!.series.flatMap((point) => (point.hitRate === null ? [] : [point.hitRate]));
    expect(rates.length).toBeGreaterThan(0);
    for (const rate of rates) {
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeLessThanOrEqual(100);
    }
    expect(instance!.current.memoryMax).toBe(8 * 1024 * 1024);
  });
});
