import { describe, expect, it, vi } from "vitest";
import { detectWebhookDeliverySignals } from "./detection.webhook-delivery-signals";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

function hit(ok: boolean, durationMs = 100) {
  return { _source: { timestamp: "2026-11-23T10:20:00Z", attributes: { event: "webhook.delivery", direction: "outbound", endpoint: "customer.example.com/hook", ok, durationMs } } };
}

function harness(current: ReturnType<typeof hit>[], baseline: ReturnType<typeof hit>[], enabled = true) {
  const persisted: FindingDraft[] = [];
  const search = vi.fn().mockResolvedValueOnce({ hits: current }).mockResolvedValueOnce({ hits: baseline });
  const deps = {
    quickwit: { search },
    persist: async (draft: FindingDraft) => {
      persisted.push(draft);
      return draft as never;
    },
  } as unknown as DetectionStageDeps;
  const context = {
    orgId: "org-1",
    projectId: "project-1",
    start: new Date("2026-11-23T10:15:00Z"),
    end: new Date("2026-11-23T10:30:00Z"),
    detectorEnabled: () => enabled,
  } as unknown as DetectionStageContext;
  return { deps, context, persisted, search };
}

const many = (count: number, ok: boolean) => Array.from({ length: count }, () => hit(ok));

describe("detectWebhookDeliverySignals", () => {
  it("raises a finding when a customer endpoint starts failing", async () => {
    const { deps, context, persisted } = harness([...many(10, false), ...many(10, true)], many(20, true));

    await detectWebhookDeliverySignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({ type: "webhook_degradation", serviceName: "webhook:customer.example.com/hook" });
  });

  it("stays quiet for a healthy endpoint", async () => {
    const { deps, context, persisted } = harness(many(20, true), many(20, true));

    await detectWebhookDeliverySignals(deps, context);

    expect(persisted).toHaveLength(0);
  });

  it("does nothing when the detector is disabled", async () => {
    const { deps, context, search } = harness([], [], false);

    await detectWebhookDeliverySignals(deps, context);

    expect(search).not.toHaveBeenCalled();
  });

  it("skips the stage when the search fails", async () => {
    const { deps, context, persisted } = harness([], []);
    (deps.quickwit.search as ReturnType<typeof vi.fn>).mockReset().mockRejectedValue(new Error("down"));

    await expect(detectWebhookDeliverySignals(deps, context)).resolves.toEqual([]);
    expect(persisted).toHaveLength(0);
  });
});
