import { quickwitTerm, quickwitTimestamp } from "../../../../../common/quickwit/query";
import type { TenantSearchInput } from "../../../../../common/telemetry/tenant-search.types";
import { MAX_WEBHOOK_DELIVERIES, WEBHOOK_DELIVERY_EVENT, WEBHOOK_DIRECTIONS } from "./webhook-deliveries.constants";
import type { WebhookDelivery, WebhookDirection, WebhookEndpointSummary, WebhookStatusFilter } from "./webhook-deliveries.types";

export function webhookDeliveriesSearch(range: { from: string; to: string; direction?: WebhookDirection }): TenantSearchInput {
  const filters = [quickwitTerm("attributes.event", WEBHOOK_DELIVERY_EVENT)];
  if (range.direction) filters.push(quickwitTerm("attributes.direction", range.direction));
  return {
    filter: filters.join(" AND "),
    startTimestamp: quickwitTimestamp(range.from),
    endTimestamp: quickwitTimestamp(range.to),
    maxHits: MAX_WEBHOOK_DELIVERIES,
    sortBy: ["timestamp:desc"],
  };
}

function parseObject(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberOrUndefined(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function booleanOf(value: unknown): boolean | undefined {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return undefined;
}

export function toWebhookDelivery(row: { timestamp?: string; attributes?: unknown; traceId?: unknown; spanId?: unknown }): WebhookDelivery | undefined {
  const raw = typeof row.attributes === "string" ? parseObject(row.attributes) : row.attributes;
  if (!row.timestamp || !raw || typeof raw !== "object") return undefined;
  const attributes = raw as Record<string, unknown>;
  if (attributes.event !== WEBHOOK_DELIVERY_EVENT) return undefined;
  const direction = WEBHOOK_DIRECTIONS.find((value) => value === attributes.direction);
  const endpoint = textOf(attributes.endpoint);
  if (!direction || !endpoint) return undefined;
  const statusCode = numberOrUndefined(attributes.statusCode);
  const durationMs = numberOrUndefined(attributes.durationMs);
  const attempt = numberOrUndefined(attributes.attempt);
  const maxAttempts = numberOrUndefined(attributes.maxAttempts);
  const eventType = textOf(attributes.eventType);
  const error = textOf(attributes.error);
  const signatureValid = booleanOf(attributes.signatureValid);
  const deliveryId = textOf(attributes.deliveryId);
  const traceId = textOf(row.traceId);
  const spanId = textOf(row.spanId);
  return {
    timestamp: row.timestamp,
    direction,
    endpoint,
    ok: booleanOf(attributes.ok) ?? false,
    ...(eventType ? { eventType } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(attempt !== undefined ? { attempt } : {}),
    ...(maxAttempts !== undefined ? { maxAttempts } : {}),
    ...(error ? { error } : {}),
    ...(signatureValid !== undefined ? { signatureValid } : {}),
    ...(deliveryId ? { deliveryId } : {}),
    ...(traceId ? { traceId } : {}),
    ...(spanId ? { spanId } : {}),
  };
}

function nearestRank(sorted: number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] ?? null;
}

export function summarizeWebhookEndpoints(deliveries: WebhookDelivery[]): WebhookEndpointSummary[] {
  const groups = new Map<string, WebhookDelivery[]>();
  for (const delivery of deliveries) {
    const key = `${delivery.direction} ${delivery.endpoint}`;
    const group = groups.get(key);
    if (group) group.push(delivery);
    else groups.set(key, [delivery]);
  }

  const summaries = [...groups.values()].map((group): WebhookEndpointSummary => {
    const newestFirst = [...group].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const durations = group.flatMap((delivery) => (delivery.durationMs === undefined ? [] : [delivery.durationMs])).sort((a, b) => a - b);
    const succeeded = group.filter((delivery) => delivery.ok).length;
    const newest = newestFirst[0]!;
    const lastFailure = newestFirst.find((delivery) => !delivery.ok);
    return {
      direction: newest.direction,
      endpoint: newest.endpoint,
      attempts: group.length,
      succeeded,
      failed: group.length - succeeded,
      successRate: succeeded / group.length,
      p50Ms: nearestRank(durations, 0.5),
      p95Ms: nearestRank(durations, 0.95),
      lastDeliveryAt: newest.timestamp,
      lastFailureAt: lastFailure?.timestamp ?? null,
      lastStatusCode: newest.statusCode ?? null,
    };
  });

  return summaries.sort((a, b) => b.failed - a.failed || b.attempts - a.attempts || a.endpoint.localeCompare(b.endpoint));
}

export function filterWebhookDeliveries(deliveries: WebhookDelivery[], status: WebhookStatusFilter, endpoint?: string, deliveryId?: string): WebhookDelivery[] {
  return deliveries.filter((delivery) => {
    if (endpoint && delivery.endpoint !== endpoint) return false;
    if (deliveryId && delivery.deliveryId !== deliveryId) return false;
    if (status === "failed") return !delivery.ok;
    if (status === "succeeded") return delivery.ok;
    return true;
  });
}
