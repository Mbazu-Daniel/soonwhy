import { detectPostgresPressure } from "../../intelligence/domain/postgres-pressure.detector";
import { searchPostgresMetrics } from "../domain/detection-search.methods";
import type { DetectionFinding } from "../domain/detection.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

const TITLES = {
  deadlocks: "Postgres deadlocks",
  locks: "Postgres queries waiting on locks",
  connections: "Postgres connections near the limit",
  replication_lag: "Postgres replica lagging",
  long_transaction: "Postgres transaction open too long",
} as const;

export async function detectPostgresPressureSignals(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<DetectionFinding[]> {
  if (!context.detectorEnabled("postgres_pressure")) return [];

  const { orgId, projectId, start, end, startTimestamp, endTimestamp } = context;
  const samples = await deps.cachedQuery("postgres-metrics", orgId, projectId, startTimestamp, endTimestamp, () =>
    searchPostgresMetrics(deps.quickwit, orgId, projectId, startTimestamp, endTimestamp));

  const detected: DetectionFinding[] = [];
  for (const candidate of detectPostgresPressure(samples)) {
    detected.push(await deps.persist({
      orgId,
      projectId,
      serviceName: candidate.serviceName,
      detector: "postgres_pressure",
      type: "postgres_pressure",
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
          label: "postgres-profile",
          value: candidate.observed,
          context: {
            postgresInstance: candidate.instance,
            postgresSignal: candidate.kind,
            fingerprint: candidate.identity.fingerprint,
            fingerprintVersion: candidate.identity.fingerprintVersion,
          },
        },
        {
          kind: "recommendation",
          label: "postgres-guidance",
          value: candidate.recommendation,
          context: { postgresInstance: candidate.instance },
        },
      ],
    }));
  }
  return detected;
}
