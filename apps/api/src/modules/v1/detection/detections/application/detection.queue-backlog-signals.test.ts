import { describe, expect, it, vi } from "vitest";
import { detectQueueBacklogSignals } from "./detection.queue-backlog-signals";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

function hit(minute: number, state: string, value: number, queue = "emails") {
  return {
    _source: {
      timestamp: new Date(Date.UTC(2026, 10, 23, 10, minute)).toISOString(),
      service: "worker",
      name: "bullmq.queue.jobs",
      value,
      attributes: { queue, state },
    },
  };
}

function harness(current: unknown[], baseline: unknown[], enabled = true) {
  const persisted: FindingDraft[] = [];
  const search = vi.fn().mockResolvedValueOnce({ hits: current }).mockResolvedValueOnce({ hits: baseline });
  const deps = {
    quickwit: { search },
    cachedQuery: (_l: string, _o: string, _p: string, _s: number, _e: number, load: () => Promise<unknown>) => load(),
    detectorSettings: {},
    persist: async (draft: FindingDraft) => {
      persisted.push(draft);
      return draft as never;
    },
  } as unknown as DetectionStageDeps;
  const context = {
    orgId: "org-1",
    projectId: "project-1",
    start: new Date("2026-11-23T10:00:00Z"),
    end: new Date("2026-11-23T10:15:00Z"),
    startTimestamp: 1_000_000,
    endTimestamp: 1_000_900,
    settings: {},
    detectorEnabled: () => enabled,
  } as unknown as DetectionStageContext;
  return { deps, context, persisted, search };
}

describe("detectQueueBacklogSignals", () => {
  it("persists a queue_backlog finding for a growing backlog", async () => {
    const current = [hit(0, "waiting", 10), hit(1, "waiting", 30), hit(2, "waiting", 90)];
    const { deps, context, persisted } = harness(current, []);

    await detectQueueBacklogSignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      type: "queue_backlog",
      serviceName: "worker",
      severity: "critical",
      observedValue: 90,
    });
    expect(persisted[0]!.title).toContain("emails");
  });

  it("persists a failures finding when failed jobs accumulate", async () => {
    const current = [hit(0, "failed", 1), hit(1, "failed", 5), hit(2, "failed", 9)];
    const { deps, context, persisted } = harness(current, []);

    await detectQueueBacklogSignals(deps, context);

    expect(persisted[0]!.title).toContain("Failed jobs");
    expect(persisted[0]!.observedValue).toBe(9);
  });

  it("ignores rows missing queue attributes", async () => {
    const broken = [{ _source: { timestamp: "2026-11-23T10:00:00Z", service: "worker", value: 5 } }];
    const { deps, context, persisted } = harness(broken, []);

    await detectQueueBacklogSignals(deps, context);

    expect(persisted).toEqual([]);
  });

  it("does nothing and skips the search when disabled", async () => {
    const { deps, context, persisted, search } = harness([], [], false);

    await detectQueueBacklogSignals(deps, context);

    expect(search).not.toHaveBeenCalled();
    expect(persisted).toEqual([]);
  });
});
