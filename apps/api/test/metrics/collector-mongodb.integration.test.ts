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
const mongoPort = 27028;
const suffix = randomUUID().slice(0, 8);
const mongoName = `okt212-mongo-${suffix}`;
const collectorName = `okt212-collector-${suffix}`;
const orgId = `it-org-${randomUUID()}`;
const projectId = `it-project-${randomUUID()}`;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" });
}

function mongo(script: string): string {
  return docker("exec", mongoName, "mongosh", "--port", String(mongoPort), "--quiet", "--eval", script);
}

function collectorConfig(sinkEndpoint: string): string {
  return `receivers:
  mongodb:
    hosts:
      - endpoint: 127.0.0.1:${mongoPort}
    collection_interval: 2s
    tls: { insecure: true }
exporters:
  otlphttp:
    endpoint: ${sinkEndpoint}
    tls: { insecure: true }
service:
  pipelines:
    metrics: { receivers: [mongodb], exporters: [otlphttp] }
`;
}

async function waitForMongo(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      mongo("db.runCommand({ ping: 1 }).ok");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  throw new Error("mongodb did not become ready");
}

describe.skipIf(!enabled)("a real Collector mongodbreceiver against a real MongoDB, stored and read back", () => {
  const quickwit = new QuickwitService();
  const repository = new MetricsRepository(quickwit);
  let sink: OtlpSink;
  const startedAt = Date.now();
  const points = () =>
    sink.requests.filter((request) => request.signal === "metric").flatMap((request) => request.items as Array<{ metricName: string; metricType: string; aggregationTemporality: string; attributes: Record<string, unknown> }>);

  beforeAll(async () => {
    sink = await startOtlpSink();
    docker("run", "-d", "--rm", "--name", mongoName, "--network", "host", "mongo:7", "mongod", "--port", String(mongoPort));
    await waitForMongo();
    const directory = mkdtempSync(join(tmpdir(), "collector-"));
    const config = join(directory, "config.yaml");
    writeFileSync(config, collectorConfig(sink.endpoint.replace(/\/v1$/, "")));
    docker("run", "-d", "--rm", "--name", collectorName, "--network", "host", "-v", `${config}:/etc/otelcol/config.yaml:ro`, image, "--config", "/etc/otelcol/config.yaml");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    mongo('db.getSiblingDB("shop").items.insertMany(Array.from({length: 2000}, (_, i) => ({ i, v: "x".repeat(200) })))');
    for (let round = 0; round < 3; round += 1) {
      mongo('for (let n = 0; n < 200; n += 1) db.getSiblingDB("shop").items.find({ i: n }).toArray()');
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  }, 240_000);

  afterAll(async () => {
    for (const name of [collectorName, mongoName]) {
      try {
        docker("rm", "-f", name);
      } catch {
        // already gone
      }
    }
    await sink?.close();
    await quickwit.purgeByQuery(QUICKWIT_INDEXES.metrics, `org_id:"${orgId}"`).catch(() => undefined);
  });

  it("sends connection counts as gauges and cache operations as cumulative sums", () => {
    const connections = points().filter((point) => point.metricName === "mongodb.connection.count" && point.attributes.type === "current");
    const cache = points().filter((point) => point.metricName === "mongodb.cache.operations");

    expect(connections.length).toBeGreaterThan(0);
    expect(cache[0]).toMatchObject({ metricType: "sum", aggregationTemporality: "cumulative" });
  });

  it("reads back as a MongoDB server with connections, a limit, a size and a cache hit rate, and nothing invented", { timeout: 60_000 }, async () => {
    const organization = { organizationId: orgId, projectId, captureSettings: {} } as never;
    const rows = points().map((point) => mapMetricToRow(point as never, organization));
    for (const index of Object.values(QUICKWIT_INDEXES)) await quickwit.ensureIndex(index, { ...QUICKWIT_INDEX_CONFIG });
    const response = await fetch(`${baseUrl}/api/v1/${QUICKWIT_INDEXES.metrics}/ingest?commit=force`, {
      method: "POST",
      headers: { "content-type": "application/x-ndjson" },
      body: rows.map((row) => JSON.stringify(row)).join("\n"),
    });
    expect(response.ok).toBe(true);
    expect(rows.filter((row) => row.name.startsWith("mongodb") && !row.attributes.instance).map((row) => row.name)).toEqual([]);

    const instances = await repository.queryPostgres({
      orgId, projectId, from: new Date(startedAt - 60_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), interval: "1m",
    });
    expect(instances).toHaveLength(1);
    const [server] = instances;

    expect(server!.engine).toBe("mongodb");
    expect(server!.name).toContain(`:${mongoPort}`);
    expect(server!.current.connections).toBeGreaterThan(0);
    expect(server!.current.maxConnections).toBeGreaterThan(server!.current.connections);
    expect(server!.current.sizeBytes).toBeGreaterThan(100_000);
    expect(server!.current.memoryBytes).toBeGreaterThan(1_000_000);
    expect(server!.current.documents).toBeGreaterThanOrEqual(2000);
    expect(server!.current.operationsPerSecond).not.toBeNull();
    expect(server!.current.operationsPerSecond!).toBeGreaterThan(0);
    expect(server!.current).toMatchObject({ hasConnectionSplit: false, active: null, idle: null });
    expect(server!.current).toMatchObject({ locksWaiting: null, longestTransactionSeconds: null, replicationLagSeconds: null, deadlocks: null, rollbacks: null });
    expect(server!.current.cacheHitPercent).not.toBeNull();
    expect(server!.current.cacheHitPercent!).toBeGreaterThanOrEqual(0);
    expect(server!.current.cacheHitPercent!).toBeLessThanOrEqual(100);
  });
});
