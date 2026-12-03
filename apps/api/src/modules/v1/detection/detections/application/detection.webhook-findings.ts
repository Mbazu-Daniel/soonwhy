import type { WebhookDegradationCandidate } from "../../intelligence/domain/webhook-degradation.detector.types";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

export async function persistWebhookFindings(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
  candidates: WebhookDegradationCandidate[],
): Promise<DetectionFinding[]> {
  const { orgId, projectId, start, end } = context;
  const detected: DetectionFinding[] = [];
  for (const candidate of candidates) {
    const { signal } = candidate;
    const failures = signal.degradationSignals.includes("failures");
    detected.push(await deps.persist({
      orgId,
      projectId,
      serviceName: candidate.serviceName,
      detector: "webhook_degradation",
      type: "webhook_degradation",
      severity: candidate.severity,
      title: `Webhook deliveries ${failures ? "failing" : "slow"} for ${candidate.urlHost}`,
      description: `${signal.failed} of ${signal.attempts} deliveries to ${candidate.urlHost} failed (${(signal.failureRate * 100).toFixed(0)}%), p95 latency ${signal.p95Ms}ms.`,
      observedValue: failures ? signal.failureRate * 100 : signal.p95Ms,
      threshold: failures ? 30 : 2000,
      unit: failures ? "% failed" : "ms",
      start,
      end,
      evidence: [
        {
          kind: "metric",
          label: "webhook-profile",
          value: signal.failureRate * 100,
          context: {
            urlHost: candidate.urlHost,
            channelId: candidate.channelId ?? "",
            attempts: signal.attempts,
            failed: signal.failed,
            failureRate: signal.failureRate,
            p95Ms: signal.p95Ms,
            ...(signal.baselineFailureRate !== undefined ? { baselineFailureRate: signal.baselineFailureRate } : {}),
            ...(signal.baselineP95Ms !== undefined ? { baselineP95Ms: signal.baselineP95Ms } : {}),
            signals: signal.degradationSignals.join(","),
            fingerprint: candidate.identity.fingerprint,
            fingerprintVersion: candidate.identity.fingerprintVersion,
          },
        },
        {
          kind: "recommendation",
          label: "webhook-guidance",
          value: candidate.recommendation,
          context: { urlHost: candidate.urlHost },
        },
      ],
    }));
  }
  return detected;
}
