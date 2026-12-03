import type { WEBHOOK_DIRECTIONS } from "./webhook-deliveries.constants";

export type WebhookDirection = (typeof WEBHOOK_DIRECTIONS)[number];

export interface WebhookDelivery {
  timestamp: string;
  direction: WebhookDirection;
  endpoint: string;
  ok: boolean;
  eventType?: string;
  statusCode?: number;
  durationMs?: number;
  attempt?: number;
  maxAttempts?: number;
  error?: string;
  signatureValid?: boolean;
  deliveryId?: string;
  traceId?: string;
  spanId?: string;
}

export interface WebhookEndpointSummary {
  direction: WebhookDirection;
  endpoint: string;
  attempts: number;
  succeeded: number;
  failed: number;
  successRate: number;
  p50Ms: number | null;
  p95Ms: number | null;
  lastDeliveryAt: string;
  lastFailureAt: string | null;
  lastStatusCode: number | null;
}

export type WebhookStatusFilter = "all" | "failed" | "succeeded";
