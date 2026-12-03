import { describe, expect, it } from "vitest";
import { combineTimings, histogramTimingSearch, histogramTimingsByQueue, queueSearch, summarizeQueues, timingSearch } from "./queue-metrics";
import type { HistogramSource } from "./percentiles.types";
import type { QueueBucket } from "./queue-metrics.types";

function bucket(key: string, queue: string, states: Record<string, number>): QueueBucket {
  return {
    key_as_string: key,
    by_queue: {
      buckets: [{
        key: queue,
        by_state: { buckets: Object.entries(states).map(([state, value]) => ({ key: state, average: { value } })) },
      }],
    },
  };
}

describe("summarizeQueues", () => {
  it("uses the latest bucket as the current counts and keeps the series", () => {
    const [emails] = summarizeQueues([
      bucket("2026-11-23T10:00:00Z", "emails", { waiting: 2, failed: 0 }),
      bucket("2026-11-23T10:05:00Z", "emails", { waiting: 40, active: 3, failed: 5 }),
    ]);

    expect(emails!.current).toEqual({ waiting: 40, active: 3, delayed: 0, failed: 5, completed: 0, paused: 0 });
    expect(emails!.series).toHaveLength(2);
  });

  it("separates queues and sorts them by name", () => {
    const names = summarizeQueues([
      bucket("t1", "zeta", { waiting: 1 }),
      bucket("t1", "alpha", { waiting: 1 }),
    ]).map((queue) => queue.name);

    expect(names).toEqual(["alpha", "zeta"]);
  });

  it("ignores unknown states and non-numeric values", () => {
    const [queue] = summarizeQueues([bucket("t1", "emails", { waiting: 3, bogus: 9 })]);

    expect(queue!.current.waiting).toBe(3);
    expect(queue!.current).not.toHaveProperty("bogus");
  });

  it("returns nothing when no queue metrics exist", () => {
    expect(summarizeQueues([])).toEqual([]);
  });
});

describe("queueSearch", () => {
  it("filters on the queue metric and falls back to a safe interval", () => {
    const search = queueSearch({ from: "2026-11-23T10:00:00Z", to: "2026-11-23T11:00:00Z", interval: "weird" });

    expect(search.filter).toContain("bullmq.queue.jobs");
    expect(JSON.stringify(search.aggregations)).toContain('"fixed_interval":"5m"');
  });
});

import { completedJobsSearch, failedJobsSearch, timingsByQueue, toCompletedJob, toFailedJob, withTimings } from "./queue-metrics";

describe("timingsByQueue", () => {
  it("reads duration and wait percentiles per queue", () => {
    const timings = timingsByQueue([{
      key: "emails",
      by_name: {
        buckets: [
          { key: "bullmq.job.duration", doc_count: 12, latency: { values: { "50.0": 80, "95.0": 400 } } },
          { key: "bullmq.job.wait", doc_count: 12, latency: { values: { "95.0": 2500 } } },
        ],
      },
    }]);

    expect(timings.get("emails")).toEqual({ jobs: 12, durationP50: 80, durationP95: 400, waitP95: 2500 });
  });

  it("attaches timings only to queues that have them", () => {
    const zero = { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0 };
    const queues = [
      { name: "emails", current: zero, series: [] },
      { name: "reports", current: zero, series: [] },
    ];
    const merged = withTimings(queues, new Map([["emails", { jobs: 1, durationP50: 1, durationP95: 2, waitP95: 3 }]]));

    expect(merged[0]!.timings?.durationP95).toBe(2);
    expect(merged[1]!.timings).toBeUndefined();
  });
});

describe("failed jobs", () => {
  it("filters by event and optional queue and caps the limit", () => {
    const search = failedJobsSearch({ from: "2026-11-23T00:00:00Z", to: "2026-11-24T00:00:00Z", queue: "emails", limit: 5000 });

    expect(search.filter).toContain("bullmq.job.failed");
    expect(search.filter).toContain("emails");
    expect(search.maxHits).toBe(100);
  });

  it("reads a failed job from object or JSON-string attributes", () => {
    const attributes = { event: "bullmq.job.failed", queue: "emails", jobId: "7", jobName: "welcome", attemptsMade: 2, maxAttempts: 3, willRetry: true, failedReason: "smtp refused", jobData: "{}" };

    expect(toFailedJob({ timestamp: "t", attributes })).toMatchObject({ jobId: "7", willRetry: true, failedReason: "smtp refused", jobData: "{}" });
    expect(toFailedJob({ timestamp: "t", attributes: JSON.stringify(attributes) })?.queue).toBe("emails");
  });

  it("drops rows that are not failed-job logs", () => {
    expect(toFailedJob({ timestamp: "t", attributes: { event: "other" } })).toBeUndefined();
    expect(toFailedJob({ attributes: { event: "bullmq.job.failed" } })).toBeUndefined();
  });
});

const BOUNDS = [10, 50, 100];

function histogram(name: string, queue: string, counts: number[], extra: Partial<HistogramSource> = {}): HistogramSource {
  return { name, attributes: { queue }, histogramExplicitBounds: BOUNDS, histogramBucketCounts: counts, aggregationTemporality: "delta", ...extra };
}

describe("histogram job timings", () => {
  it("merges every interval of a queue into one job count and percentiles", () => {
    const timings = histogramTimingsByQueue([
      histogram("bullmq.job.duration", "emails", [5, 5, 0, 0]),
      histogram("bullmq.job.duration", "emails", [0, 10, 0, 0]),
      histogram("bullmq.job.wait", "emails", [20, 0, 0, 0]),
      histogram("bullmq.job.duration", "billing", [0, 0, 1, 0]),
    ]);

    expect(timings.get("emails")).toMatchObject({ jobs: 20 });
    expect(timings.get("emails")!.durationP95).toBeGreaterThan(timings.get("emails")!.durationP50);
    expect(timings.get("emails")!.waitP95).toBeLessThanOrEqual(10);
    expect(timings.get("billing")!.jobs).toBe(1);
  });

  it("turns cumulative histograms into the increase between reports", () => {
    const first = histogram("bullmq.job.duration", "emails", [4, 0, 0, 0], { aggregationTemporality: "cumulative", timestamp: "2026-11-28T10:00:00Z" });
    const second = histogram("bullmq.job.duration", "emails", [4, 6, 0, 0], { aggregationTemporality: "cumulative", timestamp: "2026-11-28T10:01:00Z" });

    expect(histogramTimingsByQueue([second, first]).get("emails")!.jobs).toBe(6);
  });

  it("skips points without a queue", () => {
    expect(histogramTimingsByQueue([{ name: "bullmq.job.duration", histogramExplicitBounds: BOUNDS, histogramBucketCounts: [1, 0, 0, 0] }]).size).toBe(0);
  });

  it("keeps the per-event numbers and histogram numbers apart in the queries", () => {
    expect(timingSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z" }).filter).toContain('NOT metricType:"histogram"');
    expect(histogramTimingSearch({ from: "2026-11-28T10:00:00Z", to: "2026-11-28T11:00:00Z" }).filter).toContain('AND metricType:"histogram"');
  });

  it("adds job counts from both sources and takes percentiles from the larger one", () => {
    const events = new Map([["emails", { jobs: 3, durationP50: 1, durationP95: 2, waitP95: 3 }]]);
    const histograms = new Map([["emails", { jobs: 10, durationP50: 20, durationP95: 40, waitP95: 5 }], ["billing", { jobs: 2, durationP50: 1, durationP95: 1, waitP95: 1 }]]);

    expect(combineTimings(events, histograms).get("emails")).toEqual({ jobs: 13, durationP50: 20, durationP95: 40, waitP95: 5 });
    expect(combineTimings(events, histograms).get("billing")!.jobs).toBe(2);
  });
});

describe("failed job detail", () => {
  it("carries the stack trace and processing time when the SDK sent them", () => {
    const attributes = { event: "bullmq.job.failed", queue: "emails", jobId: "7", attemptsMade: 1, maxAttempts: 1, failedReason: "x", stacktrace: "Error: x\n  at send", durationMs: "120", waitMs: 40 };

    expect(toFailedJob({ timestamp: "t", attributes })).toMatchObject({ stacktrace: "Error: x\n  at send", durationMs: 120, waitMs: 40 });
  });

  it("leaves detail fields out when they are absent or not numbers", () => {
    const job = toFailedJob({ timestamp: "t", attributes: { event: "bullmq.job.failed", queue: "q", durationMs: "soon" } });

    expect(job).not.toHaveProperty("stacktrace");
    expect(job).not.toHaveProperty("durationMs");
    expect(job).not.toHaveProperty("waitMs");
  });
});

describe("completed jobs", () => {
  it("filters by the completed event and caps the limit", () => {
    const search = completedJobsSearch({ from: "2026-11-23T00:00:00Z", to: "2026-11-24T00:00:00Z", queue: "emails", limit: 5000 });

    expect(search.filter).toContain("bullmq.job.completed");
    expect(search.filter).not.toContain("bullmq.job.failed");
    expect(search.filter).toContain("emails");
    expect(search.maxHits).toBe(100);
  });

  it("reads a completed job from object or JSON-string attributes", () => {
    const attributes = { event: "bullmq.job.completed", queue: "emails", jobId: "9", jobName: "welcome", attemptsMade: 1, durationMs: 300, waitMs: 500 };

    expect(toCompletedJob({ timestamp: "t", attributes })).toEqual({ timestamp: "t", queue: "emails", jobId: "9", jobName: "welcome", attemptsMade: 1, durationMs: 300, waitMs: 500 });
    expect(toCompletedJob({ timestamp: "t", attributes: JSON.stringify(attributes) })?.jobId).toBe("9");
  });

  it("drops rows that are not completed-job logs", () => {
    expect(toCompletedJob({ timestamp: "t", attributes: { event: "bullmq.job.failed" } })).toBeUndefined();
    expect(toCompletedJob({ attributes: { event: "bullmq.job.completed" } })).toBeUndefined();
  });
});
