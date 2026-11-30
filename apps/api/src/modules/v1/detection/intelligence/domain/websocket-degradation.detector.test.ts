import { describe, expect, it } from "vitest";
import { detectWebSocketDegradation } from "./websocket-degradation.detector";
import type { WebSocketTotals } from "./websocket-degradation.detector.types";

function row(overrides: Partial<WebSocketTotals> = {}): WebSocketTotals {
  return { service: "chat-api", server: "chat", opened: 100, closed: 100, abnormalCloses: 2, errors: 0, messages: 1000, connections: 50, ...overrides };
}

describe("detectWebSocketDegradation", () => {
  it("flags abnormal closes that rose against the baseline", () => {
    const [candidate] = detectWebSocketDegradation([row({ abnormalCloses: 40 })], [row({ abnormalCloses: 3 })]);

    expect(candidate).toMatchObject({ serviceName: "chat-api", server: "chat", severity: "warning" });
    expect(candidate!.signal.degradationSignals).toEqual(["disconnects"]);
  });

  it("marks a disconnect storm critical", () => {
    const [candidate] = detectWebSocketDegradation([row({ abnormalCloses: 85 })], []);

    expect(candidate!.severity).toBe("critical");
  });

  it("ignores a steady, already-high disconnect rate", () => {
    expect(detectWebSocketDegradation([row({ abnormalCloses: 40 })], [row({ abnormalCloses: 38 })])).toEqual([]);
  });

  it("flags errors that doubled", () => {
    const [candidate] = detectWebSocketDegradation([row({ errors: 30 })], [row({ errors: 8 })]);

    expect(candidate!.signal.degradationSignals).toEqual(["errors"]);
  });

  it("needs enough closes and errors to judge", () => {
    const small = row({ closed: 4, abnormalCloses: 4, errors: 3 });

    expect(detectWebSocketDegradation([small], [])).toEqual([]);
  });

  it("keeps servers separate", () => {
    const current = [row({ abnormalCloses: 50 }), row({ server: "feed" })];

    expect(detectWebSocketDegradation(current, []).map((candidate) => candidate.server)).toEqual(["chat"]);
  });
});
