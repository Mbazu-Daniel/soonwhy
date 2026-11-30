import { describe, expect, it } from "vitest";
import { resolveAuthSecret } from "./auth-secret";

const strong = "k3j9Zq7v2LmX8pRt5NwYb1CdHs4GfUe6";

describe("resolveAuthSecret", () => {
  it("requires a secret in every environment", () => {
    expect(() => resolveAuthSecret({})).toThrow(/required/);
  });

  it("accepts the dev placeholder outside production so local setup still works", () => {
    expect(resolveAuthSecret({ BETTER_AUTH_SECRET: "replace-with-a-long-random-secret" })).toBe("replace-with-a-long-random-secret");
  });

  it.each(["replace-with-a-long-random-secret", "short", "changeme-changeme-changeme-changeme-1234"])("rejects %j in production", (secret) => {
    expect(() => resolveAuthSecret({ BETTER_AUTH_SECRET: secret, NODE_ENV: "production" })).toThrow(/at least 32/);
  });

  it("accepts a long random secret in production", () => {
    expect(resolveAuthSecret({ BETTER_AUTH_SECRET: strong, NODE_ENV: "production" })).toBe(strong);
  });
});
