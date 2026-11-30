import { createTelemetryIdentity } from "@soonwhy/shared";

export interface RedisMetricSample {
  timestamp: string;
  service: string;
  instance: string;
  name: string;
  value: number;
}

export type RedisPressureKind = "memory" | "evictions" | "hit_rate" | "latency";

export interface RedisPressureCandidate {
  serviceName: string;
  instance: string;
  kind: RedisPressureKind;
  severity: "warning" | "critical";
  observed: number;
  threshold: number;
  unit: string;
  summary: string;
  identity: ReturnType<typeof createTelemetryIdentity>;
  recommendation: string;
}
