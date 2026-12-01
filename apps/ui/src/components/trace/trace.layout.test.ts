import { describe, expect, it } from "vitest";
import { buildTraceLayout } from "./trace.layout";
import type { TraceSpan } from "./trace.types";

const span = (spanId: string, parentSpanId: string | undefined, timestamp: string, duration = 10): TraceSpan =>
  ({ spanId, parentSpanId, timestamp, duration, service: "api", name: spanId }) as TraceSpan;

describe("trace layout invariants", () => {
  it("renders every span even when parents form a cycle", () => {
    const layout = buildTraceLayout([span("1", "2", "2026-01-01T00:00:00Z"), span("2", "1", "2026-01-01T00:00:01Z")]);
    expect(layout.rows).toHaveLength(2);
  });

  it("renders every span when two spans share an id", () => {
    const layout = buildTraceLayout([span("x", undefined, "2026-01-01T00:00:00Z"), span("x", undefined, "2026-01-01T00:00:01Z")]);
    expect(layout.rows).toHaveLength(2);
  });

  it("keeps offsets within the trace when one timestamp cannot be parsed", () => {
    const layout = buildTraceLayout([span("1", undefined, "2026-01-01T00:00:00Z", 50), span("2", "1", "not-a-date")]);
    expect(layout.totalMs).toBe(50);
    for (const row of layout.rows) {
      expect(row.offsetMs).toBeGreaterThanOrEqual(0);
      expect(row.offsetMs).toBeLessThanOrEqual(layout.totalMs);
    }
  });

  it("keeps normal parent-before-child ordering and depth", () => {
    const layout = buildTraceLayout([span("c", "r", "2026-01-01T00:00:01Z"), span("r", undefined, "2026-01-01T00:00:00Z", 2000)]);
    expect(layout.rows.map((row) => [row.span.spanId, row.depth])).toEqual([["r", 0], ["c", 1]]);
  });

  it("handles an empty trace", () => {
    expect(buildTraceLayout([])).toMatchObject({ rows: [], totalMs: 0, startMs: 0 });
  });
});
