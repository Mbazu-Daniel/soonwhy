import { describe, expect, it } from "vitest";
import { nanoTimestamp, nanoToMs, spanDurationMs } from "../src/parse/time";

describe("OTLP timestamps stay inside a believable range", () => {
  it("converts an ordinary timestamp exactly", () => {
    expect(nanoTimestamp("1700000000123456789")).toBe("2023-11-14T22:13:20.123456789Z");
    expect(nanoToMs("1700000000123000000")).toBe(1_700_000_000_123);
  });

  it.each(["0", "1", "-5", "abc", "", "9000000000000000000", "8640000000000000000000", "99999999999999999999999"])("rejects %j", (value) => {
    expect(nanoTimestamp(value)).toBeNull();
    expect(nanoToMs(value)).toBe(0);
  });
});

describe("spanDurationMs", () => {
  const start = "1700000000000000000";
  it("measures a normal span", () => expect(spanDurationMs(start, "1700000000250000000")).toBe(250));
  it.each([["unset end", "0"], ["end before start", "1699999999000000000"], ["garbage end", "x"], ["far-future end", "9000000000000000000"]])("is 0 for %s, never negative", (_name, end) => {
    expect(spanDurationMs(start, end)).toBe(0);
  });
  it("is 0 when the start is invalid", () => expect(spanDurationMs("0", "1700000000250000000")).toBe(0));
});
