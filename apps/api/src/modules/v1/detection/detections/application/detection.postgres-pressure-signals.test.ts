import { describe, expect, it, vi } from "vitest";
import { detectPostgresPressureSignals } from "./detection.postgres-pressure-signals";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

const hit = (minute: number, name: string, value: number) => ({
  _source: { timestamp: new Date(Date.UTC(2026, 10, 23, 10, minute)).toISOString(), service: "api", name, value, attributes: { instance: "main" } },
});

function harness(hits: unknown[], enabled = true) {
  const persisted: FindingDraft[] = [];
  const search = vi.fn().mockResolvedValue({ hits });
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

describe("detectPostgresPressureSignals", () => {
  it("persists a postgres_pressure finding on the reporting service for a deadlock", async () => {
    const { deps, context, persisted } = harness([hit(1, "postgres.deadlocks", 2)]);

    await detectPostgresPressureSignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({ type: "postgres_pressure", serviceName: "api", orgId: "org-1", projectId: "project-1", title: "Postgres deadlocks (main)" });
  });

  it("queries only the postgres metrics for this project", async () => {
    const { deps, context, search } = harness([]);
    await detectPostgresPressureSignals(deps, context);
    expect(JSON.stringify(search.mock.calls[0])).toContain("postgres.locks.waiting");
  });

  it("stays quiet when healthy", async () => {
    const { deps, context, persisted } = harness([hit(1, "postgres.locks.waiting", 0)]);
    await detectPostgresPressureSignals(deps, context);
    expect(persisted).toEqual([]);
  });

  it("does not query when disabled", async () => {
    const { deps, context, search } = harness([], false);
    await detectPostgresPressureSignals(deps, context);
    expect(search).not.toHaveBeenCalled();
  });
});
