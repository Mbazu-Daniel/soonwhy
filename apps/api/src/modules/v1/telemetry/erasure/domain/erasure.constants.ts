import { QUICKWIT_INDEXES } from "@soonwhy/shared";

export const ERASURE_INDEXES: readonly string[] = Object.values(QUICKWIT_INDEXES);

export const ERASURE_STATUS = {
  pending: "pending",
  submitted: "submitted",
  completed: "completed",
  failed: "failed",
} as const;

export const ERASURE_MAX_ATTEMPTS = 5;
export const ERASURE_RETRY_BASE_MS = 5 * 60 * 1000;
export const ERASURE_RETRY_MAX_MS = 6 * 60 * 60 * 1000;
export const ERASURE_VERIFY_INTERVAL_MS = 5 * 60 * 1000;
export const QUICKWIT_DEFAULT_MATURATION_MS = 48 * 60 * 60 * 1000;
export const ERASURE_VERIFY_TIMEOUT_MS = QUICKWIT_DEFAULT_MATURATION_MS + 24 * 60 * 60 * 1000;
export const ERASURE_GRACE_HOURS_DEFAULT = 0;
export const ERASURE_GRACE_ENV = "TELEMETRY_ERASURE_GRACE_HOURS";
export const ERASURE_BATCH_SIZE = 20;
export const ERASURE_LEASE_MS = 10 * 60 * 1000;
export const ERASURE_AUDIT = {
  requested: "telemetry.erasure.requested",
  completed: "telemetry.erasure.completed",
  failed: "telemetry.erasure.failed",
} as const;
