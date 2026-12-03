import { afterEach, describe, expect, it, vi } from "vitest";
import { monitorWebSocketServer } from "./websockets";
import type { SocketLike } from "./websockets.types";
import { initNode, shutdown } from "./client.js";
import { startOtlpSink } from "./otlp-sink.test-support";

afterEach(() => vi.useRealTimers());

function fakeSocket() {
  const listeners = new Map<string, (...args: never[]) => void>();
  const socket = { on: vi.fn((event: string, listener: (...args: never[]) => void) => void listeners.set(event, listener)) };
  return { socket: socket as unknown as SocketLike, emit: (event: string, ...args: unknown[]) => (listeners.get(event) as (...a: unknown[]) => void)(...args) };
}

function fakeServer(size = 0) {
  let onConnection: (socket: SocketLike) => void = () => undefined;
  const server = {
    clients: { size },
    on: vi.fn((_event: string, listener: (socket: SocketLike) => void) => void (onConnection = listener)),
    off: vi.fn(),
  };
  return { server, connect: (socket: SocketLike) => onConnection(socket) };
}

const client = () => ({ captureMetric: vi.fn(), captureLog: vi.fn() });

describe("monitorWebSocketServer", () => {
  it("exports WebSocket lifecycle and message spans through OTLP", async () => {
    const sink = await startOtlpSink();
    const sdk = initNode({
      apiKey: "sk_test_websocket",
      endpoint: sink.endpoint,
      serviceName: "websocket-example",
      sampling: { type: "always_on" },
      flushIntervalMs: 0,
      timeoutMs: 2000,
      registerShutdownHandlers: false,
      captureUncaughtErrors: false,
      instrumentations: { http: false, express: false, nestjs: false, postgres: false, redis: false, ioredis: false },
    });
    const { server, connect } = fakeServer();
    const monitor = monitorWebSocketServer(server, {
      client: sdk,
      name: "chat",
      messageSpanSampleRate: 1,
      maxMessageSpansPerInterval: 2,
    });
    const socket = fakeSocket();
    connect(socket.socket);
    for (let index = 0; index < 5; index += 1) socket.emit("message", Buffer.from("hello"));
    socket.emit("error", new Error("write EPIPE"));
    socket.emit("close", 1006);
    monitor.stop();

    await shutdown();
    await sink.close();

    const spans = sink.requests
      .filter((request) => request.signal === "trace")
      .flatMap((request) => request.items as Array<Record<string, unknown>>);
    expect(spans.map((span) => span.name)).toEqual(expect.arrayContaining([
      "websocket connect",
      "websocket receive",
      "websocket error",
      "websocket close",
    ]));
    expect(spans.filter((span) => span.name === "websocket receive")).toHaveLength(2);
    expect(spans.find((span) => span.name === "websocket receive")).toMatchObject({
      attributes: expect.objectContaining({
        server: "chat",
        "messaging.message.body.size": "5",
      }),
    });
    expect(spans.find((span) => span.name === "websocket close")).toMatchObject({
      attributes: expect.objectContaining({
        "websocket.close.code": "1006",
        "websocket.close.abnormal": "true",
      }),
    });
  }, 30_000);

  it("counts opened connections and tags closes as abnormal unless 1000 or 1001", () => {
    const sdk = client();
    const { server, connect } = fakeServer();
    const monitor = monitorWebSocketServer(server, { client: sdk, name: "chat" });
    const first = fakeSocket();
    const second = fakeSocket();
    connect(first.socket);
    connect(second.socket);

    first.emit("close", 1000);
    second.emit("close", 1006);
    monitor.stop();

    const closed = sdk.captureMetric.mock.calls.map((call) => call[0]).filter((metric) => metric.name === "websocket.connection.closed");
    expect(closed.map((metric) => metric.attributes)).toEqual([
      { server: "chat", code: 1000, abnormal: false },
      { server: "chat", code: 1006, abnormal: true },
    ]);
    expect(sdk.captureMetric.mock.calls.filter((call) => call[0].name === "websocket.connection.opened")).toHaveLength(2);
  });

  it("reports the live connection count and the message rate each interval, then resets the count", () => {
    vi.useFakeTimers();
    const sdk = client();
    const { server, connect } = fakeServer(3);
    const monitor = monitorWebSocketServer(server, { client: sdk, intervalMs: 1000 });
    const socket = fakeSocket();
    connect(socket.socket);
    socket.emit("message");
    socket.emit("message");

    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    monitor.stop();

    const messages = sdk.captureMetric.mock.calls.map((call) => call[0]).filter((metric) => metric.name === "websocket.messages").map((metric) => metric.value);
    expect(messages).toEqual([0, 2, 0]);
    expect(sdk.captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "websocket.connections", value: 3 }));
  });

  it("keeps message spans bounded while counting every message", () => {
    vi.useFakeTimers();
    const sdk = client();
    const { server, connect } = fakeServer();
    const monitor = monitorWebSocketServer(server, {
      client: sdk,
      intervalMs: 1000,
      messageSpanSampleRate: 1,
      maxMessageSpansPerInterval: 2,
    });
    const socket = fakeSocket();
    connect(socket.socket);
    for (let index = 0; index < 5; index += 1) socket.emit("message", "x");

    vi.advanceTimersByTime(1000);
    for (let index = 0; index < 3; index += 1) socket.emit("message", "x");
    monitor.stop();

    expect(sdk.captureMetric.mock.calls.filter((call) => call[0].name === "websocket.messages").map((call) => call[0].value)).toEqual([0, 5]);
  });

  it("records socket errors as a metric and a log", () => {
    const sdk = client();
    const { server, connect } = fakeServer();
    const monitor = monitorWebSocketServer(server, { client: sdk });
    const socket = fakeSocket();
    connect(socket.socket);

    socket.emit("error", new Error("write EPIPE"));
    monitor.stop();

    expect(sdk.captureMetric).toHaveBeenCalledWith(expect.objectContaining({ name: "websocket.errors" }));
    expect(sdk.captureLog.mock.calls[0]![0].attributes).toMatchObject({ event: "websocket.error", error: "write EPIPE" });
  });

  it("stops sampling and detaches on stop", () => {
    vi.useFakeTimers();
    const sdk = client();
    const { server } = fakeServer();
    const monitor = monitorWebSocketServer(server, { client: sdk, intervalMs: 1000 });
    monitor.stop();
    sdk.captureMetric.mockClear();

    vi.advanceTimersByTime(5000);

    expect(sdk.captureMetric).not.toHaveBeenCalled();
    expect(server.off).toHaveBeenCalledWith("connection", expect.any(Function));
  });
});
