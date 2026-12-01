import type { MeterProvider } from "@opentelemetry/sdk-metrics";
import type { FlushResult, LogInput, MetricInput, SdkStats } from "../types.js";

export interface OtelSignals {
  captureLog(input: LogInput): void;
  captureMetric(input: MetricInput): void;
  flush(): Promise<FlushResult>;
  shutdown(): Promise<void>;
  getStats(): SdkStats;
}

export interface ExportCounters {
  recordedLogs: number;
  sent: number;
  dropped: number;
}

export interface ExportResultLike {
  code: number;
}

export interface BatchExporterLike<T> {
  export(items: T, callback: (result: ExportResultLike) => void): void;
}

export type SignalsResource = NonNullable<ConstructorParameters<typeof MeterProvider>[0]>["resource"];
