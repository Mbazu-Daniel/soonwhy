import { detectRedisPressure } from "../../intelligence/domain/redis-pressure.detector";
import { searchRedisMetrics } from "../domain/detection-search.methods";
import { WINDOW_MS } from "../domain/detection.stage.constants";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

const TITLES = {
  memory: "Redis memory near its limit",
  evictions: "Redis is evicting keys",
  hit_rate: "Redis hit rate dropped",
  latency: "Redis latency is high",
} as const;

export async function detectRedisPressureSignals(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<DetectionFinding[]> {
  if (!context.detectorEnabled("redis_pressure")) return [];

  const { orgId, projectId, start, end, startTimestamp, endTimestamp } = context;
  const baselineStart = startTimestamp - Math.floor(WINDOW_MS / 1000);
  const [current, baseline] = await Promise.all([
    deps.cachedQuery("redis-metrics", orgId, projectId, startTimestamp, endTimestamp, () =>
      searchRedisMetrics(deps.quickwit, orgId, projectId, startTimestamp, endTimestamp)),
    deps.cachedQuery("redis-metrics", orgId, projectId, baselineStart, startTimestamp, () =>
      searchRedisMetrics(deps.quickwit, orgId, projectId, baselineStart, startTimestamp)),
  ]);

  const detected: DetectionFinding[] = [];
  for (const candidate of detectRedisPressure(current, baseline)) {
    detected.push(await deps.persist({
      orgId,
      projectId,
      serviceName: candidate.serviceName,
      detector: "redis_pressure",
      type: "redis_pressure",
      severity: candidate.severity,
      title: `${TITLES[candidate.kind]} (${candidate.instance})`,
      description: candidate.summary,
      observedValue: candidate.observed,
      threshold: candidate.threshold,
      unit: candidate.unit,
      start,
      end,
      evidence: [
        {
          kind: "metric",
          label: "redis-profile",
          value: candidate.observed,
          context: {
            redisInstance: candidate.instance,
            redisSignal: candidate.kind,
            fingerprint: candidate.identity.fingerprint,
            fingerprintVersion: candidate.identity.fingerprintVersion,
          },
        },
        {
          kind: "recommendation",
          label: "redis-guidance",
          value: candidate.recommendation,
          context: { redisInstance: candidate.instance },
        },
      ],
    }));
  }
  return detected;
}
