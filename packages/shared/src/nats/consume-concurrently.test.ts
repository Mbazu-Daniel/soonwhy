import { describe, expect, it } from "vitest";
import { consumeConcurrently } from "./consume-concurrently";

describe("consumeConcurrently", () => {
  it("processes every message with a bounded number of active handlers", async () => {
    let active = 0;
    let peak = 0;
    const handled: number[] = [];
    async function* messages() {
      for (let value = 0; value < 12; value += 1) yield value;
    }

    await consumeConcurrently(messages(), 3, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, value % 2));
      handled.push(value);
      active -= 1;
    });

    expect(peak).toBe(3);
    expect([...handled].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, index) => index));
  });
});
