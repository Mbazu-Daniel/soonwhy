import { describe, expect, it } from "vitest";
import { joinCompositeKey, splitCompositeKey } from "./composite-key";

describe("composite keys", () => {
  it("leaves ordinary values identical to the old pipe-joined key", () => {
    expect(joinCompositeKey(["api", "redis", "cache", ""])).toBe("api|redis|cache|");
  });

  it("round-trips every combination of delimiter, escape and empty fields", () => {
    const atoms = ["", "a", "|", "\\", "a|b", "a\\", "\\|", "||", "x\\\\y"];
    for (const first of atoms) for (const second of atoms) for (const third of atoms) {
      expect(splitCompositeKey(joinCompositeKey([first, second, third]))).toEqual([first, second, third]);
    }
  });

  it("never maps two different part lists to the same key", () => {
    const atoms = ["", "a", "|", "\\", "a|b"];
    const seen = new Map<string, string>();
    for (const first of atoms) for (const second of atoms) for (const third of [...atoms, undefined]) {
      const parts = third === undefined ? [first, second] : [first, second, third];
      const key = joinCompositeKey(parts);
      const previous = seen.get(key);
      expect(previous === undefined || previous === JSON.stringify(parts)).toBe(true);
      seen.set(key, JSON.stringify(parts));
    }
  });
});
