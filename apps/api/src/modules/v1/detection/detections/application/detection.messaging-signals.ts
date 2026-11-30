import { detectQueueDegradation } from "../../intelligence/domain/queue-degradation.detector";
import { detectQueueThroughput } from "../../intelligence/domain/queue-throughput.detector";
import type { QueueOperationTrace } from "../../intelligence/domain/queue-throughput.detector.types";
import { detectCacheDegradation } from "../../intelligence/domain/redis-degradation.detector";
import type { CacheTrace } from "../../intelligence/domain/redis-degradation.detector.types";
import type { QueueTrace } from "../../intelligence/domain/queue-degradation.detector.types";
import { searchMessagingSpans } from "../domain/detection-search.methods";
import { traceSpanEvidence } from "../domain/detection.finding";
import { WINDOW_MS } from "../domain/detection.stage.constants";
import type { DetectionFinding } from "../domain/detection.types";
import type { MessagingSpan } from "../domain/detection-search.types";
import type { MessagingSpanWindow } from "./detection.messaging-signals.types";
import type { DetectionStageContext, DetectionStageDeps } from "./detection.stage.types";

export async function detectMessagingSignals(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<DetectionFinding[]> {
  const queueEnabled = context.detectorEnabled("queue_degradation");
  const throughputEnabled = context.detectorEnabled("queue_throughput");
  const redisEnabled = context.detectorEnabled("redis_degradation");
  if (!queueEnabled && !throughputEnabled && !redisEnabled) return [];

  const { current, baseline } = await loadWindows(deps, context);
  const detected: DetectionFinding[] = [];
  const { orgId, projectId, start, end } = context;

  if (queueEnabled) {
    const candidates = detectQueueDegradation(
      current.filter(isQueue).map(toQueueTrace),
      baseline.filter(isQueue).map(toQueueTrace),
    );
    for (const candidate of candidates) {
      detected.push(await deps.persist({
        orgId,
        projectId,
        serviceName: candidate.serviceName,
        detector: "queue_degradation",
        type: "queue_degradation",
        severity: candidate.signal.errorRate >= 0.5 ? "critical" : "warning",
        title: `Queue ${candidate.queueName} degraded in ${candidate.serviceName}`,
        description: describe("Queue", candidate.queueName, candidate.signal),
        observedValue: candidate.signal.p95Duration,
        threshold: 100,
        unit: "ms",
        start,
        end,
        evidence: [
          ...candidate.samples.map((sample) => traceSpanEvidence("queue-degradation-sample", candidate.identity.fingerprint, { ...sample, dependencyType: "queue", dependencyName: sample.queueName }, {
            queueName: candidate.queueName,
            ...(sample.operationName ? { operationName: sample.operationName } : {}),
          })),
          recommendation("queue-guidance", candidate.recommendation, candidate.signal),
        ],
      }));
    }
  }

  if (throughputEnabled && end.getTime() - start.getTime() === WINDOW_MS) {
    const candidates = detectQueueThroughput(
      current.filter(isQueue).map(toQueueOperation),
      baseline.filter(isQueue).map(toQueueOperation),
      WINDOW_MS / 60_000,
    );
    for (const candidate of candidates) {
      const { signal } = candidate;
      const dropped = signal.changePercent < 0;
      detected.push(await deps.persist({
        orgId,
        projectId,
        serviceName: candidate.serviceName,
        detector: "queue_throughput",
        type: "queue_throughput",
        severity: dropped && Math.abs(signal.changePercent) >= 70 ? "critical" : "warning",
        title: `Queue ${candidate.queueName} traffic ${dropped ? "dropped" : "surged"} in ${candidate.serviceName}`,
        description: `Queue ${candidate.queueName} handled ${signal.currentPerMinute.toFixed(1)} operations per minute versus ${signal.baselinePerMinute.toFixed(1)} in the previous window, a ${Math.abs(signal.changePercent).toFixed(0)}% ${dropped ? "drop" : "increase"}.`,
        observedValue: signal.currentPerMinute,
        threshold: signal.baselinePerMinute,
        unit: "ops/min",
        start,
        end,
        evidence: [
          ...candidate.samples.map((sample) => traceSpanEvidence("queue-throughput-sample", candidate.identity.fingerprint, { ...sample, duration: 0, dependencyType: "queue", dependencyName: sample.queueName }, {
            queueName: candidate.queueName,
          })),
          {
            kind: "recommendation" as const,
            label: "queue-throughput-guidance",
            value: candidate.recommendation,
            context: { queueName: candidate.queueName, changePercent: signal.changePercent },
          },
        ],
      }));
    }
  }

  if (redisEnabled) {
    const candidates = detectCacheDegradation(
      current.filter(isCache).map(toCacheTrace),
      baseline.filter(isCache).map(toCacheTrace),
    );
    for (const candidate of candidates) {
      detected.push(await deps.persist({
        orgId,
        projectId,
        serviceName: candidate.serviceName,
        detector: "redis_degradation",
        type: "redis_degradation",
        severity: candidate.signal.errorRate >= 0.5 ? "critical" : "warning",
        title: `${candidate.cacheType === "redis" ? "Redis" : "Memcached"} ${candidate.dependencyName} degraded in ${candidate.serviceName}`,
        description: describe(candidate.cacheType === "redis" ? "Redis" : "Memcached", candidate.dependencyName, candidate.signal),
        observedValue: candidate.signal.p95Duration,
        threshold: 50,
        unit: "ms",
        start,
        end,
        evidence: [
          ...candidate.samples.map((sample) => traceSpanEvidence("cache-degradation-sample", candidate.identity.fingerprint, { ...sample, dependencyType: sample.cacheType }, {
            dependencyName: candidate.dependencyName,
            cacheType: candidate.cacheType,
            ...(sample.operationName ? { operationName: sample.operationName } : {}),
          })),
          recommendation("cache-guidance", candidate.recommendation, candidate.signal),
        ],
      }));
    }
  }

  return detected;
}

async function loadWindows(
  deps: DetectionStageDeps,
  context: DetectionStageContext,
): Promise<MessagingSpanWindow> {
  const { orgId, projectId, startTimestamp, endTimestamp } = context;
  const baselineStart = startTimestamp - Math.floor(WINDOW_MS / 1000);
  const [current, baseline] = await Promise.all([
    deps.cachedQuery("messaging-spans", orgId, projectId, startTimestamp, endTimestamp, () =>
      searchMessagingSpans(deps.quickwit, orgId, projectId, startTimestamp, endTimestamp)),
    deps.cachedQuery("messaging-spans", orgId, projectId, baselineStart, startTimestamp, () =>
      searchMessagingSpans(deps.quickwit, orgId, projectId, baselineStart, startTimestamp)),
  ]);
  return { current, baseline };
}

function isQueue(span: MessagingSpan): boolean {
  return span.dependencyType === "queue";
}

function isCache(span: MessagingSpan): boolean {
  return span.dependencyType === "redis" || span.dependencyType === "memcached";
}

function toQueueTrace(span: MessagingSpan): QueueTrace {
  return {
    timestamp: span.timestamp,
    service: span.service,
    traceId: span.traceId,
    spanId: span.spanId,
    duration: span.duration,
    queueName: span.dependencyName,
    queueType: "other",
    ...(span.operationName ? { operationName: span.operationName } : {}),
    ...(span.statusCode !== undefined ? { statusCode: span.statusCode } : {}),
    ...(span.errorType ? { errorType: span.errorType } : {}),
  };
}

function toQueueOperation(span: MessagingSpan): QueueOperationTrace {
  return {
    timestamp: span.timestamp,
    service: span.service,
    traceId: span.traceId,
    spanId: span.spanId,
    queueName: span.dependencyName,
    queueType: "other",
    ...(span.operationName ? { operationName: span.operationName } : {}),
  };
}

function toCacheTrace(span: MessagingSpan): CacheTrace {
  return {
    timestamp: span.timestamp,
    service: span.service,
    traceId: span.traceId,
    spanId: span.spanId,
    duration: span.duration,
    dependencyName: span.dependencyName,
    cacheType: span.dependencyType === "memcached" ? "memcached" : "redis",
    ...(span.operationName ? { operationName: span.operationName } : {}),
    ...(span.statusCode !== undefined ? { statusCode: span.statusCode } : {}),
    ...(span.errorType ? { errorType: span.errorType } : {}),
  };
}

type DegradationSignal = {
  sampleCount: number;
  p95Duration: number;
  errorRate: number;
  errorCount: number;
  p95DurationChangePercent?: number;
  degradationSignals: string[];
};

function describe(kind: string, name: string, signal: DegradationSignal): string {
  const change = signal.p95DurationChangePercent !== undefined
    ? `, ${signal.p95DurationChangePercent.toFixed(0)}% versus the previous window`
    : "";
  return `${kind} ${name} showed ${signal.degradationSignals.join(" and ")} over ${signal.sampleCount} operations: p95 ${signal.p95Duration.toFixed(0)}ms${change}, ${(signal.errorRate * 100).toFixed(1)}% errors.`;
}

function recommendation(label: string, value: string, signal: DegradationSignal) {
  return {
    kind: "recommendation" as const,
    label,
    value,
    context: {
      errorCount: signal.errorCount,
      errorRate: signal.errorRate,
      sampleCount: signal.sampleCount,
    },
  };
}
