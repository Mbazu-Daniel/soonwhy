import { describe, expect, it } from "vitest";
import { parseTrustProxy } from "./trust-proxy";

describe("parseTrustProxy", () => {
  it.each([[undefined, false], ["", false], ["  ", false], ["false", false], ["FALSE", false], [",", false], ["true", true], [" True ", true]])("%j -> %j", (raw, expected) => {
    expect(parseTrustProxy(raw as string | undefined)).toBe(expected);
  });

  it("splits a list of proxy addresses and ranges", () => {
    expect(parseTrustProxy("loopback, 10.0.0.0/8 ,172.16.0.0/12")).toEqual(["loopback", "10.0.0.0/8", "172.16.0.0/12"]);
  });
});
