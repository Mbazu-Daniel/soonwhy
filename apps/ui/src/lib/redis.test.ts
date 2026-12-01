import { describe, expect, it } from 'vitest';
import { formatBytes, redisHealth, redisPoints, type RedisCurrent, type RedisInstance } from './redis';

function instance(overrides: Partial<RedisCurrent> = {}): RedisInstance {
  const current: RedisCurrent = { memoryUsed: 100, memoryMax: 1000, memoryPercent: 10, fragmentation: 1.1, clients: 4, blocked: 0, opsRate: 50, keys: 10, hitRate: 95, evictions: 0, expired: 0, latencyMs: 1.2, ...overrides };
  return { name: 'cache', current, series: [] };
}

describe('redisHealth', () => {
  it('is healthy by default', () => expect(redisHealth(instance())).toBe('healthy'));
  it('flags eviction before anything else', () => expect(redisHealth(instance({ evictions: 3, memoryPercent: 99 }))).toBe('evicting'));
  it('flags memory pressure near the limit', () => expect(redisHealth(instance({ memoryPercent: 90 }))).toBe('memory-pressure'));
  it('flags a low hit rate', () => expect(redisHealth(instance({ hitRate: 40 }))).toBe('low-hit-rate'));
  it('ignores memory percent when there is no limit', () => expect(redisHealth(instance({ memoryPercent: null }))).toBe('healthy'));
  it('does not judge a missing hit rate', () => expect(redisHealth(instance({ hitRate: null }))).toBe('healthy'));
});

describe('formatBytes', () => {
  it('scales units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
  });
});

describe('redisPoints', () => {
  it('turns the bucket into a timestamp', () => {
    expect(redisPoints([{ bucket: '2026-11-23T10:00:00.000Z', memoryUsed: 1, opsRate: 2, clients: 3, hitRate: null, evictions: 0 }])[0]!.time).toBe(Date.parse('2026-11-23T10:00:00.000Z'));
  });
});
