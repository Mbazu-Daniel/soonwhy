import {
  DEFAULT_WS_INTERVAL_MS,
  DEFAULT_WS_MAX_MESSAGE_SPANS_PER_INTERVAL,
  DEFAULT_WS_MESSAGE_SPAN_SAMPLE_RATE,
  NORMAL_CLOSE_CODES,
  WS_CLOSED_METRIC,
  WS_CONNECTIONS_METRIC,
  WS_ERRORS_METRIC,
  WS_LIFETIME_METRIC,
  WS_MESSAGES_METRIC,
  WS_OPENED_METRIC,
} from "./websockets.constants.js";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import type { QueueMonitor } from "./queues.types.js";
import type { SocketLike, WebSocketMonitorOptions, WebSocketServerLike } from "./websockets.types.js";

export function monitorWebSocketServer(server: WebSocketServerLike, options: WebSocketMonitorOptions): QueueMonitor {
  const serverName = options.name ?? "default";
  const base = { server: serverName };
  const tracer = trace.getTracer("@soonwhy/node.websocket");
  const messageSpanSampleRate = clampRate(options.messageSpanSampleRate ?? DEFAULT_WS_MESSAGE_SPAN_SAMPLE_RATE);
  const maxMessageSpansPerInterval = Math.max(0, Math.floor(options.maxMessageSpansPerInterval ?? DEFAULT_WS_MAX_MESSAGE_SPANS_PER_INTERVAL));
  let messages = 0;
  let messageSpans = 0;

  function recordSpan(name: string, attributes: Record<string, string | number | boolean>, error?: Error): void {
    const span = tracer.startSpan(name, { attributes });
    if (error) {
      span.recordException(error);
      span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    }
    span.end();
  }

  function onConnection(socket: SocketLike): void {
    const openedAt = Date.now();
    recordSpan("websocket connect", { "network.protocol.name": "websocket", ...base });
    options.client.captureMetric({ name: WS_OPENED_METRIC, value: 1, kind: "counter", attributes: base });

    socket.on("message", (message) => {
      messages += 1;
      if (
        messageSpanSampleRate > 0 &&
        messageSpans < maxMessageSpansPerInterval &&
        (messageSpanSampleRate >= 1 || Math.random() < messageSpanSampleRate)
      ) {
        messageSpans += 1;
        recordSpan("websocket receive", {
          "network.protocol.name": "websocket",
          "messaging.operation.type": "process",
          "messaging.message.body.size": messageSize(message),
          ...base,
        });
      }
    });
    socket.on("error", (error) => {
      recordSpan("websocket error", { "network.protocol.name": "websocket", ...base }, error);
      options.client.captureMetric({ name: WS_ERRORS_METRIC, value: 1, kind: "counter", attributes: base });
      options.client.captureLog({
        level: "warn",
        message: `WebSocket error on ${serverName}`,
        attributes: { event: "websocket.error", server: serverName, error: error.message.slice(0, 500) },
      });
    });
    socket.on("close", (code) => {
      const abnormal = !NORMAL_CLOSE_CODES.includes(code);
      recordSpan("websocket close", {
        "network.protocol.name": "websocket",
        "network.connection.duration": Date.now() - openedAt,
        "websocket.close.code": code,
        "websocket.close.abnormal": abnormal,
        ...base,
      });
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
    messageSpans = 0;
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

function messageSize(message: unknown): number {
  if (typeof message === "string") return Buffer.byteLength(message);
  if (message instanceof Uint8Array) return message.byteLength;
  if (message instanceof ArrayBuffer) return message.byteLength;
  return 0;
}

function clampRate(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_WS_MESSAGE_SPAN_SAMPLE_RATE;
}
