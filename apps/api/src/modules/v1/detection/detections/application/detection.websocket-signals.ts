import { Logger } from "@nestjs/common";
import { detectWebSocketDegradation } from "../../intelligence/domain/websocket-degradation.detector";
import { parseTotals, websocketAbnormalSearch, websocketTotalsSearch } from "../../../telemetry/metrics/domain/websocket-metrics";
import type { WebSocketAbnormalBucket, WebSocketTotals, WebSocketTotalsBucket } from "../../../telemetry/metrics/domain/websocket-metrics.types";
import { searchTenant } from "../../../../../common/telemetry/tenant-search";
import { WINDOW_MS } from "../domain/detection.stage.constants";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

const logger = new Logger("WebSocketSignals");

export async function detectWebSocketSignals(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<DetectionFinding[]> {
  if (!context.detectorEnabled("websocket_degradation")) return [];

  const { orgId, projectId, start, end } = context;
  let current: WebSocketTotals[];
  let baseline: WebSocketTotals[];
  try {
    const baselineStart = new Date(start.getTime() - WINDOW_MS);
    [current, baseline] = await Promise.all([
      loadTotals(deps, orgId, projectId, start, end),
      loadTotals(deps, orgId, projectId, baselineStart, start),
    ]);
  } catch (error) {
    logger.warn(`Skipping websocket signals: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }

  const detected: DetectionFinding[] = [];
  for (const candidate of detectWebSocketDegradation(current, baseline)) {
    const { signal } = candidate;
    const disconnects = signal.degradationSignals.includes("disconnects");
    detected.push(await deps.persist({
      orgId,
      projectId,
      serviceName: candidate.serviceName,
      detector: "websocket_degradation",
      type: "websocket_degradation",
      severity: candidate.severity,
      title: disconnects
        ? `WebSocket clients dropping on ${candidate.server}`
        : `WebSocket errors rising on ${candidate.server}`,
      description: `${signal.abnormalCloses} of ${signal.closed} closes on ${candidate.server} were abnormal (${(signal.abnormalRate * 100).toFixed(0)}%), with ${signal.errors} socket errors.`,
      observedValue: disconnects ? signal.abnormalRate * 100 : signal.errors,
      threshold: disconnects ? 30 : 10,
      unit: disconnects ? "% abnormal closes" : "errors",
      start,
      end,
      evidence: [
        {
          kind: "metric",
          label: "websocket-profile",
          value: signal.abnormalRate * 100,
          context: {
            server: candidate.server,
            closed: signal.closed,
            abnormalCloses: signal.abnormalCloses,
            abnormalRate: signal.abnormalRate,
            errors: signal.errors,
            connections: signal.connections,
            ...(signal.baselineAbnormalRate !== undefined ? { baselineAbnormalRate: signal.baselineAbnormalRate } : {}),
            ...(signal.baselineErrors !== undefined ? { baselineErrors: signal.baselineErrors } : {}),
            signals: signal.degradationSignals.join(","),
            fingerprint: candidate.identity.fingerprint,
            fingerprintVersion: candidate.identity.fingerprintVersion,
          },
        },
        {
          kind: "recommendation",
          label: "websocket-guidance",
          value: candidate.recommendation,
          context: { server: candidate.server },
        },
      ],
    }));
  }
  return detected;
}

async function loadTotals(
  deps: DetectionStageDeps,
  orgId: string,
  projectId: string,
  from: Date,
  to: Date,
): Promise<WebSocketTotals[]> {
  const range = { from: from.toISOString(), to: to.toISOString() };
  const [totals, abnormal] = await Promise.all([
    searchTenant(deps.quickwit, "metrics", { orgId, projectId }, websocketTotalsSearch(range)),
    searchTenant(deps.quickwit, "metrics", { orgId, projectId }, websocketAbnormalSearch(range)),
  ]);
  const buckets = <T>(result: { aggregations?: Record<string, unknown> }): T[] =>
    (result.aggregations?.by_service as { buckets?: T[] } | undefined)?.buckets ?? [];
  return parseTotals(buckets<WebSocketTotalsBucket>(totals), buckets<WebSocketAbnormalBucket>(abnormal));
}
