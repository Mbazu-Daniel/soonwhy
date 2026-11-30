export const SIGNALS_SCOPE_NAME = "@soonwhy/node";

export const DEFAULT_SIGNAL_EXPORT_INTERVAL_MS = 15_000;

export const EXPORT_SUCCESS_CODE = 0;

export const LOG_SEVERITY: Record<string, number> = {
  trace: 1,
  debug: 5,
  info: 9,
  warn: 13,
  error: 17,
  fatal: 21,
};

export const SAMPLED_TRACE_FLAGS = 1;

export const TRACE_ONLY_SPAN_ID = "0000000000000001";
