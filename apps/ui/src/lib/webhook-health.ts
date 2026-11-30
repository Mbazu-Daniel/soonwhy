export interface WebhookEndpointHealth {
  channelId: string | null;
  urlHost: string;
  attempts: number;
  succeeded: number;
  failed: number;
  successRate: number;
  p50Ms: number;
  p95Ms: number;
  lastFailureAt: string | null;
}

export interface WebhookRecentFailure {
  createdAt: string;
  channelId: string | null;
  urlHost: string;
  eventType: string;
  statusCode: number | null;
  durationMs: number;
  error: string | null;
}

export interface WebhookHealthResponse {
  endpoints: WebhookEndpointHealth[];
  recentFailures: WebhookRecentFailure[];
}

export type WebhookStatus = 'healthy' | 'degraded' | 'failing';

const DEGRADED_BELOW = 0.95;
const FAILING_BELOW = 0.7;

export function webhookStatus(endpoint: WebhookEndpointHealth): WebhookStatus {
  if (endpoint.successRate < FAILING_BELOW) return 'failing';
  if (endpoint.successRate < DEGRADED_BELOW) return 'degraded';
  return 'healthy';
}

export function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(rate === 1 || rate === 0 ? 0 : 1)}%`;
}
