import { describe, expect, it } from "vitest";
import { parseTracesPayload } from "../src/parse/traces";
import { parseLogsPayload } from "../src/parse/logs";
import { parseMetricsPayload } from "../src/parse/metrics";
import { mapLogToRow, mapMetricToRow, mapSpanToTraceRow } from "../src/parse/mappers";

const organization = { projectId: "p", organizationId: "o", captureSettings: {} } as never;
const now = String(BigInt(Date.now()) * 1_000_000n);
const resource = { attributes: [{ key: "service.name", value: { stringValue: "api" } }] };
const scope = { name: "@opentelemetry/instrumentation-http", version: "0.50.0" };

describe("instrumentation scope", () => {
  it("is stored on spans", () => {
    const { spans } = parseTracesPayload({ resourceSpans: [{ resource, scopeSpans: [{ scope, spans: [{ traceId: "a".repeat(32), spanId: "b".repeat(16), name: "GET", startTimeUnixNano: now, endTimeUnixNano: now }] }] }] } as never);
    expect(mapSpanToTraceRow(spans[0]!, organization)).toMatchObject({ scopeName: scope.name, scopeVersion: scope.version });
  });

  it("is stored on logs", () => {
    const { records } = parseLogsPayload({ resourceLogs: [{ resource, scopeLogs: [{ scope, logRecords: [{ timeUnixNano: now, body: { stringValue: "hi" } }] }] }] } as never);
    expect(mapLogToRow(records[0]!, organization)).toMatchObject({ scopeName: scope.name, scopeVersion: scope.version });
  });

  it("is stored on metrics, and kept per scope block", () => {
    const gauge = (v: number) => ({ name: "m", gauge: { dataPoints: [{ timeUnixNano: now, asDouble: v }] } });
    const { points } = parseMetricsPayload({ resourceMetrics: [{ resource, scopeMetrics: [{ scope, metrics: [gauge(1)] }, { scope: { name: "other" }, metrics: [gauge(2)] }, { metrics: [gauge(3)] }] }] });
    const rows = points.map((point) => mapMetricToRow(point, organization));
    expect(rows[0]).toMatchObject({ scopeName: scope.name, scopeVersion: scope.version });
    expect(rows[1]).toMatchObject({ scopeName: "other", scopeVersion: "" });
    expect("scopeName" in rows[2]!).toBe(false);
  });
});
