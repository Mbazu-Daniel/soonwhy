import {
  BRACKET_PARAM,
  HTTP_METHODS,
  ID_SEGMENT,
  LONG_HEX_PATTERN,
  LONG_NUMBER_PATTERN,
  MAX_ERROR_MESSAGE_LENGTH,
  NUMERIC_SEGMENT_PATTERN,
  PII_TOKEN_PATTERN,
  QUERY_STRING_PATTERN,
  ROUTE_WITH_METHOD,
  UUID_PATTERN,
  WHITESPACE_PATTERN,
} from "./normalize.constants";

export function normalizeErrorMessage(message: string, maxLength = MAX_ERROR_MESSAGE_LENGTH): string {
  return message
    .replace(PII_TOKEN_PATTERN, "<pii>")
    .replace(QUERY_STRING_PATTERN, "$1")
    .replace(UUID_PATTERN, "<id>")
    .replace(LONG_HEX_PATTERN, "<id>")
    .replace(NUMERIC_SEGMENT_PATTERN, "/:id")
    .replace(LONG_NUMBER_PATTERN, "<n>")
    .replace(WHITESPACE_PATTERN, " ")
    .trim()
    .slice(0, maxLength);
}

export function normalizeServiceName(name: string): string {
  return name.trim().replace(WHITESPACE_PATTERN, " ");
}

export function normalizeRoute(route: string): string {
  const withoutQuery = route.trim().split(/[?#]/)[0] ?? "";
  const segments = withoutQuery.split("/").map((segment) => {
    if (ID_SEGMENT.test(segment) || BRACKET_PARAM.test(segment)) return ":id";
    return segment;
  });
  const joined = segments.join("/").trim();
  return joined.length > 1 ? joined.replace(/\/+$/, "").trim() || "/" : joined;
}

export function normalizeOperation(operation: string): string {
  const trimmed = operation.trim();
  const match = ROUTE_WITH_METHOD.exec(trimmed);
  if (match) {
    const method = match[1]!.toUpperCase();
    if ((HTTP_METHODS as readonly string[]).includes(method)) return `${method} ${normalizeRoute(match[2]!)}`;
    return trimmed;
  }
  return trimmed.startsWith("/") ? normalizeRoute(trimmed) : trimmed;
}
