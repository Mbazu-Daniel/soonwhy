import { afterEach, describe, expect, it, vi } from "vitest";
import { monitorWebSocketServer } from "./websockets";
import type { SocketLike } from "./websockets.types";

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
