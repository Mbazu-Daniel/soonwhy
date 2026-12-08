import { describe, expect, it, vi } from "vitest";
import { endpointOf, recordWebhookDelivery } from "./webhooks";

function client() {
  return { captureLog: vi.fn() };
}

describe("recordWebhookDelivery", () => {
  it("records a successful outbound delivery as an info log", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://hooks.example.com/orders", eventType: "order.paid", statusCode: 204, durationMs: 80, attempt: 1, maxAttempts: 5 });

    const log = sdk.captureLog.mock.calls[0]![0];
    expect(log.level).toBe("info");
    expect(log.attributes).toEqual({ event: "webhook.delivery", direction: "outbound", endpoint: "hooks.example.com/orders", ok: true, eventType: "order.paid", statusCode: 204, durationMs: 80, attempt: 1, maxAttempts: 5 });
  });

  it("treats a non-2xx status or an explicit failure as an error log", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://hooks.example.com/orders", statusCode: 503, error: "upstream unavailable" });
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://hooks.example.com/orders", statusCode: 200, ok: false });

    expect(sdk.captureLog.mock.calls[0]![0]).toMatchObject({ level: "error", attributes: { ok: false, error: "upstream unavailable" } });
    expect(sdk.captureLog.mock.calls[1]![0]).toMatchObject({ level: "error", attributes: { ok: false } });
  });

  it("treats a delivery with no status and no error flag as failed", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "inbound", url: "https://app.example.com/hooks/stripe" });

    expect(sdk.captureLog.mock.calls[0]![0].attributes.ok).toBe(false);
  });

  it("records signature verification for inbound requests", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "inbound", url: "https://app.example.com/hooks/stripe", statusCode: 401, signatureValid: false });

    expect(sdk.captureLog.mock.calls[0]![0].attributes).toMatchObject({ direction: "inbound", signatureValid: false, ok: false });
  });

  it("never records the query string, credentials or fragment of the url", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://user:pass@hooks.example.com/orders?token=secret#frag", statusCode: 200 });

    const log = sdk.captureLog.mock.calls[0]![0];
    expect(log.attributes.endpoint).toBe("hooks.example.com/orders");
    expect(JSON.stringify(log)).not.toContain("secret");
    expect(JSON.stringify(log)).not.toContain("pass");
  });

  it("truncates long errors and event types", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://h.example.com/x", statusCode: 500, error: "e".repeat(2000), eventType: "t".repeat(500) });

    const attributes = sdk.captureLog.mock.calls[0]![0].attributes;
    expect(attributes.error).toHaveLength(500);
    expect(attributes.eventType).toHaveLength(120);
  });
});

describe("recordWebhookDelivery linking", () => {
  it("records a delivery id so retries of one delivery can be grouped", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://h.example.com/x", statusCode: 500, attempt: 1, deliveryId: "evt_123" });
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://h.example.com/x", statusCode: 200, attempt: 2, deliveryId: "evt_123" });

    expect(sdk.captureLog.mock.calls.map(([log]) => log.attributes.deliveryId)).toEqual(["evt_123", "evt_123"]);
  });

  it("truncates a very long delivery id", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://h.example.com/x", statusCode: 200, deliveryId: "d".repeat(500) });

    expect(sdk.captureLog.mock.calls[0]![0].attributes.deliveryId).toHaveLength(128);
  });

  it("passes explicit trace ids to the log and leaves them off when absent", () => {
    const sdk = client();
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://h.example.com/x", statusCode: 200, traceId: "a".repeat(32), spanId: "b".repeat(16) });
    recordWebhookDelivery(sdk, { direction: "outbound", url: "https://h.example.com/x", statusCode: 200 });

    expect(sdk.captureLog.mock.calls[0]![0]).toMatchObject({ traceId: "a".repeat(32), spanId: "b".repeat(16) });
    expect(sdk.captureLog.mock.calls[1]![0]).not.toHaveProperty("traceId");
  });
});

describe("endpointOf", () => {
  it("falls back for an unparseable url", () => {
    expect(endpointOf("not a url")).toBe("invalid-url");
  });
});
