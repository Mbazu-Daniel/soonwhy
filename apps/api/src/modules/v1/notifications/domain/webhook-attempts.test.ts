import { describe, expect, it } from "vitest";
import { clipError, hostOf, successRate, toNumber } from "./webhook-attempts";

describe("hostOf", () => {
  it("keeps only the host so secrets in paths and queries are never stored", () => {
    expect(hostOf("https://hooks.example.com/services/T0/B0/SECRET?token=abc")).toBe("hooks.example.com");
  });

  it("does not throw on a malformed url", () => {
    expect(hostOf("not a url")).toBe("invalid-url");
  });
});

describe("clipError", () => {
  it("clips long errors and ignores empty ones", () => {
    expect(clipError("x".repeat(900))).toHaveLength(500);
    expect(clipError(undefined)).toBeNull();
    expect(clipError("")).toBeNull();
  });
});

describe("successRate", () => {
  it("is a ratio and treats no attempts as healthy", () => {
    expect(successRate(10, 7)).toBe(0.7);
    expect(successRate(0, 0)).toBe(1);
  });
});

describe("toNumber", () => {
  it("parses numeric strings from SQL aggregates and falls back to zero", () => {
    expect(toNumber("12")).toBe(12);
    expect(toNumber(undefined)).toBe(0);
    expect(toNumber("abc")).toBe(0);
  });
});
