import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import {
  MAX_WS_SERVERS,
  WS_CLOSED_METRIC,
  WS_CONNECTIONS_METRIC,
  WS_ERRORS_METRIC,
  WS_MESSAGES_METRIC,
  WS_METRIC_NAMES,
  WS_OPENED_METRIC,
} from "./websocket-metrics.constants";
import type {
  WebSocketAbnormalBucket,
  WebSocketPoint,
  WebSocketSeriesBucket,
  WebSocketSummary,
  WebSocketTotals,
  WebSocketTotalsBucket,
} from "./websocket-metrics.types";

const INTERVALS = new Set(["1m", "5m", "1h", "1d"]);

interface Range {
  from: string;
  to: string;
}

function window(range: Range) {
  return { startTimestamp: quickwitTimestamp(range.from), endTimestamp: quickwitTimestamp(range.to), maxHits: 0 };
}

const nameFilter = WS_METRIC_NAMES.map((name) => quickwitTerm("name", name)).join(" OR ");

export function websocketTotalsSearch(range: Range): TenantSearchInput {
  return {
    filter: nameFilter,
    ...window(range),
    aggregations: {
      by_service: {
        terms: { field: "service", size: MAX_WS_SERVERS },
        aggs: {
          by_server: {
            terms: { field: "attributes.server", size: MAX_WS_SERVERS },
            aggs: {
              by_name: {
                terms: { field: "name", size: WS_METRIC_NAMES.length },
                aggs: { total: { sum: { field: "value" } }, latest: { avg: { field: "value" } } },
              },
            },
          },
        },
      },
    },
  };
}

export function websocketAbnormalSearch(range: Range): TenantSearchInput {
  return {
    filter: `${quickwitTerm("name", WS_CLOSED_METRIC)} AND attributes.abnormal:true`,
    ...window(range),
    aggregations: {
      by_service: {
        terms: { field: "service", size: MAX_WS_SERVERS },
        aggs: { by_server: { terms: { field: "attributes.server", size: MAX_WS_SERVERS } } },
      },
    },
  };
}

export function websocketSeriesSearch(range: Range & { interval: string }): TenantSearchInput {
  return {
    filter: [WS_CONNECTIONS_METRIC, WS_MESSAGES_METRIC].map((name) => quickwitTerm("name", name)).join(" OR "),
    ...window(range),
    aggregations: {
      over_time: {
        date_histogram: {
          field: "timestamp",
          fixed_interval: INTERVALS.has(range.interval) ? range.interval : "5m",
          min_doc_count: 1,
        },
        aggs: {
          by_server: {
            terms: { field: "attributes.server", size: MAX_WS_SERVERS },
            aggs: {
              by_name: {
                terms: { field: "name", size: 2 },
                aggs: { average: { avg: { field: "value" } }, total: { sum: { field: "value" } } },
              },
            },
          },
        },
      },
    },
  };
}

function value(input: { value?: number | null } | undefined): number {
  const number = input?.value;
  return typeof number === "number" && Number.isFinite(number) ? number : 0;
}

export function parseTotals(
  totals: WebSocketTotalsBucket[],
  abnormal: WebSocketAbnormalBucket[],
): WebSocketTotals[] {
  const abnormalBy = new Map<string, number>();
  for (const service of abnormal) {
    for (const server of service.by_server?.buckets ?? []) abnormalBy.set(`${service.key}|${server.key}`, server.doc_count);
  }

  const rows: WebSocketTotals[] = [];
  for (const service of totals) {
    for (const server of service.by_server?.buckets ?? []) {
      const byName = new Map((server.by_name?.buckets ?? []).map((entry) => [entry.key, entry]));
      rows.push({
        service: service.key,
        server: server.key,
        opened: Math.round(value(byName.get(WS_OPENED_METRIC)?.total)),
        closed: Math.round(value(byName.get(WS_CLOSED_METRIC)?.total)),
        abnormalCloses: abnormalBy.get(`${service.key}|${server.key}`) ?? 0,
        errors: Math.round(value(byName.get(WS_ERRORS_METRIC)?.total)),
        messages: Math.round(value(byName.get(WS_MESSAGES_METRIC)?.total)),
        connections: Math.round(value(byName.get(WS_CONNECTIONS_METRIC)?.latest)),
      });
    }
  }
  return rows;
}

export function parseSeries(buckets: WebSocketSeriesBucket[]): Map<string, WebSocketPoint[]> {
  const series = new Map<string, WebSocketPoint[]>();
  for (const bucket of buckets) {
    for (const server of bucket.by_server?.buckets ?? []) {
      const byName = new Map((server.by_name?.buckets ?? []).map((entry) => [entry.key, entry]));
      const point: WebSocketPoint = {
        bucket: bucket.key_as_string ?? "",
        connections: Math.round(value(byName.get(WS_CONNECTIONS_METRIC)?.average)),
        messages: Math.round(value(byName.get(WS_MESSAGES_METRIC)?.total)),
      };
      series.set(server.key, [...(series.get(server.key) ?? []), point]);
    }
  }
  return series;
}

export function summarizeWebSockets(totals: WebSocketTotals[], series: Map<string, WebSocketPoint[]>): WebSocketSummary[] {
  return totals
    .map((row) => ({ ...row, series: series.get(row.server) ?? [] }))
    .sort((left, right) => left.server.localeCompare(right.server));
}
