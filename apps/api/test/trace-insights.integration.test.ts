import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { QUICKWIT_INDEX_CONFIG, QUICKWIT_INDEXES, QuickwitService } from "@soonwhy/shared";
import { TelemetryQueryService } from "../src/common/telemetry/telemetry-query.service";
import { TracesService } from "../src/modules/v1/telemetry/traces/application/traces.service";
import { TracesRepository } from "../src/modules/v1/telemetry/traces/infrastructure/traces.repository";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1";
const baseUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");
const orgId = `it-org-${randomUUID()}`;
const projectId = `it-project-${randomUUID()}`;
const traceId = randomUUID().replaceAll("-", "");
const nPlusOneTraceId = randomUUID().replaceAll("-", "");
const start = Date.now() - 60_000;

function span(id: string, parent: string, name: string, offsetMs: number, duration: number, attributes: Record<string, unknown> = {}, trace = traceId, kind = 1) {
  return {
    org_id: orgId, project_id: projectId, traceId: trace, spanId: id, parentSpanId: parent, name, service: "checkout-api",
    timestamp: new Date(start + offsetMs).toISOString(), duration, spanKind: kind, statusCode: 0, attributes,
  };
}

describe.skipIf(!enabled)("trace insights on stored spans, against a real Quickwit", () => {
  const quickwit = new QuickwitService();
  const service = new TracesService(new TracesRepository(new TelemetryQueryService(quickwit)));

  beforeAll(async () => {
    for (const index of Object.values(QUICKWIT_INDEXES)) await quickwit.ensureIndex(index, { ...QUICKWIT_INDEX_CONFIG });
    const docs = [
      span("root", "", "GET /checkout", 0, 1000, { "http.url": "https://shop.example.com/checkout" }, traceId, 2),
      span("q", "root", "SELECT orders", 100, 300, { "db.system": "postgresql", "db.statement": "SELECT 1" }, traceId, 3),
      span("p", "root", "POST stripe", 450, 400, { "url.full": "https://api.stripe.com/v1/charges" }, traceId, 3),
      span("nr", "", "GET /orders", 0, 400, {}, nPlusOneTraceId),
      ...[0, 1, 2, 3, 4, 5].map((index) => span(`n${index}`, "nr", `query ${index}`, 10 + index * 30, 20, { "db.system": "postgresql", "db.statement": `SELECT * FROM items WHERE order_id = ${index}` }, nPlusOneTraceId)),
    ];
    const response = await fetch(`${baseUrl}/api/v1/${QUICKWIT_INDEXES.traces}/ingest?commit=force`, {
      method: "POST",
      headers: { "content-type": "application/x-ndjson" },
      body: docs.map((doc) => JSON.stringify(doc)).join("\n"),
    });
    if (!response.ok) throw new Error(`ingest failed: ${response.status}`);
  }, 60_000);

  it("finds the serial database and dependency calls on the critical path and splits the time", async () => {
    const { insights } = await service.getTrace(orgId, projectId, traceId);

    expect(insights.criticalPath.map((step) => step.name)).toEqual(["GET /checkout", "SELECT orders", "POST stripe"]);
    expect(insights.contributions).toMatchObject({ databaseMs: 300, dependencyMs: 400, applicationMs: 300 });
  });

  it("reports one statement run six times with different values and span names as an N+1 with its parent", async () => {
    const { insights } = await service.getTrace(orgId, projectId, nPlusOneTraceId);
    const found = insights.findings.filter((finding) => finding.kind === "n_plus_one");

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ count: 6, parentSpanId: "nr", impactMs: 120 });
    expect(insights.findings.filter((finding) => finding.kind === "repeated_calls")).toEqual([]);
  });
});
