import { describe, expect, it } from "vitest";
import { toDeltaSources } from "./temporality";
import { mergeHistogramSources } from "./percentiles";

const bounds = [100];
const point = (minute: number, counts: number[], extra: Record<string, unknown> = {}) => ({
  timestamp: `2026-01-01T00:0${minute}:00Z`,
  service: "api",
  attributes: { route: "/pay" },
  histogramExplicitBounds: bounds,
  histogramBucketCounts: counts,
  aggregationTemporality: "cumulative",
  ...extra,
});

describe("toDeltaSources", () => {
  it("counts only the growth between cumulative exports, not every export in full", () => {
    const merged = mergeHistogramSources(toDeltaSources([point(3, [30, 10]), point(1, [10, 0]), point(2, [20, 5])]));
    expect(merged.counts).toEqual([20, 10]);
  });

  it("treats a counter reset as a fresh start", () => {
    const merged = mergeHistogramSources(toDeltaSources([point(1, [50, 50]), point(2, [4, 1])]));
    expect(merged.counts).toEqual([4, 1]);
  });

  it("keeps delta points whole and tracks series separately", () => {
    const sources = [
      point(1, [5, 5], { aggregationTemporality: "delta" }),
      point(2, [7, 3], { aggregationTemporality: "delta" }),
      point(1, [100, 0], { attributes: { route: "/a" } }),
      point(2, [130, 0], { attributes: { route: "/a" } }),
      point(1, [1, 1], { attributes: { route: "/b" } }),
      point(2, [1, 4], { attributes: { route: "/b" } }),
    ];
    expect(mergeHistogramSources(toDeltaSources(sources)).counts).toEqual([12 + 30, 8 + 3]);
  });
});
