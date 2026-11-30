import { describe, expect, it } from "vitest";
import { TelemetryBatcher } from "./batcher.js";
import { resolveOptions } from "./config.js";
import { sanitizeAttributes } from "./security.js";
import type { TelemetryTransport } from "./transport.types.js";

const options = (extra = {}) => resolveOptions({ apiKey: "key", registerShutdownHandlers: false, flushIntervalMs: 0, ...extra });
const resource = { serviceName: "svc" };
const log = (message: string) => ({ message, level: "info" as const });

describe("telemetry batcher invariants", () => {
  it("flush sends items captured while an earlier flush was in flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const transport: TelemetryTransport = { send: async () => (await gate, true) };
    const batcher = new TelemetryBatcher(options(), resource, transport);
    batcher.captureLog(log("one"));
    const first = batcher.flush();
    batcher.captureLog(log("two"));
    const second = batcher.flush();
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(batcher.getStats()).toEqual({ queued: 0, sent: 2, dropped: 0 });
    expect(a.sent + b.sent).toBeGreaterThanOrEqual(2);
  });

  it("bounds the queue while the transport is stuck and counts what it drops", () => {
    const transport: TelemetryTransport = { send: () => new Promise<boolean>(() => {}) };
    const batcher = new TelemetryBatcher(options({ batchSize: 10 }), resource, transport);
    for (let index = 0; index < 1000; index += 1) batcher.captureLog(log("x"));
    const stats = batcher.getStats();
    expect(stats.queued).toBeLessThanOrEqual(200);
    expect(stats.queued + stats.dropped + 10).toBeGreaterThanOrEqual(1000);
    expect(stats.dropped).toBeGreaterThan(0);
  });
});

describe("option and attribute bounds", () => {
  it("rejects unusable attribute limits", () => {
    for (const bad of [-1, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
      expect(() => options({ maxAttributeValueLength: bad })).toThrow(/maxAttributeValueLength/);
      expect(() => options({ maxAttributeCount: bad })).toThrow(/maxAttributeCount/);
    }
  });

  it("caps array attributes at maxAttributeCount", () => {
    const security = { redactSensitiveData: true, maxAttributeCount: 5, maxAttributeValueLength: 20 };
    const result = sanitizeAttributes({ list: Array.from({ length: 1000 }, (_, index) => String(index)) }, security);
    expect(result.list).toHaveLength(5);
  });
});
