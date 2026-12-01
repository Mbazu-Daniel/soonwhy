import { createTelemetryIdentity } from "@soonwhy/shared";

export interface QueueMetricSample {
  timestamp: string;
  service: string;
  queue: string;
  state: string;
  value: number;
}

export type QueueBacklogKind = "backlog" | "failures";

export interface QueueBacklogCandidate {
  serviceName: string;
  queueName: string;
  kind: QueueBacklogKind;
  severity: "warning" | "critical";
  signal: {
    sampleCount: number;
    waitingStart: number;
    waitingEnd: number;
    failedStart: number;
    failedEnd: number;
    activeEnd: number;
  };
  identity: ReturnType<typeof createTelemetryIdentity>;
  recommendation: string;
}
