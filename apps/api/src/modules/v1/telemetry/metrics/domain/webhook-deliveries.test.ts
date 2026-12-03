import { describe, expect, it } from "vitest";
import { filterWebhookDeliveries, summarizeWebhookEndpoints, toWebhookDelivery, webhookDeliveriesSearch } from "./webhook-deliveries";
import type { WebhookDelivery } from "./webhook-deliveries.types";

function delivery(overrides: Partial<WebhookDelivery>): WebhookDelivery {
  return { timestamp: "2026-11-23T10:00:00Z", direction: "outbound", endpoint: "hooks.example.com/orders", ok: true, ...overrides };
}

describe("webhookDeliveriesSearch", () => {
  it("filters by the delivery event and optionally by direction", () => {
    const search = webhookDeliveriesSearch({ from: "2026-11-23T00:00:00Z", to: "2026-11-24T00:00:00Z", direction: "inbound" });

    expect(search.filter).toContain("webhook.delivery");
    expect(search.filter).toContain("inbound");
    expect(search.maxHits).toBe(1000);
    expect(webhookDeliveriesSearch({ from: "2026-11-23T00:00:00Z", to: "2026-11-24T00:00:00Z" }).filter).not.toContain("inbound");
  });
});

describe("toWebhookDelivery", () => {
  const attributes = { event: "webhook.delivery", direction: "outbound", endpoint: "hooks.example.com/orders", ok: false, eventType: "order.paid", statusCode: "503", durationMs: 120, attempt: 2, maxAttempts: 5, error: "upstream unavailable" };

  it("reads a delivery from object or JSON-string attributes", () => {
    expect(toWebhookDelivery({ timestamp: "t", attributes })).toEqual({ timestamp: "t", direction: "outbound", endpoint: "hooks.example.com/orders", ok: false, eventType: "order.paid", statusCode: 503, durationMs: 120, attempt: 2, maxAttempts: 5, error: "upstream unavailable" });
    expect(toWebhookDelivery({ timestamp: "t", attributes: JSON.stringify(attributes) })?.statusCode).toBe(503);
  });

  it("reads signature verification and string booleans", () => {
    const row = toWebhookDelivery({ timestamp: "t", attributes: { ...attributes, ok: "false", signatureValid: "false" } });

    expect(row).toMatchObject({ ok: false, signatureValid: false });
  });

  it("drops rows that are not deliveries, lack an endpoint or have an unknown direction", () => {
    expect(toWebhookDelivery({ timestamp: "t", attributes: { event: "other" } })).toBeUndefined();
    expect(toWebhookDelivery({ timestamp: "t", attributes: { ...attributes, endpoint: "" } })).toBeUndefined();
    expect(toWebhookDelivery({ timestamp: "t", attributes: { ...attributes, direction: "sideways" } })).toBeUndefined();
    expect(toWebhookDelivery({ attributes })).toBeUndefined();
  });

  it("ignores detail fields that are not numbers", () => {
    const row = toWebhookDelivery({ timestamp: "t", attributes: { ...attributes, statusCode: "soon", durationMs: "" } });

    expect(row).not.toHaveProperty("statusCode");
    expect(row).not.toHaveProperty("durationMs");
  });
});

describe("summarizeWebhookEndpoints", () => {
  it("groups by direction and endpoint and reports success rate, percentiles and last failure", () => {
    const summaries = summarizeWebhookEndpoints([
      delivery({ timestamp: "2026-11-23T10:00:00Z", durationMs: 100 }),
      delivery({ timestamp: "2026-11-23T10:01:00Z", durationMs: 300, ok: false, statusCode: 503 }),
      delivery({ timestamp: "2026-11-23T10:02:00Z", durationMs: 200, statusCode: 200 }),
      delivery({ direction: "inbound", endpoint: "app.example.com/hooks/stripe" }),
    ]);

    const orders = summaries.find((summary) => summary.endpoint === "hooks.example.com/orders")!;
    expect(orders).toMatchObject({ direction: "outbound", attempts: 3, succeeded: 2, failed: 1, p50Ms: 200, p95Ms: 300, lastDeliveryAt: "2026-11-23T10:02:00Z", lastFailureAt: "2026-11-23T10:01:00Z", lastStatusCode: 200 });
    expect(orders.successRate).toBeCloseTo(2 / 3);
    expect(summaries).toHaveLength(2);
  });

  it("keeps outbound and inbound traffic to the same endpoint apart", () => {
    const summaries = summarizeWebhookEndpoints([delivery({}), delivery({ direction: "inbound" })]);

    expect(summaries).toHaveLength(2);
  });

  it("leaves percentiles empty when no duration was recorded and lists the worst endpoint first", () => {
    const summaries = summarizeWebhookEndpoints([
      delivery({ endpoint: "a.example.com/x" }),
      delivery({ endpoint: "b.example.com/x", ok: false }),
    ]);

    expect(summaries[0]!.endpoint).toBe("b.example.com/x");
    expect(summaries[0]).toMatchObject({ p50Ms: null, p95Ms: null, lastFailureAt: "2026-11-23T10:00:00Z" });
    expect(summaries[1]!.lastFailureAt).toBeNull();
  });

  it("returns nothing for no deliveries", () => {
    expect(summarizeWebhookEndpoints([])).toEqual([]);
  });
});

describe("filterWebhookDeliveries", () => {
  const rows = [delivery({}), delivery({ ok: false }), delivery({ endpoint: "other.example.com/y", ok: false })];

  it("filters by status and endpoint", () => {
    expect(filterWebhookDeliveries(rows, "all")).toHaveLength(3);
    expect(filterWebhookDeliveries(rows, "failed")).toHaveLength(2);
    expect(filterWebhookDeliveries(rows, "succeeded")).toHaveLength(1);
    expect(filterWebhookDeliveries(rows, "failed", "other.example.com/y")).toHaveLength(1);
  });
});

describe("webhook delivery linking", () => {
  const attributes = { event: "webhook.delivery", direction: "outbound", endpoint: "h.example.com/x", ok: false, deliveryId: "evt_1" };

  it("reads the delivery id from attributes and trace ids from the log row", () => {
    const delivery = toWebhookDelivery({ timestamp: "2026-01-01T00:00:00Z", attributes, traceId: "t".repeat(32), spanId: "s".repeat(16) });

    expect(delivery).toMatchObject({ deliveryId: "evt_1", traceId: "t".repeat(32), spanId: "s".repeat(16) });
  });

  it("omits empty trace ids", () => {
    const delivery = toWebhookDelivery({ timestamp: "2026-01-01T00:00:00Z", attributes, traceId: "" });

    expect(delivery).not.toHaveProperty("traceId");
  });

  it("filters to the attempts of one delivery", () => {
    const a = toWebhookDelivery({ timestamp: "2026-01-01T00:00:00Z", attributes })!;
    const b = toWebhookDelivery({ timestamp: "2026-01-01T00:00:01Z", attributes: { ...attributes, deliveryId: "evt_2" } })!;

    expect(filterWebhookDeliveries([a, b], "all", undefined, "evt_1")).toEqual([a]);
  });
});
