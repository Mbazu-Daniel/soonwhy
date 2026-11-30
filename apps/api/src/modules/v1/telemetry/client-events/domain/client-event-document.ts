import { randomUUID } from "node:crypto";
import { generateEventId } from "@soonwhy/shared";
import type { ClientEventInput } from "./dto";

const DEFAULT_SERVICE = "browser";
const ERROR_TYPE_PATTERN = /error|exception|rejection|crash/i;

function levelOf(event: ClientEventInput): string {
  if (!ERROR_TYPE_PATTERN.test(event.type)) return "info";
  if (event.severity === "critical") return "fatal";
  return event.severity === "low" ? "warn" : "error";
}

export function toLogDocument(orgId: string, projectId: string, event: ClientEventInput, now: string): Record<string, unknown> {
  const timestamp = event.timestamp ?? now;
  const release = event.release ?? "";
  const attributes = {
    ...event.attributes,
    ...(release ? { release } : {}),
    ...(event.breadcrumbs?.length ? { breadcrumbs: event.breadcrumbs } : {}),
  };
  return {
    id: randomUUID(),
    eventId: generateEventId({ orgId, projectId, timestamp, type: event.type, message: event.message, stack: event.stack, sessionId: event.sessionId, traceId: event.traceId }),
    timestamp,
    org_id: orgId,
    project_id: projectId,
    service: event.service ?? DEFAULT_SERVICE,
    serviceVersion: release,
    environment: event.environment ?? "",
    traceId: event.traceId ?? "",
    spanId: event.spanId ?? "",
    level: levelOf(event),
    message: event.message ?? "",
    stackTrace: event.stack ?? "",
    attributes,
    event_type: event.type,
    severity: event.severity ?? "medium",
    url: event.url ?? null,
    user_agent: event.userAgent ?? null,
    user_id: event.userId ?? null,
    session_id: event.sessionId ?? null,
    source: "client",
  };
}
