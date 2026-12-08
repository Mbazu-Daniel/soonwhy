import { describe, expect, it, vi } from "vitest";
import { LogsRepository } from "./logs.repository";

const filter = {
  orgId: "org",
  projectId: "project",
  from: "2026-12-02T00:00:00.000Z",
  to: "2026-12-03T00:00:00.000Z",
  level: "all",
  service: "",
  q: "",
};

describe("LogsRepository.queryLogs", () => {
  it("returns page rows and histogram aggregations from the same search", async () => {
    const search = vi.fn().mockResolvedValue({
      hits: [{ _source: { id: "row-1", timestamp: filter.to, attributes: {} } }],
      num_hits: 4,
      aggregations: { timeline: { buckets: [{ key: 1, doc_count: 4 }] }, levels: { buckets: [] }, services: { buckets: [] } },
    });
    const repository = new LogsRepository({ search } as never);

    const result = await repository.queryLogs({ ...filter, limit: 50, offset: 0 }, true);

    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]?.[2]).toMatchObject({
      maxHits: 50,
      startOffset: 0,
      aggregations: {
        timeline: { date_histogram: { field: "timestamp", fixed_interval: "1800s", min_doc_count: 0 } },
        levels: { terms: { field: "level", size: 10 } },
        services: { terms: { field: "service", size: 25 } },
      },
    });
    expect(result).toMatchObject({ rows: [{ id: "row-1" }], total: 4, aggregations: { timeline: { buckets: [{ doc_count: 4 }] } } });
  });

  it("does not add an unbounded histogram aggregation for ranges beyond 90 days", async () => {
    const search = vi.fn().mockResolvedValue({ hits: [], num_hits: 0 });
    const repository = new LogsRepository({ search } as never);

    await repository.queryLogs({
      ...filter,
      from: "2026-08-01T00:00:00.000Z",
      limit: 50,
      offset: 0,
    }, true);

    expect(search.mock.calls[0]?.[2]).not.toHaveProperty("aggregations");
  });
});
