import { describe, expect, it, vi } from "vitest";
import { QuickwitService } from "@soonwhy/shared";
import { MetricsRepository } from "./metrics.repository";

describe("MetricsRepository.queryOverview", () => {
  it("gets request totals and timeline in two searches", async () => {
    const search = vi.fn()
      .mockResolvedValueOnce({
        num_hits: 10,
        aggregations: {
          average: { value: 42 },
          latency: { values: { "50.0": 30, "95.0": 80, "99.0": 95 } },
          status: { buckets: [
            { key: "2xx", doc_count: 8 },
            { key: "4xx", doc_count: 1 },
            { key: "5xx", doc_count: 1 },
          ] },
          over_time: { buckets: [{
            key_as_string: "2026-12-01T00:00:00Z",
            doc_count: 10,
            latency: { values: { "50.0": 30, "95.0": 80, "99.0": 95 } },
            status: { buckets: [
              { key: "2xx", doc_count: 8 },
              { key: "4xx", doc_count: 1 },
              { key: "5xx", doc_count: 1 },
            ] },
          }] },
        },
      })
      .mockResolvedValueOnce({
        num_hits: 2,
        aggregations: { over_time: { buckets: [{ key_as_string: "2026-12-01T00:00:00Z", doc_count: 2 }] } },
      });
    const repository = new MetricsRepository({ search } as unknown as QuickwitService);

    const result = await repository.queryOverview({
      orgId: "org",
      projectId: "project",
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-02T00:00:00.000Z",
      interval: "1h",
    });

    expect(search).toHaveBeenCalledTimes(2);
    expect(result.summary).toEqual({
      total: 10,
      average: 42,
      p50: 30,
      p95: 80,
      p99: 95,
      status: { _2xx: 8, _3xx: 0, _4xx: 1, _5xx: 1 },
    });
    expect(result.buckets).toEqual([{
      bucket: "2026-12-01T00:00:00Z",
      count: 10,
      p50: 30,
      p95: 80,
      p99: 95,
      _2xx: 8,
      _3xx: 0,
      _4xx: 1,
      _5xx: 1,
    }]);
  });
});
