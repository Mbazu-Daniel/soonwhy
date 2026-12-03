import { ROOT_CONTEXT, trace, type Attributes as OtelAttributes, type AttributeValue as OtelAttributeValue, type Counter, type Gauge, type Histogram, type Meter } from "@opentelemetry/api";
import { SeverityNumber, type Logger } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-proto";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { AggregationTemporality, MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { sanitizeAttributes, sanitizeMessage } from "../security.js";
import { SDK_VERSION } from "../version.js";
import { DEFAULT_SIGNAL_EXPORT_INTERVAL_MS, EXPORT_SUCCESS_CODE, LOG_SEVERITY, SAMPLED_TRACE_FLAGS, SIGNALS_SCOPE_NAME, TRACE_ONLY_SPAN_ID } from "./otel-signals.constants.js";
import type { BatchExporterLike, ExportCounters, OtelSignals, SignalsResource } from "./otel-signals.types.js";
import type { ResolvedNodeSdkOptions } from "./config.types.js";
import type { Attributes, FlushResult, LogInput, MetricInput } from "../types.js";

function flatten(attributes: Attributes): OtelAttributes {
  const flat: OtelAttributes = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (value === null || value === undefined) continue;
    flat[key] = typeof value === "object" ? JSON.stringify(value) : (value as OtelAttributeValue);
  }
  return flat;
}

function countPoints(batch: unknown): number {
  const resourceMetrics = batch as { scopeMetrics?: Array<{ metrics?: Array<{ dataPoints?: unknown[] }> }> };
  let total = 0;
  for (const scope of resourceMetrics.scopeMetrics ?? []) {
    for (const metric of scope.metrics ?? []) total += metric.dataPoints?.length ?? 0;
  }
  return total;
}

function countExports<T>(exporter: BatchExporterLike<T>, counters: ExportCounters, size: (batch: T) => number): void {
  const original = exporter.export.bind(exporter);
  exporter.export = (batch, callback) => {
    const items = size(batch);
    original(batch, (result) => {
      if (result.code === EXPORT_SUCCESS_CODE) counters.sent += items;
      else counters.dropped += items;
      callback(result);
    });
  };
}

function toSeverity(level: LogInput["level"]): SeverityNumber {
  return (LOG_SEVERITY[level ?? "info"] ?? LOG_SEVERITY.info!) as SeverityNumber;
}

function toContext(input: LogInput) {
  if (!input.traceId) return undefined;
  return trace.setSpanContext(ROOT_CONTEXT, {
    traceId: input.traceId,
    spanId: input.spanId ?? TRACE_ONLY_SPAN_ID,
    traceFlags: SAMPLED_TRACE_FLAGS,
    isRemote: true,
  });
}

export function createOtelSignals(options: ResolvedNodeSdkOptions, resource: SignalsResource): OtelSignals {
  const headers = { authorization: `Bearer ${options.apiKey}` };
  const intervalMs = options.flushIntervalMs > 0 ? options.flushIntervalMs : DEFAULT_SIGNAL_EXPORT_INTERVAL_MS;
  const counters: ExportCounters = { recordedLogs: 0, sent: 0, dropped: 0 };

  const metricExporter = new OTLPMetricExporter({
    url: `${options.endpoint}/metrics`,
    headers,
    timeoutMillis: options.timeoutMs,
    temporalityPreference: AggregationTemporality.DELTA,
  });
  countExports(metricExporter as unknown as BatchExporterLike<unknown>, counters, countPoints);
  const meterProvider = new MeterProvider({
    resource,
    readers: [new PeriodicExportingMetricReader({ exporter: metricExporter, exportIntervalMillis: intervalMs, exportTimeoutMillis: Math.min(options.timeoutMs, intervalMs) })],
  });
  const meter: Meter = meterProvider.getMeter(SIGNALS_SCOPE_NAME, SDK_VERSION);

  const logExporter = new OTLPLogExporter({ url: `${options.endpoint}/logs`, headers, timeoutMillis: options.timeoutMs });
  countExports(logExporter as unknown as BatchExporterLike<unknown[]>, counters, (batch) => batch.length);
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [new BatchLogRecordProcessor({ exporter: logExporter, scheduledDelayMillis: intervalMs, maxExportBatchSize: options.batchSize, exportTimeoutMillis: options.timeoutMs })],
  });
  const logger: Logger = loggerProvider.getLogger(SIGNALS_SCOPE_NAME, SDK_VERSION);

  const gauges = new Map<string, Gauge>();
  const sums = new Map<string, Counter>();
  const histograms = new Map<string, Histogram>();

  function instrument<T>(cache: Map<string, T>, input: MetricInput, create: (name: string, unit: string | undefined) => T): T {
    const existing = cache.get(input.name);
    if (existing) return existing;
    const created = create(input.name, input.unit);
    cache.set(input.name, created);
    return created;
  }

  return {
    captureMetric(input) {
      const attributes = flatten(sanitizeAttributes(input.attributes, options));
      if (input.kind === "counter") {
        instrument(sums, input, (name, unit) => meter.createCounter(name, { unit })).add(input.value, attributes);
        return;
      }
      if (input.kind === "histogram") {
        instrument(histograms, input, (name, unit) => meter.createHistogram(name, { unit })).record(input.value, attributes);
        return;
      }
      instrument(gauges, input, (name, unit) => meter.createGauge(name, { unit })).record(input.value, attributes);
    },
    captureLog(input) {
      counters.recordedLogs += 1;
      const level = input.level ?? "info";
      logger.emit({
        timestamp: input.timestamp ?? Date.now(),
        severityNumber: toSeverity(level),
        severityText: level.toUpperCase(),
        body: sanitizeMessage(input.message, options),
        attributes: flatten(sanitizeAttributes(input.attributes, options)),
        context: toContext(input),
      });
    },
    async flush(): Promise<FlushResult> {
      const sentBefore = counters.sent;
      const droppedBefore = counters.dropped;
      await Promise.all([meterProvider.forceFlush(), loggerProvider.forceFlush()]);
      return { sent: counters.sent - sentBefore, dropped: counters.dropped - droppedBefore };
    },
    async shutdown() {
      await Promise.all([meterProvider.shutdown(), loggerProvider.shutdown()]);
    },
    getStats() {
      return { queued: Math.max(0, counters.recordedLogs - counters.sent - counters.dropped), sent: counters.sent, dropped: counters.dropped };
    },
  };
}
