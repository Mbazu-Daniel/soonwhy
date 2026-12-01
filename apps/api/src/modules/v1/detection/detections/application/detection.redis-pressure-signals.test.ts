import { describe, expect, it, vi } from "vitest";
import { detectRedisPressureSignals } from "./detection.redis-pressure-signals";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

function hit(minute: number, name: string, value: number) {
  return {
    _source: {
      timestamp: new Date(Date.UTC(2026, 10, 23, 10, minute)).toISOString(),
      service: "api",
      name,
      value,
      attributes: { instance: "cache" },
    },
  };
}

function harness(current: unknown[], baseline: unknown[], enabled = true) {
  const persisted: FindingDraft[] = [];
  const search = vi.fn().mockResolvedValueOnce({ hits: current }).mockResolvedValueOnce({ hits: baseline });
  const deps = {
    quickwit: { search },
    cachedQuery: (_l: string, _o: string, _p: string, _s: number, _e: number, load: () => Promise<unknown>) => load(),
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
    detectorEnabled: () => enabled,
  } as unknown as DetectionStageContext;
  return { deps, context, persisted, search };
}

describe("detectRedisPressureSignals", () => {
  it("persists a redis_pressure finding on the reporting service when keys are evicted", async () => {
    const { deps, context, persisted } = harness([hit(0, "redis.evictions", 12)], []);

    await detectRedisPressureSignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      type: "redis_pressure",
      serviceName: "api",
      orgId: "org-1",
      projectId: "project-1",
      title: "Redis is evicting keys (cache)",
    });
  });

  it("queries only the project's redis metrics, current window then baseline", async () => {
    const { deps, context, search } = harness([], []);

    await detectRedisPressureSignals(deps, context);

    expect(search).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(search.mock.calls[0])).toContain("redis.memory.used");
  });

  it("does nothing when healthy", async () => {
    const { deps, context, persisted } = harness([hit(0, "redis.hit_rate", 97)], []);
    await detectRedisPressureSignals(deps, context);
    expect(persisted).toEqual([]);
  });

  it("does not query when disabled", async () => {
    const { deps, context, search } = harness([], [], false);
    await detectRedisPressureSignals(deps, context);
    expect(search).not.toHaveBeenCalled();
  });
});
