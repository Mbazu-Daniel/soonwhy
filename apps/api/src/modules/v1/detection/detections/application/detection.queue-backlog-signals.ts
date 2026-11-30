import { detectQueueBacklog } from "../../intelligence/domain/queue-backlog.detector";
import { searchQueueMetrics } from "../domain/detection-search.methods";
import { WINDOW_MS } from "../domain/detection.stage.constants";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

export async function detectQueueBacklogSignals(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<DetectionFinding[]> {
  if (!context.detectorEnabled("queue_backlog")) return [];

  const { orgId, projectId, start, end, startTimestamp, endTimestamp } = context;
  const baselineStart = startTimestamp - Math.floor(WINDOW_MS / 1000);
  const [current, baseline] = await Promise.all([
    deps.cachedQuery("queue-metrics", orgId, projectId, startTimestamp, endTimestamp, () =>
      searchQueueMetrics(deps.quickwit, orgId, projectId, startTimestamp, endTimestamp)),
    deps.cachedQuery("queue-metrics", orgId, projectId, baselineStart, startTimestamp, () =>
      searchQueueMetrics(deps.quickwit, orgId, projectId, baselineStart, startTimestamp)),
  ]);

  const detected: DetectionFinding[] = [];
  for (const candidate of detectQueueBacklog(current, baseline)) {
    const { signal } = candidate;
    const failures = candidate.kind === "failures";
    detected.push(await deps.persist({
      orgId,
      projectId,
      serviceName: candidate.serviceName,
      detector: "queue_backlog",
      type: "queue_backlog",
      severity: candidate.severity,
      title: failures
        ? `Failed jobs piling up in ${candidate.queueName}`
        : `Backlog growing in ${candidate.queueName}`,
      description: failures
        ? `Queue ${candidate.queueName} failed jobs went from ${signal.failedStart} to ${signal.failedEnd}.`
        : `Queue ${candidate.queueName} waiting jobs went from ${signal.waitingStart} to ${signal.waitingEnd} with ${signal.activeEnd} active.`,
      observedValue: failures ? signal.failedEnd : signal.waitingEnd,
      threshold: failures ? signal.failedStart : signal.waitingStart,
      unit: "jobs",
      start,
      end,
      evidence: [
        {
          kind: "metric",
          label: "queue-profile",
          value: failures ? signal.failedEnd : signal.waitingEnd,
          context: {
            queueName: candidate.queueName,
            queueSignal: candidate.kind,
            waitingStart: signal.waitingStart,
            waitingEnd: signal.waitingEnd,
            failedStart: signal.failedStart,
            failedEnd: signal.failedEnd,
            activeEnd: signal.activeEnd,
            sampleCount: signal.sampleCount,
            fingerprint: candidate.identity.fingerprint,
            fingerprintVersion: candidate.identity.fingerprintVersion,
          },
        },
        {
          kind: "recommendation",
          label: "queue-backlog-guidance",
          value: candidate.recommendation,
          context: { queueName: candidate.queueName },
        },
      ],
    }));
  }
  return detected;
}
