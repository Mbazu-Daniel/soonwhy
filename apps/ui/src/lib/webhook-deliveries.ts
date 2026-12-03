import { formatMs } from './format-ms';

export type WebhookDirection = 'outbound' | 'inbound';

export type WebhookStatusFilter = 'all' | 'failed' | 'succeeded';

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

export interface WebhookDeliveriesResponse {
  endpoints: WebhookEndpointSummary[];
  deliveries: WebhookDelivery[];
  sampled: number;
  truncated: boolean;
}

export type WebhookHealth = 'healthy' | 'degraded' | 'failing';

const DEGRADED_BELOW = 0.99;
const FAILING_BELOW = 0.9;

export function endpointHealth(summary: Pick<WebhookEndpointSummary, 'successRate'>): WebhookHealth {
  if (summary.successRate < FAILING_BELOW) return 'failing';
  if (summary.successRate < DEGRADED_BELOW) return 'degraded';
  return 'healthy';
}

export const HEALTH_LABEL: Record<WebhookHealth, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  failing: 'Failing',
};

export const HEALTH_DOT: Record<WebhookHealth, string> = {
  healthy: 'bg-emerald-500',
  degraded: 'bg-amber-500',
  failing: 'bg-red-500',
};

export function formatSuccessRate(rate: number): string {
  const percent = rate * 100;
  return `${percent >= 99.95 || percent === 0 ? percent.toFixed(0) : percent.toFixed(1)}%`;
}

export function formatDuration(durationMs: number | null | undefined): string {
  return durationMs === null || durationMs === undefined ? '—' : formatMs(durationMs);
}

export function deliveryOutcome(delivery: WebhookDelivery): string {
  const status = delivery.statusCode !== undefined ? `HTTP ${delivery.statusCode}` : delivery.ok ? 'Delivered' : 'No response';
  const attempt = delivery.attempt !== undefined ? ` · attempt ${delivery.attempt}${delivery.maxAttempts !== undefined ? `/${delivery.maxAttempts}` : ''}` : '';
  return `${status}${attempt}`;
}

export function signatureLabel(delivery: WebhookDelivery): string | null {
  if (delivery.direction !== 'inbound' || delivery.signatureValid === undefined) return null;
  return delivery.signatureValid ? 'Signature valid' : 'Signature invalid';
}

export function attemptsInOrder(attempts: WebhookDelivery[]): WebhookDelivery[] {
  return [...attempts].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export function retrySummary(attempts: WebhookDelivery[]): string {
  const ordered = attemptsInOrder(attempts);
  const last = ordered[ordered.length - 1];
  if (!last) return '';
  const count = `${ordered.length} ${ordered.length === 1 ? 'attempt' : 'attempts'}`;
  return `${count} · ${last.ok ? 'delivered' : 'still failing'}`;
}

export function deliveryKey(delivery: WebhookDelivery, index: number): string {
  return `${delivery.timestamp}-${delivery.direction}-${delivery.endpoint}-${index}`;
}
