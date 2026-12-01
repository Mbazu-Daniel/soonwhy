import { describe, expect, it } from "vitest";
import { poolSearch, slowQueriesSearch, summarizePools, summarizeSlowQueries } from "./database-metrics";

const range = { from: "2026-11-23T10:00:00Z", to: "2026-11-23T11:00:00Z" };

describe("slowQueriesSearch", () => {
  it("looks at database spans and orders queries by total time", () => {
    const search = slowQueriesSearch(range);
    expect(search.filter).toContain("dependencyType");
    expect(JSON.stringify(search.aggregations)).toContain('"order":{"total":"desc"}');
  });
});

describe("summarizeSlowQueries", () => {
  it("computes the average from total time and call count", () => {
    const [query] = summarizeSlowQueries([
      { key: "SELECT * FROM orders WHERE id = ?", doc_count: 4, total: { value: 800 }, max: { value: 500 }, latency: { values: { "95.0": 480 } }, system: { buckets: [{ key: "postgresql" }] } },
    ]);
    expect(query).toMatchObject({ calls: 4, totalMs: 800, avgMs: 200, p95Ms: 480, maxMs: 500, system: "postgresql" });
  });

  it("drops empty keys and sorts by total time", () => {
    const result = summarizeSlowQueries([
      { key: "a", doc_count: 1, total: { value: 10 } },
      { key: "", doc_count: 5, total: { value: 999 } },
      { key: "b", doc_count: 1, total: { value: 50 } },
    ]);
    expect(result.map((query) => query.query)).toEqual(["b", "a"]);
  });

  it("truncates very long query text", () => {
    const [query] = summarizeSlowQueries([{ key: "x".repeat(900), doc_count: 1, total: { value: 1 } }]);
    expect(query!.query).toHaveLength(500);
  });
});

describe("pools", () => {
  it("requests the four pool metrics", () => {
    expect(poolSearch(range).filter).toContain("db.client.connection.pending_requests");
  });

  it("computes utilization from used connections and the pool maximum", () => {
    const pools = summarizePools([
      {
        key: "api",
        by_pool: {
          buckets: [
            {
              key: "main",
              by_name: {
                buckets: [
                  { key: "db.client.connection.count", by_state: { buckets: [{ key: "used", average: { value: 18 } }, { key: "idle", average: { value: 2 } }] } },
                  { key: "db.client.connection.max", average: { value: 20 } },
                  { key: "db.client.connection.pending_requests", peak: { value: 7 } },
                  { key: "db.client.connection.timeouts", total: { value: 3 } },
                ],
              },
            },
          ],
        },
      },
    ]);

    expect(pools).toEqual([{ service: "api", pool: "main", used: 18, idle: 2, max: 20, utilization: 90, peakPending: 7, timeouts: 3 }]);
  });

  it("has no utilization without a maximum and sorts the busiest first", () => {
    const pool = (service: string, used: number, max: number | null) => ({
      key: service,
      by_pool: {
        buckets: [{
          key: "p",
          by_name: {
            buckets: [
              { key: "db.client.connection.count", by_state: { buckets: [{ key: "used", average: { value: used } }] } },
              ...(max ? [{ key: "db.client.connection.max", average: { value: max } }] : []),
            ],
          },
        }],
      },
    });
    const result = summarizePools([pool("low", 1, 10), pool("none", 5, null), pool("high", 9, 10)]);
    expect(result.map((entry) => entry.service)).toEqual(["high", "low", "none"]);
    expect(result[2]!.utilization).toBeNull();
  });
});
