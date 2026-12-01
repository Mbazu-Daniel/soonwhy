import { createTelemetryIdentity } from "@soonwhy/shared";
import type { WebSocketTotals } from "../../../telemetry/metrics/domain/websocket-metrics.types";

export type { WebSocketTotals };

export interface WebSocketDegradationCandidate {
  serviceName: string;
  server: string;
  severity: "warning" | "critical";
  signal: {
    closed: number;
    abnormalCloses: number;
    abnormalRate: number;
    baselineAbnormalRate?: number;
    errors: number;
    baselineErrors?: number;
    connections: number;
    degradationSignals: string[];
  };
  identity: ReturnType<typeof createTelemetryIdentity>;
  recommendation: string;
}
