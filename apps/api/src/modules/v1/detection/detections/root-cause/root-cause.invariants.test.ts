import { describe, expect, it } from "vitest";
import { RootCauseRanker } from "./root-cause.ranker";
import { calculateScoreWithMissingSignals, weightedCoverage } from "./root-cause.scorer";
import { traceLoadLimitation } from "./root-cause.trace-load";
import { deviationOf } from "./root-cause.anomaly";
import { DEFAULT_WEIGHTS } from "./root-cause.types";
import type { TraceSpan } from "./root-cause.ranker.types";

const finding = (overrides: Record<string, unknown> = {}) => ({
  id: "f", type: "latency", serviceName: "a", timestamp: "2026-01-01T00:00:00Z", severity: "warning" as const, ...overrides,
});
const rank = (findings: ReturnType<typeof finding>[], traces?: TraceSpan[][]) => new RootCauseRanker().rank({ findings, traces });
const span = (spanId: string, serviceName: string, duration: number): TraceSpan => ({ traceId: "t", spanId, serviceName, duration, startTime: 0 });

describe("ranking invariants", () => {
  it("ranks findings with an unparseable timestamp instead of throwing", () => {
    const result = rank([finding({ timestamp: "garbage" }), finding({ id: "g", timestamp: "2026-01-02T00:00:00Z" })]);
    expect(result.candidates[0]!.timeWindow.start).toBe("2026-01-02T00:00:00.000Z");
    expect(() => rank([finding({ timestamp: "garbage" })])).not.toThrow();
  });

  it("keeps critical-path contribution within 0-100% and finite", () => {
    const crowded = rank([finding()], [[span("1", "a", 100), span("2", "a", 100)]]).candidates[0]!;
    expect(crowded.signalEvidence.criticalPathContribution!.perTrace![0]!.percent).toBeLessThanOrEqual(100);
    const instant = rank([finding()], [[span("1", "a", 0)]]).candidates[0]!;
    expect(instant.signalEvidence.criticalPathContribution).toBeUndefined();
  });
});

describe("scorer invariants", () => {
  const signals = { anomalySeverity: 1, graphPosition: 1, criticalPathContribution: 1, errorPropagation: 1 };

  it("stays in [0,1] for weights that do not sum to one", () => {
    expect(calculateScoreWithMissingSignals(signals, { anomalySeverity: 3, graphPosition: 2, criticalPathContribution: 1, errorPropagation: 1 }).score).toBeCloseTo(1);
  });

  it("ignores negative and non-finite weights", () => {
    const weights = { anomalySeverity: -5, graphPosition: Number.NaN, criticalPathContribution: 0.5, errorPropagation: 0.5 };
    const { score } = calculateScoreWithMissingSignals({ ...signals, criticalPathContribution: 0.2, errorPropagation: 0.4 }, weights);
    expect(score).toBeCloseTo(0.3);
    expect(weightedCoverage(["anomalySeverity", "criticalPathContribution"], weights)).toBeCloseTo(0.5);
  });

  it("scores the same with all signals as the weighted mean", () => {
    const { score } = calculateScoreWithMissingSignals({ anomalySeverity: 0.8, graphPosition: 0.8, criticalPathContribution: 0.8, errorPropagation: 0 }, DEFAULT_WEIGHTS);
    expect(score).toBeCloseTo(0.64);
  });
});

describe("message and deviation invariants", () => {
  it("never renders empty parentheses in the trace-load limitation", () => {
    expect(traceLoadLimitation({ requested: 5, loaded: 3, failed: 0, notFound: 0 })).toBe("Loaded 3 of 5 traces (2 unavailable)");
    expect(traceLoadLimitation({ requested: 5, loaded: 3, failed: 1, notFound: 1 })).toBe("Loaded 3 of 5 traces (1 failed, 1 not found)");
  });

  it("measures deviation against the magnitude of a negative baseline", () => {
    expect(deviationOf({ ...finding(), observedValue: 50, baselineValue: -100 })!.percent).toBe(150);
  });
});

describe("candidate identity", () => {
  it("gives every candidate a unique, repeatable id even for same-operation findings in one millisecond", () => {
    const findings = [finding({ id: "f1", operationName: "GET /x" }), finding({ id: "f2", operationName: "GET /x" })];
    const first = rank(findings).candidates.map((candidate) => candidate.id);
    const second = rank(findings).candidates.map((candidate) => candidate.id);
    expect(new Set(first).size).toBe(first.length);
    expect(second).toEqual(first);
  });
});
