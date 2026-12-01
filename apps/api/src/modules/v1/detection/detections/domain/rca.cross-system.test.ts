import { describe, expect, it } from "vitest";
import { linkedCauseIds, toSupportingFinding, withLinkedCauses, type FindingRow } from "./rca.cross-system";
import type { CorrelatedBottleneck } from "./detection.correlation.types";
import type { DetectionEvidence } from "../../../../../common/db/schema/findings";

const link = (findingId: string | number): DetectionEvidence => ({ kind: "correlation", label: "likely-cause", value: "x", context: { findingId } });

function row(id: string, overrides: Partial<FindingRow> = {}): FindingRow {
  return {
    id, projectId: "p1", serviceName: "worker", type: "queue_backlog", severity: "critical", title: "Backlog", description: "d",
    observedValue: 90, threshold: 10, unit: "jobs", windowStart: new Date("2026-11-23T10:00:00Z"), windowEnd: new Date("2026-11-23T10:15:00Z"),
    evidence: [{ kind: "metric", label: "queue-profile", value: 90 }, link("other")], ...overrides,
  };
}

function bottleneck(supportingIds: string[] = []): CorrelatedBottleneck {
  const base = { projectId: "p1", serviceName: "api", severity: "warning" as const, title: "t", description: "", observedValue: 1, threshold: 1, unit: "ms", window: { start: new Date(), end: new Date() }, evidence: [] };
  return {
    serviceName: "api",
    latency: { ...base, id: "lat", type: "latency" },
    supportingFindings: supportingIds.map((id) => ({ ...base, id, type: "error_rate" as const })),
    recommendation: "r",
    traceIds: [],
  };
}

describe("linkedCauseIds", () => {
  it("reads finding ids from correlation evidence only", () => {
    expect(linkedCauseIds([link("a"), { kind: "metric", label: "m", value: 1, context: { findingId: "no" } }, link("b")])).toEqual(["a", "b"]);
  });

  it("dedupes, skips malformed ids and caps the list", () => {
    expect(linkedCauseIds([link("a"), link("a"), link(7), link(""), link("b"), link("c"), link("d")])).toEqual(["a", "b", "c"]);
  });
});

describe("toSupportingFinding", () => {
  it("keeps the evidence but drops its own correlation links", () => {
    const finding = toSupportingFinding(row("c1"));
    expect(finding.evidence.map((item) => item.label)).toEqual(["queue-profile"]);
    expect(finding).toMatchObject({ id: "c1", type: "queue_backlog", serviceName: "worker", severity: "critical" });
  });

  it("treats unknown severities as warning", () => {
    expect(toSupportingFinding(row("c1", { severity: "info" })).severity).toBe("warning");
  });
});

describe("withLinkedCauses", () => {
  it("appends cause findings from other services as supporting findings", () => {
    const result = withLinkedCauses(bottleneck(["e1"]), [row("c1")]);
    expect(result.supportingFindings.map((finding) => finding.id)).toEqual(["e1", "c1"]);
    expect(result.supportingFindings[1]!.serviceName).toBe("worker");
  });

  it("does not repeat findings the bottleneck already has", () => {
    const original = bottleneck(["c1"]);
    expect(withLinkedCauses(original, [row("c1"), row("lat")])).toBe(original);
  });

  it("leaves the bottleneck untouched when there are no causes", () => {
    const original = bottleneck();
    expect(withLinkedCauses(original, [])).toBe(original);
  });
});
