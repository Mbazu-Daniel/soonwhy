import { describe, expect, it } from "vitest";
import { endpointKey, parseEndpointKey } from "./endpoint-key";

describe("endpoint keys", () => {
  it("round-trips URLs and service names that contain the old pipe delimiter", () => {
    const identity = { serviceName: "api|v2", method: "GET", url: "/search?q=a|b|c" };
    expect(parseEndpointKey(endpointKey(identity))).toEqual(identity);
  });

  it("keeps distinct endpoints distinct where the pipe-joined key collided", () => {
    const first = endpointKey({ serviceName: "a", method: "GET", url: "x|y" });
    const second = endpointKey({ serviceName: "a|GET", method: "x", url: "y" });
    expect(first).not.toBe(second);
  });

  it("rejects malformed and legacy pipe-joined keys instead of guessing", () => {
    expect(parseEndpointKey("a|GET|/x")).toBeUndefined();
    expect(parseEndpointKey('["a","GET"]')).toBeUndefined();
    expect(parseEndpointKey('["a","","/x"]')).toBeUndefined();
  });
});
