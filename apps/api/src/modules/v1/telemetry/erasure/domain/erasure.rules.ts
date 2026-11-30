import {
  ERASURE_GRACE_ENV,
  ERASURE_GRACE_HOURS_DEFAULT,
  ERASURE_MAX_ATTEMPTS,
  ERASURE_RETRY_BASE_MS,
  ERASURE_RETRY_MAX_MS,
  ERASURE_STATUS,
  ERASURE_VERIFY_INTERVAL_MS,
  ERASURE_VERIFY_TIMEOUT_MS,
} from "./erasure.constants";
import type { ErasureOutcome, ErasureState, ErasureStep } from "./erasure.types";

const HOUR_MS = 60 * 60 * 1000;

export function graceHours(env: Record<string, string | undefined> = process.env): number {
  const parsed = Number(env[ERASURE_GRACE_ENV]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : ERASURE_GRACE_HOURS_DEFAULT;
}

export function erasureNotBefore(requestedAt: Date, hours = graceHours()): Date {
  return new Date(requestedAt.getTime() + hours * HOUR_MS);
}

export function retryDelayMs(attempts: number): number {
  const exponent = Math.max(attempts - 1, 0);
  return Math.min(ERASURE_RETRY_BASE_MS * 2 ** exponent, ERASURE_RETRY_MAX_MS);
}

export function nextStep(state: ErasureState, remaining: number | undefined, now: Date): ErasureStep {
  if (state.status !== ERASURE_STATUS.submitted) {
    return state.attempts >= ERASURE_MAX_ATTEMPTS ? { action: "give_up", reason: "The delete could not be submitted to Quickwit" } : { action: "submit" };
  }
  if (remaining === 0) return { action: "complete" };
  const waitedMs = now.getTime() - (state.submittedAt?.getTime() ?? now.getTime());
  if (waitedMs < ERASURE_VERIFY_TIMEOUT_MS) {
    return { action: "wait", nextAttemptAt: new Date(now.getTime() + ERASURE_VERIFY_INTERVAL_MS) };
  }
  return { action: "give_up", reason: `Quickwit had not applied the delete ${Math.round(waitedMs / 3_600_000)} hours after it was submitted` };
}

export function submitted(state: ErasureState, now: Date): ErasureOutcome {
  return {
    status: ERASURE_STATUS.submitted,
    attempts: state.attempts + 1,
    nextAttemptAt: new Date(now.getTime() + ERASURE_VERIFY_INTERVAL_MS),
    lastError: null,
    failedForGood: false,
  };
}

export function failedAttempt(state: ErasureState, message: string, now: Date): ErasureOutcome {
  const attempts = state.attempts + 1;
  const failedForGood = attempts >= ERASURE_MAX_ATTEMPTS;
  return {
    status: failedForGood ? ERASURE_STATUS.failed : ERASURE_STATUS.pending,
    attempts,
    nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)),
    lastError: message,
    failedForGood,
  };
}
