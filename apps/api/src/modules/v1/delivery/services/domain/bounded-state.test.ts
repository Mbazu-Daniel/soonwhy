import { describe, expect, it } from "vitest";
import { setBoundedTimestamp } from "./bounded-state";

describe("setBoundedTimestamp", () => {
  it("evicts the least recently written key", () => {
    const state = new Map<string, number>();
    setBoundedTimestamp(state, "a", 1, 2);
    setBoundedTimestamp(state, "b", 2, 2);
    setBoundedTimestamp(state, "a", 3, 2);
    setBoundedTimestamp(state, "c", 4, 2);

    expect([...state.entries()]).toEqual([["a", 3], ["c", 4]]);
  });

  it("does not retain state when the configured bound is zero", () => {
    const state = new Map<string, number>();
    setBoundedTimestamp(state, "a", 1, 0);
    expect(state.size).toBe(0);
  });
});
