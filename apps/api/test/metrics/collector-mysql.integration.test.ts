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
const mysqlPort = 3318;
const suffix = randomUUID().slice(0, 8);
const mysqlName = `okt211-mysql-${suffix}`;
const collectorName = `okt211-collector-${suffix}`;
const orgId = `it-org-${randomUUID()}`;
const projectId = `it-project-${randomUUID()}`;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" });
}

function query(sql: string): void {
  docker("exec", mysqlName, "mysql", "-uroot", "-ptest", `-P${mysqlPort}`, "-h127.0.0.1", "-e", sql);
}

function collectorConfig(sinkEndpoint: string): string {
  return `receivers:
  mysql:
    endpoint: 127.0.0.1:${mysqlPort}
    username: root
    password: test
    collection_interval: 2s
exporters:
  otlphttp:
    endpoint: ${sinkEndpoint}
    tls: { insecure: true }
service:
  pipelines:
    metrics: { receivers: [mysql], exporters: [otlphttp] }
`;
}

async function waitForMysql(): Promise<void> {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      docker("exec", mysqlName, "mysqladmin", "-uroot", "-ptest", `-P${mysqlPort}`, "-h127.0.0.1", "ping");
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  throw new Error("mysql did not become ready");
}

describe.skipIf(!enabled)("a real Collector mysqlreceiver against a real MySQL, stored and read back", () => {
  const quickwit = new QuickwitService();
  const repository = new MetricsRepository(quickwit);
  let sink: OtlpSink;
  const startedAt = Date.now();

  beforeAll(async () => {
    sink = await startOtlpSink();
    docker("run", "-d", "--rm", "--name", mysqlName, "--network", "host", "-e", "MYSQL_ROOT_PASSWORD=test", "mysql:8.0", `--port=${mysqlPort}`, "--mysqlx=OFF");
    await waitForMysql();
    const directory = mkdtempSync(join(tmpdir(), "collector-"));
    const config = join(directory, "config.yaml");
    writeFileSync(config, collectorConfig(sink.endpoint.replace(/\/v1$/, "")));
    docker("run", "-d", "--rm", "--name", collectorName, "--network", "host", "-v", `${config}:/etc/otelcol/config.yaml:ro`, image, "--config", "/etc/otelcol/config.yaml");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    query("CREATE DATABASE IF NOT EXISTS loadtest; CREATE TABLE IF NOT EXISTS loadtest.t (id INT AUTO_INCREMENT PRIMARY KEY, v VARCHAR(200)); INSERT INTO loadtest.t (v) SELECT REPEAT('x', 100) FROM information_schema.columns LIMIT 3000;");
    for (let round = 0; round < 3; round += 1) {
      query("SELECT COUNT(*), MAX(v) FROM loadtest.t; SELECT SUM(id) FROM loadtest.t WHERE v LIKE 'x%';");
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  }, 240_000);

  afterAll(async () => {
    for (const name of [collectorName, mysqlName]) {
      try {
        docker("rm", "-f", name);
      } catch {
        // already gone
      }
    }
    await sink?.close();
    await quickwit.purgeByQuery(QUICKWIT_INDEXES.metrics, `org_id:"${orgId}"`).catch(() => undefined);
  });

  it("sends connected threads and buffer pool counters as cumulative sums", () => {
    const points = sink.requests.filter((request) => request.signal === "metric").flatMap((request) => request.items as Array<{ metricName: string; metricType: string; aggregationTemporality: string; attributes: Record<string, unknown> }>);
    const threads = points.filter((point) => point.metricName === "mysql.threads" && point.attributes.kind === "connected");
    const buffer = points.filter((point) => point.metricName === "mysql.buffer_pool.operations");

    expect(threads.length).toBeGreaterThan(0);
    expect(buffer[0]).toMatchObject({ metricType: "sum", aggregationTemporality: "cumulative" });
  });

  it("reads back as a MySQL instance with connections, a cache hit rate and no invented limit", { timeout: 60_000 }, async () => {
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
    expect(rows.filter((row) => row.name.startsWith("mysql") && !row.attributes.instance).map((row) => row.name)).toEqual([]);

    const instances = await repository.queryPostgres({
      orgId, projectId, from: new Date(startedAt - 60_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), interval: "1m",
    });
    expect(instances).toHaveLength(1);
    const [database] = instances;

    expect(database!.engine).toBe("mysql");
    expect(database!.current.connections).toBeGreaterThan(0);
    expect(database!.current.maxConnections).toBeNull();
    expect(database!.current).toMatchObject({ hasConnectionSplit: false, active: null, idle: null });
    expect(database!.current).toMatchObject({ locksWaiting: null, longestTransactionSeconds: null, deadlocks: null, rollbacks: null });
    expect(database!.current.cacheHitPercent).not.toBeNull();
    expect(database!.current.cacheHitPercent!).toBeGreaterThanOrEqual(0);
    expect(database!.current.cacheHitPercent!).toBeLessThanOrEqual(100);
  });
});
