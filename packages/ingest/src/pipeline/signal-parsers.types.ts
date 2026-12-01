import type { IngestItem } from "./types";

export type ParsedPayload = { items: IngestItem[]; rejected: number };

export type SignalMeta = {
  rejectedField: string;
  label: string;
  parse: (raw: Record<string, unknown>) => ParsedPayload;
};
