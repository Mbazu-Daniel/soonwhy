import { describe, expect, it, vi } from 'vitest';
import { canCombineLogHistogram, histogramCoversWindow, quickValuesFromHistogram, type LogSearchParams } from './use-log-search';

describe('log search histogram reuse', () => {
  const search = (from: string, to: string): LogSearchParams => ({
    projectId: 'project',
    rangeKey: 'custom',
    getWindow: () => ({ from, to }),
    level: 'all',
    service: '',
    q: '',
  });

  it('maps level and service aggregation buckets to quick-filter values', () => {
    const values = quickValuesFromHistogram({
      total: 12,
      levels: { buckets: [{ key: 'error', doc_count: 4 }] },
      services: { buckets: [{ key: 'api', doc_count: 12 }] },
    });

    expect(values).toEqual({
      level: [{ value: 'error', count: 4 }],
      service: [{ value: 'api', count: 12 }],
    });
  });

  it('falls back when the requested window exceeds the histogram clamp', () => {
    const now = Date.now();
    vi.setSystemTime(now);
    try {
      expect(canCombineLogHistogram(search(
        new Date(now - 100 * 86_400_000).toISOString(),
        new Date(now).toISOString(),
      ))).toBe(false);
      expect(histogramCoversWindow({
        from: new Date(now - 100 * 86_400_000).toISOString(),
        to: new Date(now).toISOString(),
      })).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the same window value for the exact 90-day boundary', () => {
    const from = '2026-09-05T00:00:00.000Z';
    const to = '2026-12-04T00:00:00.000Z';
    expect(histogramCoversWindow({ from, to })).toBe(true);
  });

  it('rejects reversed or invalid time windows', () => {
    expect(histogramCoversWindow({ from: '2026-12-04T00:00:00.000Z', to: '2026-12-03T00:00:00.000Z' })).toBe(false);
    expect(histogramCoversWindow({ from: 'invalid', to: '2026-12-03T00:00:00.000Z' })).toBe(false);
  });
});
