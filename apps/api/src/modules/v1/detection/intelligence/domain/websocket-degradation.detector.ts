import { createTelemetryIdentity } from "@soonwhy/shared";
import {
  ABNORMAL_RATE_RISE,
  ABNORMAL_RATE_THRESHOLD,
  CRITICAL_ABNORMAL_RATE,
  ERROR_GROWTH_RATIO,
  MIN_CLOSES,
  MIN_ERRORS,
} from "./websocket-degradation.detector.constants";
import type { WebSocketDegradationCandidate, WebSocketTotals } from "./websocket-degradation.detector.types";

function keyOf(row: WebSocketTotals): string {
  return `${row.service}|${row.server}`;
}

function abnormalRate(row: WebSocketTotals): number {
  return row.closed > 0 ? row.abnormalCloses / row.closed : 0;
}

export function detectWebSocketDegradation(
  current: WebSocketTotals[],
  baseline: WebSocketTotals[],
): WebSocketDegradationCandidate[] {
  const before = new Map(baseline.map((row) => [keyOf(row), row]));
  const candidates: WebSocketDegradationCandidate[] = [];

  for (const row of current) {
    const previous = before.get(keyOf(row));
    const rate = abnormalRate(row);
    const baselineRate = previous && previous.closed >= MIN_CLOSES ? abnormalRate(previous) : undefined;
    const baselineErrors = previous?.errors;

    const signals: string[] = [];
    const dropping = row.closed >= MIN_CLOSES && rate >= ABNORMAL_RATE_THRESHOLD;
    if (dropping && (baselineRate === undefined || rate - baselineRate >= ABNORMAL_RATE_RISE)) signals.push("disconnects");

    const erroring = row.errors >= MIN_ERRORS;
    if (erroring && (baselineErrors === undefined || row.errors >= Math.max(baselineErrors, 1) * ERROR_GROWTH_RATIO)) signals.push("errors");

    if (signals.length === 0) continue;

    candidates.push({
      serviceName: row.service,
      server: row.server,
      severity: rate >= CRITICAL_ABNORMAL_RATE ? "critical" : "warning",
      signal: {
        closed: row.closed,
        abnormalCloses: row.abnormalCloses,
        abnormalRate: rate,
        ...(baselineRate !== undefined ? { baselineAbnormalRate: baselineRate } : {}),
        errors: row.errors,
        ...(baselineErrors !== undefined ? { baselineErrors } : {}),
        connections: row.connections,
        degradationSignals: signals,
      },
      identity: createTelemetryIdentity({
        domain: "dependency",
        serviceName: row.service,
        operationName: row.server,
        identityAttributes: { dependencyType: "websocket", server: row.server },
      }),
      recommendation: signals.includes("disconnects")
        ? "Clients are dropping without a clean close. Check load balancer and proxy idle timeouts, server restarts and deploys, memory pressure on the socket server, and network issues between clients and the server."
        : "Socket errors are climbing. Check for malformed or oversized messages, backpressure on slow clients, and resource limits such as file descriptors and memory.",
    });
  }

  return candidates;
}
