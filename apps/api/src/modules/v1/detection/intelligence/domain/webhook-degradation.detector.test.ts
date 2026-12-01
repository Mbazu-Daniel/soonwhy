import { describe, expect, it } from "vitest";
import { detectWebhookDegradation } from "./webhook-degradation.detector";
import type { WebhookStats } from "./webhook-degradation.detector.types";

function stats(overrides: Partial<WebhookStats> = {}): WebhookStats {
  return { channelId: "c1", urlHost: "hooks.example.com", attempts: 20, failed: 0, p95Ms: 200, ...overrides };
}

describe("detectWebhookDegradation", () => {
  it("flags a failure rate that rose against the baseline", () => {
    const [candidate] = detectWebhookDegradation([stats({ failed: 10 })], [stats({ failed: 1 })]);

    expect(candidate).toMatchObject({ serviceName: "webhook:hooks.example.com", severity: "warning" });
    expect(candidate!.signal.degradationSignals).toEqual(["failures"]);
  });

  it("marks near-total failure critical", () => {
    const [candidate] = detectWebhookDegradation([stats({ failed: 19 })], []);

    expect(candidate!.severity).toBe("critical");
  });

  it("does not alert on a chronically failing endpoint that did not get worse", () => {
    expect(detectWebhookDegradation([stats({ failed: 8 })], [stats({ failed: 8 })])).toEqual([]);
  });

  it("flags slow deliveries that regressed", () => {
    const [candidate] = detectWebhookDegradation([stats({ p95Ms: 4000 })], [stats({ p95Ms: 300 })]);

    expect(candidate!.signal.degradationSignals).toEqual(["latency"]);
  });

  it("stays quiet when slow but no worse than before", () => {
    expect(detectWebhookDegradation([stats({ p95Ms: 2500 })], [stats({ p95Ms: 2400 })])).toEqual([]);
  });

  it("needs enough attempts", () => {
    expect(detectWebhookDegradation([stats({ attempts: 3, failed: 3 })], [])).toEqual([]);
  });

  it("keeps endpoints separate", () => {
    const current = [stats({ failed: 15 }), stats({ channelId: "c2", urlHost: "other.example.com" })];

    expect(detectWebhookDegradation(current, []).map((candidate) => candidate.urlHost)).toEqual(["hooks.example.com"]);
  });
});
