import { describe, expect, it } from "vitest";
import { analyzeTraceInsights } from "./trace-insights";
import type { InsightSpan } from "./trace-insights.types";

const T0 = Date.parse("2026-11-20T10:00:00.000Z");
const span = (id: string, parent: string, name: string, startMs: number, duration: number, extra: Partial<InsightSpan> = {}): InsightSpan => ({
  spanId: id, parentSpanId: parent, name, service: "api", duration, timestamp: new Date(T0 + startMs).toISOString(), ...extra,
});
const names = (spans: InsightSpan[]) => analyzeTraceInsights(spans).criticalPath.map((step) => step.name);

describe("critical path with known answers", () => {
  it("follows a serial chain of parent, child and grandchild", () => {
    expect(names([span("r", "", "root", 0, 100), span("c", "r", "child", 10, 80), span("g", "c", "grandchild", 20, 60)])).toEqual(["root", "child", "grandchild"]);
  });

  it("includes every serial sibling that gates the next one", () => {
    const spans = [span("r", "", "root", 0, 1000), span("a", "r", "load", 10, 100), span("b", "r", "render", 120, 850)];

    expect(names(spans)).toEqual(["root", "load", "render"]);
  });

  it("takes only the slowest branch of a fan-out and leaves the faster ones off", () => {
    const spans = [
      span("r", "", "root", 0, 500),
      span("a", "r", "fast", 10, 100),
      span("b", "r", "slow", 10, 450),
      span("c", "r", "medium", 10, 300),
    ];

    expect(names(spans)).toEqual(["root", "slow"]);
  });

  it("follows a fan-out followed by a join, then goes into the slowest branch", () => {
    const spans = [
      span("r", "", "root", 0, 700),
      span("a", "r", "branch-a", 10, 200),
      span("b", "r", "branch-b", 10, 300),
      span("j", "r", "join", 320, 300),
      span("jc", "j", "join-child", 330, 250),
    ];

    expect(names(spans)).toEqual(["root", "branch-b", "join", "join-child"]);
  });

  it("is the same whatever order the spans arrive in, including ties", () => {
    const spans = [
      span("r", "", "root", 0, 400),
      span("a", "r", "tie-a", 10, 300),
      span("b", "r", "tie-b", 10, 300),
      span("c", "a", "under-a", 20, 100),
      span("d", "b", "under-b", 20, 100),
    ];
    const expected = analyzeTraceInsights(spans);
    const orders = [[...spans].reverse(), [spans[3]!, spans[1]!, spans[4]!, spans[0]!, spans[2]!], [spans[2]!, spans[4]!, spans[0]!, spans[3]!, spans[1]!]];

    for (const order of orders) expect(analyzeTraceInsights(order)).toEqual(expected);
  });

  it("keeps a trace whose root is missing from losing its whole path", () => {
    expect(names([span("a", "lost", "orphan", 0, 100), span("b", "a", "child", 10, 50)])).toEqual(["orphan", "child"]);
  });
});

describe("where the time goes", () => {
  const db = { "db.system": "postgresql" };
  const http = { "url.full": "https://api.stripe.com/v1/charges" };

  it("splits the critical path into database, dependency and application time", () => {
    const spans = [
      span("r", "", "GET /checkout", 0, 1000),
      span("q", "r", "SELECT orders", 100, 300, { attributes: db }),
      span("p", "r", "POST stripe", 450, 400, { attributes: http }),
    ];
    const result = analyzeTraceInsights(spans);

    expect(result.contributions).toEqual({ databaseMs: 300, dependencyMs: 400, applicationMs: 300, databaseShare: 0.3, dependencyShare: 0.4 });
  });

  it("does not double count calls that run in parallel", () => {
    const spans = [
      span("r", "", "root", 0, 500),
      span("q1", "r", "SELECT a", 0, 400, { attributes: db }),
      span("q2", "r", "SELECT b", 0, 300, { attributes: db }),
    ];

    expect(analyzeTraceInsights(spans).contributions).toMatchObject({ databaseMs: 400, applicationMs: 100 });
  });

  it("reads the newer database attribute name too", () => {
    const spans = [span("r", "", "root", 0, 100), span("q", "r", "SELECT", 10, 50, { attributes: { "db.system.name": "mysql" } })];

    expect(analyzeTraceInsights(spans).contributions?.databaseMs).toBe(50);
  });
});

describe("traces with more than one root", () => {
  it("reports every root, takes its duration from the whole trace and finds problems in the shorter root too", () => {
    const spans = [
      span("a", "lost", "GET /a", 0, 300),
      span("ae", "a", "charge card", 10, 100, { statusCode: 2, statusMessage: "card declined" }),
      span("b", "lost-too", "worker job", 400, 600),
      span("b1", "b", "render", 410, 560),
    ];
    const result = analyzeTraceInsights(spans);

    expect(result.rootCount).toBe(2);
    expect(result.durationMs).toBe(1000);
    expect(result.findings.find((finding) => finding.kind === "error_origin")?.spanIds).toEqual(["ae"]);
    expect(result.criticalPath[0]?.name).toBe("worker job");
  });

  it("reports one root for a whole trace", () => {
    expect(analyzeTraceInsights([span("r", "", "root", 0, 10)]).rootCount).toBe(1);
  });
});

describe("slow children", () => {
  it("names the step that holds most of its parent, and not a step that is small", () => {
    const spans = [
      span("r", "", "root", 0, 1000),
      span("h", "r", "handler", 10, 800),
      span("h1", "h", "inner", 20, 500),
      span("x", "r", "tiny", 820, 100),
    ];
    const slow = analyzeTraceInsights(spans).findings.filter((finding) => finding.kind === "slow_child");

    expect(slow.map((finding) => finding.spanIds[0])).toContain("h");
    expect(slow.map((finding) => finding.spanIds[0])).not.toContain("x");
  });

  it("does not call a short or leaf step slow", () => {
    const spans = [span("r", "", "root", 0, 60), span("h", "r", "handler", 5, 50), span("h1", "h", "inner", 6, 40)];

    expect(analyzeTraceInsights(spans).findings.filter((finding) => finding.kind === "slow_child")).toEqual([]);
  });
});

describe("repeated database statements", () => {
  const q = (id: string, offset: number, statement: string, name = "pg.query") =>
    span(id, "r", name, offset, 20, { attributes: { "db.system": "postgresql", "db.statement": statement } });

  it("groups the same statement shape even when the values and span names differ", () => {
    const spans = [
      span("r", "", "GET /orders", 0, 400),
      ...[0, 1, 2, 3, 4, 5].map((index) => q(`q${index}`, 10 + index * 30, `SELECT * FROM items WHERE order_id = ${index + 100}`, `query ${index}`)),
    ];
    const repeated = analyzeTraceInsights(spans).findings.filter((finding) => finding.kind === "n_plus_one");

    expect(repeated).toHaveLength(1);
    expect(repeated[0]!.spanIds).toHaveLength(6);
  });

  it("does not group different statements that share a span name", () => {
    const spans = [
      span("r", "", "GET /orders", 0, 400),
      ...["orders", "items", "users", "carts", "prices", "stock"].map((table, index) => q(`q${index}`, 10 + index * 30, `SELECT * FROM ${table}`)),
    ];

    expect(analyzeTraceInsights(spans).findings.filter((finding) => finding.kind === "n_plus_one" || finding.kind === "repeated_calls")).toEqual([]);
  });
});

describe("what counts as another service", () => {
  it("does not treat the request handler as an outside call just because it carries the request url", () => {
    const spans = [
      span("r", "", "GET /checkout", 0, 1000, { spanKind: 2, attributes: { "http.url": "https://shop.example.com/checkout" } }),
      span("q", "r", "SELECT", 100, 300, { spanKind: 3, attributes: { "db.system": "postgresql" } }),
    ];

    expect(analyzeTraceInsights(spans).contributions).toMatchObject({ databaseMs: 300, dependencyMs: 0, applicationMs: 700 });
  });

  it("still counts a client call to another service", () => {
    const spans = [
      span("r", "", "GET /checkout", 0, 1000, { spanKind: 2, attributes: { "http.url": "https://shop.example.com/checkout" } }),
      span("p", "r", "POST stripe", 100, 400, { spanKind: 3, attributes: { "http.url": "https://api.stripe.com/v1/charges" } }),
    ];

    expect(analyzeTraceInsights(spans).contributions).toMatchObject({ dependencyMs: 400, applicationMs: 600 });
  });
});

describe("overlapping calls", () => {
  it("attributes the head of an earlier call that overlaps a later one, so no time is lost", () => {
    const spans = [span("r", "", "root", 0, 500), span("a", "r", "A", 0, 300), span("b", "r", "B", 200, 250)];
    const result = analyzeTraceInsights(spans);

    expect(result.criticalPath.map((step) => [step.name, step.selfMs])).toEqual([["root", 50], ["A", 200], ["B", 250]]);
  });
});

describe("the critical path accounts for the whole request", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

  function tree(): InsightSpan[] {
    const spans: InsightSpan[] = [span("s0", "", "root", 0, 1000)];
    const open = [{ id: "s0", start: 0, end: 1000 }];
    for (let index = 1; index < 25; index += 1) {
      const parent = open[Math.floor(random() * open.length)]!;
      const length = parent.end - parent.start;
      if (length < 4) continue;
      const start = parent.start + Math.floor(random() * (length - 2));
      const end = start + 1 + Math.floor(random() * (parent.end - start));
      spans.push(span(`s${index}`, parent.id, `n${index}`, start, end - start));
      open.push({ id: `s${index}`, start, end });
    }
    return spans;
  }

  it("adds up to the request duration for random trees, and is the same in any order", () => {
    for (let round = 0; round < 60; round += 1) {
      const spans = tree();
      const result = analyzeTraceInsights(spans);
      const total = result.criticalPath.reduce((sum, step) => sum + step.selfMs, 0);

      expect(total, `round ${round}`).toBe(1000);
      expect(analyzeTraceInsights([...spans].reverse())).toEqual(result);
    }
  });
});
