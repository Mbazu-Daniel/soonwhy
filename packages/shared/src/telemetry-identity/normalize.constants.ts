export const MAX_ERROR_MESSAGE_LENGTH = 300;

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

export const PII_TOKEN_PATTERN = /pii:v1:[A-Za-z0-9_-]+/g;
export const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export const LONG_HEX_PATTERN = /\b[0-9a-f]{16,}\b/gi;
export const QUERY_STRING_PATTERN = /(\/[^\s?]*)\?\S*/g;
export const NUMERIC_SEGMENT_PATTERN = /\/\d+(?=\/|\s|$)/g;
export const LONG_NUMBER_PATTERN = /\b\d{4,}\b/g;
export const WHITESPACE_PATTERN = /\s+/g;

export const ROUTE_WITH_METHOD = /^([A-Za-z]+)\s+(\/\S*)$/;
export const ID_SEGMENT = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;
export const BRACKET_PARAM = /^(?:\{[^}]*\}|<[^>]*>|\[[^\]]*\])$/;
