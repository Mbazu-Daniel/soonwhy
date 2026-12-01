import type { OtlpLogsPayload, OtlpTracesPayload } from "../parse/otlp.types";
import { parseLogsPayload } from "../parse/logs";
import { parseMetricsPayload } from "../parse/metrics";
import { parseTracesPayload } from "../parse/traces";
import type { IngestItem, IngestSignal } from "./types";
import type { ParsedPayload, SignalMeta } from "./signal-parsers.types";

export const MAX_ITEMS_PER_REQUEST = 10000;

export const SIGNAL_META: Record<IngestSignal, SignalMeta> = {
  trace: {
    rejectedField: "rejectedSpans",
    label: "spans",
    parse: (raw) => {
      const r = parseTracesPayload(raw as OtlpTracesPayload);
      return { items: r.spans as unknown as IngestItem[], rejected: r.rejected };
    },
  },
  log: {
    rejectedField: "rejectedLogRecords",
    label: "log records",
    parse: (raw) => {
      const r = parseLogsPayload(raw as OtlpLogsPayload);
      return { items: r.records as unknown as IngestItem[], rejected: r.rejected };
    },
  },
  metric: {
    rejectedField: "rejectedDataPoints",
    label: "data points",
    parse: (raw) => {
      const r = parseMetricsPayload(raw);
      return { items: r.points as unknown as IngestItem[], rejected: r.rejected };
    },
  },
};

export function parseSignal(signal: IngestSignal, raw: Record<string, unknown>): ParsedPayload & { accepted: IngestItem[] } {
  const result = SIGNAL_META[signal].parse(raw);
  const accepted = result.items.slice(0, MAX_ITEMS_PER_REQUEST);
  return { items: result.items, accepted, rejected: result.rejected + Math.max(0, result.items.length - MAX_ITEMS_PER_REQUEST) };
}
