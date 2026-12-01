import { createTelemetryIdentity } from "@soonwhy/shared";

export interface PostgresMetricSample {
  timestamp: string;
  service: string;
  instance: string;
  name: string;
  value: number;
}

export type PostgresPressureKind = "deadlocks" | "locks" | "connections" | "replication_lag" | "long_transaction";

export interface PostgresPressureCandidate {
  serviceName: string;
  instance: string;
  kind: PostgresPressureKind;
  severity: "warning" | "critical";
  observed: number;
  threshold: number;
  unit: string;
  summary: string;
  identity: ReturnType<typeof createTelemetryIdentity>;
  recommendation: string;
}
