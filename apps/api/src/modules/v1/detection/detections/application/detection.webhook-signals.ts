import { Logger } from "@nestjs/common";
import { detectWebhookDegradation } from "../../intelligence/domain/webhook-degradation.detector";
import { webhookWindowStats } from "../../../notifications/application/webhook-attempts";
import { WINDOW_MS } from "../domain/detection.stage.constants";
import type { WebhookWindowStats } from "../../../notifications/domain/webhook-attempts.types";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

const logger = new Logger("WebhookSignals");

export async function detectWebhookSignals(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<DetectionFinding[]> {
  if (!context.detectorEnabled("webhook_degradation")) return [];

  const { orgId, projectId, start, end } = context;
  const baselineStart = new Date(start.getTime() - WINDOW_MS);
  let current: WebhookWindowStats[];
  let baseline: WebhookWindowStats[];
  try {
    [current, baseline] = await Promise.all([
      webhookWindowStats(orgId, projectId, start, end),
      webhookWindowStats(orgId, projectId, baselineStart, start),
    ]);
  } catch (error) {
    logger.warn(`Skipping webhook signals: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }

  const detected: DetectionFinding[] = [];
  for (const candidate of detectWebhookDegradation(current, baseline)) {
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
