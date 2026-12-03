import { MAX_DELIVERY_ID_LENGTH, MAX_EVENT_TYPE_LENGTH, MAX_WEBHOOK_ERROR_LENGTH, WEBHOOK_DELIVERY_EVENT, WEBHOOK_SUCCESS_STATUS_MAX, WEBHOOK_SUCCESS_STATUS_MIN } from "./webhooks.constants.js";
import type { WebhookDelivery, WebhookRecorder } from "./webhooks.types.js";
import type { Attributes } from "../types.js";

export function recordWebhookDelivery(client: WebhookRecorder, delivery: WebhookDelivery): void {
  const ok = delivery.ok ?? isSuccessStatus(delivery.statusCode);
  const attributes: Attributes = {
    event: WEBHOOK_DELIVERY_EVENT,
    direction: delivery.direction,
    endpoint: endpointOf(delivery.url),
    ok,
    ...(delivery.eventType ? { eventType: delivery.eventType.slice(0, MAX_EVENT_TYPE_LENGTH) } : {}),
    ...(delivery.statusCode !== undefined ? { statusCode: delivery.statusCode } : {}),
    ...(delivery.durationMs !== undefined ? { durationMs: delivery.durationMs } : {}),
    ...(delivery.attempt !== undefined ? { attempt: delivery.attempt } : {}),
    ...(delivery.maxAttempts !== undefined ? { maxAttempts: delivery.maxAttempts } : {}),
    ...(delivery.error ? { error: delivery.error.slice(0, MAX_WEBHOOK_ERROR_LENGTH) } : {}),
    ...(delivery.signatureValid !== undefined ? { signatureValid: delivery.signatureValid } : {}),
    ...(delivery.deliveryId ? { deliveryId: delivery.deliveryId.slice(0, MAX_DELIVERY_ID_LENGTH) } : {}),
  };
  client.captureLog({
    level: ok ? "info" : "error",
    message: `Webhook ${delivery.direction} ${ok ? "delivered" : "failed"}: ${attributes.endpoint as string}`,
    attributes,
    ...(delivery.traceId ? { traceId: delivery.traceId } : {}),
    ...(delivery.spanId ? { spanId: delivery.spanId } : {}),
  });
}

export function endpointOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return "invalid-url";
  }
}

function isSuccessStatus(statusCode: number | undefined): boolean {
  return statusCode !== undefined && statusCode >= WEBHOOK_SUCCESS_STATUS_MIN && statusCode <= WEBHOOK_SUCCESS_STATUS_MAX;
}
