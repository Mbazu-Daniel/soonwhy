import { describe, expect, it } from "vitest";
import { parseMetricsPayload } from "../src/parse/metrics";
import { mapMetricToRow } from "../src/parse/mappers";
import { MAX_EXEMPLARS_PER_POINT } from "../src/parse/metrics.constants";

const organization = { projectId: "p", organizationId: "o", captureSettings: {} };
const now = String(BigInt(Date.now()) * 1_000_000n);
const traceHex = "0123456789abcdef0123456789abcdef";
const spanHex = "0123456789abcdef";

function payload(exemplars: unknown[]) {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [{ key: "service.name", value: { stringValue: "api" } }] },
        scopeMetrics: [
          {
            metrics: [
              {
                name: "http.server.request.duration",
                unit: "ms",
                histogram: {
                  aggregationTemporality: 1,
                  dataPoints: [{ timeUnixNano: now, count: "2", sum: 300, bucketCounts: ["1", "1"], explicitBounds: [100], exemplars }],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("metric exemplars", () => {
  it("keeps the trace link, value and time of a valid exemplar", () => {
    const { points } = parseMetricsPayload(payload([{ traceId: traceHex, spanId: spanHex, asDouble: 250.5, timeUnixNano: now }]));
    expect(points[0]!.exemplars).toEqual([{ traceId: traceHex, spanId: spanHex, value: 250.5, timestamp: expect.any(String) }]);
  });

  it("accepts base64 ids as protobuf decoding produces them", () => {
    const { points } = parseMetricsPayload(
      payload([{ traceId: Buffer.from(traceHex, "hex").toString("base64"), spanId: Buffer.from(spanHex, "hex").toString("base64"), asInt: "42", timeUnixNano: now }]),
    );
    expect(points[0]!.exemplars?.[0]).toMatchObject({ traceId: traceHex, spanId: spanHex, value: 42 });
  });

  it("drops exemplars with no usable trace, value or time", () => {
    const { points } = parseMetricsPayload(
      payload([
        { asDouble: 1, timeUnixNano: now },
        { traceId: "0".repeat(32), spanId: spanHex, asDouble: 1, timeUnixNano: now },
        { traceId: traceHex, spanId: spanHex, timeUnixNano: now },
        { traceId: traceHex, spanId: spanHex, asDouble: 1 },
      ]),
    );
    expect(points[0]!.exemplars).toBeUndefined();
  });

  it("caps exemplars per point", () => {
    const many = Array.from({ length: MAX_EXEMPLARS_PER_POINT + 4 }, (_, i) => ({ traceId: traceHex, spanId: spanHex, asDouble: i + 1, timeUnixNano: now }));
    expect(parseMetricsPayload(payload(many)).points[0]!.exemplars).toHaveLength(MAX_EXEMPLARS_PER_POINT);
  });

  it("writes exemplars onto the stored row and omits the field when there are none", () => {
    const withOne = parseMetricsPayload(payload([{ traceId: traceHex, spanId: spanHex, asDouble: 9, timeUnixNano: now }])).points[0]!;
    const without = parseMetricsPayload(payload([])).points[0]!;
    expect(mapMetricToRow(withOne, organization as never).exemplars).toEqual(withOne.exemplars);
    expect("exemplars" in mapMetricToRow(without, organization as never)).toBe(false);
  });
});
