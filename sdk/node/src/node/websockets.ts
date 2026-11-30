import {
  DEFAULT_WS_INTERVAL_MS,
  NORMAL_CLOSE_CODES,
  WS_CLOSED_METRIC,
  WS_CONNECTIONS_METRIC,
  WS_ERRORS_METRIC,
  WS_LIFETIME_METRIC,
  WS_MESSAGES_METRIC,
  WS_OPENED_METRIC,
} from "./websockets.constants.js";
import type { QueueMonitor } from "./queues.types.js";
import type { SocketLike, WebSocketMonitorOptions, WebSocketServerLike } from "./websockets.types.js";

export function monitorWebSocketServer(server: WebSocketServerLike, options: WebSocketMonitorOptions): QueueMonitor {
  const serverName = options.name ?? "default";
  const base = { server: serverName };
  let messages = 0;

  function onConnection(socket: SocketLike): void {
    const openedAt = Date.now();
    options.client.captureMetric({ name: WS_OPENED_METRIC, value: 1, kind: "counter", attributes: base });

    socket.on("message", () => {
      messages += 1;
    });
    socket.on("error", (error) => {
      options.client.captureMetric({ name: WS_ERRORS_METRIC, value: 1, kind: "counter", attributes: base });
      options.client.captureLog({
        level: "warn",
        message: `WebSocket error on ${serverName}`,
        attributes: { event: "websocket.error", server: serverName, error: error.message.slice(0, 500) },
      });
    });
    socket.on("close", (code) => {
      const abnormal = !NORMAL_CLOSE_CODES.includes(code);
      options.client.captureMetric({
        name: WS_CLOSED_METRIC,
        value: 1,
        kind: "counter",
        attributes: { ...base, code, abnormal },
      });
      options.client.captureMetric({
        name: WS_LIFETIME_METRIC,
        value: Date.now() - openedAt,
        unit: "ms",
        kind: "histogram",
        attributes: base,
      });
    });
  }

  function sample(): void {
    options.client.captureMetric({ name: WS_CONNECTIONS_METRIC, value: server.clients.size, attributes: base });
    options.client.captureMetric({ name: WS_MESSAGES_METRIC, value: messages, kind: "counter", attributes: base });
    messages = 0;
  }

  server.on("connection", onConnection);
  sample();
  const timer = setInterval(sample, options.intervalMs ?? DEFAULT_WS_INTERVAL_MS);
  timer.unref();

  return {
    stop: () => {
      clearInterval(timer);
      server.off?.("connection", onConnection as never);
    },
  };
}
