import { Logger } from "@nestjs/common";
import { persistWebhookFindings } from "./detection.webhook-findings";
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

  return persistWebhookFindings(deps, context, detectWebhookDegradation(current, baseline));
}
