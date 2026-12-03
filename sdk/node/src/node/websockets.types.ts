import type { SoonwhyClient } from "../types.js";

export interface SocketLike {
  on(event: "message", listener: (...args: unknown[]) => void): unknown;
  on(event: "close", listener: (code: number, reason?: unknown) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}

export interface WebSocketServerLike {
  clients: { size: number };
  on(event: "connection", listener: (socket: SocketLike, request?: unknown) => void): unknown;
  off?(event: string, listener: (...args: never[]) => void): unknown;
}

export interface WebSocketMonitorOptions {
  name?: string;
  client: Pick<SoonwhyClient, "captureMetric" | "captureLog">;
  intervalMs?: number;
  /** Fraction of messages that create a span. Metrics still count every message. */
  messageSpanSampleRate?: number;
  /** Safety valve for high-volume sockets; reset every sampling interval. */
  maxMessageSpansPerInterval?: number;
}
