import { describe, expect, it, vi } from "vitest";
import { detectWebSocketSignals } from "./detection.websocket-signals";
import type { DetectionStageContext, DetectionStageDeps, FindingDraft } from "./detection.stage.types";

function totals(closed: number, errors = 0) {
  return {
    aggregations: {
      by_service: {
        buckets: [{
          key: "chat-api",
          by_server: {
            buckets: [{
              key: "chat",
              by_name: {
                buckets: [
                  { key: "websocket.connection.closed", total: { value: closed } },
                  { key: "websocket.errors", total: { value: errors } },
                  { key: "websocket.connections", latest: { value: 40 } },
                ],
              },
            }],
          },
        }],
      },
    },
  };
}

function abnormal(count: number) {
  return { aggregations: { by_service: { buckets: [{ key: "chat-api", by_server: { buckets: [{ key: "chat", doc_count: count }] } }] } } };
}

function harness(responses: unknown[], enabled = true) {
  const persisted: FindingDraft[] = [];
  const search = vi.fn();
  for (const response of responses) search.mockResolvedValueOnce(response);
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

describe("detectWebSocketSignals", () => {
  it("persists a finding against the real service when clients start dropping", async () => {
    const { deps, context, persisted } = harness([totals(100), abnormal(60), totals(100), abnormal(3)]);

    await detectWebSocketSignals(deps, context);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({ type: "websocket_degradation", serviceName: "chat-api", severity: "warning" });
    expect(persisted[0]!.title).toContain("chat");
  });

  it("stays quiet when closes look normal", async () => {
    const { deps, context, persisted } = harness([totals(100), abnormal(2), totals(100), abnormal(2)]);

    await detectWebSocketSignals(deps, context);

    expect(persisted).toEqual([]);
  });

  it("skips the stage instead of failing the run when a query errors", async () => {
    const { deps, context } = harness([]);
    (deps.quickwit as unknown as { search: ReturnType<typeof vi.fn> }).search.mockImplementation(() => Promise.reject(new Error("quickwit down")));

    await expect(detectWebSocketSignals(deps, context)).resolves.toEqual([]);
  });

  it("does not query when disabled", async () => {
    const { deps, context, search } = harness([], false);

    await detectWebSocketSignals(deps, context);

    expect(search).not.toHaveBeenCalled();
  });
});
