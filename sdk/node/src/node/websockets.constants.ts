export const WS_CONNECTIONS_METRIC = "websocket.connections";

export const WS_OPENED_METRIC = "websocket.connection.opened";

export const WS_CLOSED_METRIC = "websocket.connection.closed";

export const WS_LIFETIME_METRIC = "websocket.connection.duration";

export const WS_MESSAGES_METRIC = "websocket.messages";

export const WS_ERRORS_METRIC = "websocket.errors";

export const DEFAULT_WS_INTERVAL_MS = 15_000;

export const DEFAULT_WS_MESSAGE_SPAN_SAMPLE_RATE = 0.1;

export const DEFAULT_WS_MAX_MESSAGE_SPANS_PER_INTERVAL = 100;

export const NORMAL_CLOSE_CODES = [1000, 1001];
