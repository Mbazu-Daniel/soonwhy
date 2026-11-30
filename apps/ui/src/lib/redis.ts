export interface RedisPoint {
  bucket: string;
  memoryUsed: number;
  opsRate: number;
  clients: number;
  hitRate: number | null;
  evictions: number;
}

export interface RedisCurrent {
  memoryUsed: number;
  memoryMax: number | null;
  memoryPercent: number | null;
  fragmentation: number | null;
  clients: number;
  blocked: number;
  opsRate: number;
  keys: number;
  hitRate: number | null;
  evictions: number;
  expired: number;
  latencyMs: number | null;
}

export interface RedisInstance {
  name: string;
  current: RedisCurrent;
  series: RedisPoint[];
}

export interface SlowCommand {
  timestamp: string;
  instance: string;
  command: string;
  durationMs: number;
}

export interface RedisChartPoint extends Omit<RedisPoint, 'bucket'> {
  time: number;
}

export type RedisHealth = 'healthy' | 'low-hit-rate' | 'memory-pressure' | 'evicting';

const MEMORY_PRESSURE_PERCENT = 85;
const LOW_HIT_RATE_PERCENT = 70;

export function redisHealth(instance: RedisInstance): RedisHealth {
  const { evictions, memoryPercent, hitRate } = instance.current;
  if (evictions > 0) return 'evicting';
  if (memoryPercent !== null && memoryPercent >= MEMORY_PRESSURE_PERCENT) return 'memory-pressure';
  if (hitRate !== null && hitRate < LOW_HIT_RATE_PERCENT) return 'low-hit-rate';
  return 'healthy';
}

export const REDIS_HEALTH_LABEL: Record<RedisHealth, string> = {
  healthy: 'Healthy',
  'low-hit-rate': 'Low hit rate',
  'memory-pressure': 'Memory pressure',
  evicting: 'Evicting keys',
};

export const REDIS_HEALTH_DOT: Record<RedisHealth, string> = {
  healthy: 'bg-[#16931F]',
  'low-hit-rate': 'bg-[#F59E0B]',
  'memory-pressure': 'bg-[#F59E0B]',
  evicting: 'bg-[#DC2626]',
};

export function redisPoints(series: RedisPoint[]): RedisChartPoint[] {
  return series.map(({ bucket, ...rest }) => ({ time: new Date(bucket).getTime(), ...rest }));
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const exponent = Math.max(0, Math.min(UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))));
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[exponent]}`;
}
