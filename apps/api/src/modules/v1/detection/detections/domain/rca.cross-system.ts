import { MAX_LINKED_CAUSES } from "./rca.cross-system.constants";
import type { CorrelatedBottleneck } from "./detection.correlation.types";
import type { DetectionEvidence } from "../../../../../common/db/schema/findings";
import type { DetectionFinding } from "./detection.types";

export interface FindingRow {
  id: string;
  projectId: string;
  serviceName: string;
  type: string;
  severity: string;
  title: string;
  description: string;
  observedValue: number;
  threshold: number;
  unit: string;
  windowStart: Date;
  windowEnd: Date;
  evidence: DetectionEvidence[];
}

export function linkedCauseIds(evidence: DetectionEvidence[]): string[] {
  const ids = evidence.flatMap((item) => {
    if (item.kind !== "correlation") return [];
    const id = item.context?.findingId;
    return typeof id === "string" && id ? [id] : [];
  });
  return [...new Set(ids)].slice(0, MAX_LINKED_CAUSES);
}

export function toSupportingFinding(row: FindingRow): DetectionFinding {
  return {
    id: row.id,
    projectId: row.projectId,
    serviceName: row.serviceName,
    type: row.type as DetectionFinding["type"],
    severity: row.severity === "critical" ? "critical" : "warning",
    title: row.title,
    description: row.description,
    observedValue: row.observedValue,
    threshold: row.threshold,
    unit: row.unit,
    window: { start: row.windowStart, end: row.windowEnd },
    evidence: row.evidence.filter((item) => item.kind !== "correlation"),
  };
}

export function withLinkedCauses(bottleneck: CorrelatedBottleneck, causes: FindingRow[]): CorrelatedBottleneck {
  const known = new Set([bottleneck.latency.id, ...bottleneck.supportingFindings.map((finding) => finding.id)]);
  const added = causes.filter((row) => !known.has(row.id)).map(toSupportingFinding);
  if (added.length === 0) return bottleneck;
  return { ...bottleneck, supportingFindings: [...bottleneck.supportingFindings, ...added] };
}
