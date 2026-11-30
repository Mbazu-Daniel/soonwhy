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
const postgresPort = 5438;
const suffix = randomUUID().slice(0, 8);
const postgresName = `okt68-postgres-${suffix}`;
const collectorName = `okt68-collector-${suffix}`;
const orgId = `it-org-${randomUUID()}`;
const projectId = `it-project-${randomUUID()}`;

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" });
}

function collectorConfig(sinkEndpoint: string): string {
  return `receivers:
  postgresql:
    endpoint: 127.0.0.1:${postgresPort}
    transport: tcp
    username: postgres
    password: test
    databases: [postgres]
    collection_interval: 2s
    tls: { insecure: true }
exporters:
  otlphttp:
    endpoint: ${sinkEndpoint}
    tls: { insecure: true }
service:
  pipelines:
    metrics: { receivers: [postgresql], exporters: [otlphttp] }
`;
}

async function waitForPostgres(): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      docker("exec", postgresName, "pg_isready", "-U", "postgres", "-p", String(postgresPort));
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  throw new Error("postgres did not become ready");
}

describe.skipIf(!enabled)("a real Collector postgresqlreceiver against a real Postgres, stored and read back", () => {
  const quickwit = new QuickwitService();
  const repository = new MetricsRepository(quickwit);
  let sink: OtlpSink;
  const startedAt = Date.now();

  beforeAll(async () => {
    sink = await startOtlpSink();
    docker("run", "-d", "--rm", "--name", postgresName, "--network", "host", "-e", "POSTGRES_PASSWORD=test", "postgres:16-alpine", "-p", String(postgresPort));
    await waitForPostgres();
    const directory = mkdtempSync(join(tmpdir(), "collector-"));
    const config = join(directory, "config.yaml");
    writeFileSync(config, collectorConfig(sink.endpoint.replace(/\/v1$/, "")));
    docker("run", "-d", "--rm", "--name", collectorName, "--network", "host", "-v", `${config}:/etc/otelcol/config.yaml:ro`, image, "--config", "/etc/otelcol/config.yaml");
    await new Promise((resolve) => setTimeout(resolve, 9_000));
  }, 120_000);

  afterAll(async () => {
    for (const name of [collectorName, postgresName]) {
      try {
        docker("rm", "-f", name);
      } catch {
        // already gone
      }
    }
    await sink?.close();
    await quickwit.purgeByQuery(QUICKWIT_INDEXES.metrics, `org_id:"${orgId}"`).catch(() => undefined);
  });

  it("sends a connection total with no state label", () => {
    const points = sink.requests.filter((request) => request.signal === "metric").flatMap((request) => request.items as Array<{ metricName: string; attributes: Record<string, unknown> }>);
    const backends = points.filter((point) => point.metricName === "postgresql.backends");

    expect(backends.length).toBeGreaterThan(0);
    expect(backends[0]!.attributes).not.toHaveProperty("state");
  });

  it("reads back as a total with no split, never as zero active and zero idle", { timeout: 60_000 }, async () => {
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
    const postgresRows = rows.filter((row) => row.name.startsWith("postgres"));
    expect(postgresRows.length).toBeGreaterThan(0);
    expect(postgresRows.filter((row) => !row.attributes.instance).map((row) => row.name)).toEqual([]);

    const instances = await repository.queryPostgres({
      orgId, projectId, from: new Date(startedAt - 60_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString(), interval: "1m",
    });
    expect(instances).toHaveLength(1);
    const [database] = instances;

    expect(database).toBeDefined();
    expect(database!.current.connections).toBeGreaterThan(0);
    expect(database!.current).toMatchObject({ hasConnectionSplit: false, active: null, idle: null, idleInTransaction: null });
    expect(database!.current.maxConnections).toBe(100);
  });
});
