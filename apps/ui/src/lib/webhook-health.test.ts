import { describe, expect, it } from 'vitest';
import { formatRate, webhookStatus, type WebhookEndpointHealth } from './webhook-health';

function endpoint(successRate: number): WebhookEndpointHealth {
  return { channelId: 'c', urlHost: 'hooks.example.com', attempts: 10, succeeded: 10 * successRate, failed: 10 - 10 * successRate, successRate, p50Ms: 100, p95Ms: 300, lastFailureAt: null };
}

describe('webhookStatus', () => {
  it('is failing below 70%, degraded below 95%, healthy otherwise', () => {
    expect(webhookStatus(endpoint(0.5))).toBe('failing');
    expect(webhookStatus(endpoint(0.9))).toBe('degraded');
    expect(webhookStatus(endpoint(0.99))).toBe('healthy');
    expect(webhookStatus(endpoint(1))).toBe('healthy');
  });
});

describe('formatRate', () => {
  it('shows whole numbers at the extremes and one decimal between', () => {
    expect(formatRate(1)).toBe('100%');
    expect(formatRate(0)).toBe('0%');
    expect(formatRate(0.753)).toBe('75.3%');
  });
});
