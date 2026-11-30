import { randomUUID } from "node:crypto";
import { NotFoundException } from "@nestjs/common";
import { beforeAll, describe, expect, it } from "vitest";
import { fingerprintQuery, normalizeQueryText, QUICKWIT_INDEX_CONFIG, QUICKWIT_INDEXES, QuickwitService } from "@soonwhy/shared";
import { DatabaseQueriesService } from "../src/modules/v1/telemetry/database-queries/application/database-queries.service";
import { DatabaseQueriesRepository } from "../src/modules/v1/telemetry/database-queries/infrastructure/database-queries.repository";

const enabled = process.env.RUN_QUICKWIT_TESTS === "1";
const baseUrl = (process.env.QUICKWIT_URL ?? "http://localhost:7280").replace(/\/$/, "");
const orgId = `dq-org-${randomUUID()}`;
const projectId = `dq-project-${randomUUID()}`;
const otherOrg = `dq-other-org-${randomUUID()}`;
const otherProject = `dq-other-project-${randomUUID()}`;
const now = Date.now();
const MINUTE = 60_000;

type SpanInput = { org?: string; project?: string; at: number; duration: number; sql: string; system?: string; service?: string; trace?: string; status?: number };

function row(input: SpanInput) {
  const system = input.system ?? "postgresql";
  return {
    org_id: input.org ?? orgId,
    project_id: input.project ?? projectId,
    timestamp: new Date(input.at).toISOString(),
    service: input.service ?? "api",
    traceId: input.trace ?? randomUUID().replaceAll("-", ""),
    spanId: randomUUID().replaceAll("-", "").slice(0, 16),
    parentSpanId: "",
    name: "query",
    duration: input.duration,
    spanKind: 3,
    statusCode: input.status ?? 0,
    dependencyType: "database",
    dbSystemName: system,
    dbQueryText: input.sql,
    dbQueryFingerprint: fingerprintQuery(input.sql, system),
    dbQueryShape: normalizeQueryText(input.sql),
  };
}

async function ingest(documents: Record<string, unknown>[]): Promise<void> {
  const response = await fetch(`${baseUrl}/api/v1/${QUICKWIT_INDEXES.traces}/ingest?commit=force`, {
    method: "POST",
    headers: { "content-type": "application/x-ndjson" },
    body: documents.map((document) => JSON.stringify(document)).join("\n"),
  });
  if (!response.ok) throw new Error(`ingest failed: ${response.status}`);
}

const window = { from: new Date(now - 60 * MINUTE).toISOString(), to: new Date(now + MINUTE).toISOString() };
const FREQUENT = (id: number) => `SELECT * FROM items WHERE order_id = ${id}`;
const SLOW = "SELECT * FROM reports WHERE year = 2026";

describe.skipIf(!enabled)("top database queries against a real Quickwit", () => {
  const service = new DatabaseQueriesService(new DatabaseQueriesRepository(new QuickwitService()));
  const quickwit = new QuickwitService();
  const slowTrace = "aaaa".repeat(8);
  const input = { projectId, ...window, sort: "total" as const, limit: 25 };

  beforeAll(async () => {
    await quickwit.ensureIndex(QUICKWIT_INDEXES.traces, { ...QUICKWIT_INDEX_CONFIG });
    const frequent = Array.from({ length: 60 }, (_, i) => row({ at: now - 30 * MINUTE + i * 1000, duration: 3, sql: FREQUENT(i), service: i % 4 === 0 ? "worker" : "api", status: i === 5 ? 2 : 0 }));
    const inList = Array.from({ length: 5 }, (_, i) => row({ at: now - 20 * MINUTE + i * 1000, duration: 2, sql: `select * from items where order_id in (${Array.from({ length: i + 1 }, (_, n) => n).join(",")}) -- request ${i}` }));
    const slow = [row({ at: now - 10 * MINUTE, duration: 120, sql: SLOW, trace: slowTrace })];
    const quotedA = Array.from({ length: 6 }, (_, i) => row({ at: now - 15 * MINUTE + i, duration: 1, sql: `select "id" from "users" where "id" = $1` }));
    const quotedB = Array.from({ length: 6 }, (_, i) => row({ at: now - 14 * MINUTE + i, duration: 1, sql: `select "id" from "orders" where "id" = $1` }));
    const mysql = [row({ at: now - 12 * MINUTE, duration: 9, sql: "SELECT 1 FROM dual", system: "mysql", service: "legacy" })];
    const previous = Array.from({ length: 30 }, (_, i) => row({ at: now - 90 * MINUTE + i * 1000, duration: 3, sql: FREQUENT(i) }));
    const notDatabase = [{ ...row({ at: now - 5 * MINUTE, duration: 5000, sql: "SELECT hidden" }), dependencyType: "http" }];
    const foreign = [row({ org: otherOrg, project: otherProject, at: now - 5 * MINUTE, duration: 99999, sql: "SELECT secret FROM other_tenant" }), row({ project: otherProject, at: now - 5 * MINUTE, duration: 99999, sql: "SELECT secret FROM other_project" })];
    await ingest([...frequent, ...inList, ...slow, ...quotedA, ...quotedB, ...mysql, ...previous, ...notDatabase, ...foreign]);
  }, 60_000);

  it("ranks a fast query that runs very often above a slow query that runs once", async () => {
    const result = await service.getQueries(orgId, input, new Date(now));
    const order = result.rows.map((entry) => entry.shape);
    const items = result.rows.find((entry) => entry.shape.includes("from items where order_id = ?"))!;
    const reports = result.rows.find((entry) => entry.shape.includes("from reports"))!;

    expect(items.totalMs).toBe(180);
    expect(reports.totalMs).toBe(120);
    expect(reports.calls).toBe(1);
    expect(order.indexOf(items.shape)).toBeLessThan(order.indexOf(reports.shape));
    expect((await service.getQueries(orgId, { ...input, sort: "calls" }, new Date(now))).rows[0]!.shape).toContain("from items where order_id = ?");
  });

  it("groups one query with different values, list lengths and comments into one row", async () => {
    const result = await service.getQueries(orgId, input, new Date(now));
    const lists = result.rows.filter((entry) => entry.shape.includes("order_id in"));

    expect(lists).toHaveLength(1);
    expect(lists[0]!.calls).toBe(5);
    expect(result.rows.filter((entry) => entry.shape.includes("order_id = ?"))).toHaveLength(1);
  });

  it("keeps different tables apart even when every name is quoted", async () => {
    const result = await service.getQueries(orgId, input, new Date(now));

    expect(result.rows.filter((entry) => entry.shape.includes('"id"') || entry.shape.includes("from users") || entry.shape.includes("from orders")).map((entry) => entry.calls)).toEqual([6, 6]);
  });

  it("gives shares of the whole database time that add up to one", async () => {
    const result = await service.getQueries(orgId, { ...input, limit: 100 }, new Date(now));

    expect(result.totalMs).toBe(180 + 10 + 120 + 6 + 6 + 9);
    expect(result.shownShare).toBeCloseTo(1, 6);
    expect(result.queryCount).toBe(result.rows.length);
  });

  it("shows only the share of what is listed when the list is cut short", async () => {
    const result = await service.getQueries(orgId, { ...input, limit: 1 }, new Date(now));

    expect(result.rows).toHaveLength(1);
    expect(result.shownShare).toBeCloseTo(result.rows[0]!.totalMs / result.totalMs, 6);
    expect(result.shownShare).toBeLessThan(1);
  });

  it("never shows another organization's or another project's queries, nor non-database spans", async () => {
    const result = await service.getQueries(orgId, { ...input, limit: 100 }, new Date(now));
    const text = JSON.stringify(result);

    expect(text).not.toContain("secret");
    expect(text).not.toContain("hidden");
  });

  it("reports the change against the previous period and marks new queries", async () => {
    const result = await service.getQueries(orgId, input, new Date(now));
    const items = result.rows.find((entry) => entry.shape.includes("from items where order_id = ?"))!;
    const reports = result.rows.find((entry) => entry.shape.includes("from reports"))!;

    expect(items.isNew).toBe(false);
    expect(items.change.calls).toBe(100);
    expect(reports.isNew).toBe(true);
    expect(reports.change.totalMs).toBeNull();
  });

  it("reports calls, errors, percentiles and callers", async () => {
    const items = (await service.getQueries(orgId, input, new Date(now))).rows.find((entry) => entry.shape.includes("from items where order_id = ?"))!;

    expect(items).toMatchObject({ calls: 60, errors: 1, system: "postgresql", averageMs: 3, slowestMs: 3 });
    expect(items.errorRate).toBeCloseTo(1 / 60, 6);
    expect(items.p95Ms).toBeGreaterThan(0);
    expect(items.services.sort()).toEqual(["api", "worker"]);
  });

  it("filters by database, by service and by search text", async () => {
    const mysql = await service.getQueries(orgId, { ...input, system: "mysql" }, new Date(now));
    const worker = await service.getQueries(orgId, { ...input, service: "worker" }, new Date(now));
    const search = await service.getQueries(orgId, { ...input, search: "REPORTS" }, new Date(now));

    expect(mysql.rows.map((entry) => entry.system)).toEqual(["mysql"]);
    expect(worker.rows).toHaveLength(1);
    expect(worker.rows[0]!.calls).toBe(15);
    expect(search.rows.map((entry) => entry.shape)).toEqual([expect.stringContaining("from reports")]);
  });

  it("sorts by slowest call and by p95", async () => {
    const slowest = await service.getQueries(orgId, { ...input, sort: "slowest" }, new Date(now));
    const p95 = await service.getQueries(orgId, { ...input, sort: "p95" }, new Date(now));

    expect(slowest.rows[0]!.shape).toContain("from reports");
    expect(p95.rows[0]!.shape).toContain("from reports");
  });

  it("gives the detail of one query: callers, series and the slowest traces", async () => {
    const list = await service.getQueries(orgId, input, new Date(now));
    const reports = list.rows.find((entry) => entry.shape.includes("from reports"))!;
    const detail = await service.getQueryDetail(orgId, reports.fingerprint, { projectId, ...window }, new Date(now));

    expect(detail.query).toMatchObject({ calls: 1, totalMs: 120, slowestMs: 120 });
    expect(detail.slowestTraces[0]).toEqual({ traceId: slowTrace, durationMs: 120 });
    expect(detail.callers).toEqual([expect.objectContaining({ service: "api", calls: 1, totalMs: 120 })]);
    expect(detail.sampleText).toContain("FROM reports");
    expect(detail.series.reduce((sum, point) => sum + point.calls, 0)).toBe(1);
    expect(detail.series.reduce((sum, point) => sum + point.totalMs, 0)).toBe(120);
  });

  it("splits one query's callers by service", async () => {
    const list = await service.getQueries(orgId, input, new Date(now));
    const items = list.rows.find((entry) => entry.shape.includes("from items where order_id = ?"))!;
    const detail = await service.getQueryDetail(orgId, items.fingerprint, { projectId, ...window }, new Date(now));

    expect(detail.callers.map((caller) => [caller.service, caller.calls]).sort()).toEqual([["api", 45], ["worker", 15]]);
    expect(detail.callers.find((caller) => caller.service === "api")!.errors).toBe(1);
  });

  it("does not show the detail of a query that belongs to another organization", async () => {
    const stolen = fingerprintQuery("SELECT secret FROM other_tenant", "postgresql");

    await expect(service.getQueryDetail(orgId, stolen, { projectId, ...window }, new Date(now))).rejects.toBeInstanceOf(NotFoundException);
  });

  it("gives an empty result, not an error, for a window with no data", async () => {
    const empty = await service.getQueries(orgId, { ...input, from: new Date(now - 400 * 24 * 60 * MINUTE).toISOString(), to: new Date(now - 399 * 24 * 60 * MINUTE).toISOString() }, new Date(now));

    expect(empty).toMatchObject({ rows: [], totalCalls: 0, totalMs: 0, queryCount: 0, shownShare: 0 });
  });
});
