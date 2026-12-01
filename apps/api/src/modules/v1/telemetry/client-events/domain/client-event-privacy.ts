import { encryptPii, encryptPiiInText, redactSecrets } from "@soonwhy/shared";
import type { BreadcrumbInput, ClientEventInput } from "./dto";

const SENSITIVE_KEY_PATTERN =
  /authorization|cookie|set-cookie|password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credit[_-]?card|card[_-]?number|cvv/i;
const PLACEHOLDER = "[REDACTED]";
const MAX_ATTRIBUTE_COUNT = 50;
const MAX_ATTRIBUTE_VALUE_LENGTH = 1024;
const MAX_BREADCRUMBS = 50;
const URL_DATA_KEYS = ["url", "from", "to"] as const;

function cleanText(value: string): string {
  const redacted = redactSecrets(value);
  try {
    return encryptPiiInText(redacted);
  } catch {
    return PLACEHOLDER;
  }
}

function cleanUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "";
  }
}

function cleanAttributes(attributes: Record<string, unknown>): Record<string, unknown> {
  const entries = Object.entries(attributes)
    .filter(([key]) => !SENSITIVE_KEY_PATTERN.test(key))
    .slice(0, MAX_ATTRIBUTE_COUNT)
    .map(([key, value]): [string, unknown] => {
      if (typeof value === "string") return [key, cleanText(value.slice(0, MAX_ATTRIBUTE_VALUE_LENGTH))];
      return [key, typeof value === "number" || typeof value === "boolean" ? value : cleanText(JSON.stringify(value) ?? "").slice(0, MAX_ATTRIBUTE_VALUE_LENGTH)];
    });
  return Object.fromEntries(entries);
}

function cleanUserId(value: string): string | undefined {
  try {
    return encryptPii(value.slice(0, 200));
  } catch {
    return undefined;
  }
}

function cleanBreadcrumb(crumb: BreadcrumbInput): BreadcrumbInput {
  const data = crumb.data ? cleanAttributes(crumb.data) : undefined;
  if (data) {
    for (const key of URL_DATA_KEYS) {
      const value = data[key];
      if (typeof value === "string") data[key] = cleanUrl(value) || value.split(/[?#]/)[0];
    }
  }
  return {
    type: crumb.type,
    ...(crumb.message !== undefined ? { message: cleanText(crumb.message) } : {}),
    ...(crumb.timestamp !== undefined ? { timestamp: crumb.timestamp } : {}),
    ...(data ? { data } : {}),
  };
}

export function sanitizeClientEvent(event: ClientEventInput): ClientEventInput {
  return {
    ...event,
    ...(event.message !== undefined ? { message: cleanText(event.message) } : {}),
    ...(event.stack !== undefined ? { stack: cleanText(event.stack) } : {}),
    ...(event.url !== undefined ? { url: cleanUrl(event.url) } : {}),
    ...(event.attributes ? { attributes: cleanAttributes(event.attributes) } : {}),
    ...(event.breadcrumbs ? { breadcrumbs: event.breadcrumbs.slice(-MAX_BREADCRUMBS).map(cleanBreadcrumb) } : {}),
    userId: event.userId ? cleanUserId(event.userId) : undefined,
  };
}
