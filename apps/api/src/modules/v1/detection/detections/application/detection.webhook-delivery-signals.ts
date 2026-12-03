import { Logger } from "@nestjs/common";
import { detectWebhookDegradation } from "../../intelligence/domain/webhook-degradation.detector";
import { summarizeWebhookEndpoints, toWebhookDelivery, webhookDeliveriesSearch } from "../../../telemetry/metrics/domain/webhook-deliveries";
import { quickwitSource } from "../../../../../common/quickwit/query";
import { searchTenant } from "../../../../../common/telemetry/tenant-search";
import { WINDOW_MS } from "../domain/detection.stage.constants";
import { persistWebhookFindings } from "./detection.webhook-findings";
import type { WebhookStats } from "../../intelligence/domain/webhook-degradation.detector.types";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

const logger = new Logger("WebhookDeliverySignals");

type DeliveryRow = { timestamp?: string; attributes?: unknown; traceId?: unknown; spanId?: unknown };

async function outboundStats(deps: DetectionStageDeps, context: DetectionStageContext, from: Date, to: Date): Promise<WebhookStats[]> {
  const { orgId, projectId } = context;
  const result = await searchTenant<DeliveryRow>(deps.quickwit, "logs", { orgId, projectId }, webhookDeliveriesSearch({ from: from.toISOString(), to: to.toISOString(), direction: "outbound" }));
  const deliveries = (result.hits ?? []).flatMap((hit) => {
    const delivery = toWebhookDelivery(quickwitSource<DeliveryRow>(hit) ?? {});
    return delivery ? [delivery] : [];
  });
  return summarizeWebhookEndpoints(deliveries).map((summary) => ({
    channelId: null,
    urlHost: summary.endpoint,
    attempts: summary.attempts,
    failed: summary.failed,
    p95Ms: summary.p95Ms ?? 0,
  }));
}

export async function detectWebhookDeliverySignals(deps: DetectionStageDeps, context: DetectionStageContext): Promise<DetectionFinding[]> {
  if (!context.detectorEnabled("webhook_degradation")) return [];

  const { start, end } = context;
  const baselineStart = new Date(start.getTime() - WINDOW_MS);
  let current: WebhookStats[];
  let baseline: WebhookStats[];
  try {
    [current, baseline] = await Promise.all([outboundStats(deps, context, start, end), outboundStats(deps, context, baselineStart, start)]);
  } catch (error) {
    logger.warn(`Skipping webhook delivery signals: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }

  return persistWebhookFindings(deps, context, detectWebhookDegradation(current, baseline));
}
