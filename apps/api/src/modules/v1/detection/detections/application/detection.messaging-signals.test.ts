import { describe, expect, it, vi } from "vitest";
import { detectMessagingSignals } from "./detection.messaging-signals";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

type SpanSource = {
  service: string;
  traceId: string;
  spanId: string;
  duration: number;
  dependencyType: string;
  dependencyName: string;
  statusCode?: number;
  errorType?: string;
};

function spans(count: number, overrides: Partial<SpanSource>): { _source: SpanSource }[] {
  return Array.from({ length: count }, (_, index) => ({
    _source: {
      service: "checkout-api",
      traceId: `trace-${index}`,
      spanId: `span-${index}`,
      duration: 10,
      dependencyType: "queue",
      dependencyName: "emails",
      ...overrides,
    },
  }));
}

function harness(current: unknown[], baseline: unknown[], disabled: string[] = []) {
  const persisted: FindingDraft[] = [];
  const search = vi.fn()
    .mockResolvedValueOnce({ hits: current })
    .mockResolvedValueOnce({ hits: baseline });
  const deps = {
    quickwit: { search },
    cachedQuery: (_label: string, _org: string, _project: string, _start: number, _end: number, load: () => Promise<unknown>) => load(),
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
    detectorEnabled: (key: string) => !disabled.includes(key),
  } as unknown as DetectionStageContext;
  return { deps, context, persisted, search };
}

describe("detectMessagingSignals", () => {
  it("raises a queue finding when latency and errors both degrade", async () => {
    const current = spans(10, { duration: 400, errorType: "timeout" });
    const baseline = spans(10, { duration: 20 });
    const { deps, context, persisted } = harness(current, baseline);

    await detectMessagingSignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      type: "queue_degradation",
      serviceName: "checkout-api",
      orgId: "org-1",
      projectId: "project-1",
    });
    expect(persisted[0]!.title).toContain("emails");
  });

  it("raises a redis finding for slow failing redis spans", async () => {
    const current = spans(10, { dependencyType: "redis", dependencyName: "redis-main", duration: 300, errorType: "ECONNRESET" });
    const { deps, context, persisted } = harness(current, []);

    await detectMessagingSignals(deps, context);

    expect(persisted.map((draft) => draft.type)).toEqual(["redis_degradation"]);
  });

  it("stays quiet for healthy queue spans", async () => {
    const { deps, context, persisted } = harness(spans(10, {}), spans(10, {}));

    await detectMessagingSignals(deps, context);

    expect(persisted).toEqual([]);
  });

  it("raises a throughput finding when queue traffic drops", async () => {
    const current = spans(6, {});
    const baseline = spans(30, {});
    const { deps, context, persisted } = harness(current, baseline, ["queue_degradation"]);
    context.end = new Date(context.start.getTime() + 15 * 60_000);

    await detectMessagingSignals(deps, context);

    expect(persisted.map((draft) => draft.type)).toEqual(["queue_throughput"]);
    expect(persisted[0]!.title).toContain("dropped");
  });

  it("skips throughput when the window is not the standard length", async () => {
    const { deps, context, persisted } = harness(spans(6, {}), spans(30, {}), ["queue_degradation"]);
    context.end = new Date(context.start.getTime() + 20 * 60_000);

    await detectMessagingSignals(deps, context);

    expect(persisted).toEqual([]);
  });

  it("skips the search when both detectors are disabled", async () => {
    const { deps, context, persisted, search } = harness([], [], ["queue_degradation", "queue_throughput", "redis_degradation"]);

    await detectMessagingSignals(deps, context);

    expect(search).not.toHaveBeenCalled();
    expect(persisted).toEqual([]);
  });
});
