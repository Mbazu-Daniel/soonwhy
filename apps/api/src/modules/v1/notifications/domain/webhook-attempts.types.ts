export interface WebhookAttemptInput {
  orgId: string;
  projectId: string;
  channelId: string;
  url: string;
  eventType: string;
  ok: boolean;
  statusCode?: number;
  durationMs?: number;
  error?: string;
}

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

export interface WebhookWindowStats {
  channelId: string | null;
  urlHost: string;
  attempts: number;
  failed: number;
  p95Ms: number;
}
