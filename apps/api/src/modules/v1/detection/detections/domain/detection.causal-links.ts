import {
  BASIS_CONFIDENCE,
  BASIS_TEXT,
  CONFIDENCE_RANK,
  FINDING_LAYER,
  MAX_CAUSES_PER_EFFECT,
  SEVERITY_RANK,
} from "./detection.causal-links.constants";
import type { CausalLink, LinkBasis } from "./detection.causal-links.types";
import type { DetectionEvidence } from "../../../../../common/db/schema/findings";
import type { DetectionFinding } from "./detection.types";

function layerOf(finding: DetectionFinding): number | undefined {
  return FINDING_LAYER[finding.type];
}

function traceIds(finding: DetectionFinding): Set<string> {
  const ids = new Set<string>();
  for (const item of finding.evidence) {
    const traceId = item.context?.traceId;
    if (typeof traceId === "string" && traceId) ids.add(traceId);
  }
  return ids;
}

function basisOf(cause: DetectionFinding, effect: DetectionFinding, effectTraces: Set<string>): LinkBasis {
  for (const traceId of traceIds(cause)) if (effectTraces.has(traceId)) return "shared-trace";
  if (cause.serviceName === effect.serviceName) return "same-service";
  return "same-window";
}

export function linkCrossSystemFindings(findings: DetectionFinding[]): CausalLink[] {
  const links: CausalLink[] = [];

  for (const effect of findings) {
    const effectLayer = layerOf(effect);
    if (effectLayer === undefined || effectLayer === 0) continue;
    const effectTraces = traceIds(effect);

    const candidates = findings.flatMap((cause) => {
      const causeLayer = layerOf(cause);
      if (causeLayer === undefined || causeLayer >= effectLayer || cause.id === effect.id) return [];
      const basis = basisOf(cause, effect, effectTraces);
      return [{ cause, basis, gap: effectLayer - causeLayer }];
    });

    candidates.sort((left, right) =>
      CONFIDENCE_RANK[BASIS_CONFIDENCE[right.basis]] - CONFIDENCE_RANK[BASIS_CONFIDENCE[left.basis]] ||
      left.gap - right.gap ||
      SEVERITY_RANK[right.cause.severity] - SEVERITY_RANK[left.cause.severity],
    );

    const best = candidates[0];
    if (!best) continue;
    const limit = BASIS_CONFIDENCE[best.basis] === "low" ? 1 : MAX_CAUSES_PER_EFFECT;
    for (const candidate of candidates.slice(0, limit)) {
      links.push({ effect, cause: candidate.cause, basis: candidate.basis, confidence: BASIS_CONFIDENCE[candidate.basis] });
    }
  }

  return links;
}

export function withCauseEvidence(finding: DetectionFinding, links: CausalLink[]): DetectionEvidence[] {
  const own = links.filter((link) => link.effect.id === finding.id);
  const existing = finding.evidence.filter((item) => item.kind !== "correlation");
  const entries: DetectionEvidence[] = own.map((link) => ({
    kind: "correlation",
    label: link.confidence === "low" ? "possible-cause" : "likely-cause",
    value: link.cause.title,
    context: {
      findingId: link.cause.id,
      type: link.cause.type,
      service: link.cause.serviceName,
      severity: link.cause.severity,
      confidence: link.confidence,
      basis: link.basis,
      reason: BASIS_TEXT[link.basis],
    },
  }));
  return [...existing, ...entries];
}

export function findingsWithLinks(findings: DetectionFinding[], links: CausalLink[]): DetectionFinding[] {
  const effectIds = new Set(links.map((link) => link.effect.id));
  return findings.filter((finding) => effectIds.has(finding.id));
}
