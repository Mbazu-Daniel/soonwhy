import { createTelemetryIdentity } from "@soonwhy/shared";

export interface WebhookStats {
  channelId: string | null;
  urlHost: string;
  attempts: number;
  failed: number;
  p95Ms: number;
}

export interface WebhookDegradationCandidate {
  serviceName: string;
  urlHost: string;
  channelId: string | null;
  severity: "warning" | "critical";
  signal: {
    attempts: number;
    failed: number;
    failureRate: number;
    baselineFailureRate?: number;
    p95Ms: number;
    baselineP95Ms?: number;
    degradationSignals: string[];
  };
  identity: ReturnType<typeof createTelemetryIdentity>;
  recommendation: string;
}
