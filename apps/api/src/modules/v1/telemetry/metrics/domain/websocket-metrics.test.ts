import { describe, expect, it } from "vitest";
import { parseSeries, parseTotals, summarizeWebSockets, websocketAbnormalSearch, websocketSeriesSearch, websocketTotalsSearch } from "./websocket-metrics";

const range = { from: "2026-11-23T10:00:00Z", to: "2026-11-23T11:00:00Z" };

describe("parseTotals", () => {
  it("combines per-name sums with the abnormal close count for each service and server", () => {
    const rows = parseTotals(
      [{
        key: "chat-api",
        by_server: {
          buckets: [{
            key: "chat",
            by_name: {
              buckets: [
                { key: "websocket.connection.opened", total: { value: 120 } },
                { key: "websocket.connection.closed", total: { value: 100 } },
                { key: "websocket.errors", total: { value: 4 } },
                { key: "websocket.messages", total: { value: 5000 } },
                { key: "websocket.connections", latest: { value: 19.6 } },
              ],
            },
          }],
        },
      }],
      [{ key: "chat-api", by_server: { buckets: [{ key: "chat", doc_count: 30 }] } }],
    );

    expect(rows).toEqual([{ service: "chat-api", server: "chat", opened: 120, closed: 100, abnormalCloses: 30, errors: 4, messages: 5000, connections: 20 }]);
  });

  it("returns nothing when no websocket metrics exist", () => {
    expect(parseTotals([], [])).toEqual([]);
  });
});

describe("parseSeries and summarizeWebSockets", () => {
  it("builds a per-server series and attaches it to the totals", () => {
    const series = parseSeries([
      { key_as_string: "t1", by_server: { buckets: [{ key: "chat", by_name: { buckets: [{ key: "websocket.connections", average: { value: 10 } }, { key: "websocket.messages", total: { value: 300 } }] } }] } },
      { key_as_string: "t2", by_server: { buckets: [{ key: "chat", by_name: { buckets: [{ key: "websocket.connections", average: { value: 14 } }] } }] } },
    ]);
    const [summary] = summarizeWebSockets([{ service: "chat-api", server: "chat", opened: 0, closed: 0, abnormalCloses: 0, errors: 0, messages: 0, connections: 14 }], series);

    expect(summary!.series).toEqual([
      { bucket: "t1", connections: 10, messages: 300 },
      { bucket: "t2", connections: 14, messages: 0 },
    ]);
  });
});

describe("searches", () => {
  it("target the websocket metrics and only abnormal closes", () => {
    expect(websocketTotalsSearch(range).filter).toContain("websocket.connection.closed");
    expect(websocketAbnormalSearch(range).filter).toContain("attributes.abnormal:true");
    expect(JSON.stringify(websocketSeriesSearch({ ...range, interval: "bad" }).aggregations)).toContain('"fixed_interval":"5m"');
  });
});
