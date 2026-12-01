import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectWebhookSignals } from "./detection.webhook-signals";
import { webhookWindowStats } from "../../../notifications/application/webhook-attempts";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

vi.mock("../../../notifications/application/webhook-attempts", () => ({ webhookWindowStats: vi.fn() }));

const stats = (overrides = {}) => ({ channelId: "c1", urlHost: "hooks.example.com", attempts: 20, failed: 0, p95Ms: 200, ...overrides });

function harness(enabled = true) {
  const persisted: FindingDraft[] = [];
  const deps = {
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
  return { deps, context, persisted };
}

describe("detectWebhookSignals", () => {
  beforeEach(() => vi.mocked(webhookWindowStats).mockReset());

  it("persists a finding named after the failing endpoint host", async () => {
    vi.mocked(webhookWindowStats)
      .mockResolvedValueOnce([stats({ failed: 15 })])
      .mockResolvedValueOnce([stats({ failed: 1 })]);
    const { deps, context, persisted } = harness();

    await detectWebhookSignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      type: "webhook_degradation",
      serviceName: "webhook:hooks.example.com",
      orgId: "org-1",
      projectId: "project-1",
    });
  });

  it("reads the current and the previous window for the same project", async () => {
    vi.mocked(webhookWindowStats).mockResolvedValue([]);
    const { deps, context } = harness();

    await detectWebhookSignals(deps, context);

    const [current, baseline] = vi.mocked(webhookWindowStats).mock.calls;
    expect(current!.slice(0, 2)).toEqual(["org-1", "project-1"]);
    expect(baseline![3]).toEqual(current![2]);
  });

  it("skips the stage instead of failing the run when the query errors", async () => {
    vi.mocked(webhookWindowStats)
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce([]);
    const { deps, context, persisted } = harness();

    await expect(detectWebhookSignals(deps, context)).resolves.toEqual([]);
    expect(persisted).toEqual([]);
  });

  it("does not query when disabled", async () => {
    const { deps, context, persisted } = harness(false);

    await detectWebhookSignals(deps, context);

    expect(webhookWindowStats).not.toHaveBeenCalled();
    expect(persisted).toEqual([]);
  });
});
