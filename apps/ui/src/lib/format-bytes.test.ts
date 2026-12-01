import { describe, expect, it } from "vitest";
import { formatBytes as formatHost, formatRate } from "./host-metrics-view";
import { formatBytes as formatIndex } from "./index-health";
import { formatBytes as formatRedis } from "./redis";

describe.each([
  ["host metrics", formatHost],
  ["index health", formatIndex],
  ["redis", formatRedis],
])("%s formatBytes", (_name, format) => {
  it.each([0.5, 0.001, 0.999, 1, 1023, 1024, 1536, 1_048_576, 5e12, 1e18])("never prints undefined or NaN for %s", (value) => {
    const text = format(value);
    expect(text).not.toMatch(/undefined|NaN|Infinity/);
    expect(text).toMatch(/^[\d.]+ (B|KB|MB|GB|TB)$/);
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])("falls back to 0 B for %s", (value) => {
    expect(format(value)).toBe("0 B");
  });
});

it("formats a sub-byte network rate", () => {
  expect(formatRate(0.5)).not.toMatch(/undefined/);
});
