import type { SoonwhyClient } from "../types.js";

export interface RedisLike {
  info(section?: string): Promise<string>;
  ping?(): Promise<unknown>;
  slowlog?(subcommand: "GET", count: number): Promise<unknown>;
}

export interface RedisMonitorOptions {
  client: Pick<SoonwhyClient, "captureMetric" | "captureLog">;
  name?: string;
  intervalMs?: number;
  onError?: (error: unknown) => void;
}

export interface RedisMonitor {
  stop(): void;
}

export interface RedisInfo {
  usedMemory?: number;
  maxMemory?: number;
  fragmentation?: number;
  clients?: number;
  blockedClients?: number;
  opsPerSecond?: number;
  keys: number;
  hits?: number;
  misses?: number;
  evictedKeys?: number;
  expiredKeys?: number;
}

export interface RedisCounters {
  hits: number;
  misses: number;
  evictedKeys: number;
  expiredKeys: number;
}

export interface SlowlogEntry {
  id: number;
  durationMs: number;
  command: string;
}
