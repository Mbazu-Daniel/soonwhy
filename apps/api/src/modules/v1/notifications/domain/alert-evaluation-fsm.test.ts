import { describe, expect, it } from "vitest";
import { decideAlertEvaluationRoute } from "./alert-evaluation-fsm";
import type { AlertEvaluationInputs } from "./alert-evaluation-fsm.types";

const allInputs = (): AlertEvaluationInputs[] =>
  Array.from({ length: 32 }, (_, bits) => ({
    hasNoData: Boolean(bits & 1),
    satisfied: Boolean(bits & 2),
    isDedupe: Boolean(bits & 4),
    isSuppressed: Boolean(bits & 8),
    hasIncidentProtection: Boolean(bits & 16),
  }));

describe("alert evaluation routing, checked over all 32 input combinations", () => {
  it("dispatches only when satisfied, with data, not deduped, not suppressed and protected", () => {
    for (const input of allInputs()) {
      const expected = !input.hasNoData && input.satisfied && !input.isDedupe && !input.isSuppressed && input.hasIncidentProtection;
      expect(decideAlertEvaluationRoute(input) === "dispatched").toBe(expected);
    }
  });

  it("routes missing data to no_data regardless of every other input", () => {
    for (const input of allInputs().filter((candidate) => candidate.hasNoData)) expect(decideAlertEvaluationRoute(input)).toBe("no_data");
  });

  it("resets to healthy exactly when data exists and the condition is not satisfied", () => {
    for (const input of allInputs()) expect(decideAlertEvaluationRoute(input) === "healthy_reset").toBe(!input.hasNoData && !input.satisfied);
  });

  it("waits for protection only when everything else allows dispatch", () => {
    for (const input of allInputs()) {
      const waiting = decideAlertEvaluationRoute(input) === "protection_waiting";
      expect(waiting).toBe(!input.hasNoData && input.satisfied && !input.isDedupe && !input.isSuppressed && !input.hasIncidentProtection);
    }
  });

  it("lets dedupe win over suppression", () => {
    expect(decideAlertEvaluationRoute({ hasNoData: false, satisfied: true, isDedupe: true, isSuppressed: true, hasIncidentProtection: true })).toBe("deduped");
  });
});
