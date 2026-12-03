import type { SoonwhyClient } from "../types.js";

export type WebhookDirection = "outbound" | "inbound";

export interface WebhookDelivery {
  direction: WebhookDirection;
  url: string;
  eventType?: string;
  statusCode?: number;
  durationMs?: number;
  attempt?: number;
  maxAttempts?: number;
  ok?: boolean;
  error?: string;
  signatureValid?: boolean;
  deliveryId?: string;
  traceId?: string;
  spanId?: string;
}

export type WebhookRecorder = Pick<SoonwhyClient, "captureLog">;
