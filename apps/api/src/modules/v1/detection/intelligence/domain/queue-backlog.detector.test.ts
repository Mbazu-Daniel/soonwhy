import { describe, expect, it } from "vitest";
import { detectQueueBacklog } from "./queue-backlog.detector";
import type { QueueMetricSample } from "./queue-backlog.detector.types";

function series(state: string, values: number[], offset = 0, queue = "emails"): QueueMetricSample[] {
  return values.map((value, index) => ({
    timestamp: new Date(Date.UTC(2026, 10, 23, 10, offset + index)).toISOString(),
    service: "worker",
    queue,
    state,
    value,
  }));
}

describe("detectQueueBacklog", () => {
  it("flags a backlog that grew past the floor", () => {
    const [candidate] = detectQueueBacklog(series("waiting", [10, 25, 60]), []);

    expect(candidate).toMatchObject({ kind: "backlog", serviceName: "worker", queueName: "emails" });
    expect(candidate!.signal).toMatchObject({ waitingStart: 10, waitingEnd: 60 });
  });

  it("marks a fast-growing backlog critical", () => {
    const [candidate] = detectQueueBacklog(series("waiting", [10, 30, 80]), []);

    expect(candidate!.severity).toBe("critical");
  });

  it("compares against the baseline window when one exists", () => {
    const baseline = series("waiting", [40, 40, 40]);
    const current = series("waiting", [42, 44, 45], 10);

    expect(detectQueueBacklog(current, baseline)).toEqual([]);
  });

  it("flags failures that keep accumulating", () => {
    const [candidate] = detectQueueBacklog(series("failed", [2, 6, 12]), []);

    expect(candidate).toMatchObject({ kind: "failures", severity: "warning" });
  });

  it("ignores a small backlog and a flat failure count", () => {
    const samples = [...series("waiting", [2, 4, 6]), ...series("failed", [5, 5, 5])];

    expect(detectQueueBacklog(samples, [])).toEqual([]);
  });

  it("needs enough samples", () => {
    expect(detectQueueBacklog(series("waiting", [10, 80]), [])).toEqual([]);
  });

  it("keeps queues separate", () => {
    const samples = [...series("waiting", [10, 25, 60], 0, "emails"), ...series("waiting", [5, 5, 5], 0, "reports")];

    expect(detectQueueBacklog(samples, []).map((candidate) => candidate.queueName)).toEqual(["emails"]);
  });

  it("keeps the full queue name when it contains the old key delimiter", () => {
    const [candidate] = detectQueueBacklog(series("waiting", [10, 25, 60], 0, "orders|retry"), []);

    expect(candidate).toMatchObject({ serviceName: "worker", queueName: "orders|retry" });
  });
});
