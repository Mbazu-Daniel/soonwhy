import { joinCompositeKey, splitCompositeKey } from "../../../../../common/composite-key";
import { createTelemetryIdentity } from "@soonwhy/shared";
import {
  BACKLOG_GROWTH_RATIO,
  CRITICAL_BACKLOG_RATIO,
  CRITICAL_FAILED_GROWTH,
  MIN_BACKLOG,
  MIN_FAILED_GROWTH,
  MIN_SAMPLES,
} from "./queue-backlog.detector.constants";
import type { QueueBacklogCandidate, QueueBacklogKind, QueueMetricSample } from "./queue-backlog.detector.types";

interface Series {
  waiting: number[];
  failed: number[];
  active: number[];
}

export function detectQueueBacklog(
  current: QueueMetricSample[],
  baseline: QueueMetricSample[],
): QueueBacklogCandidate[] {
  const baselineSeries = groupSeries(baseline);
  const candidates: QueueBacklogCandidate[] = [];

  for (const [key, series] of groupSeries(current)) {
    const [serviceName, queueName] = splitCompositeKey(key);
    if (!serviceName || !queueName) continue;
    const sampleCount = Math.max(series.waiting.length, series.failed.length);
    if (sampleCount < MIN_SAMPLES) continue;

    const before = baselineSeries.get(key);
    const waitingStart = lastOf(before?.waiting) ?? series.waiting[0] ?? 0;
    const failedStart = lastOf(before?.failed) ?? series.failed[0] ?? 0;
    const waitingEnd = lastOf(series.waiting) ?? 0;
    const failedEnd = lastOf(series.failed) ?? 0;
    const signal = {
      sampleCount,
      waitingStart,
      waitingEnd,
      failedStart,
      failedEnd,
      activeEnd: lastOf(series.active) ?? 0,
    };

    const failedGrowth = failedEnd - failedStart;
    if (failedGrowth >= MIN_FAILED_GROWTH) {
      candidates.push(build(serviceName, queueName, "failures", failedGrowth >= CRITICAL_FAILED_GROWTH, signal));
    }

    const grew = waitingEnd >= Math.max(waitingStart, 1) * BACKLOG_GROWTH_RATIO;
    if (waitingEnd >= MIN_BACKLOG && grew) {
      const critical = waitingEnd >= Math.max(waitingStart, 1) * CRITICAL_BACKLOG_RATIO;
      candidates.push(build(serviceName, queueName, "backlog", critical, signal));
    }
  }

  return candidates;
}

function groupSeries(samples: QueueMetricSample[]): Map<string, Series> {
  const ordered = [...samples].sort((left, right) => left.timestamp.localeCompare(right.timestamp));
  const groups = new Map<string, Series>();
  for (const sample of ordered) {
    if (!sample.service || !sample.queue || !Number.isFinite(sample.value)) continue;
    if (sample.state !== "waiting" && sample.state !== "failed" && sample.state !== "active") continue;
    const key = joinCompositeKey([sample.service, sample.queue]);
    const series = groups.get(key) ?? { waiting: [], failed: [], active: [] };
    series[sample.state].push(sample.value);
    groups.set(key, series);
  }
  return groups;
}

function lastOf(values: number[] | undefined): number | undefined {
  return values && values.length > 0 ? values[values.length - 1] : undefined;
}

function build(
  serviceName: string,
  queueName: string,
  kind: QueueBacklogKind,
  critical: boolean,
  signal: QueueBacklogCandidate["signal"],
): QueueBacklogCandidate {
  return {
    serviceName,
    queueName,
    kind,
    severity: critical ? "critical" : "warning",
    signal,
    identity: createTelemetryIdentity({
      domain: "dependency",
      serviceName,
      operationName: queueName,
      identityAttributes: { dependencyType: "queue", queueName, queueSignal: kind },
    }),
    recommendation: kind === "backlog"
      ? "Jobs are arriving faster than they are processed. Check worker count and concurrency, slow or stuck jobs, and downstream dependencies the jobs call. Scale workers or fix the slow dependency."
      : "Jobs are failing faster than they are cleared. Read the failure reasons, check retry and backoff settings, and look at the dependencies the failing jobs call before retrying in bulk.",
  };
}
