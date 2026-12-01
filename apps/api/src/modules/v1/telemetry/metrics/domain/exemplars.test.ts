import { describe, expect, it } from "vitest";
import { collectExemplars } from "./exemplars";

const t = (n: number) => `${n}`.padStart(32, "a");

describe("collectExemplars", () => {
  it("returns the highest values first, capped at the limit", () => {
    const sources = [{ service: "api", timestamp: "2026-01-01T00:00:00Z", exemplars: [{ traceId: t(1), spanId: "s1", value: 10 }, { traceId: t(2), spanId: "s2", value: 90 }, { traceId: t(3), spanId: "s3", value: 50 }] }];
    expect(collectExemplars(sources, 2).map((e) => e.value)).toEqual([90, 50]);
  });

  it("drops duplicates, entries without a trace and non-numeric values", () => {
    const sources = [
      { exemplars: [{ traceId: t(1), spanId: "s1", value: 5 }, { traceId: t(1), spanId: "s1", value: 5 }, { spanId: "s2", value: 7 }, { traceId: t(3), spanId: "s3" }] },
      { exemplars: undefined },
    ];
    expect(collectExemplars(sources, 10)).toHaveLength(1);
  });

  it("carries the point's service and falls back to its timestamp", () => {
    const [result] = collectExemplars([{ service: "checkout", timestamp: "2026-02-02T00:00:00Z", exemplars: [{ traceId: t(1), spanId: "s1", value: 1 }] }], 5);
    expect(result).toMatchObject({ service: "checkout", timestamp: "2026-02-02T00:00:00Z" });
  });
});
