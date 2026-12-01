import { describe, expect, it } from "vitest";
import { createTelemetryIdentity } from "./telemetry-identity";
import { fingerprintError, fingerprintRoute, fingerprintService } from "./fingerprints";
import { normalizeErrorMessage, normalizeOperation, normalizeRoute, normalizeServiceName } from "./normalize";

describe("one endpoint, labelled differently by traces, logs and metrics", () => {
  const labels = [
    "GET /users/:id",
    "get /users/42",
    "GET /users/42?include=orders",
    "GET /users/{id}/",
    "GET /users/<id>",
    "GET /users/3f2b9c1e-8a4d-4c6e-9b1a-0d5e7f3a2c11",
    "GET /users/[id]",
  ];

  it("resolves every label to one route fingerprint", () => {
    const fingerprints = new Set(labels.map((label) => {
      const [method, path] = label.split(" ") as [string, string];
      return fingerprintRoute(method, path, "checkout-api");
    }));

    expect(fingerprints.size).toBe(1);
  });

  it("resolves every label to one identity for a finding", () => {
    const identities = new Set(labels.map((label) => createTelemetryIdentity({ domain: "performance", serviceName: "checkout-api", operationName: label }).fingerprint));

    expect(identities.size).toBe(1);
  });

  it("keeps different endpoints apart", () => {
    const users = createTelemetryIdentity({ domain: "performance", serviceName: "api", operationName: "GET /users/:id" });
    const orders = createTelemetryIdentity({ domain: "performance", serviceName: "api", operationName: "GET /orders/:id" });
    const post = createTelemetryIdentity({ domain: "performance", serviceName: "api", operationName: "POST /users/:id" });

    expect(new Set([users.fingerprint, orders.fingerprint, post.fingerprint]).size).toBe(3);
  });

  it("keeps parameter names that a route already uses, so stored identities do not change", () => {
    expect(normalizeOperation("GET /users/:userId/orders")).toBe("GET /users/:userId/orders");
    expect(normalizeRoute("/")).toBe("/");
    expect(normalizeOperation("redis.pressure")).toBe("redis.pressure");
  });
});

describe("one service", () => {
  it("ignores surrounding and repeated whitespace but keeps case, which can be meaningful", () => {
    expect(fingerprintService("  checkout   api ")).toBe(fingerprintService("checkout api"));
    expect(normalizeServiceName("Checkout-API")).toBe("Checkout-API");
  });
});

describe("one error", () => {
  const variants = [
    "Timeout calling /orders/4821?token=abc for user 9912345",
    "Timeout calling /orders/77?x=1 for user 8100234",
    "  Timeout   calling /orders/12 for user 5550001 ",
  ];

  it("resolves the same failure with different ids to one fingerprint", () => {
    expect(new Set(variants.map((message) => fingerprintError("TimeoutError", message))).size).toBe(1);
  });

  it("keeps different failures apart", () => {
    expect(fingerprintError("TimeoutError", variants[0]!)).not.toBe(fingerprintError("ConnectionError", variants[0]!));
    expect(fingerprintError("TimeoutError", "Timeout calling /orders")).not.toBe(fingerprintError("TimeoutError", "Timeout calling /users"));
  });

  it("matches the Errors page normalization exactly on known messages", () => {
    expect(normalizeErrorMessage("User pii:v1:abc_123 failed at /a/55/b?x=1 id 3f2b9c1e-8a4d-4c6e-9b1a-0d5e7f3a2c11 n 123456")).toBe("User <pii> failed at /a/:id/b id <id> n <n>");
  });
});

describe("normalizers are stable", () => {
  const samples = ["GET /", "get /x", "GET /users/ab", "/users/42?x=1", "GET /a b", "  x ", "", "/", "//", "/a//b/", "GET /v1/orders/2024", "POST /a/b/c/", "a  b"];

  it("gives the same result when applied twice", () => {
    for (const value of samples) {
      expect(normalizeOperation(normalizeOperation(value)), value).toBe(normalizeOperation(value));
      expect(normalizeRoute(normalizeRoute(value)), value).toBe(normalizeRoute(value));
      expect(normalizeServiceName(normalizeServiceName(value)), value).toBe(normalizeServiceName(value));
      expect(normalizeErrorMessage(normalizeErrorMessage(value)), value).toBe(normalizeErrorMessage(value));
    }
  });

  it("does not merge a route with a method into one without, because they are different endpoints", () => {
    expect(normalizeOperation("GET /users/:id")).not.toBe(normalizeOperation("/users/:id"));
  });
});
