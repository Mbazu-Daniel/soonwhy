import { describe, expect, it } from "vitest";
import { ERASURE_MAX_ATTEMPTS, ERASURE_RETRY_BASE_MS, ERASURE_RETRY_MAX_MS, ERASURE_VERIFY_TIMEOUT_MS, QUICKWIT_DEFAULT_MATURATION_MS } from "./erasure.constants";
import { erasureNotBefore, failedAttempt, graceHours, nextStep, retryDelayMs, submitted } from "./erasure.rules";

const now = new Date("2026-11-28T12:00:00Z");
const minus = (ms: number) => new Date(now.getTime() - ms);

describe("grace period", () => {
  it("is zero unless configured, so erasure starts at once", () => {
    expect(graceHours({})).toBe(0);
    expect(erasureNotBefore(now, graceHours({}))).toEqual(now);
  });

  it("can be set in hours and is added to the request time", () => {
    expect(graceHours({ TELEMETRY_ERASURE_GRACE_HOURS: "48" })).toBe(48);
    expect(erasureNotBefore(now, 48)).toEqual(new Date("2026-11-30T12:00:00Z"));
  });

  it("ignores a value that is not a non-negative number", () => {
    expect(graceHours({ TELEMETRY_ERASURE_GRACE_HOURS: "-3" })).toBe(0);
    expect(graceHours({ TELEMETRY_ERASURE_GRACE_HOURS: "soon" })).toBe(0);
  });
});

describe("retry delay", () => {
  it("doubles each attempt and stops growing at the cap", () => {
    expect(retryDelayMs(1)).toBe(ERASURE_RETRY_BASE_MS);
    expect(retryDelayMs(2)).toBe(ERASURE_RETRY_BASE_MS * 2);
    expect(retryDelayMs(3)).toBe(ERASURE_RETRY_BASE_MS * 4);
    expect(retryDelayMs(40)).toBe(ERASURE_RETRY_MAX_MS);
  });
});

describe("next step", () => {
  it("submits a new request", () => {
    expect(nextStep({ status: "pending", attempts: 0, submittedAt: null }, undefined, now)).toEqual({ action: "submit" });
  });

  it("completes only once nothing is left in the index", () => {
    const state = { status: "submitted", attempts: 1, submittedAt: minus(60_000) };

    expect(nextStep(state, 0, now)).toEqual({ action: "complete" });
    expect(nextStep(state, 3, now).action).toBe("wait");
  });

  it("does not treat an unknown count as done", () => {
    expect(nextStep({ status: "submitted", attempts: 1, submittedAt: minus(60_000) }, undefined, now).action).toBe("wait");
  });

  it("keeps waiting while Quickwit may still be holding the data back for its maturation period", () => {
    const state = { status: "submitted", attempts: 1, submittedAt: minus(QUICKWIT_DEFAULT_MATURATION_MS) };

    expect(nextStep(state, 5, now).action).toBe("wait");
  });

  it("waits longer than Quickwit's default maturation period before giving up", () => {
    expect(ERASURE_VERIFY_TIMEOUT_MS).toBeGreaterThan(QUICKWIT_DEFAULT_MATURATION_MS);
  });

  it("gives up in the open, with the reason, once data outlives the timeout", () => {
    const step = nextStep({ status: "submitted", attempts: 1, submittedAt: minus(ERASURE_VERIFY_TIMEOUT_MS + 1) }, 5, now);

    expect(step).toMatchObject({ action: "give_up" });
    expect((step as { reason: string }).reason).toContain("had not applied the delete");
  });

  it("never resubmits a delete that Quickwit already holds", () => {
    const actions = [0, 1, 2, 3, 4, 5].map((attempts) => nextStep({ status: "submitted", attempts, submittedAt: minus(ERASURE_VERIFY_TIMEOUT_MS * 2) }, 5, now).action);

    expect(actions.every((action) => action === "give_up")).toBe(true);
  });

  it("gives up on a request that could not be submitted after the last allowed attempt", () => {
    expect(nextStep({ status: "pending", attempts: ERASURE_MAX_ATTEMPTS, submittedAt: null }, undefined, now)).toMatchObject({ action: "give_up" });
  });
});

describe("outcomes", () => {
  it("keeps a failed attempt pending with a later retry and the reason", () => {
    const outcome = failedAttempt({ status: "pending", attempts: 1, submittedAt: null }, "quickwit down", now);

    expect(outcome).toMatchObject({ status: "pending", attempts: 2, lastError: "quickwit down", failedForGood: false });
    expect(outcome.nextAttemptAt.getTime()).toBe(now.getTime() + retryDelayMs(2));
  });

  it("marks the last failed attempt as failed for good", () => {
    expect(failedAttempt({ status: "pending", attempts: ERASURE_MAX_ATTEMPTS - 1, submittedAt: null }, "x", now)).toMatchObject({ status: "failed", failedForGood: true });
  });

  it("clears the last error once a submit works", () => {
    expect(submitted({ status: "pending", attempts: 2, submittedAt: null }, now)).toMatchObject({ status: "submitted", attempts: 3, lastError: null });
  });
});
