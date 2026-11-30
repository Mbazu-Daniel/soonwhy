import { canonicalMetric } from "./collector-aliases";
import { randomUUID } from "crypto";
import { stableEventId } from "./event-id";
import { nanoToMs } from "./time";
import { spanDetailFields } from "./span-details";
import { httpStatusCodeOf } from "./http-fields";
import { CONNECTION_POOL_NAME_KEY } from "./attribute-policy.constants";
import { applyLogAttributePolicy, applyMetricAttributePolicy, applySpanAttributePolicy, sanitizeSensitiveText } from "./attribute-policy";
import { fingerprintQuery, normalizeQueryText } from "@soonwhy/shared";
import { DB_QUERY_SHAPE_MAX_LENGTH } from "./mappers.constants";
import { sanitizeDatabaseQuery } from "./sanitize-sql";
import { EXCEPTION_STACKTRACE_KEY, MAX_STORED_STACK_LENGTH } from "./exception-attributes";
import type { ParsedLogRecord, ParsedMetricPoint, ParsedSpan, OrganizationContext } from "../interfaces";
function telemetryTimestamp(isoOrMs: string | number): string {
  const date =
    typeof isoOrMs === "number"
      ? new Date(isoOrMs)
      : new Date(isoOrMs.includes("T") ? isoOrMs : Number(isoOrMs));
  return Number.isNaN(date.getTime())
    ? new Date().toISOString()
    : date.toISOString();
}
function nanoToTelemetryTimestamp(nano: string): string {
  return telemetryTimestamp(nanoToMs(nano) || Date.now());
}
function mapMetricUnit(unit: string): "ms" | "count" | "bytes" | "percent" {
  const u = unit.toLowerCase();
  if (u.includes("ms") || u.includes("millisecond")) return "ms";
  if (u.includes("byte") || u === "by") return "bytes";
  if (u === "1" || u === "%" || u.includes("percent")) return "percent";
  return "count";
}
function metricValue(point: ParsedMetricPoint): number {
  if (point.value !== null && Number.isFinite(point.value)) return point.value;
  if (point.valueInt !== null) {
    const n = Number(point.valueInt);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}
function sanitizeRequestUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    if (/^https?:\/\//i.test(trimmed)) return new URL(trimmed).pathname || "/";
  } catch {}
  return trimmed.split(/[?#]/, 1)[0] || "/";
}

export function mapSpanToTraceRow(span: ParsedSpan, organization: OrganizationContext) {
  const dependencyType = getDependencyType(span);
  const dependencyOperationName = getDependencyOperationName(span);
  return {
    id: randomUUID(),
    eventId: stableEventId([
      "trace",
      organization.organizationId,
      organization.projectId,
      span.traceId,
      span.spanId,
      span.startTimeUnixNano,
      span.name,
      span.kind,
      span.resource.serviceName,
    ]),
    timestamp: nanoToTelemetryTimestamp(span.startTimeUnixNano),
    org_id: organization.organizationId,
    project_id: organization.projectId,
    service: span.resource.serviceName || "",
    serviceVersion: span.resource.serviceVersion || "",
    environment: span.resource.environment || "",
    region: span.resource.region || "",
    ...(span.resource.scopeName ? { scopeName: span.resource.scopeName, scopeVersion: span.resource.scopeVersion || "" } : {}),
    traceId: span.traceId,
    spanId: span.spanId,
    parentSpanId: span.parentSpanId || "",
    name: span.name || "",
    duration: span.durationMs,
    spanKind: span.kind,
    statusCode: span.statusCode,
    statusMessage: sanitizeSensitiveText(span.statusMessage || ""),
    ...(typeof span.attributes["error.type"] === "string"
      ? { errorType: span.attributes["error.type"] }
      : {}),
    dependencyType,
    dependencyName: getDependencyName(span),
    ...(dependencyOperationName ? { dependencyOperationName } : {}),
    ...getDatabaseAttributes(span),
    ...httpFields(span),
    ...spanDetailFields(span, {
      attributes: (attributes) =>
        applySpanAttributePolicy(attributes, organization.captureSettings),
      text: (value) => sanitizeSensitiveText(value),
    }),
  };
}
function getDatabaseAttributes(
  span: ParsedSpan,
): Record<string, string | number> {
  if (getDependencyType(span) !== "database") return {};
  const queryText = firstStringAttribute(span, [
    "db.query.text",
    "db.statement",
  ]);
  const querySummary = firstStringAttribute(span, ["db.query.summary"]);
  const operationName = firstStringAttribute(span, [
    "db.operation.name",
    "db.operation",
  ]);
  const systemName = firstStringAttribute(span, [
    "db.system.name",
    "db.system",
    "db_system",
  ]);
  const collectionName = firstStringAttribute(span, [
    "db.collection.name",
    "db.sql.table",
  ]);
  const returnedRows = firstFiniteNumberAttribute(span, [
    "db.response.returned_rows",
  ]);
  const batchSize = firstFiniteNumberAttribute(span, [
    "db.operation.batch.size",
  ]);
  const responseBytes = firstFiniteNumberAttribute(span, [
    "db.response.size.bytes",
    "db.response.body.size",
  ]);
  const sanitizedQuery = queryText ? sanitizeDatabaseQuery(queryText, systemName) : undefined;
  return {
    ...(sanitizedQuery
      ? {
          dbQueryText: sanitizedQuery,
          dbQueryFingerprint: fingerprintQuery(sanitizedQuery, systemName),
          dbQueryShape: normalizeQueryText(sanitizedQuery).slice(0, DB_QUERY_SHAPE_MAX_LENGTH),
        }
      : {}),
    ...(querySummary ? { dbQuerySummary: querySummary.slice(0, 500) } : {}),
    ...(operationName ? { dbOperationName: operationName.slice(0, 200) } : {}),
    ...(systemName ? { dbSystemName: systemName.slice(0, 100) } : {}),
    ...(collectionName
      ? { dbCollectionName: collectionName.slice(0, 500) }
      : {}),
    ...(returnedRows !== undefined ? { dbReturnedRows: returnedRows } : {}),
    ...(batchSize !== undefined ? { dbBatchSize: batchSize } : {}),
    ...(responseBytes !== undefined ? { dbResponseBytes: responseBytes } : {}),
  };
}
function getDependencyOperationName(span: ParsedSpan): string | undefined {
  if (span.kind !== 3) return undefined;
  return (
    firstStringAttribute(span, [
      "db.operation.name",
      "db.operation",
      "messaging.operation.name",
      "messaging.operation.type",
    ]) ??
    (span.name.trim() || undefined)
  );
}
function firstStringAttribute(
  span: ParsedSpan,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = span.attributes[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}
function firstFiniteNumberAttribute(
  span: ParsedSpan,
  keys: string[],
): number | undefined {
  for (const key of keys) {
    const value = span.attributes[key];
    const number = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(number)) return number;
  }
  return undefined;
}
function getDependencyType(span: ParsedSpan): string {
  if (span.kind !== 3) return "";
  if (
    span.attributes["db.system.name"] ||
    span.attributes["db.system"] ||
    span.attributes.db_system
  ) {
    const system = String(
      span.attributes["db.system.name"] ??
        span.attributes["db.system"] ??
        span.attributes.db_system ??
        "",
    ).toLowerCase();
    if (system === "redis" || system === "memcached") return system;
    return "database";
  }
  if (span.attributes["messaging.system"]) return "queue";
  if (
    span.attributes["rpc.system"] ||
    span.attributes["rpc.service.name"] ||
    span.attributes["rpc.service"]
  )
    return "rpc";
  if (
    span.attributes["http.request.method"] ||
    span.attributes["http.method"] ||
    span.attributes["url.full"] ||
    span.attributes["http.url"]
  )
    return "http";
  return "service";
}
function getDependencyName(span: ParsedSpan): string {
  if (span.kind !== 3) return "";
  const dependencyType = getDependencyType(span);
  if (dependencyType === "redis" || dependencyType === "memcached")
    return String(
      span.attributes["server.address"] ??
        span.attributes["network.peer.address"] ??
        span.attributes["db.system.name"] ??
        span.resource.serviceName ??
        span.name ??
        "",
    );
  if (dependencyType === "queue")
    return String(
      span.attributes["messaging.destination.name"] ??
        span.attributes["messaging.destination.template"] ??
        span.attributes["server.address"] ??
        span.resource.serviceName ??
        span.name ??
        "",
    );
  return String(
    span.attributes["db.system.name"] ??
      span.attributes["db.system"] ??
      span.attributes["server.address"] ??
      span.attributes["network.peer.address"] ??
      span.attributes["rpc.service.name"] ??
      span.attributes["rpc.service"] ??
      span.resource.serviceName ??
      span.name ??
      "",
  );
}
export function mapSpanToRequestRow(span: ParsedSpan, organization: OrganizationContext) {
  if (span.kind !== 2) return null;
  const method =
    String(
      span.attributes["http.request.method"] ??
        span.attributes["http.method"] ??
        "",
    ) || "";
  const route =
    String(
      span.attributes["http.route"] ?? span.attributes["url.template"] ?? "",
    ) || "";
  const url =
    String(
      span.attributes["url.path"] ??
        span.attributes["http.target"] ??
        route ??
        span.attributes["http.url"] ??
        span.name ??
        "",
    ) || "";
  if (!method && !url) return null;
  const statusCode = Number(
    span.attributes["http.response.status_code"] ??
      span.attributes["http.status_code"] ??
      0,
  );
  return {
    id: randomUUID(),
    eventId: stableEventId([
      "request",
      organization.organizationId,
      organization.projectId,
      span.traceId,
      span.spanId,
      span.startTimeUnixNano,
      span.name,
      span.kind,
      span.resource.serviceName,
    ]),
    timestamp: nanoToTelemetryTimestamp(span.startTimeUnixNano),
    org_id: organization.organizationId,
    project_id: organization.projectId,
    service: span.resource.serviceName || "",
    serviceVersion: span.resource.serviceVersion || "",
    environment: span.resource.environment || "",
    region: span.resource.region || "",
    ...(span.resource.scopeName ? { scopeName: span.resource.scopeName, scopeVersion: span.resource.scopeVersion || "" } : {}),
    traceId: span.traceId,
    spanId: span.spanId,
    parentSpanId: span.parentSpanId || "",
    method,
    route,
    url: sanitizeRequestUrl(url),
    statusCode: Number.isFinite(statusCode) ? statusCode : 0,
    duration: span.durationMs,
    userAgent: String(span.attributes["user_agent.original"] ?? ""),
  };
}
export function mapLogToRow(record: ParsedLogRecord, organization: OrganizationContext) {
  const settings = organization.captureSettings;
  const safeAttributes = applyLogAttributePolicy(record.attributes, settings);
  const attrs: Record<string, string> = {
    ...safeAttributes,
    ...(record.traceId ? { traceId: record.traceId } : {}),
    ...(record.spanId ? { spanId: record.spanId } : {}),
    ...(record.resource.serviceVersion
      ? { "service.version": record.resource.serviceVersion }
      : {}),
    ...(record.resource.environment
      ? { "deployment.environment": record.resource.environment }
      : {}),
    ...(record.resource.region ? { region: record.resource.region } : {}),
    severityNumber: String(record.severityNumber),
    severityText: record.severityText,
  };
  return {
    id: randomUUID(),
    eventId: stableEventId([
      "log",
      organization.organizationId,
      organization.projectId,
      record.timestamp,
      record.traceId,
      record.spanId,
      record.severityNumber,
      record.message,
      record.attributes,
      record.resource.serviceName,
    ]),
    timestamp: telemetryTimestamp(record.timestamp),
    org_id: organization.organizationId,
    project_id: organization.projectId,
    service: record.resource.serviceName || "",
    serviceVersion: record.resource.serviceVersion || "",
    environment: record.resource.environment || "",
    region: record.resource.region || "",
    ...(record.resource.scopeName ? { scopeName: record.resource.scopeName, scopeVersion: record.resource.scopeVersion || "" } : {}),
    traceId: record.traceId || "",
    spanId: record.spanId || "",
    level: record.severityLevel,
    message: sanitizeSensitiveText(record.message, true).slice(
      0,
      settings.maxAttributeValueLength,
    ),
    attributes: attrs,
    stackTrace: String(safeAttributes[EXCEPTION_STACKTRACE_KEY] ?? "").slice(
      0,
      MAX_STORED_STACK_LENGTH,
    ),
  };
}
export function mapMetricToRow(
  point: ParsedMetricPoint,
  organization: OrganizationContext,
) {
  const canonical = canonicalMetric(point.metricName, applyMetricAttributePolicy(point.attributes), point.resource.attributes);
  const attributes = canonical.attributes;
  const connectionPoolName = attributes[CONNECTION_POOL_NAME_KEY];
  return {
    id: randomUUID(),
    eventId: stableEventId([
      "metric",
      organization.organizationId,
      organization.projectId,
      point.metricName,
      point.timestamp,
      point.metricType,
      point.value,
      point.valueInt,
      point.attributes,
      point.resource.serviceName,
    ]),
    timestamp: telemetryTimestamp(point.timestamp),
    org_id: organization.organizationId,
    project_id: organization.projectId,
    service: point.resource.serviceName || "",
    serviceVersion: point.resource.serviceVersion || "",
    environment: point.resource.environment || "",
    region: point.resource.region || "",
    ...(point.resource.scopeName ? { scopeName: point.resource.scopeName, scopeVersion: point.resource.scopeVersion || "" } : {}),
    name: canonical.name,
    value: metricValue(point),
    unit: mapMetricUnit(point.metricUnit),
    metricType: point.metricType,
    ...(point.aggregationTemporality
      ? { aggregationTemporality: point.aggregationTemporality }
      : {}),
    attributes,
    ...(point.histogram
      ? {
          histogramCount: point.histogram.count,
          histogramSum: point.histogram.sum,
          histogramMin: point.histogram.min,
          histogramMax: point.histogram.max,
          histogramBucketCounts: point.histogram.bucketCounts,
          histogramExplicitBounds: point.histogram.explicitBounds,
        }
      : {}),
    ...(point.exponentialHistogram
      ? {
          exponentialHistogramCount: point.exponentialHistogram.count,
          exponentialHistogramSum: point.exponentialHistogram.sum,
          exponentialHistogramMin: point.exponentialHistogram.min,
          exponentialHistogramMax: point.exponentialHistogram.max,
          exponentialHistogramScale: point.exponentialHistogram.scale,
          exponentialHistogramZeroCount:
            point.exponentialHistogram.zeroCount,
          exponentialHistogramZeroThreshold:
            point.exponentialHistogram.zeroThreshold,
          exponentialHistogramPositiveOffset:
            point.exponentialHistogram.positiveOffset,
          exponentialHistogramPositiveBuckets:
            point.exponentialHistogram.positiveBuckets,
          exponentialHistogramNegativeOffset:
            point.exponentialHistogram.negativeOffset,
          exponentialHistogramNegativeBuckets:
            point.exponentialHistogram.negativeBuckets,
        }
      : {}),
    ...(point.summary
      ? {
          summaryCount: point.summary.count,
          summarySum: point.summary.sum,
          summaryQuantiles: point.summary.quantiles,
        }
      : {}),
    ...(point.exemplars?.length ? { exemplars: point.exemplars } : {}),
    ...(connectionPoolName ? { connectionPoolName } : {}),
  };
}

function httpFields(span: ParsedSpan): { httpStatusCode?: number } {
  const httpStatusCode = httpStatusCodeOf(span.attributes);
  return httpStatusCode === undefined ? {} : { httpStatusCode };
}
