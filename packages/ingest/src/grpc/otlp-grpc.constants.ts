export const GRPC_PORT_ENV = "INGEST_GRPC_PORT";

export const DEFAULT_GRPC_PORT = 4317;

export const GRPC_SHUTDOWN_GRACE_MS = 5000;

export const SERVICE_PATHS = {
  trace: "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
  metric: "/opentelemetry.proto.collector.metrics.v1.MetricsService/Export",
  log: "/opentelemetry.proto.collector.logs.v1.LogsService/Export",
} as const;
