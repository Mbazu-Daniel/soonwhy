import type { ParsedExemplar } from "../interfaces";
import { nanoTimestamp } from "./time";
import { hexId } from "./types";
import type { RawExemplar } from "./metrics.types";
import { MAX_EXEMPLARS_PER_POINT } from "./metrics.constants";

export function parseExemplars(raw: RawExemplar[] | undefined): ParsedExemplar[] {
  const parsed: ParsedExemplar[] = [];
  for (const exemplar of raw ?? []) {
    if (parsed.length >= MAX_EXEMPLARS_PER_POINT) break;
    const traceId = hexId(exemplar.traceId ?? "", 32);
    const spanId = hexId(exemplar.spanId ?? "", 16);
    if (!traceId || !spanId) continue;
    const value = Number(exemplar.asDouble ?? exemplar.asInt);
    if (!Number.isFinite(value)) continue;
    const timestamp = exemplar.timeUnixNano ? nanoTimestamp(exemplar.timeUnixNano) : null;
    if (!timestamp) continue;
    parsed.push({ traceId, spanId, value, timestamp });
  }
  return parsed;
}
