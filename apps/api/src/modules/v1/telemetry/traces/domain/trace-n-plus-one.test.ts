import { describe, expect, it } from "vitest";
import { analyzeTraceInsights } from "./trace-insights";
import type { InsightSpan } from "./trace-insights.types";

const T0 = Date.parse("2026-11-20T10:00:00Z");
function span(spanId: string, parentSpanId: string, name: string, offset: number, duration: number, extra: Partial<InsightSpan> = {}): InsightSpan {
  return { spanId, parentSpanId, name, service: "api", duration, timestamp: new Date(T0 + offset).toISOString(), ...extra } as InsightSpan;
}
const query = (id: string, parent: string, offset: number, statement: string, duration = 5, name = "pg.query") =>
  span(id, parent, name, offset, duration, { attributes: { "db.system": "postgresql", "db.statement": statement } });
const nPlusOne = (spans: InsightSpan[]) => analyzeTraceInsights(spans).findings.filter((finding) => finding.kind === "n_plus_one");
const serial = (count: number, parent = "h", statement = (i: number) => `SELECT * FROM items WHERE order_id = ${i}`, step = 10) =>
  Array.from({ length: count }, (_, i) => query(`q${i}`, parent, 20 + i * step, statement(i)));

describe("N+1 queries", () => {
  it("reports 20 serial copies of one statement with the count, total time and parent", () => {
    const spans = [span("r", "", "GET /orders", 0, 400), span("h", "r", "list orders", 5, 380), ...serial(20)];
    const [finding] = nPlusOne(spans);

    expect(finding).toBeDefined();
    expect(finding!.count).toBe(20);
    expect(finding!.impactMs).toBe(100);
    expect(finding!.parentSpanId).toBe("h");
    expect(finding!.spanIds).toHaveLength(20);
    expect(finding!.detail).toContain("list orders");
  });

  it("is not affected by parameter values or span names", () => {
    const spans = [span("r", "", "root", 0, 300), span("h", "r", "handler", 5, 280),
      ...Array.from({ length: 6 }, (_, i) => query(`q${i}`, "h", 20 + i * 10, `select * from items where id in (${i}, ${i + 1}) and name = 'n${i}'`, 5, `query ${i}`))];

    expect(nPlusOne(spans)).toHaveLength(1);
  });

  it("does not report different statements, even with the same span name", () => {
    const tables = ["orders", "items", "users", "carts", "prices", "stock"];
    const spans = [span("r", "", "root", 0, 300), span("h", "r", "handler", 5, 280), ...serial(6, "h", (i) => `SELECT * FROM ${tables[i]}`)];

    expect(nPlusOne(spans)).toEqual([]);
  });

  it("does not report different tables just because an ORM quotes every name", () => {
    const tables = ["users", "orders", "items", "carts", "prices", "stock"];
    const spans = [span("r", "", "root", 0, 300), span("h", "r", "handler", 5, 280), ...serial(6, "h", (i) => `select "id" from "${tables[i]}" where "id" = $1`)];

    expect(nPlusOne(spans)).toEqual([]);
  });

  it("still reports one quoted statement run many times", () => {
    const spans = [span("r", "", "root", 0, 300), span("h", "r", "handler", 5, 280), ...serial(6, "h", (i) => `select "id", "name" from "users" where "id" = $${i + 1} /* req ${i} */;`)];

    expect(nPlusOne(spans)).toHaveLength(1);
  });

  it("does not report a few repeats under the minimum", () => {
    expect(nPlusOne([span("r", "", "root", 0, 300), span("h", "r", "handler", 5, 280), ...serial(4)])).toEqual([]);
  });

  it("does not report queries run in parallel", () => {
    const spans = [span("r", "", "root", 0, 300), span("h", "r", "handler", 5, 280),
      ...Array.from({ length: 8 }, (_, i) => query(`q${i}`, "h", 20 + i, `SELECT * FROM items WHERE id = ${i}`, 50))];

    expect(nPlusOne(spans)).toEqual([]);
  });

  it("does not add up copies that sit under different parents", () => {
    const spans = [span("r", "", "root", 0, 600), span("h1", "r", "a", 5, 280), span("h2", "r", "b", 300, 280),
      ...serial(3, "h1"), ...Array.from({ length: 3 }, (_, i) => query(`z${i}`, "h2", 310 + i * 10, `SELECT * FROM items WHERE order_id = ${i}`))];

    expect(nPlusOne(spans)).toEqual([]);
  });

  it("does not also report the same copies as a generic repeated call", () => {
    const findings = analyzeTraceInsights([span("r", "", "root", 0, 400), span("h", "r", "handler", 5, 380), ...serial(20)]).findings;

    expect(findings.filter((finding) => finding.kind === "repeated_calls")).toEqual([]);
  });

  it("leaves repeated calls that are not database queries to the generic finding", () => {
    const calls = Array.from({ length: 6 }, (_, i) => span(`c${i}`, "h", "GET inventory", 20 + i * 40, 30));
    const findings = analyzeTraceInsights([span("r", "", "root", 0, 400), span("h", "r", "handler", 5, 380), ...calls]).findings;

    expect(findings.filter((finding) => finding.kind === "n_plus_one")).toEqual([]);
    expect(findings.filter((finding) => finding.kind === "repeated_calls")).toHaveLength(1);
  });

  it("does not call repeated connection setup a query, even when the client stamps it as one", () => {
    const connects = Array.from({ length: 6 }, (_, i) => span(`c${i}`, "h", "connect", 20 + i * 20, 8, { attributes: { "db.system": "redis", "db.query.text": "connect" } }));
    const pooled = Array.from({ length: 6 }, (_, i) => span(`p${i}`, "h", "pg-pool.connect", 200 + i * 20, 8, { attributes: { "db.system": "postgresql", "db.statement": "connect" } }));

    expect(nPlusOne([span("r", "", "root", 0, 400), span("h", "r", "handler", 5, 380), ...connects, ...pooled])).toEqual([]);
  });

  it("gives the same answer whatever order the spans arrive in", () => {
    const spans = [span("r", "", "root", 0, 400), span("h", "r", "handler", 5, 380), ...serial(8)];

    expect(analyzeTraceInsights([...spans].reverse())).toEqual(analyzeTraceInsights(spans));
  });
});
