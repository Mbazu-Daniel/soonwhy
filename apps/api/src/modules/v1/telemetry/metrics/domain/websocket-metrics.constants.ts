export const WS_CONNECTIONS_METRIC = "websocket.connections";
export const WS_OPENED_METRIC = "websocket.connection.opened";
export const WS_CLOSED_METRIC = "websocket.connection.closed";
export const WS_MESSAGES_METRIC = "websocket.messages";
export const WS_ERRORS_METRIC = "websocket.errors";

export const WS_METRIC_NAMES = [
  WS_CONNECTIONS_METRIC,
  WS_OPENED_METRIC,
  WS_CLOSED_METRIC,
  WS_MESSAGES_METRIC,
  WS_ERRORS_METRIC,
] as const;

export const MAX_WS_SERVERS = 50;
