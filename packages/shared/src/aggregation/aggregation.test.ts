import { describe, expect, it } from "vitest";
import { compareBeforeAfter, computeBaseline, quantile, windowAggregate } from "./aggregation";

const dataset = [2, 4, 4, 4, 5, 5, 7, 9];

describe("quantile against hand calculation", () => {
  it("interpolates between the two nearest ranks", () => {
    expect(quantile(dataset, 0.5)).toBe(4.5);
    expect(quantile(dataset, 0.95)).toBeCloseTo(8.3, 10);
    expect(quantile(dataset, 0.99)).toBeCloseTo(8.86, 10);
    expect(quantile(dataset, 0)).toBe(2);
    expect(quantile(dataset, 1)).toBe(9);
  });

  it("does not depend on input order and ignores non-finite values", () => {
    expect(quantile([9, 2, Number.NaN, 5, 4, 7, 4, 5, 4, Number.POSITIVE_INFINITY], 0.5)).toBe(4.5);
  });

  it("returns nothing for no data", () => {
    expect(quantile([], 0.5)).toBeUndefined();
    expect(quantile([Number.NaN], 0.5)).toBeUndefined();
  });
});

describe("computeBaseline against hand calculation", () => {
  it("returns mean 5, median 4.5 and the sample standard deviation", () => {
    const baseline = computeBaseline(dataset)!;

    expect(baseline.count).toBe(8);
    expect(baseline.mean).toBe(5);
    expect(baseline.median).toBe(4.5);
    expect(baseline.stdDev).toBeCloseTo(Math.sqrt(32 / 7), 10);
    expect(baseline.p95).toBeCloseTo(8.3, 10);
  });

  it("reports nothing when there are too few samples, not a guess", () => {
    expect(computeBaseline([10])).toBeUndefined();
    expect(computeBaseline([10, 12, 14], 5)).toBeUndefined();
    expect(computeBaseline([10], 1)).toMatchObject({ mean: 10, stdDev: 0 });
  });
});

describe("windowAggregate against hand calculation", () => {
  const spec = { startMs: 0, endMs: 30_000, stepMs: 10_000 };
  const points = [
    { timestampMs: 0, value: 10 }, { timestampMs: 9_999, value: 20 },
    { timestampMs: 10_000, value: 5 },
    { timestampMs: 25_000, value: 4 }, { timestampMs: 29_999, value: 8 },
    { timestampMs: 30_000, value: 999 }, { timestampMs: -1, value: 999 }, { timestampMs: 5_000, value: Number.NaN },
  ];

  it("puts each point in exactly one window and leaves empty windows empty", () => {
    expect(windowAggregate(points, spec)).toEqual([
      { startMs: 0, count: 2, sum: 30, avg: 15, min: 10, max: 20 },
      { startMs: 10_000, count: 1, sum: 5, avg: 5, min: 5, max: 5 },
      { startMs: 20_000, count: 2, sum: 12, avg: 6, min: 4, max: 8 },
    ]);
    expect(windowAggregate([], spec).every((bucket) => bucket.count === 0 && bucket.avg === null)).toBe(true);
  });

  it("returns no windows for an invalid range", () => {
    expect(windowAggregate(points, { startMs: 5, endMs: 5, stepMs: 1 })).toEqual([]);
    expect(windowAggregate(points, { startMs: 0, endMs: 10, stepMs: 0 })).toEqual([]);
  });
});

describe("compareBeforeAfter against hand calculation", () => {
  it("reports the absolute and percent change", () => {
    expect(compareBeforeAfter(100, 150)).toEqual({ before: 100, after: 150, absoluteChange: 50, percentChange: 50 });
    expect(compareBeforeAfter(200, 50)).toMatchObject({ absoluteChange: -150, percentChange: -75 });
  });

  it("has no percent change from a zero baseline", () => {
    expect(compareBeforeAfter(0, 5)).toMatchObject({ absoluteChange: 5, percentChange: null });
  });
});

describe("quantile edge cases", () => {
  it("returns nothing for a rank that is not a number, not NaN", () => {
    expect(quantile([1, 2, 3], Number.NaN)).toBeUndefined();
  });

  it("clamps a rank outside 0 to 1", () => {
    expect(quantile([1, 2, 3], -5)).toBe(1);
    expect(quantile([1, 2, 3], 5)).toBe(3);
  });
});
