export interface RedisBucket {
  key_as_string?: string;
  by_instance?: {
    buckets?: Array<{
      key: string;
      by_name?: {
        buckets?: Array<{
          key: string;
          average?: { value?: number | null };
          total?: { value?: number | null };
        }>;
      };
    }>;
  };
}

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
