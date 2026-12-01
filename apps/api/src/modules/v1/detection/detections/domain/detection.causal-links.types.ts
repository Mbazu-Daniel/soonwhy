import type { DetectionFinding } from "./detection.types";

export type LinkConfidence = "high" | "medium" | "low";

export type LinkBasis = "shared-trace" | "same-service" | "same-window";

export interface CausalLink {
  effect: DetectionFinding;
  cause: DetectionFinding;
  confidence: LinkConfidence;
  basis: LinkBasis;
}
