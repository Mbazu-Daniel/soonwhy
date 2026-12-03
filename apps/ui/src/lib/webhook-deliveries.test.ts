import { describe, expect, it } from 'vitest';
import { attemptsInOrder, retrySummary, deliveryOutcome, endpointHealth, formatDuration, formatSuccessRate, signatureLabel, type WebhookDelivery } from './webhook-deliveries';

const base: WebhookDelivery = { timestamp: 't', direction: 'outbound', endpoint: 'hooks.example.com/orders', ok: true };

describe('webhook deliveries', () => {
  it('rates an endpoint by its success rate', () => {
    expect(endpointHealth({ successRate: 1 })).toBe('healthy');
    expect(endpointHealth({ successRate: 0.99 })).toBe('healthy');
    expect(endpointHealth({ successRate: 0.95 })).toBe('degraded');
    expect(endpointHealth({ successRate: 0.89 })).toBe('failing');
    expect(endpointHealth({ successRate: 0 })).toBe('failing');
  });

  it('formats success rates without rounding a near miss up to 100%', () => {
    expect(formatSuccessRate(1)).toBe('100%');
    expect(formatSuccessRate(0)).toBe('0%');
    expect(formatSuccessRate(0.9962)).toBe('99.6%');
    expect(formatSuccessRate(2 / 3)).toBe('66.7%');
  });

  it('shows a dash when no duration was recorded', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(120)).toBe('120ms');
  });

  it('describes the outcome with status and attempt', () => {
    expect(deliveryOutcome({ ...base, statusCode: 503, ok: false, attempt: 2, maxAttempts: 5 })).toBe('HTTP 503 · attempt 2/5');
    expect(deliveryOutcome({ ...base, attempt: 1 })).toBe('Delivered · attempt 1');
    expect(deliveryOutcome({ ...base, ok: false })).toBe('No response');
  });

  it('reports signature verification only for inbound deliveries', () => {
    expect(signatureLabel({ ...base, direction: 'inbound', signatureValid: false })).toBe('Signature invalid');
    expect(signatureLabel({ ...base, direction: 'inbound', signatureValid: true })).toBe('Signature valid');
    expect(signatureLabel({ ...base, direction: 'inbound' })).toBeNull();
    expect(signatureLabel({ ...base, signatureValid: true })).toBeNull();
  });
});

describe('retry chain', () => {
  const base = { direction: 'outbound' as const, endpoint: 'h.example.com/x', deliveryId: 'evt_1' };

  it('orders attempts oldest first', () => {
    const late = { ...base, timestamp: '2026-01-01T00:00:05Z', ok: true };
    const early = { ...base, timestamp: '2026-01-01T00:00:01Z', ok: false };

    expect(attemptsInOrder([late, early])).toEqual([early, late]);
  });

  it('summarises a chain that recovered and one that did not', () => {
    const failed = { ...base, timestamp: '2026-01-01T00:00:01Z', ok: false };
    const ok = { ...base, timestamp: '2026-01-01T00:00:05Z', ok: true };

    expect(retrySummary([failed, ok])).toBe('2 attempts · delivered');
    expect(retrySummary([failed])).toBe('1 attempt · still failing');
    expect(retrySummary([])).toBe('');
  });
});
