import { describe, expect, it } from "vitest";
import { resolveNodeOptions } from "./config.js";

const base = { apiKey: "key", serviceName: "svc" };

describe("node SDK attribute limits", () => {
  it("rejects unusable limits", () => {
    for (const bad of [-1, Number.NaN, 2.5, Number.POSITIVE_INFINITY]) {
      expect(() => resolveNodeOptions({ ...base, maxAttributeCount: bad })).toThrow(/maxAttributeCount/);
      expect(() => resolveNodeOptions({ ...base, maxAttributeValueLength: bad })).toThrow(/maxAttributeValueLength/);
    }
  });

  it("keeps the defaults when limits are omitted", () => {
    expect(resolveNodeOptions(base)).toMatchObject({ maxAttributeCount: 100, maxAttributeValueLength: 4096 });
  });
});
