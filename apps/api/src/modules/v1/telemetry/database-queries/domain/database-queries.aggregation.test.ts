import { describe, expect, it } from "vitest";
import { callersOf, changeOf, listAggregations, orderFor, percentChange, rowOf, seriesOf, slowestTracesOf, sortRows } from "./database-queries.aggregation";
import type { Bucket, QueryRow } from "./database-queries.types";

const bucket = (key: string, calls: number, totalMs: number, extra: Partial<Bucket> = {}): Bucket => ({
  key,
  doc_count: calls,
  total: { value: totalMs },
  average: { value: totalMs / calls },
  slowest: { value: 90 },
  latency: { values: { "50.0": 5, "95.0": 40, "99.0": 80 } },
  statuses: { buckets: [{ key: 0, doc_count: calls }] },
  shape: { buckets: [{ key: `select ? from ${key}`, doc_count: calls }] },
  system: { buckets: [{ key: "postgresql", doc_count: calls }] },
  services: { buckets: [{ key: "api", doc_count: calls }, { key: "worker", doc_count: 1 }] },
  ...extra,
});

describe("rowOf", () => {
  it("turns a bucket into a row with share, average, percentiles and callers", () => {
    const row = rowOf(bucket("abc", 100, 500), 1000, undefined);

    expect(row).toMatchObject({
      fingerprint: "abc", shape: "select ? from abc", system: "postgresql", calls: 100, totalMs: 500,
      shareOfDatabaseTime: 0.5, averageMs: 5, p50Ms: 5, p95Ms: 40, p99Ms: 80, slowestMs: 90, services: ["api", "worker"],
    });
  });

  it("counts only error statuses and gives the error rate", () => {
    const row = rowOf(bucket("abc", 50, 100, { statuses: { buckets: [{ key: 0, doc_count: 40 }, { key: 2, doc_count: 10 }] } }), 100, undefined);

    expect(row).toMatchObject({ errors: 10, errorRate: 0.2 });
  });

  it("has a zero share when there is no database time at all", () => {
    expect(rowOf(bucket("abc", 1, 0), 0, undefined).shareOfDatabaseTime).toBe(0);
  });

  it("survives a bucket with no sub-results", () => {
    const row = rowOf({ key: "x", doc_count: 3 }, 10, undefined);

    expect(row).toMatchObject({ shape: "", system: "", totalMs: 0, p95Ms: 0, errors: 0, services: [] });
  });

  it("marks a query as new when it was not seen in the previous period", () => {
    expect(rowOf(bucket("abc", 10, 50), 100, undefined)).toMatchObject({ isNew: true, change: { totalMs: null, calls: null, p95Ms: null } });
  });

  it("gives the change against the previous period", () => {
    const row = rowOf(bucket("abc", 200, 1000), 2000, { calls: 100, totalMs: 500, p95Ms: 20 });

    expect(row.isNew).toBe(false);
    expect(row.change).toEqual({ totalMs: 100, calls: 100, p95Ms: 100 });
  });
});

describe("percentChange", () => {
  it("is a percentage of the previous value", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
  });

  it("has no answer without a usable previous value", () => {
    expect(percentChange(5, undefined)).toBeNull();
    expect(percentChange(5, 0)).toBeNull();
  });

  it("is no change when nothing changed", () => {
    expect(changeOf({ calls: 5, totalMs: 5, p95Ms: 5 }, { calls: 5, totalMs: 5, p95Ms: 5 })).toEqual({ totalMs: 0, calls: 0, p95Ms: 0 });
  });
});

describe("sorting", () => {
  const row = (fingerprint: string, over: Partial<QueryRow>): QueryRow => ({ ...rowOf(bucket(fingerprint, 10, 10), 10, undefined), ...over });

  it("puts a fast query that runs very often above a slow query that runs once, by total time", () => {
    const frequent = row("frequent", { calls: 1_000_000, totalMs: 55_000, averageMs: 0.055 });
    const once = row("once", { calls: 1, totalMs: 900, averageMs: 900 });

    expect(sortRows([once, frequent], "total").map((entry) => entry.fingerprint)).toEqual(["frequent", "once"]);
    expect(sortRows([frequent, once], "average").map((entry) => entry.fingerprint)).toEqual(["once", "frequent"]);
    expect(sortRows([once, frequent], "calls")[0]!.fingerprint).toBe("frequent");
  });

  it("sorts by p95 and by slowest call", () => {
    const a = row("a", { p95Ms: 10, slowestMs: 500 });
    const b = row("b", { p95Ms: 90, slowestMs: 100 });

    expect(sortRows([a, b], "p95")[0]!.fingerprint).toBe("b");
    expect(sortRows([a, b], "slowest")[0]!.fingerprint).toBe("a");
  });

  it("breaks ties the same way whatever the input order", () => {
    const a = row("a", { totalMs: 5 });
    const b = row("b", { totalMs: 5 });

    expect(sortRows([a, b], "total")).toEqual(sortRows([b, a], "total"));
  });

  it("asks Quickwit for the order that matches the sort", () => {
    expect(orderFor("total")).toEqual({ total: "desc" });
    expect(orderFor("calls")).toEqual({ _count: "desc" });
    expect(orderFor("average")).toEqual({ average: "desc" });
    expect(orderFor("slowest")).toEqual({ slowest: "desc" });
    expect(orderFor("p95")).toEqual({ total: "desc" });
  });

  it("groups by fingerprint and asks for the whole database time", () => {
    const aggregations = listAggregations("total", 200);

    expect(aggregations.queries.terms).toMatchObject({ field: "dbQueryFingerprint", size: 200 });
    expect(aggregations.everything).toEqual({ sum: { field: "duration" } });
  });
});

describe("detail parts", () => {
  it("reads the time series, callers and slowest traces", () => {
    const series = seriesOf({ buckets: [{ key: 0, key_as_string: "2026-11-28T10:00:00Z", doc_count: 4, total: { value: 40 }, average: { value: 10 }, latency: { values: { "95.0": 30 } } }] });
    const callers = callersOf({ buckets: [{ key: "api", doc_count: 3, total: { value: 30 }, average: { value: 10 }, statuses: { buckets: [{ key: 2, doc_count: 1 }] } }] });
    const traces = slowestTracesOf({ buckets: [{ key: "t1", doc_count: 1, slowest: { value: 99 } }] });

    expect(series).toEqual([{ time: "2026-11-28T10:00:00Z", calls: 4, totalMs: 40, averageMs: 10, p95Ms: 30 }]);
    expect(callers).toEqual([{ service: "api", calls: 3, totalMs: 30, averageMs: 10, errors: 1 }]);
    expect(traces).toEqual([{ traceId: "t1", durationMs: 99 }]);
  });

  it("returns empty lists for nothing", () => {
    expect(seriesOf(undefined)).toEqual([]);
    expect(callersOf(undefined)).toEqual([]);
    expect(slowestTracesOf(undefined)).toEqual([]);
  });
});
