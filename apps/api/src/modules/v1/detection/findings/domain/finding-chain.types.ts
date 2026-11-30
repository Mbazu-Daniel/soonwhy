import type { DetectionEvidence } from "../../../../../common/db/schema/findings";

export interface ChainRow {
  id: string;
  type: string;
  serviceName: string;
  title: string;
  severity: string;
  windowStart: Date;
  evidence: DetectionEvidence[];
}

export type ChainConfidence = "high" | "medium" | "low";

export interface ChainLink {
  confidence: ChainConfidence;
  basis: string;
  reason: string;
}

export interface ChainHop {
  findingId: string;
  type: string;
  serviceName: string;
  title: string;
  severity: string;
  startedAt: string;
  leadsTo: ChainLink | null;
}

export interface CausalChain {
  findingId: string;
  hops: ChainHop[];
  confidence: ChainConfidence | null;
}
