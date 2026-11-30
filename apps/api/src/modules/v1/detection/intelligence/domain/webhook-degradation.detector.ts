import { createTelemetryIdentity } from "@soonwhy/shared";
import {
  CRITICAL_FAILURE_RATE,
  FAILURE_RATE_RISE,
  FAILURE_RATE_THRESHOLD,
  LATENCY_REGRESSION_RATIO,
  LATENCY_THRESHOLD_MS,
  MIN_ATTEMPTS,
} from "./webhook-degradation.detector.constants";
import type { WebhookDegradationCandidate, WebhookStats } from "./webhook-degradation.detector.types";

function keyOf(stats: WebhookStats): string {
  return `${stats.channelId ?? ""}|${stats.urlHost}`;
}

export function detectWebhookDegradation(
  current: WebhookStats[],
  baseline: WebhookStats[],
): WebhookDegradationCandidate[] {
  const before = new Map(baseline.map((stats) => [keyOf(stats), stats]));
  const candidates: WebhookDegradationCandidate[] = [];

  for (const stats of current) {
    if (stats.attempts < MIN_ATTEMPTS) continue;
    const previous = before.get(keyOf(stats));
    const failureRate = stats.failed / stats.attempts;
    const baselineFailureRate = previous && previous.attempts >= MIN_ATTEMPTS ? previous.failed / previous.attempts : undefined;
    const baselineP95Ms = previous && previous.attempts >= MIN_ATTEMPTS ? previous.p95Ms : undefined;

    const signals: string[] = [];
    const failing = failureRate >= FAILURE_RATE_THRESHOLD;
    const rising = baselineFailureRate === undefined || failureRate - baselineFailureRate >= FAILURE_RATE_RISE;
    if (failing && rising) signals.push("failures");

    const slow = stats.p95Ms >= LATENCY_THRESHOLD_MS;
    const slower = baselineP95Ms === undefined || stats.p95Ms >= baselineP95Ms * LATENCY_REGRESSION_RATIO;
    if (slow && slower) signals.push("latency");

    if (signals.length === 0) continue;

    const serviceName = `webhook:${stats.urlHost}`;
    candidates.push({
      serviceName,
      urlHost: stats.urlHost,
      channelId: stats.channelId,
      severity: failureRate >= CRITICAL_FAILURE_RATE ? "critical" : "warning",
      signal: {
        attempts: stats.attempts,
        failed: stats.failed,
        failureRate,
        ...(baselineFailureRate !== undefined ? { baselineFailureRate } : {}),
        p95Ms: stats.p95Ms,
        ...(baselineP95Ms !== undefined ? { baselineP95Ms } : {}),
        degradationSignals: signals,
      },
      identity: createTelemetryIdentity({
        domain: "dependency",
        serviceName,
        operationName: stats.urlHost,
        identityAttributes: { dependencyType: "webhook", urlHost: stats.urlHost, channelId: stats.channelId ?? "" },
      }),
      recommendation: signals.includes("failures")
        ? "The receiving endpoint is rejecting or dropping deliveries. Check its status codes and recent errors, confirm the URL and signing secret, and look at the receiver's own health before replaying."
        : "Deliveries are slow. Check the receiver's response time, network path and timeouts, and whether it does heavy work before acknowledging.",
    });
  }

  return candidates;
}
